import 'dart:async';
import 'dart:math' as math;

import 'package:material_ui/material_ui.dart' hide Ink;

import '../app.dart';
import '../art/paths.g.dart';
import '../audio.dart';
import '../format.dart';
import '../fx/fx.dart';
import '../fx/stage.dart';
import '../online/models.dart';
import '../rules/content.g.dart';
import '../rules/engine.dart';
import '../rules/hands.dart';
import '../rules/wilds.dart';
import '../store.dart';
import '../theme.dart';
import 'card_field.dart';
import 'kit.dart';
import 'online.dart';
import 'windows.dart';

const _gap = SizedBox(height: 8);

/// The game itself, for solo runs and online matches.
class TableScreen extends StatelessWidget {
  const TableScreen({super.key, required this.st});
  final Game st;

  @override
  Widget build(BuildContext context) {
    final online = st.mode != 'solo';
    final me = store.room?.me;
    final out = online && me != null && !me.alive;
    final pb = store.play;
    final withHand = pb != null || !out && (st.phase == 'play' || st.phase == 'wait' || (st.phase == 'pack' && st.hand.isNotEmpty));
    final inRound = st.phase == 'play' || st.phase == 'wait' || pb != null;
    return MediaQuery(
      data: MediaQuery.of(context).copyWith(textScaler: scaleOf(context, 1.2)),
      child: SafeArea(
        minimum: const EdgeInsets.fromLTRB(10, 6, 10, 10),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 560),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              _Top(st: st),
              if (online && store.room != null) ...[const SizedBox(height: 6), Standings(room: store.room!)],
              if (inRound) ...[const SizedBox(height: 6), _Score(st: st)],
              _gap,
              _Shelf(st: st),
              Expanded(child: _Felt(st: st, withHand: withHand, out: out, me: me)),
              if (st.phase == 'play' || (st.phase == 'pack') || pb != null) _Controls(st: st),
              if (st.phase == 'shop' && !out) _ShopBar(st: st),
            ]),
          ),
        ),
      ),
    );
  }
}

class _Top extends StatelessWidget {
  const _Top({required this.st});
  final Game st;
  @override
  Widget build(BuildContext context) {
    final slot = slotOf(st.round);
    final boss = slot == 2 ? bosses[st.boss] : null;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Row(children: [
        Press(
          label: 'Menu',
          onTap: () => openWindow(const PauseWindow()),
          child: Container(width: 48, height: 48, decoration: panelBox(radius: 13), child: const Icon(Icons.menu_rounded, color: Ink.text, size: 26)),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text('District ${districtOf(st.round)}, table ${slot + 1} of 3', maxLines: 1, overflow: TextOverflow.ellipsis, style: ink(14, color: Ink.dim)),
            FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(boss?.name ?? tables[slot].name, style: show(23, color: boss != null ? Ink.red : Ink.cream))),
          ]),
        ),
        const SizedBox(width: 8),
        Punch(
          'cash',
          child: Semantics(
            label: 'Money',
            child: Container(
              constraints: const BoxConstraints(minWidth: 68, maxWidth: 120, minHeight: 44),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              decoration: panelBox(rim: Ink.mint.withValues(alpha: 0.55), radius: 13, tint: Ink.mint),
              child: Center(widthFactor: 1, heightFactor: 1, child: Count(st.money.toDouble(), money, style: show(23, color: Ink.mint))),
            ),
          ),
        ),
      ]),
      if (boss != null)
        Padding(
          padding: const EdgeInsets.only(top: 5),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
            decoration: BoxDecoration(color: const Color(0xcc2a0d10), borderRadius: BorderRadius.circular(9), border: Border.all(color: Ink.red.withValues(alpha: 0.5))),
            child: Rich(boss.desc, size: 15, align: TextAlign.center),
          ),
        ),
    ]);
  }
}

