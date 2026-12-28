import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import '../art/cards.dart';
import '../theme.dart';

final _rnd = math.Random();
double _r(double a, double b) => a + _rnd.nextDouble() * (b - a);

/// Places on the screen that effects aim at. Widgets register a key; effects ask where it is right now.
abstract final class Spots {
  static final Map<String, GlobalKey> _keys = {};
  static GlobalKey key(String name) => _keys[name] ??= GlobalKey(debugLabel: name);
  static Rect? of(String name) {
    final box = _keys[name]?.currentContext?.findRenderObject();
    if (box is! RenderBox || !box.attached || !box.hasSize) return null;
    return box.localToGlobal(Offset.zero) & box.size;
  }
}

enum Bit { spark, ember, coin, shard, smoke, confetti, suit }

class _P {
  Bit kind = Bit.spark;
  double x = 0, y = 0, vx = 0, vy = 0, size = 0, life = 0, max = 1, g = 0, drag = 0, a = 0, spin = 0;
  int extra = 0;
  Color color = Ink.cream;
}

class _Ring {
  _Ring(this.at, this.size, this.color, this.max);
  final Offset at;
  final double size;
  final Color color;
  final double max;
  double t = 0;
}

/// Text or a comet that travels from one place to another.
class _Fly {
  _Fly(this.from, this.to, this.max, this.color, {this.text, this.s0 = 1, this.s1 = 1, this.side = 0, this.done, this.pop = false});
  final Offset from;
  final Offset to;
  final double max;
  final Color color;
  final TextPainter? text;
  final double s0;
  final double s1;
  final double side;
  final VoidCallback? done;
  final bool pop;
  double t = 0;
}

/// Particles, rings, flying numbers, screen shake and flashes. One instance draws above everything else.
class Fx extends ChangeNotifier {
  Fx._();
  static final Fx i = Fx._();

  final List<_P> _live = [];
  final List<_P> _pool = [];
  final List<_Ring> _rings = [];
  final List<_Fly> _flies = [];
  final Map<String, (double, double)> _punch = {};
  double _trauma = 0;
  double _flash = 0;
  Color _flashColor = Ink.cream;
  double _lastFlash = -10;
  double _time = 0;

  /// Heat of the score boxes and background: 0 is calm, 1 is burning.
  double heat = 0;
  double heatTo = 0;
  Ticker? _ticker;
  Duration _last = Duration.zero;

  void attach(TickerProvider p) => _ticker = p.createTicker(_tick);
  void detach() {
    _ticker?.dispose();
    _ticker = null;
    clear();
  }

  bool get busy => _live.isNotEmpty || _rings.isNotEmpty || _flies.isNotEmpty || _punch.isNotEmpty || _trauma > 0 || _flash > 0 || heatTo > 0 || heat > 0.01;
  void _wake() {
    final t = _ticker;
    if (t == null || t.isActive) return;
    _last = Duration.zero;
    t.start();
  }

  void _tick(Duration now) {
    final dt = _last == Duration.zero ? 1 / 60 : ((now - _last).inMicroseconds / 1e6).clamp(0.0, 0.05);
    _last = now;
    _time += dt;
    for (var k = _live.length - 1; k >= 0; k--) {
      final p = _live[k];
      p.life += dt;
      if (p.life >= p.max) {
        _pool.add(p);
        _live[k] = _live.last;
        _live.removeLast();
        continue;
      }
      final f = math.exp(-p.drag * dt);
      p.vx *= f;
      p.vy = p.vy * f + p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.a += p.spin * dt;
    }
    for (final r in _rings) {
      r.t += dt;
    }
    _rings.removeWhere((r) => r.t >= r.max);
    final landed = <_Fly>[];
    for (final f in _flies) {
      f.t += dt;
      if (f.t >= f.max) landed.add(f);
    }
    for (final f in landed) {
      _flies.remove(f);
      f.text?.dispose();
      f.done?.call();
    }
    _punch.removeWhere((_, v) => _time - v.$1 > 0.32);
    _trauma = math.max(0, _trauma - dt * 1.5);
    _flash = math.max(0, _flash - dt * 1.1);
    heat += (heatTo - heat) * math.min(1, dt * (heatTo > heat ? 7 : 2.4));
    if (!busy) {
      heat = 0;
      _ticker?.stop();
    }
    notifyListeners();
  }

