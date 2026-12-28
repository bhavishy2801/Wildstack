import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/widgets.dart';

import '../rules/content.g.dart';
import '../rules/hands.dart';
import '../rules/wilds.dart';
import '../theme.dart';
import 'paths.g.dart';
import 'svg_path.dart';

/// Cards are drawn on a grid of 100 by 140 and scaled to the size they are shown at.
const cardSize = Size(100, 140);
final cardShape = RRect.fromRectAndRadius(Offset.zero & cardSize, const Radius.circular(10));
const tileSize = Size(96, 128);
final tileShape = RRect.fromRectAndRadius(Offset.zero & tileSize, const Radius.circular(12));

/// Order of the materials in shaders/card.frag.
const _kinds = ['chrome', 'live', 'prism', 'glass', 'gilt', 'ballast', 'echo', 'neon', 'aurora', 'spectrum'];

const _paper = {
  'chrome': [Color(0xffdfe8ef), Color(0xff9fb0c0)],
  'live': [Color(0xffffe38a), Color(0xffffb43a)],
  'prism': [Color(0xffffe0f2), Color(0xffcfe6ff)],
  'glass': [Color(0xe0d8f3fb), Color(0xc09fd4e6)],
  'gilt': [Color(0xfffff1bd), Color(0xffe8b93f)],
  'ballast': [Color(0xffb9bcc3), Color(0xff8b8f98)],
  'echo': [Color(0xfffdeff0), Color(0xfff0bfd6)],
  'neon': [Color(0x5533c8ff), Color(0x2233c8ff)],
  'aurora': [Color(0x66ff4da8), Color(0x6638ffb8)],
  'spectrum': [Color(0x88ff7a7a), Color(0x887a9bff)],
};
const _tag = {
  'chrome': Color(0xff4a6075), 'live': Color(0xff9a4a00), 'prism': Color(0xff5b3a8c), 'glass': Color(0xff236a80),
  'gilt': Color(0xff7a5200), 'ballast': Color(0xff3d4149), 'echo': Color(0xff9c2f66),
};

/// Loads the shaders once. If a phone cannot run them, cards fall back to plain gradients.
abstract final class Shaders {
  static ui.FragmentProgram? card;
  static ui.FragmentProgram? flow;
  static Future<void> load() async {
    try {
      card = await ui.FragmentProgram.fromAsset('shaders/card.frag');
      flow = await ui.FragmentProgram.fromAsset('shaders/flow.frag');
    } catch (e) {
      debugPrint('Shaders are off: $e');
    }
  }

  static final Map<int, ui.FragmentShader> _slots = {};

  /// A paint that shows [kind]. [slot] keeps cards that are on screen together from sharing uniforms.
  static Paint material(String kind, Size size, {double time = 0, double seed = 0, Offset tilt = Offset.zero, int slot = 0}) {
    final p = card;
    if (p == null || Look.effects == 'low') {
      final c = _paper[kind]!;
      return Paint()..shader = ui.Gradient.linear(Offset.zero, Offset(size.width, size.height), c);
    }
    final s = _slots[slot] ??= p.fragmentShader();
    s
      ..setFloat(0, size.width)
      ..setFloat(1, size.height)
      ..setFloat(2, time % 600)
      ..setFloat(3, seed)
      ..setFloat(4, tilt.dx)
      ..setFloat(5, tilt.dy)
      ..setFloat(6, _kinds.indexOf(kind).toDouble());
    return Paint()..shader = s;
  }
}

void _text(Canvas c, String s, TextStyle style, Offset center, {double maxWidth = double.infinity}) {
  final p = TextPainter(text: TextSpan(text: s, style: style), textDirection: TextDirection.ltr, textAlign: TextAlign.center, maxLines: 2)..layout(maxWidth: maxWidth);
  p.paint(c, center - Offset(p.width / 2, p.height / 2));
  p.dispose();
}