class _Score extends StatelessWidget {
  const _Score({required this.st});
  final Game st;
  @override
  Widget build(BuildContext context) {
    final pb = store.play;
    final picks = store.selected;
    final team = store.room?.team;
    final res = pb == null && st.phase == 'play' && picks.isNotEmpty ? evaluate([for (final id in picks) cardOf(st, id)], rulesOf(st)) : null;
    final base = res == null ? null : handBase(st, res.type);
    final hand = pb?.out.hand ?? res?.type;
    final chips = pb?.chips ?? base?.chips.toDouble() ?? 0;
    final mult = pb?.mult ?? base?.mult.toDouble() ?? 0;
    final score = pb?.part == 'bank' ? pb!.base + (pb.total ?? 0) : st.score;
    final goal = st.mode == 'solo' ? st.target : (team?.target ?? 0);
    final have = team == null ? score : math.max(team.score, score);
    final spent = pb != null && const ['clash', 'total', 'fly', 'bank'].contains(pb.part);
    final blocked = pb?.out.blocked;
    Widget box(String name, double v, String Function(num) f, Color color) => Expanded(
          child: Punch(
            name,
            child: AnimatedOpacity(
              duration: const Duration(milliseconds: 120),
              opacity: spent ? 0.35 : 1,
              child: AnimatedBuilder(
                animation: Fx.i,
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  SizedBox(height: 32, child: Center(child: Count(v, f, ms: 140, style: show(27, color: const Color(0xff10131c))))),
                  Text(name == 'chips' ? 'Chips' : 'Mult', textScaler: TextScaler.noScaling, style: ink(12, w: FontWeight.w700, color: const Color(0xaa10131c), height: 1)),
                ]),
                builder: (_, child) {
                  final heat = Fx.i.heat;
                  return Container(
                    padding: const EdgeInsets.fromLTRB(5, 2, 5, 5),
                    decoration: BoxDecoration(
                      color: color,
                      borderRadius: BorderRadius.circular(11),
                      boxShadow: heat < 0.02 ? null : [BoxShadow(color: Color.lerp(color, const Color(0xffff6a1f), 0.5)!.withValues(alpha: 0.75 * heat), blurRadius: 10 + 16 * heat, spreadRadius: 3 * heat)],
                    ),
                    child: child,
                  );
                },
              ),
            ),
          ),
        );
    return Panel(
      pad: const EdgeInsets.fromLTRB(12, 8, 10, 9),
      child: Row(children: [
        Expanded(
          flex: 5,
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(team != null ? 'Your score' : 'Score', style: ink(14, color: Ink.dim)),
            Punch('score', child: Align(alignment: Alignment.centerLeft, child: Count(score, fmt, ms: 420, style: show(29, color: Ink.cream)))),
            if (st.mode != 'versus') ...[
              const SizedBox(height: 4),
              Semantics(
                label: 'Progress to target',
                value: '${(math.min(1, goal > 0 ? have / goal : 0) * 100).round()}%',
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(5),
                  child: Container(
                    height: 9,
                    color: Ink.well,
                    alignment: Alignment.centerLeft,
                    child: AnimatedFractionallySizedBox(
                      duration: Duration(milliseconds: Look.motion ? 420 : 0),
                      curve: Curves.easeOutCubic,
                      widthFactor: goal > 0 ? (have / goal).clamp(0.0, 1.0) : 0,
                      child: Container(decoration: BoxDecoration(borderRadius: BorderRadius.circular(5), gradient: LinearGradient(colors: have >= goal && goal > 0 ? const [Color(0xff2fbf78), Ink.mint] : const [Color(0xffff7a2f), Ink.amber]))),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 3),
              FittedBox(fit: BoxFit.scaleDown, child: Text('${team != null ? 'Team target' : 'Target'} ${fmt(goal)}', style: ink(15, w: FontWeight.w700, color: Ink.amber))),
            ],
          ]),
        ),
        const SizedBox(width: 10),
        Expanded(
          flex: 6,
          child: Column(children: [
            SizedBox(
              height: 27,
              child: FittedBox(
                fit: BoxFit.scaleDown,
                child: blocked != null
                    ? Text(blocked, style: ink(18, w: FontWeight.w700, color: Ink.red))
                    : hand != null
                        ? Text.rich(TextSpan(children: [TextSpan(text: handDefs[hand]!.name), TextSpan(text: '  level ${pb?.out.lv ?? base!.lv}', style: ink(14, color: Ink.dim))]), style: ink(20, w: FontWeight.w700))
                        : Text(st.phase == 'play' ? 'Select up to 5 cards' : '', style: ink(16, color: Ink.dim)),
              ),
            ),
            const SizedBox(height: 3),
            Row(children: [
              box('chips', chips.toDouble(), fmt, Ink.chips),
              Padding(padding: const EdgeInsets.symmetric(horizontal: 5), child: Text('×', style: ink(22, w: FontWeight.w700, color: Ink.dim))),
              box('mult', mult.toDouble(), fmtMult, Ink.mult),
            ]),
          ]),
        ),
      ]),
    );
  }
}

