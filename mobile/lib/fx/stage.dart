import 'dart:math' as math;
import 'dart:ui';

import '../format.dart';
import '../rules/engine.dart';
import '../theme.dart';
import 'fx.dart';

/// Choreography: what each game event looks like. It reads positions from the screen and never changes game state.
abstract final class Stage {
  static final Fx _fx = Fx.i;

  /// Finds a card on the table. Set by the table while it is on screen.
  static Rect? Function(int id)? cardRect;

  /// Gives a card a kick when it scores. Set by the table.
  static void Function(int id, double power)? kick;

  static void clear() {
    _fx.clear();
  }

  static void heat(double v) => _fx.setHeat(v);
  static Size get _screen {
    final v = PlatformDispatcher.instance.implicitView;
    return v == null ? const Size(400, 800) : v.physicalSize / v.devicePixelRatio;
  }

  static const _to = {'chips': ('chips', Ink.chips), 'mult': ('mult', Ink.mult), 'times': ('mult', Ink.mult), 'cash': ('cash', Ink.mint)};

  static String _text(Step s) => switch (s.k) {
        'chips' => '+${fmt(s.v)}',
        'mult' => '+${fmtMult(s.v)} Mult',
        'times' => '×${fmtMult(s.v)} Mult',
        'cash' => '+\$${s.v}',
        'again' => 'Again',
        'jam' => 'Jammed',
        _ => 'Shattered',
      };

  /// One scoring step: a card pops, or a wild rattles and sends light to the number it changes.
  static void step(Step s, double ratio) {
    final wild = s.t == 'wild';
    final src = wild ? Spots.of('own${s.id}') : cardRect?.call(s.id);
    if (wild) {
      _fx.punch('own${s.id}', 1.2);
    } else {
      kick?.call(s.id, s.k == 'times' ? 1.35 : 1);
    }
    final to = _to[s.k];
    final color = to?.$2 ?? (s.k == 'jam' ? Ink.red : s.k == 'again' ? Ink.rose : const Color(0xffdff8ff));
    if (src != null) {
      _fx.label(wild ? src.bottomCenter + const Offset(0, 16) : src.topCenter - const Offset(0, 14), _text(s), color, size: s.k == 'times' ? 27 : 23);
      if (s.k == 'shatter') {
        _fx.burst(src.center, Bit.shard, 26, const [Color(0xffdff8ff), Color(0xff8cc4d8)], speed: 320, size: 8, life: 0.8, gravity: 900, spin: 14, area: src.size);
        _fx.shake(0.22);
      } else if (to != null) {
        final goal = Spots.of(to.$1)?.center;
        final cash = s.k == 'cash';
        _fx.burst(src.topCenter, cash ? Bit.coin : Bit.spark, s.k == 'times' ? 14 : 6, [color], speed: 210, size: cash ? 6 : 5, life: 0.42, gravity: 420, dir: -1.57, arc: 2.6, spin: 12);
        if (goal != null && (wild || s.k != 'chips')) {
          _fx.trail(src.center, goal, color, Beat.trail, () {
            _fx.punch(to.$1, s.k == 'times' ? 1.4 : 1);
            _fx.burst(goal, Bit.spark, 6, [color], speed: 170, size: 4, life: 0.3);
          });
        } else {
          _fx.punch(to.$1, 0.8);
        }
      } else if (s.k == 'again') {
        _fx.ring(src.center, src.width * 0.9, Ink.rose, 0.4);
      }
    }
    if (s.k == 'times') _fx.shake(0.16);
    _fx.setHeat(ratio >= 1 ? math.min(1, 0.45 + ratio * 0.1) : 0);
  }

  static Offset get _middle => Spots.of('callout')?.center ?? _screen.center(Offset.zero);

  static void slam() {
    _fx.burst(_middle + const Offset(0, 14), Bit.smoke, 12, const [Color(0xff93a4c4)], speed: 230, size: 18, life: 0.5, drag: 4, area: const Size(150, 10));
    _fx.shake(0.14);
  }