/// Draws suit [s] centred on [at], [size] units wide.
void paintSuit(Canvas c, int s, Offset at, double size, Color color, {bool flip = false}) {
  c.save();
  c.translate(at.dx, at.dy);
  if (flip) c.rotate(math.pi);
  c.scale(size / 24);
  c.translate(-12, -12);
  c.drawPath(svgPath(suitPaths[s]), Paint()..color = color);
  c.restore();
}

/// Everything printed on a card, without the paper.
void _paintInk(Canvas c, PlayCard card, bool contrast) {
  final color = (contrast ? Ink.suitsStrong : Ink.suits)[card.s];
  final trim = contrast ? color : const Color(0xffb4842a);
  void corner() {
    final label = rankLabel(card.r);
    _text(c, label, ink(contrast ? 36 : 33, w: FontWeight.w700, color: color, height: 1, spacing: label.length > 1 ? -2.5 : 0), const Offset(15.5, 19));
    paintSuit(c, card.s, const Offset(15.5, 44), 19, color);
  }

  corner();
  if (card.e == null) {
    c.save();
    c.translate(100, 140);
    c.rotate(math.pi);
    corner();
    c.restore();
  }
  if (pips[card.r] case final list?) {
    for (final (x, y) in list) {
      paintSuit(c, card.s, Offset(30 + x * 0.40, 14 + y * 1.12), card.r > 8 ? 17 : 20, color, flip: y > 50);
    }
  } else if (card.r == 14) {
    final line = Paint()
      ..color = trim
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2
      ..strokeCap = StrokeCap.round;
    c.save();
    c.translate(20, 40);
    c.drawPath(svgPath(aceRays), line);
    c.drawCircle(const Offset(30, 30), 21, line);
    c.drawCircle(const Offset(30, 30), 24.5, line..strokeWidth = 0.7);
    c.restore();
    paintSuit(c, card.s, const Offset(50, 70), 34, color);
  } else {
    c.save();
    c.translate(25, 32.5);
    c.scale(50 / 60);
    c.drawRRect(RRect.fromRectAndRadius(const Rect.fromLTWH(0, 0, 60, 90), const Radius.circular(3)), Paint()
      ..color = trim
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2);
    void half() {
      for (final (kind, d) in figures[card.r]!) {
        final p = svgPath(d);
        if (kind == 'trim') {
          c.drawPath(p, Paint()
            ..color = trim
            ..style = PaintingStyle.stroke
            ..strokeWidth = 2
            ..strokeCap = StrokeCap.round
            ..strokeJoin = StrokeJoin.round);
        } else {
          c.drawPath(p, Paint()..color = kind == 'skin' ? const Color(0xfff3d9bd) : color);
        }
      }
    }

    half();
    c.translate(60, 90);
    c.rotate(math.pi);
    half();
    c.restore();
  }
  if (card.e case final e?) {
    c.save();
    c.clipRRect(cardShape);
    c.drawRect(const Rect.fromLTWH(0, 121, 100, 19), Paint()..color = _tag[e]!);
    c.restore();
    _text(c, enhancements[e]!.name, ink(15.5, w: FontWeight.w700, color: const Color(0xffffffff), height: 1), const Offset(50, 130.5));
  }
}