/// Your wilds and pockets. Tap one to read it, move it, use it or sell it.
class _Shelf extends StatelessWidget {
  const _Shelf({required this.st});
  final Game st;
  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, box) {
        final wilds = math.max(wildSlots(st), st.wilds.length), pockets = math.max(pocketSlots(st), st.pocket.length);
        final n = wilds + pockets;
        final w = math.min(66.0, (box.maxWidth - 14 - (n - 1) * 5) / n);
        Widget empty() => Container(width: w, height: w * 4 / 3, decoration: BoxDecoration(color: const Color(0x660a0d15), borderRadius: BorderRadius.circular(w * 0.125), border: Border.all(color: Ink.line.withValues(alpha: 0.8), width: 1.2)));
        final active = store.play?.active;
        Widget owned(int id, Widget tile, String label, {bool off = false}) {
          final hit = active != null && active.t == 'wild' && active.id == id;
          return Press(
            key: ValueKey(id),
            label: label,
            onTap: () => openWindow(OwnedWindow(id: id)),
            child: Punch(
              'own$id',
              child: DecoratedBox(
                position: DecorationPosition.foreground,
                decoration: BoxDecoration(borderRadius: BorderRadius.circular(w * 0.125), border: hit ? Border.all(color: Ink.cream, width: 2.5) : null, color: off ? const Color(0xb00b0d14) : null),
                child: Stack(alignment: Alignment.center, children: [tile, if (off) Icon(Icons.power_settings_new_rounded, color: Ink.red, size: w * 0.5)]),
              ),
            ),
          );
        }

        Widget row(List<Widget> tiles) => Row(mainAxisSize: MainAxisSize.min, children: [for (var i = 0; i < tiles.length; i++) ...[if (i > 0) const SizedBox(width: 5), tiles[i]]]);
        return Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          Semantics(
            container: true,
            label: 'Wilds ${st.wilds.length} of ${wildSlots(st)}',
            explicitChildNodes: true,
            child: row([
              for (final x in st.wilds)
                owned(x.id, TileView(wildArt[x.k]!, wildDef(x.k).rar, width: w, edition: x.ed, seed: x.id), 'Wild: ${wildDef(x.k).name}${isOff(st, x.id) ? ', switched off' : ''}', off: isOff(st, x.id)),
              for (var i = st.wilds.length; i < wilds; i++) empty(),
            ]),
          ),
          const SizedBox(width: 14),
          Semantics(
            container: true,
            label: 'Pockets ${st.pocket.length} of ${pocketSlots(st)}',
            explicitChildNodes: true,
            child: row([
              for (final p in st.pocket) owned(p.id, TileView(p.kind == 'charm' ? charmArt[p.k]! : signalArt, p.kind, width: w), p.kind == 'charm' ? 'Charm: ${charms[p.k]!.name}' : 'Signal: ${handDefs[p.k]!.name}'),
              for (var i = st.pocket.length; i < pockets; i++) empty(),
            ]),
          ),
        ]);
      });
}

