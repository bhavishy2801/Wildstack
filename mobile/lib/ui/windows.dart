import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/scheduler.dart';
import 'package:material_ui/material_ui.dart' hide Ink;
import 'package:url_launcher/url_launcher.dart';

import '../app.dart';
import '../art/cards.dart';
import '../art/paths.g.dart';
import '../art/svg_path.dart';
import '../audio.dart';
import '../format.dart';
import '../online/api.dart';
import '../online/models.dart';
import '../rules/content.g.dart';
import '../rules/engine.dart';
import '../rules/hands.dart';
import '../rules/wilds.dart';
import '../store.dart';
import '../theme.dart';
import 'kit.dart';
import 'online.dart';
import 'table.dart';

void _close() => navigator.currentState?.maybePop();

/// Replace the open window with another.
void _swap(Widget w) {
  navigator.currentState?.pop();
  unawaited(openWindow(w));
}

/* ---------- table menu ---------- */

class PauseWindow extends StatelessWidget {
  const PauseWindow({super.key});
  @override
  Widget build(BuildContext context) {
    final online = store.screen == Screen.online;
    return Win(
      title: 'Menu',
      suit: 0,
      body: (_) => [
        Btn('Run info', () => _swap(const InfoWindow()), big: true),
        Btn('Your deck', () => _swap(const PileWindow()), big: true),
        Btn('How to play', () => _swap(const HelpWindow()), big: true),
        Btn('Options', () => _swap(const OptionsWindow()), big: true),
        if (online)
          Btn('Leave match', () => _swap(const LeaveWindow()), tone: Tone.red, big: true)
        else ...[
          Btn('Save and exit', () {
            closeWindows();
            store.quitToMenu();
          }, tone: Tone.go, big: true),
          Btn('Abandon run', () => _swap(const AbandonWindow()), tone: Tone.quiet, big: true),
        ],
      ],
    );
  }
}

class LeaveWindow extends StatelessWidget {
  const LeaveWindow({super.key});
  @override
  Widget build(BuildContext context) => Win(
        title: 'Leave this match?',
        suit: 1,
        body: (_) => [
          const Say('You will be out of the match and cannot come back to it.'),
          Acts([
            Btn('Leave match', () {
              closeWindows();
              store.goOffline();
            }, tone: Tone.red, big: true),
            Btn('Stay', _close, tone: Tone.quiet, big: true),
          ]),
        ],
      );
}

class AbandonWindow extends StatelessWidget {
  const AbandonWindow({super.key});
  @override
  Widget build(BuildContext context) => Win(
        title: 'Abandon this run?',
        suit: 1,
        body: (_) => [
          const Say('The run is deleted from this phone. It cannot be continued later.'),
          Acts([
            Btn('Abandon', () {
              closeWindows();
              store.quitToMenu(true);
            }, tone: Tone.red, big: true),
            Btn('Keep playing', _close, tone: Tone.quiet, big: true),
          ]),
        ],
      );
}

