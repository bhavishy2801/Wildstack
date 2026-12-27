import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  RuleError, act, advanceRound, beginRound, newGame, parseAction, publicView, settleRound, targetFor,
  type Game, type Out,
} from '../shared/engine.ts';
import { DECKS, type DeckId } from '../shared/content.ts';
import {
  COOP_ROUNDS, EMOTES, MAX_PLAYERS,
  type OnlineMode, type RoomView, type RoundResult, type ToClient,
} from '../shared/protocol.ts';

export type Conn = { send(m: ToClient): void; close(code: number, why: string): void };
export type Person = { id: number; name: string; avatar: string | null };
export type Timings = {
  play: number; shop: number; publicStart: number;
  /** After this long offline, a player no longer holds up the table. */
  grace: number;
  /** After this long offline, a player is removed. */
  drop: number;
};
export const TIMINGS: Timings = { play: 150_000, shop: 90_000, publicStart: 20_000, grace: 25_000, drop: 120_000 };

type Player = {
  pid: number; who: Person; conn: Conn | null; offSince: number; ready: boolean;
  game: Game | null; lives: number; alive: boolean; place: number | null; lastEmote: number;
  /** When this player finished the current round; breaks full ties. */
  doneAt: number;
};
type Room = {
  code: string; mode: OnlineMode; open: boolean; deck: DeckId; lives: number; phase: RoomView['phase'];
  players: Player[]; hostPid: number; nextPid: number; round: number; deadline: number | null; timer: NodeJS.Timeout | null;
  teamLives: number; teamTarget: number; teamWon: boolean | null; last: RoundResult | null; match: string;
};

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alikes
const COOP_LIVES = 2;

export class Rooms {
  private rooms = new Map<string, Room>();
  private byUser = new Map<number, Room>();
  private tick: NodeJS.Timeout;
  private time: Timings;
  private onEnd: (match: string, mode: OnlineMode, rows: { userId: number; place: number; won: boolean }[]) => void;

  constructor(time: Timings, onEnd: Rooms['onEnd']) {
    this.time = time;
    this.onEnd = onEnd;
    this.tick = setInterval(() => this.sweep(), Math.min(1000, Math.max(20, time.grace / 4)));
  }

  stop(): void {
    clearInterval(this.tick);
    for (const r of this.rooms.values()) if (r.timer) clearTimeout(r.timer);
  }
  get size(): number { return this.rooms.size; }

  /* ---------- connections ---------- */

  connect(who: Person, conn: Conn): void {
    const room = this.byUser.get(who.id);
    conn.send({ t: 'hello', inRoom: !!room });
    if (!room) return;
    const p = this.playerOf(room, who.id)!;
    p.conn?.close(4000, 'opened elsewhere');
    p.conn = conn;
    p.who = who;
    this.cast(room);
    this.deal(p, []);
  }

  disconnect(userId: number, conn: Conn): void {
    const room = this.byUser.get(userId);
    const p = room && this.playerOf(room, userId);
    if (!room || !p || p.conn !== conn) return;
    p.conn = null;
    p.offSince = Date.now();
    this.cast(room);
  }

