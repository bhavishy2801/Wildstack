import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/scheduler.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter/widgets.dart';

import '../app.dart';
import '../art/cards.dart';
import '../audio.dart';
import '../format.dart';
import '../fx/fx.dart';
import '../fx/spring.dart';
import '../fx/stage.dart';
import '../rules/engine.dart';
import '../rules/hands.dart';
import '../theme.dart';

const _maxLean = Motion.dragTilt * math.pi / 180;

enum _Exit { none, discard, deck, burst }

class _Body {
  _Body(this.card, Offset at, double angle) : x = Spring(at.dx, Springs.position), y = Spring(at.dy, Springs.position), r = Spring(angle, Springs.rotation);
  PlayCard card;
  final Spring x, y, r;
  final Spring s = Spring(1, Springs.scale);
  final Spring tx = Spring(0, Springs.tilt);
  final Spring ty = Spring(0, Springs.tilt);

  /// 0 shows the back, 1 the face.
  double flip = 0;
  double wait = 0;
  double gone = 0;
  _Exit exit = _Exit.none;
  bool dim = false;
  bool lit = false;
  bool jammed = false;
}

/// Every playing card on the table, drawn by one painter and moved by springs.
/// A card can be interrupted at any moment, because each frame only asks where it should be heading.
class CardField extends StatefulWidget {
  const CardField({super.key, required this.show});

  /// Whether the hand is on the table at all.
  final bool show;

  static double cardWidth(Size felt) => math.min(math.min(felt.width * 0.222, 108), felt.height * 0.36 / 1.4);

  /// Room the hand needs at the bottom of the felt.
  static double handHeight(Size felt) => cardWidth(felt) * 1.4 + 44;

  @override
  State<CardField> createState() => CardFieldState();
}

class CardFieldState extends State<CardField> with SingleTickerProviderStateMixin {
  final Map<int, _Body> _live = {};
  final List<_Body> _out = [];
  final ValueNotifier<int> _frame = ValueNotifier(0);
  late final Ticker _ticker = createTicker(_tick);
  Duration _last = Duration.zero;
  double _time = 0;
  Size _size = Size.zero;
  int _table = -1;
  int? _drag;
  Offset _finger = Offset.zero;
  Offset _grab = Offset.zero;
  double _dragV = 0;
  bool _settled = false;

  double get cw => CardField.cardWidth(_size);
  double get ch => cw * 1.4;
  int get count => _live.length;

  /// A point on card [id] that no other card covers: its left edge.
  Offset grip(int id) {
    final b = _live[id]!;
    return Offset(b.x.x - cw / 2 + 8, b.y.x);
  }

  @override
  void initState() {
    super.initState();
    store.addListener(_sync);
    Stage.cardRect = _rect;
    Stage.kick = _kick;
    _ticker.start();
  }

  @override
  void didUpdateWidget(CardField oldWidget) {
    super.didUpdateWidget(oldWidget);
    _sync();
  }

  @override
  void dispose() {
    store.removeListener(_sync);
    if (Stage.cardRect == _rect) {
      Stage.cardRect = null;
      Stage.kick = null;
    }
    _ticker.dispose();
    _frame.dispose();
    super.dispose();
  }

  RenderBox? get _box => context.findRenderObject() as RenderBox?;
  Rect? _rect(int id) {
    final b = _live[id];
    final box = _box;
    if (b == null || box == null || !box.attached) return null;
    return Rect.fromCenter(center: box.localToGlobal(Offset(b.x.x, b.y.x)), width: cw, height: ch);
  }

  void _kick(int id, double power) {
    final b = _live[id];
    if (b == null || !Look.motion) return;
    b.s.v += 6.5 * power;
    b.r.v += (id.isEven ? 1 : -1) * 2.6 * power;
    b.y.v -= 260 * power;
    _settled = false;
  }

  Offset get _deck {
    final r = Spots.of('deck');
    final box = _box;
    if (r == null || box == null || !box.attached) return Offset(_size.width + cw, _size.height);
    return box.globalToLocal(r.center);
  }