/// Details of one of your wilds, charms or signals.
class OwnedWindow extends StatelessWidget {
  const OwnedWindow({super.key, required this.id});
  final int id;
  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: store,
        builder: (context, _) {
          final st = store.st;
          final at = st?.wilds.indexWhere((w) => w.id == id) ?? -1;
          final p = st?.pocket.where((p) => p.id == id).firstOrNull;
          if (st == null || (at < 0 && p == null)) {
            // It was sold or used: there is nothing left to show.
            WidgetsBinding.instance.addPostFrameCallback((_) {
              if (context.mounted && (ModalRoute.of(context)?.isCurrent ?? false)) Navigator.of(context).pop();
            });
            return const SizedBox.shrink();
          }
          final free = const ['select', 'play', 'shop', 'pack'].contains(st.phase) && store.play == null && !store.waiting;
          if (p != null) {
            final d = describe(ShopItem(p.id, p.kind, 0, k: p.k), st);
            final charm = p.kind == 'charm' ? charms[p.k]! : null;
            final n = store.sel.length;
            final needs = charm != null && charm.hi > 0;
            final ok = !needs || (n >= charm.lo && n <= charm.hi);
            return Win(
              title: d.name,
              suit: 3,
              body: (_) => [
                Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  TileView(charm != null ? charmArt[p.k]! : signalArt, p.kind, width: 96),
                  const SizedBox(width: 14),
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(d.kind, style: ink(16, color: Ink.dim)), const SizedBox(height: 5), Rich(d.desc, size: 18)])),
                ]),
                if (!ok) Say('Close this and select ${charm.lo == charm.hi ? charm.lo : '${charm.lo} to ${charm.hi}'} card${charm.hi == 1 ? '' : 's'} in your hand first.', color: Ink.amber),
                Acts([
                  Btn('Use', free && ok ? () => store.doAction(Act('use', i: id, c: needs ? store.selected : const [])) : null, tone: Tone.go, big: true),
                  Btn('Sell \$1', free ? () => store.doAction(Act('sell', i: id)) : null, tone: Tone.cash, big: true),
                ]),
              ],
            );
          }
          final w = st.wilds[at];
          final def = wildDef(w.k);
          return Win(
            title: def.name,
            suit: 2,
            body: (_) => [
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                TileView(wildArt[w.k]!, def.rar, width: 96, edition: w.ed, seed: w.id),
                const SizedBox(width: 14),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${def.rar[0].toUpperCase()}${def.rar.substring(1)} wild, ${at + 1} of ${st.wilds.length}', style: ink(16, color: tones[def.rar]!)),
                    const SizedBox(height: 5),
                    Rich(def.desc(w, st) + editionText(w.ed), size: 18),
                    if (isOff(st, id)) const Say('Switched off by the boss', color: Ink.red),
                  ]),
                ),
              ]),
              const Say('Wilds trigger from left to right.', size: 15, color: Ink.dim),
              Acts([
                Btn('', free && at > 0 ? () => store.doAction(Act('move', i: id, to: at - 1)) : null, icon: Icons.arrow_back_rounded, big: true, label: 'Move left'),
                Btn('', free && at < st.wilds.length - 1 ? () => store.doAction(Act('move', i: id, to: at + 1)) : null, icon: Icons.arrow_forward_rounded, big: true, label: 'Move right'),
                Btn('Sell \$${sellValue(w)}', free ? () => store.doAction(Act('sell', i: id)) : null, tone: Tone.cash, big: true),
              ]),
            ],
          );
        },
      );
}

class PileWindow extends StatelessWidget {
  const PileWindow({super.key});
  @override
  Widget build(BuildContext context) => Win(
        title: 'Your deck',
        suit: 0,
        body: (_) {
          final st = store.st;
          if (st == null) return const [Say('No game is running.')];
          final playing = st.phase == 'play';
          final left = playing ? st.draw.toSet() : {for (final c in st.deck) c.id};
          return [
            Say(playing ? 'Bright cards are still in the deck. Dim cards are drawn or used.' : '${st.deck.length} cards.', color: Ink.dim),
            for (var s = 0; s < 4; s++) ...[
              () {
                final row = [for (final c in st.deck) if (c.s == s) c]..sort((a, b) => b.r != a.r ? b.r - a.r : a.id - b.id);
                return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [SuitMark(s, size: 20), const SizedBox(width: 7), Text(suitNames[s], style: ink(19, w: FontWeight.w700)), const SizedBox(width: 8), Text('${row.where((c) => left.contains(c.id)).length}', style: ink(17, color: Ink.dim))]),
                  const SizedBox(height: 5),
                  Wrap(spacing: 3, runSpacing: 4, children: [for (final c in row) Mini(c.r, c.s, spent: !left.contains(c.id), finish: c.e)]),
                ]);
              }(),
            ],
          ];
        },
      );
}

class InfoWindow extends StatelessWidget {
  const InfoWindow({super.key});
  @override
  Widget build(BuildContext context) => Win(
        title: 'Run info',
        suit: 3,
        body: (_) {
          final st = store.st;
          if (st == null) return const [Say('No game is running.')];
          return [
            HandRows(st: st),
            Text('Upgrades', style: ink(20, w: FontWeight.w700, color: Ink.cream)),
            if (st.upgrades.isEmpty) const Say('None yet. The night market sells one in each district.', color: Ink.dim),
            for (final u in st.upgrades)
              Row(children: [
                TileView(upgradeArt[u]!, 'upgrade', width: 44),
                const SizedBox(width: 11),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(upgrades[u]!.name, style: ink(18, w: FontWeight.w700)), Rich(upgrades[u]!.desc, size: 16)])),
              ]),
            Say('${decks[st.deckId]!.name}: ${decks[st.deckId]!.desc}${store.run != null && store.run!.day == null ? '. Seed ${store.run!.seed}' : ''}', color: Ink.dim, size: 16),
          ];
        },
      );
}

/* ---------- learning ---------- */

/// An example of each hand. Cards that do not score come after the bar.
const _example = {
  'high': 'As|9d7c4h2s', 'pair': 'KsKh|8c5d3s', 'twopair': 'QhQc6d6s|2h', 'trips': '9s9h9d|Kc4s', 'straight': '5h6s7d8c9h', 'flush': 'AhJh8h6h3h', 'full': 'JsJhJc4d4s',
  'quads': '7s7h7c7d|Ah', 'sflush': '8s9sTsJsQs', 'five': 'KsKhKcKdKs', 'fhouse': '9h9h9h5h5h', 'ffive': 'AsAsAsAsAs',
};

