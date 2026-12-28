import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/scheduler.dart';
import 'package:material_ui/material_ui.dart' hide Ink;

import '../app.dart';
import '../art/cards.dart';
import '../rules/engine.dart';
import '../rules/hands.dart';
import '../theme.dart';
import 'kit.dart';
import 'windows.dart';

void _goOnline() {
  if (store.me == null) {
    unawaited(openWindow(JoinWindow(why: 'Pick a name so other players know who you are.', done: () {
      closeWindows();
      store.goOnline();
    })));
  } else {
    store.goOnline();
  }
}

class HomeScreen extends StoreView {
  HomeScreen({super.key});
  @override
  Widget build(BuildContext context) {
    final saved = store.savedRun;
    final me = store.me;
    final items = [
      if (saved != null) (0, 'Continue', 'District ${districtOf(saved.st.round)}${saved.run.day != null ? ', daily' : ''}', store.resumeRun),
      (1, 'New run', 'Play alone, 8 districts', () => unawaited(openWindow(const DeckWindow()))),
      (3, 'Play online', '2 to 8 players', _goOnline),
      (2, 'Daily challenge', 'One run, one leaderboard', () => unawaited(openWindow(const DailyWindow()))),
    ];
    return Stack(children: [
      const Positioned.fill(child: ExcludeSemantics(child: CardTower())),
      const Positioned.fill(child: IgnorePointer(child: DecoratedBox(decoration: BoxDecoration(gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, stops: [0, 0.22, 0.5, 1], colors: [Color(0xaa07060f), Color(0x0007060f), Color(0x2207060f), Color(0xee07060f)]))))),
      Positioned.fill(
        child: MediaQuery(
          data: MediaQuery.of(context).copyWith(textScaler: scaleOf(context, 1.3)),
          child: SafeArea(
            minimum: const EdgeInsets.fromLTRB(18, 10, 18, 16),
            child: LayoutBuilder(
              builder: (_, box) => SingleChildScrollView(
                child: ConstrainedBox(
                  constraints: BoxConstraints(minHeight: box.maxHeight),
                  child: Center(
                    child: ConstrainedBox(
                      constraints: BoxConstraints(maxWidth: 440, minHeight: box.maxHeight),
                      child: Column(mainAxisAlignment: MainAxisAlignment.spaceBetween, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                        Column(children: [
                          Row(mainAxisAlignment: MainAxisAlignment.end, children: [
                            Press(
                              label: me == null ? 'Sign in' : 'Profile: ${me.name}',
                              onTap: () => unawaited(openWindow(const ProfileWindow())),
                              child: Container(
                                height: 46,
                                padding: const EdgeInsets.symmetric(horizontal: 9),
                                decoration: panelBox(radius: 23),
                                child: Row(mainAxisSize: MainAxisSize.min, children: [
                                  if (me == null) const Icon(Icons.person_rounded, color: Ink.dim) else Avatar(me.name, me.avatar, size: 30),
                                  const SizedBox(width: 8),
                                  ConstrainedBox(constraints: const BoxConstraints(maxWidth: 150), child: Text(me?.name ?? 'Sign in', maxLines: 1, overflow: TextOverflow.ellipsis, style: ink(17, w: FontWeight.w700))),
                                  const SizedBox(width: 5),
                                ]),
                              ),
                            ),
                          ]),
                          SizedBox(height: math.max(8, box.maxHeight * 0.035)),
                          const Logo(),
                        ]),
                        Padding(
                          padding: const EdgeInsets.only(top: 40),
                          child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                            for (final (i, (s, name, note, go)) in items.indexed) Dealt(i: i + 3, child: _Item(suit: s, name: name, note: note, go: go, first: i == 0)),
                            const SizedBox(height: 3),
                            Dealt(
                              i: 7,
                              child: Acts([
                                Btn('How to play', () => unawaited(openWindow(const HelpWindow())), tone: Tone.quiet, big: true),
                                Btn('Options', () => unawaited(openWindow(const OptionsWindow())), tone: Tone.quiet, big: true),
                              ]),
                            ),
                          ]),
                        ),
                      ]),
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    ]);
  }
}

/// A menu entry dressed as the edge of a playing card.
class _Item extends StatelessWidget {
  const _Item({required this.suit, required this.name, required this.note, required this.go, required this.first});
  final int suit;
  final String name;
  final String note;
  final VoidCallback go;
  final bool first;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 9),
        child: Press(
          label: '$name. $note',
          onTap: go,
          child: Container(
            constraints: const BoxConstraints(minHeight: 60),
            padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 7),
            decoration: BoxDecoration(
              gradient: LinearGradient(colors: first ? const [Color(0xffffe9b8), Color(0xffffc65c)] : const [Color(0xfffffbf0), Color(0xffeee2cb)]),
              borderRadius: BorderRadius.circular(13),
              border: Border.all(color: Ink.suits[suit], width: 1.5),
              boxShadow: const [BoxShadow(color: Color(0x99000000), offset: Offset(0, 4), blurRadius: 5)],
            ),
            child: Row(children: [
              SuitMark(suit, size: 29, color: Ink.suits[suit]),
              const SizedBox(width: 14),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.center, mainAxisSize: MainAxisSize.min, children: [
                  Text(name, style: show(23, color: const Color(0xff1b1526))),
                  Text(note, style: ink(15.5, color: const Color(0xff5d5368))),
                ]),
              ),
              Icon(Icons.chevron_right_rounded, color: Ink.suits[suit]),
            ]),
          ),
        ),
      );
}