  /// Compare the cards on screen with the ones that should be there.
  void _sync() {
    if (!mounted || _size.isEmpty) return;
    _settled = false;
    final st = store.st;
    if (_table != store.table) {
      _table = store.table;
      _live.clear();
      _out.clear();
      _drag = null;
    }
    final want = widget.show && st != null ? store.order : const <int>[];
    final keep = want.toSet();
    final pb = store.play;
    var gone = 0;
    for (final id in _live.keys.toList()) {
      final broken = pb?.shattered.contains(id) ?? false;
      if (keep.contains(id) && !broken) continue;
      final b = _live.remove(id)!;
      if (_drag == id) _drag = null;
      if (!Look.motion) continue;
      b
        ..exit = broken ? _Exit.burst : (st != null && (st.phase == 'play' || st.phase == 'wait')) ? _Exit.discard : _Exit.deck
        ..wait = broken ? 0 : gone++ * Motion.discardGap
        ..gone = 0;
      _out.add(b);
    }
    var fresh = 0;
    for (final id in want) {
      final card = st!.find(id);
      if (card == null || (pb?.shattered.contains(id) ?? false)) continue;
      final b = _live[id];
      if (b != null) {
        b.card = card;
        continue;
      }
      final n = _live[id] = _Body(card, Look.motion ? _deck : Offset(_size.width / 2, _size.height - ch / 2), Look.motion ? 0.7 : 0);
      if (Look.motion) {
        n
          ..wait = fresh * Motion.dealGap
          ..s.snap(0.6);
        if (fresh % 2 == 0) Future.delayed(Duration(milliseconds: (n.wait * 1000).round()), () => Audio.play('deal', fresh ~/ 2));
      } else {
        n.flip = 1;
      }
      fresh++;
    }
    _aim();
    if (!Look.motion) {
      for (final b in _live.values) {
        for (final s in [b.x, b.y, b.r, b.s, b.tx, b.ty]) {
          s.snap();
        }
      }
    }
    _frame.value++;
  }

  /// Give every card the place it should travel to.
  void _aim() {
    final st = store.st;
    if (st == null) return;
    final pb = store.play;
    final played = pb?.out.cards ?? const <int>[];
    final hand = [for (final id in store.order) if (_live.containsKey(id) && !played.contains(id)) id];
    final w = _size.width, h = _size.height;
    final n = hand.length;
    final gap = n < 2 ? 0.0 : math.min(cw * 0.94, (w - 20 - cw) / (n - 1));
    final low = pb != null && h < ch * 3.1 ? ch * 0.42 : 0.0;
    for (var i = 0; i < n; i++) {
      final b = _live[hand[i]]!;
      final u = n < 2 ? 0.0 : (i / (n - 1) - 0.5) * 2;
      final on = pb == null && store.sel.contains(hand[i]);
      b
        ..x.to = w / 2 + (i - (n - 1) / 2) * gap
        ..y.to = h - ch / 2 - 14 + u * u * 9 + low - (on ? math.min(32, ch * 0.27) : 0)
        ..r.to = u * 0.075
        ..s.to = 1
        ..dim = false
        ..lit = on
        ..jammed = isJammed(st, b.card);
      if (hand[i] == _drag) {
        b
          ..x.to = _finger.dx - _grab.dx
          ..y.to = _finger.dy - _grab.dy
          ..r.to = (_dragV * 0.00035).clamp(-_maxLean, _maxLean)
          ..s.to = 1.12
          ..x.spec = Springs.drag
          ..y.spec = Springs.drag;
      } else {
        b.x.spec = b.y.spec = Springs.position;
      }
    }
    final m = played.length;
    final wide = m < 2 ? 0.0 : math.min(cw * 1.1, (w - 16 - cw) / (m - 1));
    for (var i = 0; i < m; i++) {
      final b = _live[played[i]];
      if (b == null) continue;
      final scores = pb!.out.scoring.contains(played[i]);
      final on = scores && pb.part != 'gather';
      b
        ..x.spec = Springs.position
        ..y.spec = Springs.position
        ..x.to = w / 2 + (i - (m - 1) / 2) * wide
        ..y.to = math.max(ch * 0.5 + 62, math.min(h * 0.46, h - ch * 1.7)) - (on ? 9 : 0)
        ..r.to = 0
        ..s.to = 1
        ..dim = !scores && pb.part != 'gather'
        ..lit = false;
    }
  }