(List<(int, int)>, int) _read(String t) {
  final on = t.split('|').first.length ~/ 2;
  final s = t.replaceAll('|', '');
  return ([for (var i = 0; i < s.length; i += 2) ('..23456789TJQKA'.indexOf(s[i]), 'shcd'.indexOf(s[i + 1]))], on);
}

class _Sum extends StatelessWidget {
  const _Sum(this.chips, this.mult);
  final num chips;
  final num mult;
  @override
  Widget build(BuildContext context) {
    Widget box(String t, Color c) => Container(
          constraints: const BoxConstraints(minWidth: 36),
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
          decoration: BoxDecoration(color: c, borderRadius: BorderRadius.circular(7)),
          child: Text(t, textAlign: TextAlign.center, style: ink(17, w: FontWeight.w700, color: const Color(0xff10131c))),
        );
    return Row(mainAxisSize: MainAxisSize.min, children: [box(fmt(chips), Ink.chips), Padding(padding: const EdgeInsets.symmetric(horizontal: 3), child: Text('×', style: ink(16, color: Ink.dim))), box(fmtMult(mult), Ink.mult)]);
  }
}

class HandRows extends StatelessWidget {
  const HandRows({super.key, this.st});
  final Game? st;
  @override
  Widget build(BuildContext context) {
    final g = st;
    // Levels are shown without the current boss's penalty.
    final calm = g == null ? null : (g.copy()..phase = 'shop');
    return Column(children: [
      for (final h in hands.reversed)
        if (!h.secret || (g != null && g.levels[h.id]!.n > 0))
          Container(
            margin: const EdgeInsets.only(bottom: 6),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
            decoration: BoxDecoration(color: const Color(0x990a0d15), borderRadius: BorderRadius.circular(11), border: Border.all(color: Ink.line)),
            child: () {
              final (cards, on) = _read(_example[h.id]!);
              final b = calm == null ? null : handBase(calm, h.id);
              return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(child: Text(h.name, style: ink(19, w: FontWeight.w700))),
                  _Sum(b?.chips ?? h.chips, b?.mult ?? h.mult),
                ]),
                if (b != null) Text('Level ${b.lv}, played ${g!.levels[h.id]!.n}', style: ink(15, color: Ink.dim)),
                const SizedBox(height: 4),
                ExcludeSemantics(child: Row(children: [for (final (i, (r, s)) in cards.indexed) Padding(padding: const EdgeInsets.only(right: 3), child: Mini(r, s, spent: i >= on))])),
              ]);
            }(),
          ),
    ]);
  }
}

/// A pair being scored, over and over.
class _Lesson extends StatelessWidget {
  const _Lesson();
  @override
  Widget build(BuildContext context) {
    final (cards, on) = _read(_example['pair']!);
    final def = handDefs['pair']!;
    final chips = def.chips + cards.take(on).fold(0, (n, c) => n + cardChips(c.$1));
    return Container(
      padding: const EdgeInsets.fromLTRB(10, 22, 10, 12),
      decoration: BoxDecoration(color: const Color(0x990a0d15), borderRadius: BorderRadius.circular(14), border: Border.all(color: Ink.line)),
      child: Column(children: [
        ExcludeSemantics(
          child: AnimatedBuilder(
            animation: Clock.i,
            builder: (_, _) => FittedBox(fit: BoxFit.scaleDown, clipBehavior: Clip.none, child: Row(children: [
              for (final (i, (r, s)) in cards.indexed)
                () {
                  final t = (Clock.i.t % 3.2) - 0.5 - i * 0.45;
                  final pop = i < on && t > 0 && t < 0.4 ? math.sin(t / 0.4 * math.pi) : 0.0;
                  return Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 3),
                    child: Stack(clipBehavior: Clip.none, alignment: Alignment.topCenter, children: [
                      Transform.translate(offset: Offset(0, -pop * 9), child: Transform.scale(scale: 1 + pop * 0.12, child: CardView(PlayCard(7100 + i, r, s), width: 48, dim: i >= on))),
                      if (pop > 0) Positioned(top: -24, child: Text('+${cardChips(r)}', textScaler: TextScaler.noScaling, style: show(20, color: Ink.chips))),
                    ]),
                  );
                }(),
            ])),
          ),
        ),
        const SizedBox(height: 11),
        FittedBox(
          child: Row(children: [
            Text('Pair of Kings   ', style: ink(18, w: FontWeight.w700)),
            _Sum(chips, def.mult),
            Text('  =  ${chips * def.mult}', style: ink(20, w: FontWeight.w700, color: Ink.cream)),
          ]),
        ),
      ]),
    );
  }
}