/// The game's name. The dot of the i is a beating heart, so the letter itself is drawn without one.
class Logo extends StatelessWidget {
  const Logo({super.key, this.size = 76});
  final double size;
  @override
  Widget build(BuildContext context) => Semantics(
        header: true,
        label: 'Wildstack',
        excludeSemantics: true,
        child: FittedBox(
          fit: BoxFit.scaleDown,
          child: AnimatedBuilder(
            animation: Clock.i,
            builder: (_, _) => CustomPaint(size: Size(size * 5.95, size * 1.45), painter: _LogoPainter(Clock.i.t, size)),
          ),
        ),
      );
}

class _LogoPainter extends CustomPainter {
  _LogoPainter(this.t, this.size);
  final double t;
  final double size;
  static final Map<String, TextPainter> _cache = {};
  TextPainter _word(String s, Paint Function(Size) fill, String key) => _cache['$key$size'] ??= () {
        TextPainter make(TextStyle st) => TextPainter(text: TextSpan(text: s, style: st), textDirection: TextDirection.ltr, textScaler: TextScaler.noScaling)..layout();
        final base = TextStyle(fontFamily: 'Shrikhand', fontSize: size, height: 1.2);
        final m = make(base);
        final p = make(base.copyWith(foreground: fill(m.size)));
        m.dispose();
        return p;
      }();

  @override
  void paint(Canvas canvas, Size box) {
    Paint solid(int c) => Paint()..color = Color(c);
    Paint grade(Size s, List<Color> c) => Paint()..shader = LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: c, stops: const [0.2, 0.55, 0.9]).createShader(Offset.zero & s);
    canvas.rotate(-0.05);
    canvas.translate(size * 0.10, size * 0.22);
    var x = 0.0;
    for (final (i, (word, key, side, colors)) in const [
      ('W\u0131ld', 'a', 0xff7d1410, [Color(0xfffff6df), Color(0xffffd9a8), Color(0xffff6a4d)]),
      ('stack', 'b', 0xff7a3b00, [Color(0xfffff0b8), Color(0xffffc443), Color(0xffff8f1f)]),
    ].indexed) {
      final face = _word(word, (s) => grade(s, colors), '$key.f');
      final edge = _word(word, (_) => solid(side), '$key.e');
      final dark = _word(word, (_) => solid(0xff0b0710), '$key.d');
      final y = math.sin(t * 1.3 + i * 1.4) * 2;
      for (var k = 9; k > 0; k--) {
        (k > 7 ? dark : edge).paint(canvas, Offset(x, y + k * size * 0.0125));
      }
      face.paint(canvas, Offset(x, y));
      if (i == 0) {
        final beat = 1 + 0.13 * math.pow(math.max(0, math.sin(t * 3.4)), 6);
        final w = TextPainter(text: TextSpan(text: 'W', style: TextStyle(fontFamily: 'Shrikhand', fontSize: size)), textDirection: TextDirection.ltr)..layout();
        final at = Offset(x + w.width + size * 0.235, y + size * 0.265);
        w.dispose();
        paintSuit(canvas, 1, at + Offset(0, size * 0.04), size * 0.31 * beat, const Color(0xff7d1410));
        paintSuit(canvas, 1, at, size * 0.31 * beat, const Color(0xffff4a3d));
      }
      x += face.width - size * 0.02;
    }
  }

  @override
  bool shouldRepaint(_LogoPainter old) => true;
}

/// Cards winding upwards in a slow spiral, inside two rings of neon. Drawn in 3D with ordinary canvas transforms.
class CardTower extends StatefulWidget {
  const CardTower({super.key});
  @override
  State<CardTower> createState() => _CardTowerState();
}

class _CardTowerState extends State<CardTower> with SingleTickerProviderStateMixin {
  final ValueNotifier<double> _t = ValueNotifier(0);
  late final Ticker _ticker = createTicker((now) {
    if (!Look.motion) {
      if (_t.value < 100) _t.value = 100;
      return;
    }
    final v = now.inMicroseconds / 1e6;
    if (Look.effects == 'low' && v - _t.value < 1 / 32) return;
    _t.value = v;
  });
  @override
  void initState() {
    super.initState();
    _ticker.start();
  }

