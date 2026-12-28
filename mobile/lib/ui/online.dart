import 'dart:async';

import 'package:material_ui/material_ui.dart' hide Ink;
import 'package:flutter/services.dart';
import 'package:share_plus/share_plus.dart';

import '../app.dart';
import '../format.dart';
import '../online/models.dart';
import '../rules/content.g.dart';
import '../store.dart';
import '../theme.dart';
import 'kit.dart';
import 'table.dart';

const _modes = {
  'versus': (name: 'Versus', desc: 'Same cards, same shops. The lowest score each round loses a life, or the lowest two with 5 or more players. Last one standing wins.'),
  'coop': (name: 'Co-op', desc: 'Add your scores together to beat a shared target. The team has 2 lives and 12 rounds to survive.'),
};

/// Time left in the current phase, counted down by itself.
class PhaseClock extends StatefulWidget {
  const PhaseClock({super.key, this.before = '', required this.style});
  final String before;
  final TextStyle style;
  @override
  State<PhaseClock> createState() => _PhaseClockState();
}

class _PhaseClockState extends State<PhaseClock> {
  late final Timer _t = Timer.periodic(const Duration(milliseconds: 250), (_) => setState(() {}));
  @override
  void initState() {
    super.initState();
    _t.isActive;
  }

  @override
  void dispose() {
    _t.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final end = store.deadline;
    if (end == null) return const SizedBox.shrink();
    final ms = end.difference(DateTime.now()).inMilliseconds;
    return Text('${widget.before}${clock(ms)}', style: widget.style.copyWith(color: ms < 15000 ? Ink.red : null));
  }
}

class Lives extends StatelessWidget {
  const Lives(this.n, this.of, {super.key, this.size = 11});
  final int n;
  final int of;
  final double size;
  @override
  Widget build(BuildContext context) => Semantics(
        label: '$n of $of lives',
        child: Row(mainAxisSize: MainAxisSize.min, children: [for (var i = 0; i < of; i++) Padding(padding: const EdgeInsets.only(right: 1.5), child: SuitMark(1, size: size, color: i < n ? Ink.red : const Color(0xff3a4256)))]),
      );
}

String _status(RoomView r, RoomPlayer p) => !p.alive
    ? 'Out, place ${p.place}'
    : !p.online
        ? 'Reconnecting'
        : r.phase == 'shop'
            ? (p.done ? 'Ready' : 'Shopping')
            : p.done
                ? 'Done'
                : '${p.hands} hand${p.hands == 1 ? '' : 's'} left';

List<RoomPlayer> _ranked(RoomView r) => [...r.players]..sort((a, b) {
    if (a.alive != b.alive) return a.alive ? -1 : 1;
    return a.alive ? b.score.compareTo(a.score) : (a.place ?? 9) - (b.place ?? 9);
  });

/// Narrow strip above the table: time left and everyone's score. Tap it for details.
class Standings extends StatelessWidget {
  const Standings({super.key, required this.room});
  final RoomView room;
  @override
  Widget build(BuildContext context) => Press(
        label: 'Players and scores',
        onTap: () => openWindow(const StandingsWindow()),
        child: Container(
          height: 50,
          decoration: panelBox(radius: 13),
          padding: const EdgeInsets.symmetric(horizontal: 8),
          child: Row(children: [
            if (store.deadline != null && room.phase != 'over')
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: SizedBox(width: 48, child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [Text(room.phase == 'shop' ? 'Shop' : 'Round', style: ink(12, color: Ink.dim)), PhaseClock(style: ink(18, w: FontWeight.w700))])),
              ),
            Expanded(
              child: ListView(scrollDirection: Axis.horizontal, children: [
                for (final p in _ranked(room))
                  Opacity(
                    opacity: p.alive ? 1 : 0.45,
                    child: Container(
                      margin: const EdgeInsets.symmetric(vertical: 4, horizontal: 2),
                      padding: const EdgeInsets.symmetric(horizontal: 6),
                      decoration: BoxDecoration(color: p.you ? const Color(0x33ffb43a) : null, borderRadius: BorderRadius.circular(9)),
                      child: Row(children: [
                        Avatar(p.name, p.avatar, size: 26),
                        const SizedBox(width: 6),
                        Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(store.emoteOf[p.pid] ?? fmt(p.score), style: ink(16, w: FontWeight.w700, color: store.emoteOf.containsKey(p.pid) ? Ink.amber : Ink.text, height: 1)),
                          const SizedBox(height: 2),
                          if (room.mode == 'versus') Lives(p.lives, room.lives, size: 9) else Text(p.you ? 'You' : p.name, style: ink(12, color: Ink.dim, height: 1)),
                        ]),
                      ]),
                    ),
                  ),
              ]),
            ),
            if (room.team != null) Padding(padding: const EdgeInsets.only(left: 6), child: Lives(room.team!.lives, 2, size: 14)),
            const Icon(Icons.expand_more_rounded, color: Ink.dim),
          ]),
        ),
      );
}