class HelpWindow extends StatefulWidget {
  const HelpWindow({super.key});
  @override
  State<HelpWindow> createState() => _HelpWindowState();
}

class _HelpWindowState extends State<HelpWindow> {
  String _tab = 'basics';
  static const _steps = [
    ('Beat the score.', 'Each table asks for a score. You have 4 hands to reach it. Select 1 to 5 cards and play a poker hand.'),
    ('Chips times Mult.', 'A hand scores its Chips times its Mult. Each scoring card adds its rank to Chips. Face cards add 10 and Aces add 11.'),
    ('Throw away the rest.', 'Discard cards you do not want. You start with 3 discards a table.'),
    ('Get paid.', r'Clear the table for cash, then spend it at the night market. You earn $1 interest for every $5 you keep, up to $5.'),
    ('Beat the bosses.', 'Every third table has a boss with its own rule. Clear 8 districts to win.'),
  ];

  @override
  Widget build(BuildContext context) => Win(
        title: 'How to play',
        suit: 2,
        top: (_) => Seg<String>(label: 'Topic', value: _tab, of: const [('basics', 'Basics'), ('hands', 'Hands'), ('cards', 'Cards'), ('wilds', 'Wilds'), ('touch', 'Touch')], pick: (v) => setState(() => _tab = v)),
        body: (_) => switch (_tab) {
          'basics' => [
              const _Lesson(),
              for (final (i, (a, b)) in _steps.indexed)
                Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  SizedBox(width: 30, child: Text('${i + 1}', style: show(22, color: Ink.amber))),
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(a, style: ink(19, w: FontWeight.w700, color: Ink.cream)), Rich(b)])),
                ]),
            ],
          'hands' => [const Say('Strongest first. Bright cards score, dim cards do not.', color: Ink.dim), const HandRows()],
          'cards' => [
              const Say('Charms change your cards. A card can wear one finish.'),
              for (final (i, e) in enhancements.keys.indexed)
                Row(children: [
                  CardView(PlayCard(7200 + i, 14 - i % 7, i % 4, e), width: 62),
                  const SizedBox(width: 12),
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(enhancements[e]!.name, style: ink(19, w: FontWeight.w700, color: Ink.cream)), Rich(enhancements[e]!.desc)])),
                ]),
            ],
          'wilds' => [
              const Rich('Wilds are the heart of your build. They trigger from left to right, so put +Mult before ×Mult.'),
              for (final (i, e) in editions.keys.indexed)
                Row(children: [
                  TileView(wildArt[const ['straycat', 'nighttrain', 'straycat'][i % 3]]!, wildDef(const ['straycat', 'nighttrain', 'straycat'][i % 3]).rar, width: 62, edition: e, seed: i),
                  const SizedBox(width: 12),
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text('${editions[e]!.name} edition', style: ink(19, w: FontWeight.w700, color: Ink.cream)), Rich(editions[e]!.desc)])),
                ]),
              const Rich('Signals raise the level of a poker hand, so it starts with more Chips and Mult for the rest of the run.'),
            ],
          _ => const [
              Line('Select or drop a card', 'Tap it'),
              Line('Change the order', 'Drag a card sideways'),
              Line('Read, move or sell a wild', 'Tap it'),
              Line('Use a charm or signal', 'Tap it, then Use'),
              Line('See the cards left', 'Tap the deck'),
              Line('Speed up scoring', 'Skip animation'),
            ],
        },
      );
}

/* ---------- options ---------- */

class _Row extends StatelessWidget {
  const _Row(this.label, this.child);
  final String label;
  final Widget child;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [Text(label, style: ink(18, w: FontWeight.w700)), const SizedBox(height: 5), child]);
}

class _Toggle extends StatelessWidget {
  const _Toggle(this.label, this.on, this.set, {this.note});
  final String label;
  final String? note;
  final bool on;
  final void Function(bool) set;
  @override
  Widget build(BuildContext context) => MergeSemantics(
        child: Semantics(
          toggled: on,
          child: Press(
            onTap: () {
              set(!on);
              Audio.play('tick');
              Audio.buzz(0);
            },
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 48),
              child: Row(children: [
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(label, style: ink(18, w: FontWeight.w700)), if (note != null) Text(note!, style: ink(15, color: Ink.dim))])),
                AnimatedContainer(
                  duration: const Duration(milliseconds: 200),
                  width: 62,
                  height: 34,
                  padding: const EdgeInsets.all(3),
                  alignment: on ? Alignment.centerRight : Alignment.centerLeft,
                  decoration: BoxDecoration(color: on ? const Color(0xff2fbf78) : Ink.well, borderRadius: BorderRadius.circular(18), border: Border.all(color: on ? Ink.mint : Ink.line, width: 1.5)),
                  child: Container(width: 25, height: 25, decoration: BoxDecoration(shape: BoxShape.circle, color: Ink.cream, border: Border.all(color: Ink.red, width: 4))),
                ),
              ]),
            ),
          ),
        ),
      );
}