class _Felt extends StatelessWidget {
  const _Felt({required this.st, required this.withHand, required this.out, required this.me});
  final Game st;
  final bool withHand;
  final bool out;
  final RoomPlayer? me;
  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, box) {
        final pb = store.play;
        final size = box.biggest;
        final below = withHand && pb == null ? CardField.handHeight(size) : 0.0;
        Widget banner(String text) => Center(child: Panel(child: Say(text, align: TextAlign.center)));
        final Widget? panel = pb != null
            ? null
            : out
                ? banner('You are out in place ${me?.place}. Stay to watch the scores, or leave the match')
                : switch (st.phase) {
                    'select' => _Select(st: st),
                    'cashout' || 'won' => _Receipt(st: st),
                    'shop' => _Shop(st: st),
                    'pack' => _PackView(key: ValueKey('pack${st.pack!.items.map((i) => i.id).fold(0, math.max)}'), st: st),
                    'over' => _Over(st: st),
                    'ready' => banner('Ready. Waiting for the others to finish shopping'),
                    'wait' when store.room?.phase == 'play' => banner('Your round is done. Waiting for the others'),
                    _ => null,
                  };
        final tight = size.height < CardField.cardWidth(size) * 1.4 * 3.1;
        return Stack(clipBehavior: Clip.none, children: [
          if (panel != null) Positioned.fill(top: 8, bottom: below + 4, child: panel),
          Positioned.fill(child: CardField(show: withHand)),
          Positioned(
            left: 0,
            right: 0,
            top: tight ? 2 : math.max(6, size.height * 0.05),
            height: 56,
            child: IgnorePointer(child: KeyedSubtree(key: Spots.key('callout'), child: _Callout(pb: pb))),
          ),
        ]);
      });
}

/// The hand's name slams in, and later the total bursts out in its place.
class _Callout extends StatelessWidget {
  const _Callout({required this.pb});
  final Playback? pb;
  @override
  Widget build(BuildContext context) {
    final p = pb;
    if (p == null) return const SizedBox.expand();
    const cut = [Shadow(color: Color(0xff0b0d14), offset: Offset(0, 4)), Shadow(color: Color(0xff0b0d14), blurRadius: 10)];
    if (p.part == 'steps') {
      return _Slam(key: const ValueKey('name'), from: 2.3, turn: -0.09, child: Text(p.out.blocked ?? handDefs[p.out.hand]!.name, style: show(38, color: p.out.blocked != null ? Ink.red : Ink.cream, shadows: cut)));
    }
    if (p.part == 'total' && (p.total ?? 0) > 0) {
      final tier = tierOf(p.ratio);
      return _Slam(key: const ValueKey('total'), from: 0.3, turn: 0.05, child: Text(fmt(p.total!), style: show(46 + tier * 4, color: const [Ink.cream, Ink.amber, Color(0xffff9a3d), Color(0xffffe08a)][tier], shadows: cut)));
    }
    return const SizedBox.expand();
  }
}

class _Slam extends StatelessWidget {
  const _Slam({super.key, required this.from, required this.turn, required this.child});
  final double from;
  final double turn;
  final Widget child;
  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
        tween: Tween(begin: Look.motion ? 0 : 1, end: 1),
        duration: Duration(milliseconds: 300 ~/ math.max(1, Look.speed)),
        child: OverflowBox(maxHeight: 80, child: FittedBox(fit: BoxFit.scaleDown, child: Padding(padding: const EdgeInsets.symmetric(horizontal: 10), child: child))),
        builder: (_, t, child) {
          final e = from > 1 ? Curves.easeInCubic.transform(math.min(1, t * 1.8)) : Curves.easeOutBack.transform(t);
          final settle = from > 1 && t > 0.55 ? math.sin((t - 0.55) / 0.45 * math.pi) * 0.08 : 0.0;
          return Opacity(opacity: math.min(1, t * 4), child: Transform.rotate(angle: turn * (1 - e) * 2 - 0.035, child: Transform.scale(scale: from + (1 - from) * e - settle, child: child)));
        },
      );
}