  /** Handle one untrusted message. */
  receive(who: Person, conn: Conn, raw: unknown): void {
    const fail = (text: string): void => conn.send({ t: 'error', text });
    if (typeof raw !== 'object' || raw === null) return fail('Bad message');
    const m = raw as Record<string, unknown>;
    const room = this.byUser.get(who.id);
    const me = room && this.playerOf(room, who.id);
    const mode: OnlineMode = m['mode'] === 'coop' ? 'coop' : 'versus';

    switch (m['t']) {
      case 'create':
        if (room) return fail('Leave your current room first');
        return this.join(this.open(mode, false), who, conn);
      case 'quick': {
        if (room) return fail('Leave your current room first');
        const found = [...this.rooms.values()].find((r) => r.open && r.mode === mode && r.phase === 'lobby' && r.players.length < MAX_PLAYERS);
        return this.join(found ?? this.open(mode, true), who, conn);
      }
      case 'join': {
        if (room) return fail('Leave your current room first');
        const code = typeof m['code'] === 'string' ? m['code'].trim().toUpperCase() : '';
        const r = this.rooms.get(code);
        if (!r) return fail('No room has that code');
        if (r.phase !== 'lobby') return fail('That game has already started');
        if (r.players.length >= MAX_PLAYERS) return fail('That room is full');
        return this.join(r, who, conn);
      }
      case 'leave':
        if (room && me) this.remove(room, me);
        return conn.send({ t: 'room', room: null });
    }

    if (!room || !me) return fail('You are not in a room');
    switch (m['t']) {
      case 'ready':
        if (room.phase !== 'lobby') return;
        me.ready = m['on'] === true;
        if (room.open && room.players.length >= 2 && room.players.every((p) => p.ready)) return this.begin(room);
        return this.cast(room);
      case 'setup': {
        if (room.phase !== 'lobby' || room.open) return fail('Settings cannot change now');
        if (me.pid !== room.hostPid) return fail('Only the host can change settings');
        const deck = m['deck'];
        const lives = m['lives'];
        if (typeof deck !== 'string' || !Object.hasOwn(DECKS, deck) || typeof lives !== 'number' || !Number.isInteger(lives) || lives < 1 || lives > 5) return fail('Bad settings');
        room.mode = mode;
        room.deck = deck as DeckId;
        room.lives = lives;
        return this.cast(room);
      }
      case 'start':
        if (room.phase !== 'lobby') return;
        if (me.pid !== room.hostPid) return fail('Only the host can start');
        if (room.players.filter((p) => p.conn).length < 2) return fail('You need at least 2 players');
        return this.begin(room);
      case 'act': {
        const a = parseAction(m['a']);
        if (!a) return fail('Bad action');
        if (!me.game || !me.alive || (room.phase !== 'play' && room.phase !== 'shop')) return fail('You cannot act right now');
        try {
          const r = act(me.game, a);
          me.game = r.st;
          if (r.st.phase === 'wait') me.doneAt = Date.now();
          this.deal(me, r.out, true);
        } catch (e) {
          if (!(e instanceof RuleError)) throw e;
          fail(e.message);
          return this.deal(me, []); // resync a client that had a stale view
        }
        this.cast(room);
        return this.check(room);
      }
      case 'emote': {
        const e = m['e'];
        if (typeof e !== 'number' || !Number.isInteger(e) || e < 0 || e >= EMOTES.length || Date.now() - me.lastEmote < 1200) return;
        me.lastEmote = Date.now();
        for (const p of room.players) p.conn?.send({ t: 'emote', pid: me.pid, e });
        return;
      }
      case 'rematch':
        if (room.phase !== 'over') return;
        return this.toLobby(room);
      default:
        return fail('Unknown message');
    }
  }

  /* ---------- lobby ---------- */