class _Slide extends StatelessWidget {
  const _Slide(this.label, this.value, this.set, {this.done});
  final String label;
  final double value;
  final void Function(double) set;
  final VoidCallback? done;
  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [Expanded(child: Text(label, style: ink(18, w: FontWeight.w700))), Text(value == 0 ? 'Off' : '${(value * 100).round()}%', style: ink(17, color: Ink.dim))]),
        SizedBox(
          height: 44,
          child: SliderTheme(
            data: const SliderThemeData(trackHeight: 8, activeTrackColor: Ink.amber, inactiveTrackColor: Ink.well, thumbColor: Ink.cream, overlayColor: Color(0x33ffb43a), thumbShape: RoundSliderThumbShape(enabledThumbRadius: 13)),
            child: Slider(value: value, semanticFormatterCallback: (v) => '$label ${(v * 100).round()}%', onChanged: set, onChangeEnd: (_) => done?.call()),
          ),
        ),
      ]);
}

class OptionsWindow extends StatefulWidget {
  const OptionsWindow({super.key});
  @override
  State<OptionsWindow> createState() => _OptionsWindowState();
}

class _OptionsWindowState extends State<OptionsWindow> {
  String _tab = 'sound';
  @override
  Widget build(BuildContext context) => Win(
        title: 'Options',
        suit: 3,
        top: (_) => Seg<String>(label: 'Section', value: _tab, of: const [('sound', 'Sound'), ('picture', 'Picture'), ('comfort', 'Comfort')], pick: (v) => setState(() => _tab = v)),
        body: (_) {
          final s = store.settings;
          Widget demo(List<Widget> cards) => ExcludeSemantics(child: Center(child: FittedBox(fit: BoxFit.scaleDown, clipBehavior: Clip.none, child: Row(children: [for (final c in cards) Padding(padding: const EdgeInsets.symmetric(horizontal: 4), child: c)]))));
          return switch (_tab) {
            'sound' => [
                _Slide('Sound effects', s.sound, (v) => store.change((x) => x.sound = v), done: () => Audio.play('chips')),
                _Slide('Music', s.ambience, (v) => store.change((x) => x.ambience = v)),
                _Toggle('Vibration', s.haptics, (v) => store.change((x) => x.haptics = v)),
              ],
            'picture' => [
                demo([for (final (i, (e, r, u)) in const [('gilt', 13, 1), ('prism', 12, 2), ('chrome', 14, 0), ('live', 11, 3)].indexed) CardView(PlayCard(7300 + i, r, u, e), width: 62)]),
                _Row('Effects', Seg<String>(label: 'Effects', value: s.effects, of: const [('low', 'Low'), ('medium', 'Medium'), ('high', 'High')], pick: (v) => store.change((x) => x
                      ..effects = v
                      ..auto = false))),
                Say(s.auto ? 'Set by itself to suit this phone. Low is easiest on the battery.' : 'Low is easiest on the battery.', size: 15, color: Ink.dim),
                _Row('Scoring speed', Seg<double>(label: 'Scoring speed', value: s.speed, of: const [(0.7, 'Relaxed'), (1, '1×'), (2, '2×'), (4, '4×')], pick: (v) => store.change((x) => x.speed = v))),
              ],
            _ => [
                demo([for (var u = 0; u < 4; u++) CardView(PlayCard(7400 + u, 14, u), width: 62)]),
                _Toggle('High-contrast suits', s.contrast, (v) => store.change((x) => x.contrast = v), note: 'Darker inks and bigger ranks'),
                _Row('Text size', Seg<double>(label: 'Text size', value: s.text, of: const [(1, '100%'), (1.25, '125%'), (1.5, '150%')], pick: (v) => store.change((x) => x.text = v))),
                _Toggle('Animation', s.motion, (v) => store.change((x) => x.motion = v)),
                _Toggle('Flashes', s.flashes, (v) => store.change((x) => x.flashes = v)),
                _Slide('Screen shake', s.shake, (v) => store.change((x) => x.shake = v)),
              ],
          };
        },
      );
}

/* ---------- starting a run ---------- */

class DeckWindow extends StatefulWidget {
  const DeckWindow({super.key});
  @override
  State<DeckWindow> createState() => _DeckWindowState();
}