  /// Offset and turn of the whole table while it shakes.
  (Offset, double) get shakeNow {
    final s = _trauma * _trauma * Look.shake;
    if (s < 0.001) return (Offset.zero, 0);
    double n(double k) => math.sin(_time * 47 + k * 3.1) * 0.6 + math.sin(_time * 83 + k * 7.7) * 0.4;
    return (Offset(n(1) * 15 * s, n(2) * 13 * s), n(3) * 0.022 * s);
  }

  /// Swell and turn of a number box that was just hit.
  (double, double) punchOf(String name) {
    final p = _punch[name];
    if (p == null) return (1, 0);
    final t = (_time - p.$1) / 0.32;
    if (t >= 1) return (1, 0);
    final e = math.sin(math.min(1, t * 1.5) * math.pi) * (1 - t * 0.5);
    return (1 + 0.25 * p.$2.abs() * e, 0.06 * p.$2 * e);
  }

  void clear() {
    _pool.addAll(_live);
    _live.clear();
    _rings.clear();
    for (final f in _flies) {
      f.text?.dispose();
    }
    _flies.clear();
    _punch.clear();
    _trauma = _flash = heatTo = 0;
    _wake();
  }

  void setHeat(double h) {
    heatTo = Look.motion && Look.effects != 'low' ? h : 0;
    _wake();
  }

  void shake(double v) {
    if (!Look.motion) return;
    _trauma = math.min(1, _trauma + v);
    _wake();
  }

  /// Soft and never more than two in a second.
  void flash(double v, [Color color = Ink.cream]) {
    if (!Look.flashes || !Look.motion || v <= 0 || _time - _lastFlash < 0.5) return;
    _lastFlash = _time;
    _flash = v;
    _flashColor = color;
    _wake();
  }

  void punch(String name, [double power = 1]) {
    if (!Look.motion) return;
    _punch[name] = (_time, _rnd.nextBool() ? power : -power);
    _wake();
  }

  void ring(Offset at, double size, Color color, [double life = 0.5]) {
    if (!Look.motion) return;
    _rings.add(_Ring(at, size, color, life));
    _wake();
  }

  void burst(Offset at, Bit kind, int n, List<Color> colors,
      {double speed = 200, double size = 5, double life = 0.5, double gravity = 0, double drag = 0, double dir = 0, double arc = 6.3, double spin = 0, Size area = Size.zero}) {
    if (!Look.motion) return;
    final room = particleCap[Look.effects]! - _live.length;
    final count = math.min(Look.effects == 'low' ? n ~/ 3 : n, room);
    for (var k = 0; k < count; k++) {
      final p = _pool.isEmpty ? _P() : _pool.removeLast();
      final a = dir + _r(-arc / 2, arc / 2), v = speed * _r(0.35, 1);
      p
        ..kind = kind
        ..x = at.dx + _r(-0.5, 0.5) * area.width
        ..y = at.dy + _r(-0.5, 0.5) * area.height
        ..vx = math.cos(a) * v
        ..vy = math.sin(a) * v
        ..size = size * _r(0.6, 1.25)
        ..life = 0
        ..max = life * _r(0.6, 1.15)
        ..g = gravity
        ..drag = drag
        ..a = _r(0, 6.28)
        ..spin = _r(-spin, spin)
        ..extra = _rnd.nextInt(4)
        ..color = colors[_rnd.nextInt(colors.length)];
      _live.add(p);
    }
    _wake();
  }

  /// A comet from a card or wild to the number it changes.
  void trail(Offset a, Offset b, Color color, double ms, VoidCallback done) {
    if (!Look.motion) return done();
    _flies.add(_Fly(a, b, ms / 1000, color, done: done, side: _r(-50, 50)));
    _wake();
  }