class _Controls extends StatelessWidget {
  const _Controls({required this.st});
  final Game st;
  @override
  Widget build(BuildContext context) {
    final pb = store.play;
    final n = store.sel.length;
    final last = n == 0 ? null : st.find(store.sel.last)?.e;
    final free = !store.waiting && pb == null;
    final arrange = st.hand.isNotEmpty;
    final deckLeft = st.phase == 'play' || st.phase == 'wait' ? st.draw.length : st.deck.length;
    final deck = Press(
      label: 'Deck: $deckLeft cards. Open deck view',
      onTap: () => openWindow(const PileWindow()),
      child: SizedBox(
        width: 46,
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          KeyedSubtree(key: Spots.key('deck'), child: BackView(st.deckId, width: 36)),
          Text('$deckLeft', style: ink(14, w: FontWeight.w700, color: Ink.dim)),
        ]),
      ),
    );
    if (pb != null) {
      return Row(children: [Expanded(child: Btn('Skip animation', store.skipPlayback, tone: Tone.quiet, big: true)), const SizedBox(width: 8), deck]);
    }
    return Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (last != null) Padding(padding: const EdgeInsets.only(bottom: 5), child: Rich('${enhancements[last]!.name}: ${enhancements[last]!.desc}', size: 15, color: Ink.dim, align: TextAlign.center)),
      Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
        if (st.phase == 'play') ...[
          Expanded(flex: 5, child: Btn('Play hand', n > 0 && free ? () => store.doAction(Act('play', c: store.selected)) : null, tone: Tone.go, big: true, sub: '${st.hands} left')),
          const SizedBox(width: 7),
          Expanded(flex: 4, child: Btn('Discard', n > 0 && st.discards > 0 && free ? () => store.doAction(Act('discard', c: store.selected)) : null, tone: Tone.red, big: true, sub: '${st.discards} left')),
        ] else
          Expanded(child: Btn('Skip pack', free ? () => store.doAction(const Act('skippack')) : null, tone: Tone.quiet, big: true)),
        if (arrange) ...[
          const SizedBox(width: 7),
          _SortBtn(),
        ],
        const SizedBox(width: 5),
        deck,
      ]),
      if (st.mode == 'versus' && st.phase == 'play')
        Padding(padding: const EdgeInsets.only(top: 4), child: _StandBtn(key: ValueKey(st.round), free: free)),
    ]);
  }
}

/// Ends the round early. It asks for a second tap, because it sits right below Play hand.
class _StandBtn extends StatefulWidget {
  const _StandBtn({super.key, required this.free});
  final bool free;
  @override
  State<_StandBtn> createState() => _StandBtnState();
}

class _StandBtnState extends State<_StandBtn> {
  Timer? _sure;

  @override
  void dispose() {
    _sure?.cancel();
    super.dispose();
  }

  void _tap() {
    if (_sure != null) return store.doAction(const Act('stand'));
    setState(() => _sure = Timer(const Duration(seconds: 3), () => setState(() => _sure = null)));
  }

  @override
  Widget build(BuildContext context) => _sure == null
      ? Btn('Stand', widget.free ? _tap : null, tone: Tone.quiet, label: 'Stand. Keep your score and earn 1 dollar for each hand you did not use')
      : Btn('Tap again to end your round', widget.free ? _tap : null, tone: Tone.red);
}

class _SortBtn extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    final bySuit = store.sort == 'suit';
    return SizedBox(
      width: 62,
      child: Btn(bySuit ? 'Suit' : store.sort == 'rank' ? 'Rank' : 'Sort', () {
        store
          ..sortHand(store.sort == 'rank' ? 'suit' : 'rank')
          ..bump();
        Audio.play('tick');
      }, tone: Tone.quiet, big: true, sub: 'Sort', label: 'Sort hand by ${store.sort == 'rank' ? 'suit' : 'rank'}'),
    );
  }
}