class _DeckWindowState extends State<DeckWindow> {
  String _deck = 'midnight';
  @override
  Widget build(BuildContext context) => Win(
        title: 'Choose a deck',
        suit: 0,
        body: (_) {
          final saved = store.savedRun;
          return [
            LayoutBuilder(builder: (_, box) {
              final w = math.min(78.0, box.maxWidth / 5 - 7);
              return Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                for (final (i, d) in decks.keys.indexed)
                  Press(
                    label: '${decks[d]!.name}. ${decks[d]!.desc}',
                    selected: d == _deck,
                    onTap: () {
                      if (d == _deck) return;
                      Audio.play('deal');
                      Audio.buzz(0);
                      setState(() => _deck = d);
                    },
                    child: Dealt(
                      i: i,
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 260),
                        curve: Curves.easeOutBack,
                        margin: EdgeInsets.only(top: d == _deck ? 0 : 16, bottom: d == _deck ? 16 : 0),
                        foregroundDecoration: BoxDecoration(borderRadius: BorderRadius.circular(w * 0.1), border: Border.all(color: d == _deck ? Ink.amber : const Color(0x00000000), width: 3), color: d == _deck ? null : const Color(0x550b0d14)),
                        child: BackView(d, width: w),
                      ),
                    ),
                  ),
              ]);
            }),
            Text(decks[_deck]!.name, textAlign: TextAlign.center, style: show(25, color: Ink.cream)),
            Rich(decks[_deck]!.desc, size: 18, align: TextAlign.center),
            if (saved != null) Say('Starting a new run replaces your saved run in district ${districtOf(saved.st.round)}.', color: Ink.amber, align: TextAlign.center),
          ];
        },
        foot: (_) => Btn('Start run', () {
          closeWindows();
          store.startRun(_deck);
        }, tone: Tone.go, big: true),
      );
}

/// Time until the next daily challenge, which starts at 00:00 UTC.
class _Countdown extends StatefulWidget {
  const _Countdown();
  @override
  State<_Countdown> createState() => _CountdownState();
}

class _CountdownState extends State<_Countdown> {
  static const _day = 86400000;
  int _ms() => _day - DateTime.now().millisecondsSinceEpoch % _day;
  late int _left = _ms();
  Timer? _t;
  @override
  void initState() {
    super.initState();
    _t = Timer.periodic(const Duration(seconds: 1), (_) {
      final now = _ms();
      if (now > _left) unawaited(store.loadDaily());
      setState(() => _left = now);
    });
  }

  @override
  void dispose() {
    _t?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final n = _left ~/ 1000;
    String two(int v) => '$v'.padLeft(2, '0');
    return Text('Next challenge in ${two(n ~/ 3600)}:${two(n ~/ 60 % 60)}:${two(n % 60)}', style: ink(17, w: FontWeight.w700, color: Ink.amber));
  }
}

class DailyWindow extends StatefulWidget {
  const DailyWindow({super.key});
  @override
  State<DailyWindow> createState() => _DailyWindowState();
}

class _DailyWindowState extends State<DailyWindow> {
  bool _sure = false;
  @override
  void initState() {
    super.initState();
    SchedulerBinding.instance.addPostFrameCallback((_) => unawaited(store.loadDaily()));
  }

  @override
  Widget build(BuildContext context) => Win(
        title: 'Daily challenge',
        suit: 2,
        body: (_) {
          final d = store.daily;
          if (d == null) return const [Say("Loading today's challenge. A sleeping server can take a minute.", color: Ink.dim)];
          return [
            Row(children: [
              BackView(d.deck, width: 78),
              const SizedBox(width: 14),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(decks[d.deck]!.name, style: show(23, color: Ink.cream)),
                  const Say('Everyone plays the same run today, and your best attempt counts.', size: 16),
                  const SizedBox(height: 4),
                  const _Countdown(),
                ]),
              ),
            ]),
            if (_sure) const Say('This replaces your saved run. Press again to go ahead.', color: Ink.amber),
            Btn(_sure ? 'Replace it and play' : d.mine != null ? 'Try again' : "Play today's run", () {
              if (store.savedRun != null && !_sure) return setState(() => _sure = true);
              closeWindows();
              store.startRun(d.deck, d);
            }, tone: Tone.go, big: true),
            if (d.mine case final m?) Say('Your best: place ${m.place}, district ${districtOf(m.round)}, ${fmt(m.total)} points', color: Ink.mint),
            if (d.rows.isEmpty) const Say("Nobody has finished today's run yet. Yours could be the first name on the board.", color: Ink.dim),
            for (final (i, r) in d.rows.indexed)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 7),
                decoration: BoxDecoration(color: r.you ? const Color(0x33ffb43a) : const Color(0x880a0d15), borderRadius: BorderRadius.circular(11), border: Border.all(color: r.you ? Ink.amber : Ink.line)),
                child: Row(children: [
                  SizedBox(width: 30, child: Text('${i + 1}', textAlign: TextAlign.center, style: show(19, color: i == 0 ? Ink.amber : i == 1 ? const Color(0xffcfd8e6) : i == 2 ? const Color(0xffd8935a) : Ink.dim))),
                  const SizedBox(width: 6),
                  Avatar(r.name, r.avatar),
                  const SizedBox(width: 9),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(r.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: ink(18, w: FontWeight.w700)),
                      Text(r.won ? 'Won' : 'District ${districtOf(r.round)}, table ${slotOf(r.round) + 1}', style: ink(15, color: Ink.dim)),
                    ]),
                  ),
                  Text(fmt(r.total), style: ink(18, w: FontWeight.w700, color: Ink.cream)),
                ]),
              ),
          ];
        },
      );
}