  /// A small floating value such as "+11".
  void label(Offset at, String text, Color color, {double size = 24}) {
    final p = _write(text, show(size, color: color, shadows: const [Shadow(color: Color(0xff0b0d14), blurRadius: 1, offset: Offset(0, 2)), Shadow(color: Color(0xff0b0d14), blurRadius: 6)]));
    final w = ui.PlatformDispatcher.instance.implicitView;
    final width = w == null ? 400.0 : w.physicalSize.width / w.devicePixelRatio;
    final x = at.dx.clamp(p.width / 2 + 4, math.max(p.width / 2 + 4, width - p.width / 2 - 4)).toDouble();
    _flies.add(_Fly(Offset(x, at.dy), Offset(x, at.dy - 26), 0.62, color, text: p, pop: true));
    _wake();
  }

  /// A large number that flies somewhere and lands with [done].
  void number(String text, Color color, double size, Offset a, Offset b, double ms, {double s0 = 1, double s1 = 1, double side = 0, VoidCallback? done}) {
    if (!Look.motion) return done?.call();
    _flies.add(_Fly(a, b, ms / 1000, color, text: _write(text, show(size, color: color, shadows: const [Shadow(color: Color(0xff0b0d14), offset: Offset(0, 3), blurRadius: 2)])), s0: s0, s1: s1, side: side, done: done));
    _wake();
  }

  static TextPainter _write(String text, TextStyle style) => TextPainter(text: TextSpan(text: text, style: style), textDirection: TextDirection.ltr)..layout();

  void confetti(Size screen, [int n = 110]) {
    const party = [Ink.amber, Ink.sky, Ink.mint, Ink.rose, Ink.red, Ink.cream];
    for (final side in const [0.08, 0.92]) {
      for (final (kind, share) in const [(Bit.confetti, 3), (Bit.suit, 6)]) {
        burst(Offset(screen.width * side, screen.height + 10), kind, n ~/ share, party,
            speed: screen.height * 1.5, size: 8, life: 2.6, gravity: screen.height * 0.75, drag: 1.1, spin: 10, dir: side < 0.5 ? -1.25 : -1.89, arc: 0.6);
      }
    }
  }
}

final _shard = Path()
  ..moveTo(-1, -0.7)
  ..lineTo(1, -0.2)
  ..lineTo(-0.2, 1)
  ..close();

class FxPainter extends CustomPainter {
  FxPainter() : super(repaint: Fx.i);