class _Emotes extends StatelessWidget {
  const _Emotes({this.close = false});
  final bool close;
  @override
  Widget build(BuildContext context) => Wrap(spacing: 7, runSpacing: 5, alignment: WrapAlignment.center, children: [
        for (final (i, e) in emotes.indexed)
          Btn(e, () {
            store.send({'t': 'emote', 'e': i});
            if (close) Navigator.of(context).maybePop();
          }, tone: Tone.quiet, label: 'Say: $e'),
      ]);
}

class StandingsWindow extends StatelessWidget {
  const StandingsWindow({super.key});
  @override
  Widget build(BuildContext context) => Win(
        title: 'Players',
        suit: 3,
        body: (context) {
          final r = store.room;
          if (r == null) return [const Say('This match has ended.')];
          return [
            if (r.phase != 'over') PhaseClock(before: r.phase == 'shop' ? 'Shop closes in ' : 'Round ends in ', style: ink(19, w: FontWeight.w700)),
            if (r.team != null) Row(children: [const Say('Team lives  '), Lives(r.team!.lives, 2, size: 18)]),
            for (final p in _ranked(r))
              Opacity(
                opacity: p.alive ? 1 : 0.5,
                child: _Seat(
                  p,
                  _status(r, p),
                  Column(crossAxisAlignment: CrossAxisAlignment.end, children: [Text(fmt(p.score), style: ink(20, w: FontWeight.w700)), if (r.mode == 'versus') Lives(p.lives, r.lives, size: 13)]),
                ),
              ),
            Text('Say something', style: ink(16, color: Ink.dim)),
            const _Emotes(close: true),
          ];
        },
      );
}

class _Seat extends StatelessWidget {
  const _Seat(this.p, this.note, this.end);
  final RoomPlayer p;
  final String note;
  final Widget? end;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
        decoration: BoxDecoration(color: p.you ? const Color(0x2affb43a) : const Color(0x880a0d15), borderRadius: BorderRadius.circular(12), border: Border.all(color: p.you ? const Color(0x88ffb43a) : Ink.line)),
        child: Row(children: [
          Avatar(p.name, p.avatar, size: 38),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(p.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: ink(19, w: FontWeight.w700)),
              Text(store.emoteOf[p.pid] ?? note, style: ink(15, color: store.emoteOf.containsKey(p.pid) ? Ink.amber : Ink.dim)),
            ]),
          ),
          ?end,
        ]),
      );
}