/* ---------- account ---------- */

const _g = [
  ('M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z', Color(0xffEA4335)),
  ('M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z', Color(0xff4285F4)),
  ('M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z', Color(0xffFBBC05)),
  ('M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z', Color(0xff34A853)),
];

class _GoogleMark extends CustomPainter {
  const _GoogleMark();
  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 48);
    for (final (d, c) in _g) {
      canvas.drawPath(svgPath(d), Paint()..color = c);
    }
  }

  @override
  bool shouldRepaint(_GoogleMark old) => false;
}

/// Opens Google in the phone's own browser. Google does not allow sign-in inside apps' own web views.
class GoogleButton extends StatelessWidget {
  const GoogleButton({super.key});
  @override
  Widget build(BuildContext context) => Press(
        label: 'Sign in with Google',
        onTap: () async {
          try {
            if (await launchUrl(store.beginSignIn(), mode: LaunchMode.externalApplication)) return;
          } catch (_) {/* told below */}
          store.toast('No browser could be opened', true);
        },
        child: Container(
          height: 50,
          decoration: BoxDecoration(color: const Color(0xffffffff), borderRadius: BorderRadius.circular(12)),
          child: Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            const CustomPaint(size: Size.square(22), painter: _GoogleMark()),
            const SizedBox(width: 11),
            Flexible(child: FittedBox(fit: BoxFit.scaleDown, child: Text('Sign in with Google', style: ink(19, color: const Color(0xff1f1f1f))))),
          ]),
        ),
      );
}

class _NameForm extends StatefulWidget {
  const _NameForm({required this.verb, required this.done});
  final String verb;
  final VoidCallback done;
  @override
  State<_NameForm> createState() => _NameFormState();
}

class _NameFormState extends State<_NameForm> {
  late final TextEditingController _name = TextEditingController(text: store.me?.name ?? '');
  bool _busy = false;
  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _go() async {
    if (_name.text.trim().isEmpty || _busy) return;
    FocusScope.of(context).unfocus();
    setState(() => _busy = true);
    final ok = await store.saveName(_name.text.trim());
    if (!mounted) return;
    setState(() => _busy = false);
    if (ok) widget.done();
  }

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(store.me == null ? 'Play as a guest' : 'Player name', style: ink(17, color: Ink.dim)),
        const SizedBox(height: 5),
        Row(children: [
          Expanded(child: Field(controller: _name, hint: 'Your name', max: 16, label: 'Your name', changed: () => setState(() {}), done: _go)),
          const SizedBox(width: 8),
          SizedBox(width: 104, child: Btn(_busy ? 'Wait' : widget.verb, _name.text.trim().isEmpty || _busy ? null : _go, tone: Tone.go, big: true)),
        ]),
      ]);
}

class JoinWindow extends StatelessWidget {
  const JoinWindow({super.key, required this.why, required this.done});
  final String why;
  final VoidCallback done;
  @override
  Widget build(BuildContext context) => _WhenSignedIn(
        done: done,
        child: Win(
          title: 'Who is playing?',
          suit: 1,
          body: (_) => [
            Say(why),
            if (store.google) ...[
              const GoogleButton(),
              const Say('Google shares your name and picture. We do not ask for your email.', size: 15, color: Ink.dim),
              const Say('or', align: TextAlign.center, color: Ink.dim),
            ],
            _NameForm(verb: 'Continue', done: done),
          ],
        ),
      );
}

/// Moves on by itself when the browser comes back with a finished sign-in.
class _WhenSignedIn extends StatefulWidget {
  const _WhenSignedIn({required this.done, required this.child});
  final VoidCallback done;
  final Widget child;
  @override
  State<_WhenSignedIn> createState() => _WhenSignedInState();
}

class _WhenSignedInState extends State<_WhenSignedIn> {
  bool _moved = false;
  @override
  void initState() {
    super.initState();
    store.addListener(_look);
  }