  private open(mode: OnlineMode, open: boolean): Room {
    let code: string;
    do code = Array.from({ length: 5 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
    while (this.rooms.has(code));
    const room: Room = {
      code, mode, open, deck: 'midnight', lives: 3, phase: 'lobby', players: [], hostPid: 0, nextPid: 1, round: 0, deadline: null, timer: null,
      teamLives: COOP_LIVES, teamTarget: 0, teamWon: null, last: null, match: '',
    };
    this.rooms.set(code, room);
    return room;
  }

  private join(room: Room, who: Person, conn: Conn): void {
    const p: Player = {
      pid: room.nextPid++, who, conn, offSince: 0, ready: false, game: null, lives: 0, alive: true, place: null, lastEmote: 0, doneAt: Infinity,
    };
    room.players.push(p);
    this.byUser.set(who.id, room);
    if (!room.players.some((q) => q.pid === room.hostPid)) room.hostPid = p.pid;
    this.lobbyTimer(room);
    this.cast(room);
  }

  /** Public rooms start by themselves once two people are waiting. */
  private lobbyTimer(room: Room): void {
    if (!room.open || room.phase !== 'lobby') return;
    if (room.players.length < 2) this.setTimer(room, null);
    else if (room.deadline === null) this.setTimer(room, this.time.publicStart, () => this.begin(room));
  }

  private remove(room: Room, p: Player): void {
    this.byUser.delete(p.who.id);
    const playing = room.phase === 'play' || room.phase === 'shop';
    if (playing && room.mode === 'versus') {
      // Keep the seat so the standings stay complete, but nobody is in it any more.
      if (p.alive) {
        p.alive = false;
        p.lives = 0;
        p.place = room.players.filter((q) => q.alive).length + 1;
      }
      p.conn = null;
      p.offSince = -1;
    } else {
      room.players = room.players.filter((q) => q !== p);
      if (playing && room.mode === 'coop' && room.players.length && room.phase === 'play') this.setTeamTarget(room);
    }
    const seated = room.players.filter((q) => q.offSince !== -1);
    if (!seated.length) return this.destroy(room);
    if (!seated.some((q) => q.pid === room.hostPid)) room.hostPid = seated[0]!.pid;
    this.lobbyTimer(room);
    this.cast(room);
    if (playing) this.check(room);
  }

  private destroy(room: Room): void {
    this.setTimer(room, null);
    this.rooms.delete(room.code);
    for (const p of room.players) if (this.byUser.get(p.who.id) === room) this.byUser.delete(p.who.id);
  }

  private toLobby(room: Room): void {
    this.setTimer(room, null);
    for (const p of room.players) if (!p.conn && this.byUser.get(p.who.id) === room) this.byUser.delete(p.who.id);
    room.players = room.players.filter((p) => p.conn);
    if (!room.players.length) return this.destroy(room);
    room.phase = 'lobby';
    room.round = 0;
    room.last = null;
    room.teamWon = null;
    for (const p of room.players) Object.assign(p, { ready: false, game: null, alive: true, place: null });
    if (!room.players.some((p) => p.pid === room.hostPid)) room.hostPid = room.players[0]!.pid;
    this.lobbyTimer(room);
    this.cast(room);
  }

  /* ---------- match ---------- */

  private begin(room: Room): void {
    room.players = room.players.filter((p) => {
      if (p.conn) return true;
      this.byUser.delete(p.who.id);
      return false;
    });
    if (room.players.length < 2) { this.setTimer(room, null); this.lobbyTimer(room); return this.cast(room); }
    if (!room.players.some((p) => p.pid === room.hostPid)) room.hostPid = room.players[0]!.pid;
    // Everyone shares one seed, so the shops and starting shuffles are the same for all.
    const seed = randomBytes(16).toString('hex');
    room.match = randomUUID();
    room.round = 1;
    room.teamLives = COOP_LIVES;
    room.teamWon = null;
    room.last = null;
    for (const p of room.players) {
      p.game = newGame({ seed, deck: room.deck, mode: room.mode });
      p.lives = room.mode === 'versus' ? room.lives : 0;
      p.alive = true;
      p.place = null;
    }
    this.startRound(room);
  }

  private startRound(room: Room): void {
    room.phase = 'play';
    for (const p of this.active(room)) { beginRound(p.game!); p.doneAt = Infinity; }
    if (room.mode === 'coop') this.setTeamTarget(room);
    this.setTimer(room, this.time.play, () => {
      for (const p of this.active(room)) if (p.game!.phase !== 'wait') { p.game!.hands = 0; p.game!.phase = 'wait'; }
      this.endRound(room);
    });
    this.cast(room);
    for (const p of this.active(room)) this.deal(p, []);
  }

  private setTeamTarget(room: Room): void {
    const g = this.active(room)[0]!.game!;
    room.teamTarget = targetFor(room.round, g.boss) * this.active(room).length;
    for (const p of this.active(room)) p.game!.target = room.teamTarget;
  }

  private teamScore(room: Room): number { return this.active(room).reduce((n, p) => n + p.game!.score, 0); }

  /** Advance the match when nobody is left to wait for. */
  private check(room: Room): void {
    const on = this.active(room);
    if (room.phase !== 'play' && room.phase !== 'shop') return;
    if (room.mode === 'versus' && on.length <= 1) return this.finish(room);
    const waiting = (p: Player): boolean => p.conn !== null || Date.now() - p.offSince < this.time.grace;
    if (room.phase === 'play') {
      if (room.mode === 'coop' && this.teamScore(room) >= room.teamTarget) return this.endRound(room);
      if (on.every((p) => p.game!.phase === 'wait' || !waiting(p))) this.endRound(room);
    } else if (on.every((p) => p.game!.phase === 'ready' || !waiting(p))) this.nextRound(room);
  }

  private endRound(room: Room): void {
    const on = this.active(room);
    const lost = new Set<Player>();
    let team: RoundResult['team'] = null;
    if (room.mode === 'versus') {
      // The lowest score loses a life. With 5 or more players, the lowest two do.
      const low = on.map((p) => p.game!.score).sort((a, b) => a - b);
      const cut = low[on.length >= 5 ? 1 : 0]!;
      const under = on.filter((p) => p.game!.score <= cut);
      if (under.length < on.length || low[low.length - 1] === 0) for (const p of under) lost.add(p);
      // Everyone scored the same: whoever finished last loses the life.
      else lost.add(on.reduce((a, b) => (b.doneAt > a.doneAt ? b : a)));
    } else {
      const score = this.teamScore(room);
      team = { score, target: room.teamTarget, passed: score >= room.teamTarget };
      if (!team.passed) room.teamLives -= 1;
    }
    const scores = new Map(on.map((p) => [p, p.game!.score]));
    const out = [...lost].filter((p) => { p.lives -= 1; return p.lives <= 0; });
    const left = on.length - out.length;
    out.sort((a, b) => scores.get(b)! - scores.get(a)! || b.game!.stats.total - a.game!.stats.total);
    out.forEach((p, i) => { p.alive = false; p.place = left + 1 + i; });
    room.last = {
      round: room.round, team,
      rows: on.map((p) => ({ pid: p.pid, score: scores.get(p)!, lost: lost.has(p), out: out.includes(p) })).sort((a, b) => b.score - a.score),
    };

    if (room.mode === 'versus' ? left <= 1 : room.teamLives <= 0 || room.round >= COOP_ROUNDS) return this.finish(room);
    for (const p of on) if (p.alive) settleRound(p.game!, lost.has(p) ? [{ label: 'Lost a life: comeback cash', amount: 5 }] : []);
    room.phase = 'shop';
    this.setTimer(room, this.time.shop, () => this.nextRound(room));
    this.cast(room);
    for (const p of on) this.deal(p, []);
  }

  private nextRound(room: Room): void {
    room.round += 1;
    for (const p of this.active(room)) advanceRound(p.game!);
    this.startRound(room);
  }

  private finish(room: Room): void {
    this.setTimer(room, null);
    room.phase = 'over';
    if (room.mode === 'versus') {
      for (const p of this.active(room)) p.place = 1;
    } else {
      room.teamWon = room.teamLives > 0 && room.round >= COOP_ROUNDS;
      for (const p of room.players) p.place = 1;
    }
    this.onEnd(room.match, room.mode, room.players.map((p) => ({
      userId: p.who.id, place: p.place ?? room.players.length, won: room.mode === 'versus' ? p.place === 1 : room.teamWon === true,
    })));
    this.cast(room);
  }

  /* ---------- plumbing ---------- */

  private active(room: Room): Player[] { return room.players.filter((p) => p.alive && p.game); }
  private playerOf(room: Room, userId: number): Player | undefined {
    return room.players.find((p) => p.who.id === userId && p.offSince !== -1);
  }

  private setTimer(room: Room, ms: number | null, f?: () => void): void {
    if (room.timer) clearTimeout(room.timer);
    room.timer = ms === null ? null : setTimeout(() => { room.timer = null; f!(); }, ms);
    room.deadline = ms === null ? null : Date.now() + ms;
  }

  private sweep(): void {
    const now = Date.now();
    for (const room of [...this.rooms.values()]) {
      for (const p of [...room.players]) {
        if (!p.conn && p.offSince > 0 && now - p.offSince > (room.phase === 'lobby' ? this.time.grace : this.time.drop)) this.remove(room, p);
      }
      if (this.rooms.has(room.code)) this.check(room);
    }
  }

  private deal(p: Player, out: Out[], mine = false): void {
    if (p.game) p.conn?.send({ t: 'game', st: publicView(p.game), out, mine });
  }

  private cast(room: Room): void {
    const now = Date.now();
    for (const me of room.players) {
      if (!me.conn) continue;
      me.conn.send({
        t: 'room',
        room: {
          code: room.code, mode: room.mode, open: room.open, deck: room.deck, lives: room.lives, phase: room.phase, round: room.round,
          left: room.deadline === null ? null : Math.max(0, room.deadline - now),
          players: room.players.map((p) => ({
            pid: p.pid, name: p.who.name, avatar: p.who.avatar, you: p === me, host: p.pid === room.hostPid, online: !!p.conn, ready: p.ready,
            alive: p.alive, lives: p.lives, score: p.game?.score ?? 0, hands: p.game?.hands ?? 0,
            done: p.game?.phase === 'wait' || p.game?.phase === 'ready', place: p.place,
            wilds: p.game?.wilds.map((w) => (w.ed ? { k: w.k, ed: w.ed } : { k: w.k })) ?? [],
          })),
          team: room.mode === 'coop' && room.round > 0 ? { score: this.teamScore(room), target: room.teamTarget, lives: room.teamLives } : null,
          last: room.last, teamWon: room.teamWon,
        },
      });
    }
  }
}