/// The screen before a match: choose a mode, or wait in a room.
class OnlineHome extends StoreView {
  OnlineHome({super.key});
  @override
  Widget build(BuildContext context) => MediaQuery(
        data: MediaQuery.of(context).copyWith(textScaler: scaleOf(context)),
        child: Padding(
          padding: MediaQuery.viewInsetsOf(context),
          child: SafeArea(
            minimum: const EdgeInsets.all(12),
            child: Center(
              child: SingleChildScrollView(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 480),
                  child: Panel(
                    pad: const EdgeInsets.all(16),
                    rim: Ink.suitsLit[store.room == null ? 1 : 0].withValues(alpha: 0.6),
                    child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: store.room == null ? [_Entry()] : [_Lobby(store.room!)]),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
}

class _Entry extends StatefulWidget {
  @override
  State<_Entry> createState() => _EntryState();
}

class _EntryState extends State<_Entry> {
  String _mode = 'versus';
  final TextEditingController _code = TextEditingController();
  @override
  void dispose() {
    _code.dispose();
    super.dispose();
  }

  void _join() {
    FocusScope.of(context).unfocus();
    store.send({'t': 'join', 'code': _code.text.trim().toUpperCase()});
  }

  @override
  Widget build(BuildContext context) {
    final on = store.net == Net.on;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        const SuitMark(1, size: 24),
        const SizedBox(width: 10),
        Expanded(child: Text('Play online', textScaler: scaleOf(context, 1.15), style: show(28, color: Ink.cream))),
        Btn('Back', store.goOffline, tone: Tone.quiet),
      ]),
      const SizedBox(height: 12),
      for (final m in _modes.entries)
        Padding(
          padding: const EdgeInsets.only(bottom: 9),
          child: Press(
            label: '${m.value.name}. ${m.value.desc}',
            selected: _mode == m.key,
            onTap: () => setState(() => _mode = m.key),
            child: AnimatedContainer(
              duration: const Duration(milliseconds: 180),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: _mode == m.key ? const Color(0x33ffb43a) : const Color(0x880a0d15), borderRadius: BorderRadius.circular(13), border: Border.all(color: _mode == m.key ? Ink.amber : Ink.line, width: 1.6)),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(m.value.name, style: show(22, color: Ink.cream)), Say(m.value.desc, size: 16)]),
            ),
          ),
        ),
      Btn('Find players', on ? () => store.send({'t': 'quick', 'mode': _mode}) : null, tone: Tone.go, big: true),
      const SizedBox(height: 8),
      Btn('Create private room', on ? () => store.send({'t': 'create', 'mode': _mode}) : null, big: true),
      const SizedBox(height: 14),
      Text('Have a room code?', style: ink(17, color: Ink.dim)),
      const SizedBox(height: 5),
      Row(children: [
        Expanded(
          child: Field(
            controller: _code,
            hint: 'ABCDE',
            max: 5,
            caps: true,
            label: 'Room code',
            changed: () => setState(() {}),
            done: _join,
          ),
        ),
        const SizedBox(width: 8),
        SizedBox(width: 88, child: Btn('Join', on && _code.text.trim().length == 5 ? _join : null, big: true)),
      ]),
    ]);
  }
}

/// Text box in the game's style.
class Field extends StatelessWidget {
  const Field({super.key, required this.controller, required this.hint, required this.max, required this.label, this.caps = false, this.changed, this.done});
  final TextEditingController controller;
  final String hint;
  final String label;
  final int max;
  final bool caps;
  final VoidCallback? changed;
  final VoidCallback? done;
  @override
  Widget build(BuildContext context) => Material(
        type: MaterialType.transparency,
        child: Semantics(
          label: label,
          child: TextField(
            controller: controller,
            autocorrect: false,
            enableSuggestions: false,
            textCapitalization: caps ? TextCapitalization.characters : TextCapitalization.words,
            inputFormatters: [
              LengthLimitingTextInputFormatter(max),
              if (caps) TextInputFormatter.withFunction((_, v) => v.copyWith(text: v.text.toUpperCase())),
            ],
            style: ink(caps ? 24 : 20, w: FontWeight.w700, spacing: caps ? 5 : 0),
            cursorColor: Ink.amber,
            onChanged: (_) => changed?.call(),
            onSubmitted: (_) => done?.call(),
            decoration: InputDecoration(
              hintText: hint,
              hintStyle: ink(caps ? 24 : 20, color: const Color(0xff566079), spacing: caps ? 5 : 0),
              filled: true,
              fillColor: Ink.well,
              contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
              enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Ink.line, width: 1.5)),
              focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: const BorderSide(color: Ink.amber, width: 2)),
            ),
          ),
        ),
      );
}

class _Lobby extends StatelessWidget {
  const _Lobby(this.r);
  final RoomView r;

  void _setup({String? mode, String? deck, int? lives}) => store.send({'t': 'setup', 'mode': mode ?? r.mode, 'deck': deck ?? r.deck, 'lives': lives ?? r.lives});

  Future<void> _share(BuildContext context) async {
    final link = '${store.api.base.origin}/?room=${r.code}';
    final box = context.findRenderObject() as RenderBox?;
    try {
      await SharePlus.instance.share(ShareParams(text: 'Play Wildstack with me. Room code ${r.code}\n$link', sharePositionOrigin: box == null ? null : box.localToGlobal(Offset.zero) & box.size));
    } catch (_) {
      await Clipboard.setData(ClipboardData(text: link));
      store.toast('Invite link copied');
    }
  }