  @override
  void dispose() {
    _ticker.dispose();
    _t.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => RepaintBoundary(child: CustomPaint(painter: _TowerPainter(_t), size: Size.infinite));
}

class _TowerPainter extends CustomPainter {
  _TowerPainter(this.time) : super(repaint: time);
  final ValueNotifier<double> time;
  static const _finish = {4: 'gilt', 11: 'chrome', 17: 'prism', 24: 'gilt', 29: 'echo'};
  static final List<PlayCard> _cards = [for (var i = 0; i < 34; i++) PlayCard(7500 + i, 2 + (i * 5 + 12) % 13, i * 3 % 4, _finish[i])];

  void _ring(Canvas c, Offset at, double r, Color color, double t, bool front, double turn) {
    final rect = Rect.fromCenter(center: at, width: r * 2, height: r * 0.62);
    final from = front ? 0.0 : math.pi;
    Paint pen(double w, Color k) => Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = w
      ..color = k;
    c.drawArc(rect, from, math.pi, false, pen(15, color.withValues(alpha: 0.08)));
    c.drawArc(rect, from, math.pi, false, pen(8, color.withValues(alpha: 0.20)));
    c.drawArc(rect, from, math.pi, false, pen(2.6, Color.lerp(color, const Color(0xffffffff), 0.55)!));
    for (var i = 0; i < 24; i++) {
      final a = i / 24 * 2 * math.pi + t * turn;
      if ((math.sin(a) >= 0) != front) continue;
      final p = at + Offset(math.cos(a) * r, math.sin(a) * r * 0.31);
      final on = (i + (t * 9).floor()) % 4 == 0;
      if (on) c.drawCircle(p, 6, Paint()..color = const Color(0x44ffe6b0));
      c.drawCircle(p, 2.6, Paint()..color = on ? const Color(0xfffff3d0) : const Color(0x88ffb43a));
    }
  }

  @override
  void paint(Canvas canvas, Size size) {
    final t = time.value;
    final w = math.min(size.width, 560.0);
    final cx = size.width / 2;
    final unit = w * 0.215 / 100;
    final radius = w * 0.31;
    final hub = Offset(cx, size.height * 0.45);
    _ring(canvas, hub - Offset(0, size.height * 0.13), w * 0.47, const Color(0xffff3d6e), t, false, 0.25);
    _ring(canvas, hub + Offset(0, size.height * 0.15), w * 0.52, const Color(0xff2fb4ff), t, false, -0.2);
    final n = Look.effects == 'low' ? 20 : _cards.length;
    final list = <(double z, int i, double a, double y, double e)>[];
    for (var i = 0; i < n; i++) {
      final e = Curves.easeOutCubic.transform(((t - 0.15 - i * 0.035) / 0.9).clamp(0.0, 1.0));
      if (e <= 0) continue;
      final u = (i / n + t * 0.012) % 1.0;
      final a = i * 0.82 + t * 0.28 + (1 - e) * 4;
      list.add((math.cos(a), i, a, (0.5 - u) * size.height * 1.12, e));
    }
    list.sort((p, q) => p.$1.compareTo(q.$1));
    var slot = 100;
    for (final (z, i, a, y, e) in list) {
      final r = radius * (1 + (1 - e) * 3.2);
      final near = 1 / (1 - z * 0.26);
      // Now and then a wave of flips runs up through the tower.
      final wave = ((t * 0.16 - i / n * 0.22) % 1.0) / 0.10;
      final flip = wave < 1 ? Curves.easeInOut.transform(wave) * 2 * math.pi : 0.0;
      canvas.save();
      canvas.translate(cx + math.sin(a) * r * near, hub.dy + y * (0.9 + 0.1 * near) + math.cos(a) * 22);
      canvas.scale(unit * near);
      canvas.transform((Matrix4.identity()
            ..setEntry(3, 2, 0.0017)
            ..rotateX(-0.12)
            ..rotateY(-a * 1.0 + flip)
            ..rotateZ(math.sin(i * 2.4) * 0.13))
          .storage);
      final face = math.cos(a - flip) > 0;
      canvas.translate(-50, -70);
      if (face) {
        paintCard(canvas, _cards[i], time: t, tilt: Offset(math.sin(a), 0.2), slot: slot++, gloss: 0.12);
      } else {
        drawCardImage(canvas, CardImages.back());
      }
      final shade = ((1 - z) * 0.33 + (y.abs() / size.height) * 0.35).clamp(0.0, 0.72);
      canvas.drawRRect(cardShape, Paint()..color = Color.fromRGBO(9, 6, 20, shade));
      canvas.restore();
    }
    _ring(canvas, hub - Offset(0, size.height * 0.13), w * 0.47, const Color(0xffff3d6e), t, true, 0.25);
    _ring(canvas, hub + Offset(0, size.height * 0.15), w * 0.52, const Color(0xff2fb4ff), t, true, -0.2);
  }

  @override
  bool shouldRepaint(_TowerPainter old) => false;
}