class _Select extends StatelessWidget {
  const _Select({required this.st});
  final Game st;
  @override
  Widget build(BuildContext context) {
    final first = st.round - slotOf(st.round);
    return Center(
      child: SingleChildScrollView(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          for (var i = 0; i < 3; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: 9),
              child: Dealt(key: ValueKey('${first + i}.${first + i == st.round}'), i: i, child: _tableCard(first + i, i)),
            ),
        ]),
      ),
    );
  }

  Widget _tableCard(int round, int i) {
    final now = round == st.round, past = round < st.round;
    final boss = i == 2 ? bosses[st.boss] : null;
    final tone = boss != null ? Ink.red : now ? Ink.amber : Ink.line;
    return Opacity(
      opacity: past ? 0.5 : 1,
      child: Panel(
        rim: now ? tone : tone.withValues(alpha: 0.5),
        tint: now || boss != null ? tone : null,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(past ? 'Done' : now ? 'Next up' : 'Later', style: ink(14, color: Ink.dim)),
                Text(boss?.name ?? tables[i].name, style: show(23, color: boss != null ? Ink.red : Ink.cream)),
              ]),
            ),
            const SizedBox(width: 8),
            Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Text(fmt(targetFor(round, st.boss)), semanticsLabel: 'Score at least ${fmt(targetFor(round, st.boss))}', style: show(25, color: Ink.amber)),
              Text('Pays \$${tables[i].pay}', style: ink(15, w: FontWeight.w700, color: Ink.mint)),
            ]),
          ]),
          if (boss != null) Padding(padding: const EdgeInsets.only(top: 4), child: Rich(boss.desc, size: 16)),
          if (now) ...[const SizedBox(height: 9), Btn('Sit down', () => store.doAction(const Act('start')), tone: Tone.go, big: true)],
          if (now && boss == null) ...[
            const SizedBox(height: 6),
            Btn('Skip this table', () => store.doAction(const Act('skip')), tone: Tone.quiet, sub: 'No shop. ${tips[st.tip]}'),
          ],
        ]),
      ),
    );
  }
}

class Line extends StatelessWidget {
  const Line(this.name, this.value, {super.key, this.color = Ink.text});
  final String name;
  final String value;
  final Color color;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 5),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Expanded(child: Text(name, style: ink(17, w: FontWeight.w500, color: Ink.dim))),
          const SizedBox(width: 12),
          // Takes only the width it needs, so it always ends at the right edge.
          ConstrainedBox(
            constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.45),
            child: Text(value, textAlign: TextAlign.end, style: ink(18, w: FontWeight.w700, color: color)),
          ),
        ]),
      );
}

class _Receipt extends StatelessWidget {
  const _Receipt({required this.st});
  final Game st;
  @override
  Widget build(BuildContext context) {
    final total = st.cash.fold(0, (n, l) => n + l.amount);
    final won = st.phase == 'won';
    return Center(
      child: SingleChildScrollView(
        child: Dealt(
          child: Panel(
            pad: const EdgeInsets.all(18),
            rim: Ink.amber.withValues(alpha: 0.6),
            tint: Ink.amber,
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text(won ? 'You beat The House' : 'Table cleared', textAlign: TextAlign.center, style: show(32, color: won ? Ink.amber : Ink.cream)),
              if (won) Padding(padding: const EdgeInsets.only(top: 6), child: Say('All 8 districts cleared with the ${handName(st)} as your best hand, worth ${fmt(st.stats.best)}.', align: TextAlign.center)),
              const SizedBox(height: 8),
              for (var i = 0; i < st.cash.length; i++) Dealt(i: i + 2, child: Line(st.cash[i].label, '\$${st.cash[i].amount}', color: Ink.mint)),
              const SizedBox(height: 12),
              if (won)
                Acts([Btn('Keep playing', () => store.doAction(const Act('endless')), tone: Tone.go, big: true), Btn('Finish run', () => store.quitToMenu(true), tone: Tone.quiet, big: true)])
              else
                Btn('Collect \$$total', store.waiting ? null : () => store.doAction(const Act('collect')), tone: Tone.go, big: true),
            ]),
          ),
        ),
      ),
    );
  }
}

/// One thing on sale: picture, name, what it does, and a button.
class _Goods extends StatelessWidget {
  const _Goods({super.key, required this.item, required this.st, required this.verb, required this.act, this.enabled = true, this.i = 0});
  final ShopItem item;
  final Game st;
  final String verb;
  final VoidCallback act;
  final bool enabled;
  final int i;
  @override
  Widget build(BuildContext context) {
    final d = describe(item, st);
    return Dealt(
      i: i,
      child: Container(
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.all(9),
        decoration: BoxDecoration(color: const Color(0xb00d111b), borderRadius: BorderRadius.circular(14), border: Border.all(color: Ink.line)),
        child: Row(children: [
          picture(item, 60),
          const SizedBox(width: 11),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(d.name, style: ink(19, w: FontWeight.w700, color: Ink.cream)),
              Text(d.kind, style: ink(14, color: Ink.dim)),
              const SizedBox(height: 2),
              Rich(d.desc, size: 16),
            ]),
          ),
          const SizedBox(width: 8),
          SizedBox(width: 76, child: Btn(verb, enabled ? act : null, tone: Tone.go, label: '$verb ${d.name}')),
        ]),
      ),
    );
  }
}