  @override
  Widget build(BuildContext context) {
    final me = r.me;
    final host = (me?.host ?? false) && !r.open;
    final m = _modes[r.mode]!;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        const SuitMark(0, size: 24),
        const SizedBox(width: 10),
        Expanded(child: Text(r.open ? 'Finding players' : 'Private room', textScaler: scaleOf(context, 1.15), style: show(26, color: Ink.cream))),
        Btn('Leave', () => store.send({'t': 'leave'}), tone: Tone.quiet, label: 'Leave room'),
      ]),
      const SizedBox(height: 12),
      Semantics(
        label: 'Room code ${r.code.split('').join(' ')}',
        excludeSemantics: true,
        child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          for (final (i, c) in r.code.split('').indexed)
            Dealt(
              i: i,
              child: Container(
                width: 46,
                height: 62,
                margin: const EdgeInsets.symmetric(horizontal: 3),
                alignment: Alignment.center,
                decoration: BoxDecoration(color: const Color(0xfffbf4e6), borderRadius: BorderRadius.circular(8), boxShadow: const [BoxShadow(color: Color(0x88000000), offset: Offset(0, 3))]),
                child: Text(c, textScaler: TextScaler.noScaling, style: show(32, color: Ink.suits[i % 4])),
              ),
            ),
        ]),
      ),
      const SizedBox(height: 10),
      Builder(builder: (context) => Btn('Invite friends', () => unawaited(_share(context)), icon: Icons.share_rounded)),
      const SizedBox(height: 10),
      Say('${m.name}. ${m.desc}', size: 16, color: Ink.dim),
      if (!r.open) ...[
        const SizedBox(height: 10),
        Text(host ? 'Settings' : 'Settings, chosen by the host', style: ink(16, color: Ink.dim)),
        const SizedBox(height: 5),
        IgnorePointer(
          ignoring: !host,
          child: Opacity(
            opacity: host ? 1 : 0.6,
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Seg<String>(label: 'Mode', value: r.mode, of: [for (final e in _modes.entries) (e.key, e.value.name)], pick: (v) => _setup(mode: v)),
              if (r.mode == 'versus') ...[const SizedBox(height: 7), Seg<int>(label: 'Lives', value: r.lives, of: [for (var i = 1; i <= 5; i++) (i, i == 1 ? '1 life' : '$i')], pick: (v) => _setup(lives: v))],
              const SizedBox(height: 7),
              Row(children: [
                Expanded(child: Text(decks[r.deck]!.name, style: ink(18, w: FontWeight.w700))),
                for (final d in decks.keys)
                  Press(
                    label: 'Deck: ${decks[d]!.name}',
                    selected: d == r.deck,
                    onTap: () => _setup(deck: d),
                    child: Container(
                      margin: const EdgeInsets.only(left: 5),
                      padding: const EdgeInsets.all(3),
                      decoration: BoxDecoration(borderRadius: BorderRadius.circular(7), border: Border.all(color: d == r.deck ? Ink.amber : const Color(0x00000000), width: 2)),
                      child: BackView(d, width: 34),
                    ),
                  ),
              ]),
            ]),
          ),
        ),
      ],
      const SizedBox(height: 12),
      for (final p in r.players) Padding(padding: const EdgeInsets.only(bottom: 6), child: _Seat(p, !p.online ? 'Reconnecting' : p.host && !r.open ? 'Host' : p.ready ? 'Ready' : 'Waiting', p.ready ? const Icon(Icons.check_circle_rounded, color: Ink.mint) : null)),
      if (r.players.length < 2) const Padding(padding: EdgeInsets.symmetric(vertical: 8), child: Say('Waiting for another player', color: Ink.dim, align: TextAlign.center)),
      const SizedBox(height: 6),
      if (r.open) Center(child: PhaseClock(before: 'Starts in ', style: ink(18, w: FontWeight.w700))),
      if (host)
        Btn('Start game', r.players.where((p) => p.online).length < 2 ? null : () => store.send({'t': 'start'}), tone: Tone.go, big: true)
      else
        Btn(me?.ready ?? false ? 'Ready. Tap to undo' : 'Ready', () => store.send({'t': 'ready', 'on': !(me?.ready ?? false)}), tone: me?.ready ?? false ? Tone.cash : Tone.go, big: true),
      const SizedBox(height: 10),
      const _Emotes(),
    ]);
  }
}