  @override
  void paint(Canvas c, Size size) {
    final fx = Fx.i;
    final p = Paint();
    for (final b in fx._live) {
      final t = b.life / b.max;
      final fade = 1 - t * t;
      p
        ..color = b.color.withValues(alpha: b.color.a * fade)
        ..style = PaintingStyle.fill
        ..strokeCap = StrokeCap.round;
      switch (b.kind) {
        case Bit.spark:
          final v = Offset(b.vx, b.vy);
          final len = v.distance;
          final tail = len < 1 ? Offset.zero : v / len * math.min(22, 3 + len * 0.035);
          c.drawLine(Offset(b.x, b.y), Offset(b.x, b.y) - tail, p..strokeWidth = b.size * 0.55 * (1 - t * 0.6));
        case Bit.ember:
          c.drawCircle(Offset(b.x, b.y), b.size * 0.9 * (1 - t), p..color = b.color.withValues(alpha: 0.22 * fade));
          c.drawCircle(Offset(b.x, b.y), b.size * 0.38 * (1 - t), p..color = b.color.withValues(alpha: fade));
        case Bit.smoke:
          c.drawCircle(Offset(b.x, b.y), b.size * (0.5 + t), p..color = b.color.withValues(alpha: 0.13 * (1 - t)));
        case Bit.coin:
          c.drawOval(Rect.fromCenter(center: Offset(b.x, b.y), width: b.size * 2 * math.cos(b.a).abs().clamp(0.15, 1), height: b.size * 2), p);
          c.drawOval(Rect.fromCenter(center: Offset(b.x, b.y), width: b.size * 1.2 * math.cos(b.a).abs().clamp(0.1, 1), height: b.size * 1.2), p..color = const Color(0xff9a5f06).withValues(alpha: 0.5 * fade));
        case Bit.shard:
          c.save();
          c.translate(b.x, b.y);
          c.rotate(b.a);
          c.scale(b.size);
          c.drawPath(_shard, p);
          c.restore();
        case Bit.confetti:
          c.save();
          c.translate(b.x, b.y);
          c.rotate(b.a);
          c.drawRect(Rect.fromCenter(center: Offset.zero, width: b.size, height: b.size * 1.7 * math.cos(b.a * 1.7).abs().clamp(0.12, 1)), p);
          c.restore();
        case Bit.suit:
          c.save();
          c.translate(b.x, b.y);
          c.rotate(b.a * 0.4);
          paintSuit(c, b.extra, Offset.zero, b.size * 2.2, p.color);
          c.restore();
      }
    }
    for (final r in fx._rings) {
      final t = r.t / r.max;
      final e = 1 - math.pow(1 - t, 3).toDouble();
      p
        ..style = PaintingStyle.stroke
        ..color = r.color.withValues(alpha: 0.55 * (1 - t))
        ..strokeWidth = 9 * (1 - t) + 1;
      c.drawCircle(r.at, r.size * e, p);
    }
    p.style = PaintingStyle.fill;
    for (final f in fx._flies) {
      final t = (f.t / f.max).clamp(0.0, 1.0);
      if (f.text == null) {
        final d = f.to - f.from;
        final n = d.distance < 1 ? Offset.zero : Offset(-d.dy, d.dx) / d.distance * f.side;
        Offset at(double k) => f.from + d * k + n * math.sin(k * math.pi);
        for (var k = 0; k < 9; k++) {
          final q = t * t * (3 - 2 * t) - k * 0.035;
          if (q < 0) break;
          c.drawCircle(at(q), 6.5 - k * 0.6, p..color = f.color.withValues(alpha: (k == 0 ? 0.95 : 0.5) * (1 - k / 10)));
        }
        continue;
      }
      final double s;
      final Offset at;
      var alpha = 1.0;
      if (f.pop) {
        final up = 1 - math.pow(1 - math.min(1, t * 2.4), 3).toDouble();
        at = Offset.lerp(f.from, f.to, up)!;
        s = 0.5 + 0.5 * up + math.sin(math.min(1, t * 2.4) * math.pi) * 0.32;
        alpha = t > 0.7 ? (1 - t) / 0.3 : 1;
      } else {
        final e = t * t * (3 - 2 * t);
        at = Offset.lerp(f.from, f.to, e)! + Offset(f.side * math.sin(t * math.pi), 0);
        s = f.s0 + (f.s1 - f.s0) * e;
      }
      c.save();
      c.translate(at.dx, at.dy);
      c.scale(s);
      if (alpha < 1) {
        final r = Rect.fromCenter(center: Offset.zero, width: f.text!.width + 20, height: f.text!.height + 20);
        c.saveLayer(r, Paint()..color = Color.fromRGBO(0, 0, 0, alpha.clamp(0.0, 1.0)));
      }
      f.text!.paint(c, Offset(-f.text!.width / 2, -f.text!.height / 2));
      if (alpha < 1) c.restore();
      c.restore();
    }
    if (fx._flash > 0) c.drawRect(Offset.zero & size, Paint()..color = fx._flashColor.withValues(alpha: fx._flash.clamp(0.0, 0.2)));
  }

  @override
  bool shouldRepaint(FxPainter old) => false;
}

/// Shakes its child with the screen shake. The background stays still, so no edge ever shows.
class Shaker extends StatelessWidget {
  const Shaker({super.key, required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => AnimatedBuilder(
        animation: Fx.i,
        child: child,
        builder: (_, child) {
          final (o, a) = Fx.i.shakeNow;
          return Transform(transform: Matrix4.translationValues(o.dx, o.dy, 0)..rotateZ(a), alignment: Alignment.center, child: child);
        },
      );
}

/// Swells when effects hit the spot called [name].
class Punch extends StatelessWidget {
  const Punch(this.name, {super.key, required this.child});
  final String name;
  final Widget child;
  @override
  Widget build(BuildContext context) => KeyedSubtree(
        key: Spots.key(name),
        child: AnimatedBuilder(
          animation: Fx.i,
          child: child,
          builder: (_, child) {
            final (s, a) = Fx.i.punchOf(name);
            return Transform(transform: Matrix4.identity()..scaleByDouble(s, s, 1, 1)..rotateZ(a), alignment: Alignment.center, child: child);
          },
        ),
      );
}