class _Shop extends StatelessWidget {
  const _Shop({required this.st});
  final Game st;
  @override
  Widget build(BuildContext context) {
    final shelf = [for (final i in st.shop!.items) if (i.kind != 'pack' && i.kind != 'upgrade') i];
    final rest = [for (final i in st.shop!.items) if (i.kind == 'pack' || i.kind == 'upgrade') i];
    Widget buy(ShopItem i, int n) => _Goods(key: ValueKey(i.id), item: i, st: st, i: n, verb: i.cost > 0 ? 'Buy \$${i.cost}' : 'Take it', enabled: canPay(st, i.cost) && !store.waiting, act: () => store.doAction(Act('buy', i: i.id)));
    return Panel(
      pad: EdgeInsets.zero,
      rim: Ink.mint.withValues(alpha: 0.4),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(14),
        child: ListView(padding: const EdgeInsets.fromLTRB(10, 8, 10, 4), children: [
          Text('Night market', style: show(26, color: Ink.cream)),
          const SizedBox(height: 6),
          for (final (n, i) in shelf.indexed) buy(i, n),
          if (shelf.isEmpty) const Padding(padding: EdgeInsets.only(bottom: 10), child: Say('Shelf is empty. Reroll for new stock.', color: Ink.dim)),
          Text('Packs and upgrades', style: ink(18, w: FontWeight.w700, color: Ink.dim)),
          const SizedBox(height: 6),
          for (final (n, i) in rest.indexed) buy(i, n + shelf.length),
          if (rest.isEmpty) const Padding(padding: EdgeInsets.only(bottom: 10), child: Say('Sold out until the next table.', color: Ink.dim)),
        ]),
      ),
    );
  }
}

class _ShopBar extends StatelessWidget {
  const _ShopBar({required this.st});
  final Game st;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(top: 4),
        child: Acts([
          Btn('Reroll \$${rerollCost(st)}', canPay(st, rerollCost(st)) && !store.waiting ? () => store.doAction(const Act('reroll')) : null, big: true),
          Btn(st.mode == 'solo' ? 'Next table' : 'Ready', store.waiting ? null : () => store.doAction(const Act('next')), tone: Tone.go, big: true),
        ]),
      );
}

class _PackView extends StatefulWidget {
  const _PackView({super.key, required this.st});
  final Game st;
  @override
  State<_PackView> createState() => _PackViewState();
}

class _PackViewState extends State<_PackView> with SingleTickerProviderStateMixin {
  bool _open = !Look.motion;
  late final AnimationController _a = AnimationController(vsync: this, duration: Duration(milliseconds: 1000 ~/ Look.speed));
  @override
  void initState() {
    super.initState();
    if (_open) return;
    Audio.play('open');
    unawaited(_a.forward().then((_) => _tear()));
  }

  void _tear() {
    if (_open || !mounted) return;
    Stage.reveal();
    Audio.buzz(2);
    setState(() => _open = true);
  }

  @override
  void dispose() {
    _a.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final st = widget.st;
    final p = st.pack!;
    if (!_open) {
      return Center(
        child: Press(
          label: 'Open the pack now',
          onTap: _tear,
          child: AnimatedBuilder(
            animation: _a,
            child: KeyedSubtree(key: Spots.key('pack'), child: TileView(packArt[p.kind]!, 'pack', width: 124)),
            builder: (_, child) {
              final t = _a.value;
              return Transform.rotate(angle: math.sin(t * 46) * 0.09 * t, child: Transform.scale(scale: 0.8 + t * 0.35, child: child));
            },
          ),
        ),
      );
    }
    return Panel(
      pad: EdgeInsets.zero,
      rim: Ink.amber.withValues(alpha: 0.5),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(14),
        child: ListView(padding: const EdgeInsets.fromLTRB(10, 8, 10, 4), children: [
          Text('Choose ${p.picks}', style: show(26, color: Ink.cream)),
          if (p.kind == 'charms') const Say('If a charm needs cards, select them in your hand below first.', size: 15, color: Ink.dim),
          const SizedBox(height: 6),
          for (final (n, i) in p.items.indexed)
            _Goods(
              key: ValueKey(i.id),
              item: i,
              st: st,
              i: n,
              enabled: !store.waiting,
              verb: i.kind == 'charm' || i.kind == 'signal' ? 'Use' : 'Take it',
              act: () => store.doAction(Act('pick', i: i.id, c: i.kind == 'charm' && charms[i.k]!.hi > 0 ? store.selected : const [])),
            ),
        ]),
      ),
    );
  }
}