  void _tick(Duration now) {
    final dt = _last == Duration.zero ? 1 / 60 : ((now - _last).inMicroseconds / 1e6).clamp(0.0, 0.05);
    _last = now;
    if (_live.isEmpty && _out.isEmpty) return;
    final sway = Look.motion && Look.effects != 'low';
    if (!sway && _settled) return;
    _time += dt;
    _dragV *= math.exp(-dt * 12);
    _aim();
    var moving = _out.isNotEmpty || _drag != null;
    for (final b in _live.values) {
      if (b.wait > 0) {
        b.wait -= dt * math.max(1, Look.speed);
        moving = true;
        continue;
      }
      if (b.flip < 1) b.flip = math.min(1, b.flip + dt / Motion.flip);
      b
        ..tx.to = (b.x.v * 0.0011).clamp(-0.45, 0.45)
        ..ty.to = (-b.y.v * 0.0008).clamp(-0.35, 0.35);
      for (final s in [b.x, b.y, b.r, b.s, b.tx, b.ty]) {
        s.step(dt);
        if (s.v.abs() > 0.5 || (s.x - s.to).abs() > 0.4) moving = true;
      }
      if (b.flip < 1) moving = true;
    }
    for (final b in _out) {
      if (b.wait > 0) {
        b.wait -= dt;
        continue;
      }
      b.gone += dt / (b.exit == _Exit.burst ? 0.22 : Motion.leave);
      if (b.exit == _Exit.discard) {
        b
          ..x.to = _size.width + cw * 1.6
          ..y.to = b.y.x - 40
          ..r.to = 1.6;
      } else if (b.exit == _Exit.deck) {
        final d = _deck;
        b
          ..x.to = d.dx
          ..y.to = d.dy
          ..s.to = 0.5;
      }
      for (final s in [b.x, b.y, b.r, b.s]) {
        s.step(dt);
      }
    }
    _out.removeWhere((b) => b.gone >= 1);
    _settled = !moving;
    _frame.value++;
  }

  bool get _free => store.play == null && store.st != null && (store.st!.phase == 'play' || store.st!.phase == 'pack');

  /// Topmost card of the hand under the finger. Selected cards reach a little further down, to their old edge.
  int? hit(Offset p) {
    for (final id in store.order.reversed) {
      final b = _live[id];
      if (b == null || b.wait > 0) continue;
      final d = p - Offset(b.x.x, b.y.x);
      final c = math.cos(-b.r.x), s = math.sin(-b.r.x);
      final q = Offset(d.dx * c - d.dy * s, d.dx * s + d.dy * c);
      if (q.dx.abs() <= cw / 2 && q.dy >= -ch / 2 && q.dy <= ch / 2 + 16) return id;
    }
    return null;
  }

  void _tap(TapUpDetails d) {
    final id = hit(d.localPosition);
    if (id != null && _free) store.toggleCard(id);
  }

  void _down(DragStartDetails d) {
    final id = hit(d.localPosition);
    if (id == null || !_free) return;
    final b = _live[id]!;
    _drag = id;
    _finger = d.localPosition;
    _grab = d.localPosition - Offset(b.x.x, b.y.x);
    _settled = false;
    Audio.buzz(0);
  }

  void _move(DragUpdateDetails d) {
    final id = _drag;
    if (id == null) return;
    _finger = d.localPosition;
    _dragV = d.delta.dx * 60;
    final order = store.order;
    final n = order.length;
    if (n < 2) return;
    final gap = math.min(cw * 0.94, (_size.width - 20 - cw) / (n - 1));
    final at = (((_finger.dx - _grab.dx) - _size.width / 2) / gap + (n - 1) / 2).round().clamp(0, n - 1);
    final was = order.indexOf(id);
    if (at == was) return;
    store
      ..order = ([...order]
        ..removeAt(was)
        ..insert(at, id))
      ..sort = 'manual'
      ..bump();
    Audio.play('tick');
    Audio.buzz(0);
  }

  void _drop([DragEndDetails? _]) {
    _drag = null;
    _settled = false;
  }

  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (_, box) {
        final size = box.biggest;
        if (size != _size) {
          final first = _size.isEmpty;
          _size = size;
          _settled = false;
          if (first) WidgetsBinding.instance.addPostFrameCallback((_) => _sync());
        }
        return GestureDetector(
          behavior: HitTestBehavior.deferToChild,
          onTapUp: _tap,
          onPanStart: _down,
          onPanUpdate: _move,
          onPanEnd: _drop,
          onPanCancel: _drop,
          child: CustomPaint(size: size, painter: _FieldPainter(this)),
        );
      });
}

class _FieldPainter extends CustomPainter {
  _FieldPainter(this.f) : super(repaint: f._frame);
  final CardFieldState f;

  @override
  bool? hitTest(Offset position) => f.hit(position) != null;