  @override
  void dispose() {
    store.removeListener(_look);
    super.dispose();
  }

  void _look() {
    if (_moved || store.me == null || store.me!.guest || !mounted) return;
    _moved = true;
    widget.done();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}

class ProfileWindow extends StatefulWidget {
  const ProfileWindow({super.key});
  @override
  State<ProfileWindow> createState() => _ProfileWindowState();
}

class _ProfileWindowState extends State<ProfileWindow> {
  Profile? _p;
  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  Future<void> _load() async {
    if (store.me == null) return;
    try {
      final p = Profile.fromJson(await store.api.call('/api/profile'));
      if (mounted) setState(() => _p = p);
    } on ApiError catch (e) {
      store.toast(e.message, true);
    }
  }

  Future<void> _out() async {
    if (await store.leaveAccount(delete: false) && mounted) closeWindows();
  }

  Widget _stat(String name, Widget value) => Expanded(
        child: Container(
          padding: const EdgeInsets.all(9),
          decoration: BoxDecoration(color: const Color(0x990a0d15), borderRadius: BorderRadius.circular(11), border: Border.all(color: Ink.line)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(name, style: ink(15, color: Ink.dim)), SizedBox(height: 32, child: Align(alignment: Alignment.centerLeft, child: value))]),
        ),
      );

  Widget _rate(String name, int won, int of) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [Expanded(child: Text(name, style: ink(18, w: FontWeight.w700))), Text(of == 0 ? 'No matches yet' : '$won won of $of', style: ink(16, color: Ink.dim))]),
        const SizedBox(height: 5),
        ClipRRect(
          borderRadius: BorderRadius.circular(5),
          child: Container(height: 9, color: Ink.well, alignment: Alignment.centerLeft, child: AnimatedFractionallySizedBox(duration: const Duration(milliseconds: 700), curve: Curves.easeOutCubic, widthFactor: of == 0 ? 0 : won / of, child: Container(color: Ink.amber))),
        ),
      ]);

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: store,
        builder: (context, _) {
          final me = store.me;
          if (me == null) return JoinWindow(why: 'Keep your results and play against other people.', done: () {});
          final style = show(24, color: Ink.cream);
          return Win(
            title: 'Your profile',
            suit: 1,
            body: (_) => [
              Row(children: [
                Container(padding: const EdgeInsets.all(5), decoration: BoxDecoration(shape: BoxShape.circle, color: Ink.cream, border: Border.all(color: Ink.red, width: 5)), child: Avatar(me.name, me.avatar, size: 64)),
                const SizedBox(width: 14),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(me.name, style: show(26, color: Ink.cream)), Text(me.guest ? 'Guest on this phone' : 'Signed in with Google', style: ink(16, color: Ink.dim))])),
              ]),
              _NameForm(verb: 'Save', done: () => store.toast('Name saved')),
              Row(children: [_stat('Runs finished', Count((_p?.runs ?? 0).toDouble(), fmt, ms: 900, style: style)), const SizedBox(width: 8), _stat('Runs won', Count((_p?.wins ?? 0).toDouble(), fmt, ms: 900, style: style))]),
              Row(children: [
                _stat('Best district', (_p?.bestRound ?? 0) == 0 ? Text('None', style: style) : Count(districtOf(_p!.bestRound).toDouble(), fmt, ms: 900, style: style)),
                const SizedBox(width: 8),
                _stat('Best hand', Count(_p?.bestHand ?? 0, fmt, ms: 900, style: style)),
              ]),
              _rate('Versus', _p?.versusWon ?? 0, _p?.versusPlayed ?? 0),
              _rate('Co-op', _p?.coopWon ?? 0, _p?.coopPlayed ?? 0),
              if (me.guest && store.google) ...[const Say('Sign in to keep your results on every device.', color: Ink.dim), const GoogleButton()],
              Acts([
                Btn('Sign out', () => unawaited(_out()), tone: Tone.quiet),
                Btn('Delete account', () => _swap(const DeleteWindow()), tone: Tone.quiet),
              ]),
            ],
          );
        },
      );
}

class DeleteWindow extends StatelessWidget {
  const DeleteWindow({super.key});
  @override
  Widget build(BuildContext context) => Win(
        title: 'Delete account?',
        suit: 1,
        body: (_) => [
          const Say('This removes your name, results and board entries from the server. It cannot be undone.'),
          Acts([
            Btn('Delete account', () async {
              if (await store.leaveAccount(delete: true)) closeWindows();
            }, tone: Tone.red, big: true),
            Btn('Keep it', _close, tone: Tone.quiet, big: true),
          ]),
        ],
      );
}