void _paintBack(Canvas c, double hue) {
  Color turn(int v) {
    final h = HSLColor.fromColor(Color(v));
    return h.withHue((h.hue + hue) % 360).toColor();
  }

  c.drawRRect(cardShape, Paint()..color = const Color(0xffece5d6));
  final inner = RRect.fromRectAndRadius(const Rect.fromLTWH(5, 5, 90, 130), const Radius.circular(6));
  c.save();
  c.clipRRect(inner);
  c.drawRRect(inner, Paint()..shader = ui.Gradient.linear(const Offset(0, 0), const Offset(100, 140), [turn(0xff24407c), turn(0xff14213f)]));
  final rain = Paint()
    ..color = turn(0xff3d63b4)
    ..strokeWidth = 2;
  for (var x = -60.0; x < 160; x += 11) {
    c.drawLine(Offset(x, 0), Offset(x + 45, 140), rain);
  }
  c.restore();
  final gold = Paint()..color = turn(0xffffb43a);
  final line = Paint()
    ..color = turn(0xffffb43a)
    ..style = PaintingStyle.stroke
    ..strokeWidth = 2.5;
  c.drawRRect(inner.deflate(4), line..strokeWidth = 1.5);
  c.drawCircle(const Offset(50, 70), 21, Paint()..color = turn(0xff14213f));
  c.drawCircle(const Offset(50, 70), 21, line..strokeWidth = 2.5);
  c.save();
  c.translate(50, 70);
  c.scale(1.05);
  c.translate(-12, -12);
  for (var s = 0; s < 4; s++) {
    c.save();
    c.translate(12, 12);
    c.rotate(s * math.pi / 2);
    c.translate(0, -9.5);
    c.scale(0.44);
    c.translate(-12, -12);
    c.drawPath(svgPath(suitPaths[s]), gold);
    c.restore();
  }
  c.restore();
}

/// Turn of the colour wheel that gives each deck its own back.
const deckHue = {'midnight': 0.0, 'overtime': 62.0, 'gilded': -152.0, 'duotone': 132.0, 'backalley': -95.0};

/// Card pictures, drawn once at the resolution of the screen and reused for every frame.
abstract final class CardImages {
  static final Map<String, ui.Image> _all = {};
  static double scale = 2;

  /// Pictures live in graphics memory, which Android may clear while the app is in the background.
  static void clear() {
    for (final i in _all.values) {
      i.dispose();
    }
    _all.clear();
  }

  static ui.Image _get(String key, void Function(Canvas) paint) => _all[key] ??= () {
        final rec = ui.PictureRecorder();
        final c = Canvas(rec)..scale(scale);
        paint(c);
        final pic = rec.endRecording();
        final img = pic.toImageSync((cardSize.width * scale).ceil(), (cardSize.height * scale).ceil());
        pic.dispose();
        return img;
      }();

  static ui.Image inkOf(PlayCard card, [bool? contrast]) {
    final hard = contrast ?? Look.contrast;
    return _get('${card.r}.${card.s}.${card.e}.$hard', (c) => _paintInk(c, card, hard));
  }

  /// Paper and ink together, for cards without a finish.
  static ui.Image plain(PlayCard card) => _get('p${card.r}.${card.s}', (c) {
        paintPaper(c, null);
        _paintInk(c, PlayCard(0, card.r, card.s), false);
      });
  static ui.Image back([String deck = 'midnight']) => _get('back.$deck', (c) => _paintBack(c, deckHue[deck] ?? 0));
}

final Paint smooth = Paint()..filterQuality = FilterQuality.medium;

/// Draws one of the cached pictures over the whole 100 by 140 card.
void drawCardImage(Canvas c, ui.Image img, [Paint? paint]) =>
    c.drawImageRect(img, Rect.fromLTWH(0, 0, img.width.toDouble(), img.height.toDouble()), Offset.zero & cardSize, paint ?? smooth);

void paintPaper(Canvas c, String? finish, {double time = 0, double seed = 0, Offset tilt = Offset.zero, int slot = 0}) {
  if (finish == null) {
    c.drawRRect(cardShape, Paint()..shader = ui.Gradient.linear(Offset.zero, const Offset(60, 140), const [Color(0xfffffdf6), Color(0xfff1e8d6)]));
  } else {
    c.drawRRect(cardShape, Shaders.material(finish, cardSize, time: time, seed: seed, tilt: tilt, slot: slot));
  }
}