  @override
  void paint(Canvas canvas, Size size) {
    final pb = store.play;
    final played = pb?.out.cards ?? const <int>[];
    var slot = 1;
    for (final id in store.order) {
      if (id != f._drag && !played.contains(id)) _card(canvas, f._live[id], id, slot++);
    }
    for (final id in played) {
      _card(canvas, f._live[id], id, slot++);
    }
    if (f._drag case final id?) _card(canvas, f._live[id], id, slot++);
    for (final b in f._out) {
      _card(canvas, b, b.card.id, slot++);
    }
  }

  void _card(Canvas c, _Body? b, int id, int slot) {
    if (b == null || (b.wait > 0 && b.exit == _Exit.none)) return;
    final cw = f.cw;
    final held = id == f._drag;
    final still = !Look.motion || Look.effects == 'low' || held || b.exit != _Exit.none;
    final phase = id * 1.7;
    final swayA = still ? 0.0 : math.sin(f._time * 1.1 + phase) * Motion.swayDeg * math.pi / 180;
    final swayY = still ? 0.0 : math.sin(f._time * 1.5 + phase * 1.3) * Motion.swayPx;
    var scale = cw / 100 * b.s.x;
    var alpha = 1.0;
    if (b.exit == _Exit.burst) {
      scale *= 1 + b.gone * 0.35;
      alpha = 1 - b.gone;
    } else if (b.exit != _Exit.none) {
      alpha = (1 - b.gone) * 3;
    }
    final tx = b.tx.x + (still ? 0 : math.sin(f._time * 0.8 + phase) * 0.12);
    final ty = b.ty.x + (still ? 0 : math.cos(f._time * 0.65 + phase) * 0.10);
    c.save();
    c.translate(b.x.x, b.y.x + swayY);
    c.rotate(b.r.x + swayA);
    c.scale(scale);
    // The shadow slides away from the middle of the table and grows as the card lifts.
    final lift = (b.s.x - 1).clamp(0.0, 0.4) * 60 + (b.lit ? 8 : 4);
    final side = (b.x.x / f._size.width - 0.5) * 10;
    c.save();
    c.scale(math.max(0.08, math.cos((1 - b.flip) * math.pi).abs()), 1);
    c.drawRRect(cardShape.shift(Offset(-50 + side, -70 + lift)), Paint()..color = Color.fromRGBO(0, 0, 0, 0.30 * alpha.clamp(0.0, 1.0)));
    c.restore();
    final turn = (1 - b.flip) * math.pi;
    c.transform((Matrix4.identity()
          ..setEntry(3, 2, 0.0022)
          ..rotateX(-ty)
          ..rotateY(tx + turn))
        .storage);
    c.translate(-50, -70);
    final fade = alpha < 0.99;
    if (fade) c.saveLayer((Offset.zero & cardSize).inflate(4), Paint()..color = Color.fromRGBO(0, 0, 0, alpha.clamp(0.0, 1.0)));
    if (b.flip < 0.5) {
      drawCardImage(c, CardImages.back(store.st?.deckId ?? 'midnight'));
    } else {
      if (b.lit) {
        c.drawRRect(cardShape.inflate(5), Paint()..color = const Color(0x55ffb43a));
        c.drawRRect(cardShape.inflate(2.5), Paint()..color = Ink.amber);
      }
      paintCard(c, b.card, time: f._time, tilt: Offset(tx * 2, ty * 2), jammed: b.jammed, dim: b.dim, slot: slot, gloss: held || b.lit ? 0.22 : 0.08);
    }
    if (fade) c.restore();
    c.restore();
  }

  /// Screen readers get one button for each card.
  @override
  SemanticsBuilderCallback get semanticsBuilder => (size) => [
        for (final id in store.order)
          if (f._live[id] case final b?)
            CustomPainterSemantics(
              key: ValueKey(id),
              rect: Rect.fromCenter(center: Offset(b.x.to, b.y.to), width: f.cw, height: f.ch),
              properties: SemanticsProperties(
                label: cardName(b.card) + (b.jammed ? ', jammed' : ''),
                button: true,
                selected: store.sel.contains(id),
                textDirection: ui.TextDirection.ltr,
                onTap: f._free ? () => store.toggleCard(id) : null,
              ),
            ),
      ];
  @override
  bool shouldRebuildSemantics(_FieldPainter old) => true;
  @override
  bool shouldRepaint(_FieldPainter old) => true;
}