/// Result of a round or of the whole match, over the table.
class ResultOverlay extends StoreView {
  ResultOverlay({super.key});
  @override
  Widget build(BuildContext context) {
    final r = store.room;
    if (r == null || store.play != null || store.screen != Screen.online) return const SizedBox.shrink();
    if (r.phase == 'over') return _match(r);
    if (store.showResult && r.last != null && r.phase != 'lobby') return _round(r, r.last!);
    return const SizedBox.shrink();
  }

  Widget _veil(List<Widget> children) => Container(
        color: const Color(0xb005070d),
        alignment: Alignment.center,
        padding: const EdgeInsets.all(18),
        child: SafeArea(
          child: SingleChildScrollView(
            child: Dealt(
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 440),
                child: Panel(pad: const EdgeInsets.all(18), rim: Ink.amber.withValues(alpha: 0.6), tint: Ink.amber, child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: children)),
              ),
            ),
          ),
        ),
      );

  Widget _round(RoomView r, RoundResult last) {
    String name(int pid) {
      for (final p in r.players) {
        if (p.pid == pid) return p.you ? 'You' : p.name;
      }
      return 'Left';
    }

    final team = last.team;
    return _veil([
      Text(team != null ? (team.passed ? 'Target beaten' : 'The team loses a life') : 'Round ${last.round} result', textAlign: TextAlign.center, style: show(29, color: Ink.cream)),
      if (team != null) Say('${fmt(team.score)} of ${fmt(team.target)}', align: TextAlign.center),
      const SizedBox(height: 8),
      for (final x in last.rows) Line('${name(x.pid)}${x.out ? ' (out)' : x.lost ? ' (lost a life)' : ''}', fmt(x.score), color: x.lost ? Ink.red : Ink.text),
      const SizedBox(height: 12),
      Btn('Continue', () {
        store
          ..showResult = false
          ..bump();
      }, tone: Tone.go, big: true),
    ]);
  }

  Widget _match(RoomView r) {
    final me = r.me;
    final won = r.mode == 'coop' ? r.teamWon ?? false : me?.place == 1;
    final rows = [...r.players]..sort((a, b) => (a.place ?? 9) != (b.place ?? 9) ? (a.place ?? 9) - (b.place ?? 9) : b.score.compareTo(a.score));
    return _veil([
      Text(r.mode == 'coop' ? (won ? 'Your team made it' : 'Your team fell in round ${r.round}') : won ? 'You win the match' : 'You finished in place ${me?.place ?? '?'}', textAlign: TextAlign.center, style: show(30, color: won ? Ink.amber : Ink.cream)),
      const SizedBox(height: 8),
      for (final p in rows) Line('${r.mode == 'versus' ? '${p.place}. ' : ''}${p.you ? 'You' : p.name}', fmt(p.score)),
      const SizedBox(height: 12),
      Acts([Btn('Play again', () => store.send({'t': 'rematch'}), tone: Tone.go, big: true), Btn('Leave', store.goOffline, tone: Tone.quiet, big: true)]),
    ]);
  }
}

class NetBanner extends StoreView {
  NetBanner({super.key});
  @override
  Widget build(BuildContext context) {
    if (store.screen != Screen.online || store.net == Net.on || store.net == Net.off) return const SizedBox.shrink();
    return Align(
      alignment: Alignment.bottomCenter,
      child: SafeArea(
        minimum: const EdgeInsets.all(12),
        child: Semantics(
          liveRegion: true,
          child: Panel(
            rim: Ink.amber,
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              Say(switch (store.net) { Net.replaced => 'This game is open somewhere else.', Net.connecting => 'Connecting. A sleeping server can take a minute', _ => 'Connection lost. Reconnecting' }, align: TextAlign.center),
              const SizedBox(height: 8),
              Row(mainAxisSize: MainAxisSize.min, children: [
                if (store.net == Net.replaced) ...[Btn('Play here', store.connect, tone: Tone.go), const SizedBox(width: 8)],
                Btn('Menu', store.goOffline, tone: Tone.quiet),
              ]),
            ]),
          ),
        ),
      ),
    );
  }
}