/// A whole card on the 100 by 140 grid.
void paintCard(Canvas c, PlayCard card, {double time = 0, Offset tilt = Offset.zero, bool jammed = false, bool dim = false, int slot = 0, double gloss = 0}) {
  paintPaper(c, card.e, time: time, seed: (card.id % 17).toDouble(), tilt: tilt, slot: slot);
  drawCardImage(c, CardImages.inkOf(card));
  c.drawRRect(cardShape.deflate(0.5), Paint()
    ..color = const Color(0x33000000)
    ..style = PaintingStyle.stroke);
  if (gloss > 0.01) {
    final x = 50 + tilt.dx * 55, y = 70 - tilt.dy * 70;
    c.drawRRect(cardShape, Paint()..shader = ui.Gradient.radial(Offset(x, y), 75, [Color.fromRGBO(255, 255, 255, gloss), const Color(0x00ffffff)]));
  }
  if (jammed) {
    c.save();
    c.clipRRect(cardShape);
    c.drawRect(Offset.zero & cardSize, Paint()..color = const Color(0x8a0d1019));
    final p = Paint()
      ..color = const Color(0x77ff5c4b)
      ..strokeWidth = 6;
    for (var x = -140.0; x < 100; x += 26) {
      c.drawLine(Offset(x, 140), Offset(x + 140, 0), p);
    }
    c.restore();
  }
  if (dim) c.drawRRect(cardShape, Paint()..color = const Color(0x7a0b0d14));
}

/* ---------- tiles: wilds, charms, signals, packs and upgrades ---------- */

const tones = {
  'common': Color(0xff4fc3ff), 'uncommon': Color(0xff4bdc92), 'rare': Color(0xffff5c6e), 'legendary': Color(0xffc58bff),
  'charm': Color(0xffff6f9c), 'signal': Color(0xff67bcff), 'pack': Color(0xffffb43a), 'upgrade': Color(0xffffd166),
};

final Map<String, ui.Picture> _tiles = {};

/// Neon line art on a dark tile. The glow is made of wide, faint strokes, which cost far less than a blur.
void paintTile(Canvas c, String art, String tone, {String? edition, double time = 0, double seed = 0, Offset tilt = Offset.zero, int slot = 0}) {
  final color = tones[tone]!;
  c.drawRRect(tileShape, Paint()..shader = ui.Gradient.linear(Offset.zero, const Offset(60, 128), [Color.lerp(const Color(0xff1d2436), color, 0.16)!, const Color(0xff0d111b)]));
  if (edition != null) c.drawRRect(tileShape, Shaders.material(edition, tileSize, time: time, seed: seed, tilt: tilt, slot: slot));
  final pic = _tiles['$tone|$art|${edition != null}'] ??= () {
    final rec = ui.PictureRecorder();
    final k = Canvas(rec);
    k.translate(10, 22);
    k.scale(76 / 48);
    final parts = art.split('|');
    void tube(String d, Color core, Color glow) {
      final p = svgPath(d);
      Paint pen(double w, Color col) => Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = w
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round
        ..color = col;
      if (edition != null) k.drawPath(p, pen(6, const Color(0xaa0b0e16)));
      k.drawPath(p, pen(7.5, glow.withValues(alpha: 0.10)));
      k.drawPath(p, pen(4.6, glow.withValues(alpha: 0.26)));
      k.drawPath(p, pen(2.1, core));
    }

    tube(parts[0], Color.lerp(color, const Color(0xffffffff), 0.45)!, color);
    if (parts.length > 1) tube(parts[1], const Color(0xfffff2df), const Color(0xffff9d5c));
    return rec.endRecording();
  }();
  c.drawPicture(pic);
  c.drawRRect(tileShape.deflate(1.2), Paint()
    ..color = color.withValues(alpha: 0.75)
    ..style = PaintingStyle.stroke
    ..strokeWidth = 2.4);
}

/// A wild's tile is coloured by its rarity.
String wildTone(String k) => wildDef(k).rar;