  /// Copies of the two counters fly to the middle and meet.
  static void clash(double chips, double mult, double ms) {
    for (final (name, side, text, color) in [('chips', -1.0, fmt(chips), Ink.chips), ('mult', 1.0, fmtMult(mult), Ink.mult)]) {
      final a = Spots.of(name)?.center;
      if (a == null) continue;
      _fx.number(text, color, 30, a, _middle + Offset(side * 12, 0), ms, s1: 1.7, side: side * 70);
    }
  }

  /// The two numbers have met and the total bursts out. Strength follows the share of the target.
  static void impact(double ratio) {
    final tier = tierOf(ratio);
    final i = impactTiers[tier];
    final at = _middle;
    _fx.burst(at, Bit.spark, i.sparks, const [Ink.amber, Ink.sky, Ink.cream], speed: 330 + tier * 150, size: 6 + tier * 1.2, life: 0.55 + tier * 0.12, gravity: 300, drag: 2.2);
    if (i.embers > 0) _fx.burst(at + const Offset(0, 24), Bit.ember, i.embers, const [Ink.amber, Color(0xffff7a2f)], speed: 190, size: 9, life: 1.3, gravity: -190, drag: 1.1, area: const Size(200, 10));
    for (var k = 0; k < i.rings; k++) {
      _fx.ring(at, 130 + tier * 60 + k * 46, k.isOdd ? Ink.sky : Ink.amber, 0.5 + k * 0.14);
    }
    if (i.confetti > 0) _fx.confetti(_screen, i.confetti);
    _fx.shake(i.shake);
    _fx.flash(i.flash);
    _fx.setHeat(i.heat);
  }

  /// The total flies up to the round score.
  static void bank(double total, double ms, int tier) {
    final b = Spots.of('score')?.center;
    if (b == null) return;
    _fx.number(fmt(total), Ink.cream, 46, _middle, b, ms, s1: 0.4, done: () {
      _fx.punch('score', 0.6 + tier * 0.25);
      _fx.burst(b, Bit.spark, 10 + tier * 6, const [Ink.amber, Ink.mint], speed: 220, size: 5, life: 0.4);
    });
  }

  static void money(int gain) {
    final p = Spots.of('cash');
    _fx.punch('cash', gain > 0 ? 1 : 0.6);
    if (p != null && gain > 0) _fx.burst(p.center, Bit.coin, math.min(20, 4 + gain), const [Ink.amber, Color(0xffffd98a)], speed: 240, size: 6, life: 0.7, gravity: 900, spin: 13, dir: -1.57, arc: 1.9);
  }

  /// A pack tears open.
  static void reveal() {
    final at = Spots.of('pack')?.center ?? _middle;
    _fx.burst(at, Bit.confetti, 46, const [Ink.amber, Ink.sky, Ink.mint, Ink.rose, Ink.cream], speed: 480, size: 7, life: 0.8, gravity: 420, drag: 2, spin: 12);
    _fx.burst(at, Bit.spark, 24, const [Ink.cream], speed: 520, size: 6, life: 0.5, drag: 2);
    _fx.ring(at, 230, Ink.cream);
    _fx.shake(0.3);
    _fx.flash(0.12);
  }

  static void win() {
    _fx.confetti(_screen, 150);
    _fx.ring(_middle, 320, Ink.amber, 0.8);
    _fx.shake(0.25);
  }

  static void lose() {
    _fx.shake(0.4);
    _fx.burst(Offset(_screen.width / 2, _screen.height * 0.2), Bit.smoke, 34, const [Color(0xff4b5368)], speed: 60, size: 50, life: 2.2, gravity: 60, area: Size(_screen.width, 80));
  }

  static void boss() {
    _fx.burst(_screen.center(Offset.zero), Bit.spark, 50, const [Ink.red, Color(0xffff9b6a)], speed: 480, size: 6, life: 0.6, drag: 2.4, area: Size(_screen.width * 0.6, 20));
    _fx.shake(0.5);
    _fx.flash(0.12, const Color(0xffff3b2c));
  }
}
