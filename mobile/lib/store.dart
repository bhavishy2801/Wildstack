import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

import 'audio.dart';
import 'fx/stage.dart';
import 'online/api.dart';
import 'online/models.dart';
import 'rules/content.g.dart';
import 'rules/engine.dart';
import 'rules/hands.dart';
import 'theme.dart';

class Settings {
  double sound = 0.7;
  double ambience = 0.4;
  double speed = 1;
  double shake = 0.8;
  double text = 1;
  String effects = 'medium';

  /// Whether the app may still lower [effects] by itself. Off once the player has chosen.
  bool auto = true;
  bool motion = true;
  bool flashes = true;
  bool haptics = true;
  bool contrast = false;

  Map<String, dynamic> toJson() => {'sound': sound, 'ambience': ambience, 'speed': speed, 'shake': shake, 'text': text, 'effects': effects, 'auto': auto, 'motion': motion, 'flashes': flashes, 'haptics': haptics, 'contrast': contrast};
  void read(Map<String, dynamic> j) {
    double d(String k, double v, double lo, double hi) => j[k] is num ? (j[k] as num).toDouble().clamp(lo, hi) : v;
    bool b(String k, bool v) => j[k] is bool ? j[k] as bool : v;
    sound = d('sound', sound, 0, 1);
    ambience = d('ambience', ambience, 0, 1);
    speed = d('speed', speed, 0.7, 4);
    shake = d('shake', shake, 0, 1);
    text = d('text', text, 1, 1.5);
    if (particleCap.containsKey(j['effects'])) effects = j['effects'] as String;
    auto = b('auto', auto);
    motion = b('motion', motion);
    flashes = b('flashes', flashes);
    haptics = b('haptics', haptics);
    contrast = b('contrast', contrast);
  }

  void apply() {
    Look.motion = motion;
    Look.flashes = flashes;
    Look.haptics = haptics;
    Look.contrast = contrast;
    Look.shake = shake;
    Look.speed = speed;
    Look.effects = effects;
    Audio.setVolume(sound, ambience);
  }
}

/// A solo run: enough to continue it, and to let the server replay it.
class Run {
  Run(this.id, this.seed, this.deck, this.day, this.log, [this.sent = false]);
  factory Run.fromJson(Map<String, dynamic> j) => Run(j['id'] as String, j['seed'] as String, j['deck'] as String, j['day'] as String?, [for (final a in j['log'] as List) Act.fromJson(a as Map<String, dynamic>)], (j['sent'] as bool?) ?? false);
  final String id, seed, deck;
  final String? day;
  final List<Act> log;
  bool sent;
  Map<String, dynamic> toJson() => {'id': id, 'seed': seed, 'deck': deck, 'day': day, 'log': [for (final a in log) a.toJson()], 'sent': sent};
}

/// The scoring sequence on screen. Parts in order: gather, steps, clash, total, bank.
class Playback {
  Playback(this.out, this.ratio, this.base) : chips = out.c0.toDouble(), mult = out.m0.toDouble();
  final OutHand out;

  /// The total as a share of the target.
  final double ratio;
  final double base;
  String part = 'gather';
  double chips;
  double mult;
  Step? active;
  double? total;
  final Set<int> shattered = {};
}

class Toast {
  Toast(this.text, this.bad);
  final String text;
  final bool bad;
}

enum Screen { home, solo, online }

enum Net { off, connecting, on, lost, replaced }

/// All state of the app and everything that changes it. Port of the web game's store.ts.
class Store extends ChangeNotifier {
  Store(this.prefs, {Api? api}) : api = api ?? Api(session: prefs.getString('session')) {
    this.api.onSession = (s) => unawaited(s == null ? prefs.remove('session') : prefs.setString('session', s));
    settings
      ..read(_load('settings') ?? const {})
      ..apply();
  }

  final SharedPreferences prefs;
  final Api api;
  final Settings settings = Settings();

  Screen screen = Screen.home;
  Me? me;
  bool google = false;
  Game? st;
  Run? run;
  List<int> sel = [];

  /// Hand order chosen by the player, as card ids.
  List<int> order = [];
  String sort = 'rank';
  Playback? play;