class _Over extends StatelessWidget {
  const _Over({required this.st});
  final Game st;
  @override
  Widget build(BuildContext context) {
    final daily = store.run?.day != null;
    final where = isBossRound(st) ? bosses[st.boss]!.name : tables[slotOf(st.round)].name;
    return Center(
      child: SingleChildScrollView(
        child: Dealt(
          child: Panel(
            pad: const EdgeInsets.all(18),
            rim: Ink.red.withValues(alpha: 0.6),
            tint: Ink.red,
            child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text(st.won ? 'Endless run over' : 'Out of hands', textAlign: TextAlign.center, style: show(32, color: Ink.cream)),
              const SizedBox(height: 6),
              Say('${fmt(st.score)} of ${fmt(st.target)} at $where, district ${districtOf(st.round)}.', align: TextAlign.center),
              const SizedBox(height: 8),
              Line('Tables cleared', '${st.stats.cleared}'),
              Line('Best hand', '${handName(st)}, ${fmt(st.stats.best)}'),
              Line('Total score', fmt(st.stats.total)),
              if (!daily && store.run != null) Line('Seed', store.run!.seed),
              if (store.me == null) ...[
                const SizedBox(height: 8),
                Btn(daily ? 'Put this on the daily board' : 'Save this to a profile', () => openWindow(JoinWindow(why: 'Pick a name to save this run.', done: () => navigator.currentState!.pop())), tone: Tone.quiet),
              ],
              const SizedBox(height: 10),
              Acts([
                if (daily) Btn('See the board', () => openWindow(const DailyWindow()), tone: Tone.go, big: true) else Btn('New run', () => openWindow(const DeckWindow()), tone: Tone.go, big: true),
                Btn('Menu', () => store.quitToMenu(store.savedRun == null), tone: Tone.quiet, big: true),
              ]),
            ]),
          ),
        ),
      ),
    );
  }
}

/// Banner that crosses the screen when a boss table begins.
class BossBanner extends StoreView {
  BossBanner({super.key});
  @override
  Widget build(BuildContext context) {
    final b = store.intro;
    return IgnorePointer(
      child: AnimatedSwitcher(
        duration: const Duration(milliseconds: 260),
        child: b == null
            ? const SizedBox.expand()
            : TweenAnimationBuilder<double>(
                key: ValueKey(b.name),
                tween: Tween(begin: 0, end: 1),
                duration: const Duration(milliseconds: 420),
                builder: (_, t, child) {
                  final e = Curves.easeOutCubic.transform(t);
                  return Container(color: Color.fromRGBO(8, 2, 4, 0.55 * e), alignment: Alignment.center, child: Transform(transform: Matrix4.skewY(-0.05)..translateByDouble((1 - e) * -420, 0, 0, 1), alignment: Alignment.center, child: child));
                },
                child: Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(vertical: 20, horizontal: 22),
                  decoration: const BoxDecoration(gradient: LinearGradient(colors: [Color(0xff3a060a), Color(0xffa3150f), Color(0xff3a060a)]), border: Border.symmetric(horizontal: BorderSide(color: Color(0xffff8a5c), width: 3))),
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Text('Boss table', style: ink(17, w: FontWeight.w700, color: const Color(0xffffb59c))),
                    FittedBox(fit: BoxFit.scaleDown, child: Text(b.name, style: show(44, color: Ink.cream, shadows: const [Shadow(color: Color(0xff1b0203), offset: Offset(0, 4))]))),
                    const SizedBox(height: 4),
                    Rich(b.desc, size: 19, align: TextAlign.center),
                  ]),
                ),
              ),
      ),
    );
  }
}