  /// Wild or pocket item whose details are open.
  int? focus;
  List<Toast> toasts = [];
  Net net = Net.off;
  RoomView? room;
  ({String name, String desc})? intro;

  /// The shutter is down while one screen replaces another.
  bool shut = false;
  DateTime? deadline;
  bool waiting = false;
  final Map<int, String> emoteOf = {};
  bool showResult = false;
  Daily? daily;

  /// Goes up whenever cards should be dealt afresh.
  int table = 0;
  bool _disposed = false;

  void bump() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _retry?.cancel();
    _awake?.cancel();
    final ws = _ws;
    _ws = null;
    unawaited(ws?.sink.close());
    super.dispose();
  }

  Map<String, dynamic>? _load(String key) {
    try {
      final v = prefs.getString(key);
      return v == null ? null : jsonDecode(v) as Map<String, dynamic>;
    } catch (_) {
      return null;
    }
  }

  void _save(String key, Object? v) => unawaited(v == null ? prefs.remove(key) : prefs.setString(key, jsonEncode(v)));

  void toast(String text, [bool bad = false]) {
    final t = Toast(text, bad);
    toasts = [...toasts.where((x) => x.text != text).toList().reversed.take(1).toList().reversed, t];
    if (bad) {
      Audio.play('deny');
      Audio.buzz(1);
    }
    bump();
    Timer(const Duration(milliseconds: 3200), () {
      toasts = toasts.where((x) => x != t).toList();
      bump();
    });
  }

  void change(void Function(Settings s) f) {
    f(settings);
    settings.apply();
    _save('settings', settings.toJson());
    bump();
  }

  /// Called when the phone cannot keep up. One step at a time, and never against the player's own choice.
  void easeEffects() {
    if (!settings.auto || settings.effects == 'low') return;
    change((s) => s.effects = s.effects == 'high' ? 'medium' : 'low');
  }

  /// Name of the background palette that suits the moment.
  String get mood {
    final g = st;
    if (g == null || screen == Screen.home) return 'home';
    if (g.phase == 'won') return 'win';
    if (g.phase == 'over') return 'lose';
    if (const ['shop', 'pack', 'ready', 'cashout'].contains(g.phase)) return 'shop';
    return const ['calm', 'dusk', 'boss'][slotOf(g.round)];
  }

  /* ---------- solo runs ---------- */

  static final _rnd = math.Random.secure();
  static String _id(int bytes) => [for (var i = 0; i < bytes; i++) _rnd.nextInt(256).toRadixString(16).padLeft(2, '0')].join();

  ({Run run, Game st})? get savedRun {
    final j = _load('run');
    if (j == null) return null;
    try {
      final g = Game.fromJson(j['st'] as Map<String, dynamic>);
      return g.v == rulesVersion ? (run: Run.fromJson(j['run'] as Map<String, dynamic>), st: g) : null;
    } catch (_) {
      return null;
    }
  }

  void startRun(String deck, [Daily? day]) {
    final seed = day?.seed ?? _id(5);
    final d = day?.deck ?? deck;
    final r = Run(_id(12), seed, d, day?.date, []);
    final g = newGame(seed: seed, deck: d);
    _save('run', {'run': r.toJson(), 'st': g.toJson()});
    _enter(r, g);
  }

  void resumeRun() {
    if (savedRun case final s?) _enter(s.run, s.st);
  }

  VoidCallback? _swap;
  Timer? _shutter;

  /// Bring the shutter down, change the screen behind it, and lift it again.
  void _cover(VoidCallback change) {
    _shutter?.cancel();
    _swap?.call();
    _swap = null;
    if (!Look.motion) {
      change();
      return bump();
    }
    _swap = () {
      waiting = false;
      change();
    };
    waiting = true;
    shut = true;
    Audio.play('shutter');
    bump();
    _shutter = Timer(Duration(milliseconds: Beat.shutter.toInt() + 40), () {
      _swap?.call();
      _swap = null;
      bump();
      _shutter = Timer(const Duration(milliseconds: 80), () {
        shut = false;
        bump();
      });
    });
  }

  void _enter(Run r, Game g) => _cover(() {
        _resetTable();
        screen = Screen.solo;
        run = r;
        st = g;
        syncOrder();
      });

  void quitToMenu([bool abandon = false]) {
    if (abandon && run != null) _save('run', null);
    _resetTable();
    _cover(() {
      _resetTable();
      screen = Screen.home;
      st = null;
      run = null;
    });
  }

  void _resetTable() {
    _epoch++;
    _inbox.clear();
    Stage.clear();
    intro = null;
    sel = [];
    order = [];
    play = null;
    focus = null;
    waiting = false;
    showResult = false;
    _wake?.call();
    table++;
  }

  void _finishRun(Game g) {
    final r = run;
    if (r == null || r.sent || (g.phase != 'over' && g.phase != 'won')) return;
    if (g.phase == 'over') r.sent = true;
    final item = r.toJson()
      ..remove('sent')
      ..['v'] = g.v;
    final list = _outbox.where((x) => x['id'] != r.id).toList();
    _save('outbox', {'l': [...list.skip(math.max(0, list.length - 4)), item]});
    unawaited(flushOutbox());
  }

  List<Map<String, dynamic>> get _outbox => ((_load('outbox')?['l'] as List?) ?? const []).cast<Map<String, dynamic>>();
  bool _flushing = false;

  /// Send finished runs once there is an account to attach them to. Kept until the server answers.
  Future<void> flushOutbox() async {
    if (me == null || _flushing) return;
    _flushing = true;
    try {
      for (final r in _outbox) {
        String? refused;
        try {
          await api.call('/api/run', r);
        } on ApiError catch (e) {
          if (e.status == 0 || e.status == 200 || e.status >= 500 || e.status == 429 || e.status == 401) break;
          refused = e.message;
        }
        _save('outbox', {'l': _outbox.where((q) => q['id'] != r['id']).toList()});
        if (refused != null) {
          toast(refused, true);
        } else if (r['day'] != null) {
          toast('Your daily result is on the board');
          unawaited(loadDaily());
        }
      }
    } finally {
      _flushing = false;
    }
  }

  /* ---------- account ---------- */

  Future<void> loadMe() async {
    try {
      final r = await api.call('/api/me');
      me = r['me'] == null ? null : Me.fromJson(r['me'] as Map<String, dynamic>);
      // Older servers can only sign in a web page, so the button is hidden until the server knows the app.
      google = r['app'] == true;
      bump();
      unawaited(flushOutbox());
    } on ApiError catch (_) {/* offline: solo play still works */}
  }

  Future<void> loadDaily() async {
    try {
      daily = Daily.fromJson(await api.call('/api/daily'));
      bump();
    } on ApiError catch (e) {
      toast(e.message, true);
    }
  }

  /// Create a guest, or rename the player. Returns whether it worked.
  Future<bool> saveName(String name) async {
    try {
      final r = await api.call(me == null ? '/api/guest' : '/api/name', {'name': name});
      me = Me.fromJson(r['me'] as Map<String, dynamic>);
      bump();
      unawaited(flushOutbox());
      return true;
    } on ApiError catch (e) {
      if (e.status == 409 || e.status == 401) unawaited(loadMe());
      toast(e.message, true);
      return false;
    }
  }

  Future<bool> leaveAccount({required bool delete}) async {
    try {
      await api.call(delete ? '/api/delete-account' : '/api/logout', {});
      if (screen == Screen.online) goOffline();
      me = null;
      bump();
      return true;
    } on ApiError catch (e) {
      toast(e.message, true);
      return false;
    }
  }

  /// Start Google sign-in: the page to open in the browser.
  Uri beginSignIn() {
    final v = _id(32);
    // Kept on the phone, because Android may close the app while the browser is open.
    unawaited(prefs.setString('verifier', v));
    return api.signInUri(v);
  }

  /// The browser came back with wildstack://signin?code=...
  Future<bool> finishSignIn(Uri link) async {
    if (link.scheme != 'wildstack' || link.host != 'signin') return false;
    final v = prefs.getString('verifier');
    final code = link.queryParameters['code'];
    if (v == null) return false;
    await prefs.remove('verifier');
    if (code == null) {
      toast(link.queryParameters['error'] == 'cancelled' ? 'Sign-in cancelled' : 'Google sign-in did not work. Try again', true);
      return false;
    }
    try {
      final r = await api.call('/api/app-signin', {'code': code, 'verifier': v});
      me = Me.fromJson(r['me'] as Map<String, dynamic>);
      toast('Signed in as ${me!.name}');
      unawaited(flushOutbox());
      return true;
    } on ApiError catch (e) {
      toast(e.message, true);
      return false;
    }
  }

  /* ---------- table ---------- */

  void syncOrder() {
    final g = st;
    if (g == null) return;
    final keep = order.where(g.hand.contains).toList();
    order = [...keep, ...g.hand.where((id) => !keep.contains(id))];
    if (sort != 'manual') sortHand(sort);
    sel = sel.where(g.hand.contains).toList();
  }

  void sortHand(String by) {
    sort = by;
    final cards = {for (final c in st!.deck) c.id: c};
    order = [...order]..sort((x, y) {
        final a = cards[x]!, b = cards[y]!;
        final rank = b.r - a.r, suit = a.s - b.s;
        final d = by == 'rank' ? (rank != 0 ? rank : suit) : (suit != 0 ? suit : rank);
        return d != 0 ? d : x - y;
      });
  }

  void toggleCard(int id) {
    if (play != null || st == null || !st!.hand.contains(id)) return;
    if (sel.contains(id)) {
      sel = sel.where((x) => x != id).toList();
    } else if (sel.length >= maxPlay) {
      return toast('You can select up to 5 cards', true);
    } else {
      sel = [...sel, id];
    }
    Audio.play('select');
    Audio.buzz(0);
    bump();
  }

  /// Selected cards in the order they sit on screen, which is the order they score.
  List<int> get selected => order.where(sel.contains).toList();

  int _epoch = 0;
  final List<({Game st, List<Out> out})> _inbox = [];
  bool _running = false;

  void doAction(Act a) {
    final g = st;
    if (g == null || play != null || waiting) return;
    if (screen == Screen.online) {
      if (!send({'t': 'act', 'a': a.toJson()})) return toast('You are offline. Reconnecting', true);
      waiting = true;
      _actionSound(a);
      return bump();
    }
    final ({Game st, List<Out> out}) r;
    try {
      r = act(g, a);
    } on RuleError catch (e) {
      return toast(e.message, true);
    }
    if (run case final u?) {
      u.log.add(a);
      _save('run', r.st.phase == 'over' ? null : {'run': u.toJson(), 'st': r.st.toJson()});
    }
    _finishRun(r.st);
    _actionSound(a);
    _show(r.st, r.out);
  }

  void _show(Game g, List<Out> out) {
    _inbox.add((st: g, out: out));
    if (!_running) unawaited(_pump());
  }

  void _actionSound(Act a) {
    Audio.buzz(a.a == 'play' || a.a == 'buy' ? 1 : 0);
    switch (a.a) {
      case 'buy' || 'pick':
        Audio.play('buy');
      case 'sell' || 'collect' || 'skip':
        Audio.play('cash');
      case 'discard' || 'start':
        Audio.play('deal');
      case 'play':
        break;
      default:
        Audio.play('tick');
    }
  }

  Future<void> _pump() async {
    _running = true;
    final mine = _epoch;
    try {
      while (_inbox.isNotEmpty) {
        final (:st, :out) = _inbox.removeAt(0);
        for (final o in out) {
          switch (o) {
            case OutHand():
              await _playback(o, mine);
              if (_epoch != mine) return;
            case OutNote():
              toast(o.text);
            case OutLevel():
              toast('${handDefs[o.hand]!.name} is now level ${o.lv}');
              Audio.play('level');
          }
        }
        _arrive(st);
      }
    } finally {
      _running = false;
      if (_inbox.isNotEmpty) unawaited(_pump());
    }
  }

  /// Put a new state on the table, with the effects its change calls for.
  void _arrive(Game g) {
    final was = st;
    st = g;
    play = null;
    if (was?.phase != g.phase || was?.round != g.round) focus = null;
    syncOrder();
    Stage.heat(0);
    if (was != null) {
      if (was.money != g.money) Stage.money(g.money - was.money);
      if (was.phase != 'play' && g.phase == 'play' && isBossRound(g)) _announce(g.boss);
      if (was.phase != g.phase) {
        if (g.phase == 'won') Stage.win();
        if (g.phase == 'over') {
          Stage.lose();
          Audio.play('lose');
        }
        if (g.phase == 'cashout' || g.phase == 'won' || (g.mode != 'solo' && g.phase == 'shop' && was.phase == 'wait')) Audio.play('win');
      }
    }
    bump();
  }

  void _announce(String boss) {
    if (!Look.motion) return;
    final i = intro = (name: bosses[boss]!.name, desc: bosses[boss]!.desc);
    Audio.play('boss');
    Audio.buzz(3);
    Timer(const Duration(milliseconds: 380), Stage.boss);
    Timer(Duration(milliseconds: Beat.boss ~/ math.min(2, Look.speed)), () {
      if (identical(intro, i) || intro == i) {
        intro = null;
        bump();
      }
    });
  }

  bool _hurry = false;
  VoidCallback? _wake;

  /// Finish the current scoring animation quickly.
  void skipPlayback() {
    _hurry = true;
    _wake?.call();
  }

  Future<void> _wait(double ms) {
    if (_hurry || ms <= 0) return Future.value();
    final done = Completer<void>();
    final t = Timer(Duration(microseconds: (ms * 1000 / settings.speed).round()), () {
      if (!done.isCompleted) done.complete();
    });
    _wake = () {
      t.cancel();
      if (!done.isCompleted) done.complete();
    };
    return done.future;
  }

  Future<void> _playback(OutHand o, int mine) async {
    _hurry = false;
    final g = st!;
    final target = g.target > 0 ? g.target : targetFor(g.round, g.boss);
    double share(double n) => target > 0 ? n / target : 0;
    bool gone() => _epoch != mine || _disposed;
    final pb = play = Playback(o, share(o.total), g.score);
    sel = [];
    focus = null;
    Audio.play('deal');
    bump();
    await _wait(Beat.gather);
    if (gone()) return;
    pb.part = 'steps';
    if (!_hurry) {
      Audio.play('slam');
      Timer(const Duration(milliseconds: 110), () {
        if (!gone()) Stage.slam();
      });
    }
    bump();
    await _wait(o.blocked != null ? Beat.blocked : Beat.slam);
    var dt = Beat.step;
    var pitch = 0;
    for (final s in o.steps) {
      if (gone()) return;
      pb
        ..active = s
        ..chips = s.c
        ..mult = s.m;
      if (s.k == 'shatter') pb.shattered.add(s.id);
      if (!_hurry) {
        switch (s.k) {
          case 'chips' || 'mult' || 'times':
            Audio.play(s.k, pitch++);
          case 'cash' || 'shatter':
            Audio.play(s.k);
          default:
            Audio.play('tick');
        }
        if (s.k == 'times') Audio.buzz(1);
        Stage.step(s, share(s.c * s.m));
      }
      bump();
      await _wait(dt);
      dt = math.max(Beat.stepMin, dt * Beat.stepDecay);
    }
    if (gone()) return;
    pb.active = null;
    if (o.total > 0) {
      pb.part = 'clash';
      if (!_hurry) Stage.clash(pb.chips, pb.mult, Beat.clash / settings.speed);
      bump();
      await _wait(Beat.clash + Beat.freeze);
      if (gone()) return;
    }
    _hurry = false;
    pb
      ..part = 'total'
      ..total = o.total;
    bump();
    if (o.total > 0) {
      Audio.play('total');
      Audio.buzz(tierOf(pb.ratio) >= 2 ? 3 : 2);
      Stage.impact(pb.ratio);
    }
    await _wait(o.total > 0 ? Beat.total + tierOf(pb.ratio) * 90 : 380);
    if (gone()) return;
    if (o.total > 0 && !_hurry) {
      Stage.bank(o.total, Beat.bank / settings.speed, tierOf(pb.ratio));
      pb.part = 'fly';
      bump();
      await _wait(Beat.bank);
      if (gone()) return;
    }
    pb.part = 'bank';
    Stage.heat(0);
    bump();
    await _wait(o.total > 0 ? Beat.settle : 0);
  }

  /* ---------- online ---------- */

  WebSocketChannel? _ws;
  int _tries = 0;
  Timer? _retry;
  Timer? _awake;

  void goOnline() {
    _resetTable();
    screen = Screen.online;
    st = null;
    run = null;
    // A free host puts the server to sleep when no requests arrive, even with players waiting in a room.
    _awake ??= Timer.periodic(const Duration(minutes: 5), (_) {
      if (room != null) unawaited(api.ping());
    });
    bump();
    connect();
  }

  void goOffline() {
    _retry?.cancel();
    if (room != null) send({'t': 'leave'});
    final old = _ws;
    _ws = null;
    unawaited(old?.sink.close());
    net = Net.off;
    room = null;
    deadline = null;
    quitToMenu();
  }

  bool send(Map<String, dynamic> m) {
    if (net != Net.on || _ws == null) return false;
    _ws!.sink.add(jsonEncode(m));
    return true;
  }

  void connect() {
    _retry?.cancel();
    final old = _ws;
    _ws = null;
    unawaited(old?.sink.close());
    net = net == Net.lost ? Net.lost : Net.connecting;
    bump();
    final WebSocketChannel ws;
    try {
      ws = api.socket();
    } catch (_) {
      return _dropped(null);
    }
    _ws = ws;
    ws.stream.listen((data) {
      if (!identical(_ws, ws)) return;
      if (net != Net.on) _opened();
      _receive(jsonDecode(data as String) as Map<String, dynamic>);
    }, onError: (_) {}, onDone: () {
      if (identical(_ws, ws)) _dropped(ws.closeCode);
    });
    ws.ready.then((_) {
      if (identical(_ws, ws) && net != Net.on) _opened();
    }, onError: (_) {
      if (identical(_ws, ws)) _dropped(null);
    });
  }

  void _opened() {
    _tries = 0;
    waiting = false;
    net = Net.on;
    bump();
  }

  void _dropped(int? code) {
    _ws = null;
    waiting = false;
    if (code == 4000) {
      net = Net.replaced;
      return bump();
    }
    if (screen != Screen.online) return;
    net = Net.lost;
    bump();
    _retry = Timer(Duration(milliseconds: math.min(8000, 500 << math.min(_tries++, 5)) + _rnd.nextInt(300)), connect);
  }

  /// Back from the background: do not wait for the next try.
  void resumed() {
    if (screen == Screen.online && net == Net.lost) {
      _tries = 0;
      connect();
    }
    if (me == null || !google) unawaited(loadMe());
  }

  void _receive(Map<String, dynamic> m) {
    switch (m['t']) {
      case 'hello':
        if (m['inRoom'] == true) return;
        if (room != null) {
          toast('That game is no longer running', true);
          _resetTable();
          st = null;
        }
        room = null;
        bump();
      case 'room':
        final was = room;
        final now = m['room'] == null ? null : RoomView.fromJson(m['room'] as Map<String, dynamic>);
        room = now;
        deadline = now?.left == null ? null : DateTime.now().add(Duration(milliseconds: now!.left!));
        if (now == null || now.phase == 'lobby') {
          if (st != null) {
            _resetTable();
            st = null;
          }
          if (now != null && was != null && now.players.length > was.players.length) Audio.play('join');
        }
        if (now?.last != null && was != null && now!.last!.round != was.last?.round) showResult = true;
        if (now?.phase == 'play' && was?.phase != 'play') showResult = false;
        bump();
      case 'game':
        if (m['mine'] == true) waiting = false;
        _show(Game.fromJson(m['st'] as Map<String, dynamic>), [for (final o in m['out'] as List) Out.fromJson(o as Map<String, dynamic>)]);
      case 'error':
        waiting = false;
        toast('${m['text']}', true);
      case 'emote':
        final pid = m['pid'] as int;
        final text = emotes[(m['e'] as int).clamp(0, emotes.length - 1)];
        emoteOf[pid] = text;
        Audio.play('tick');
        bump();
        Timer(const Duration(seconds: 3), () {
          if (emoteOf[pid] == text) {
            emoteOf.remove(pid);
            bump();
          }
        });
    }
  }
}
