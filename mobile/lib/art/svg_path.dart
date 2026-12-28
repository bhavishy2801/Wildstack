import 'dart:math' as math;
import 'dart:ui';

final _token = RegExp(r'[a-zA-Z]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?');
final Map<String, Path> _cache = {};

/// Reads the path language of SVG (all commands used by the game's artwork).
Path svgPath(String d) => _cache[d] ??= _parse(d);

Path _parse(String d) {
  final t = _token.allMatches(d).map((m) => m[0]!).toList();
  final path = Path();
  var i = 0;
  var cmd = '';
  double x = 0, y = 0, sx = 0, sy = 0, cx = 0, cy = 0;
  double n() => double.parse(t[i++]);
  // Arc flags may be written without a space after them.
  bool flag() {
    final s = t[i];
    if (s.length > 1 && (s[0] == '0' || s[0] == '1') && !s.startsWith('0.') && !s.startsWith('1.')) {
      t[i] = s.substring(1);
      return s[0] == '1';
    }
    i++;
    return s == '1';
  }

  while (i < t.length) {
    if (RegExp('[a-zA-Z]').hasMatch(t[i])) {
      cmd = t[i++];
    } else if (cmd == 'M') {
      cmd = 'L';
    } else if (cmd == 'm') {
      cmd = 'l';
    }
    final rel = cmd == cmd.toLowerCase();
    final ox = rel ? x : 0.0;
    final oy = rel ? y : 0.0;
    var smooth = false;
    switch (cmd.toLowerCase()) {
      case 'm':
        x = ox + n();
        y = oy + n();
        sx = x;
        sy = y;
        path.moveTo(x, y);
      case 'l':
        x = ox + n();
        y = oy + n();
        path.lineTo(x, y);
      case 'h':
        x = ox + n();
        path.lineTo(x, y);
      case 'v':
        y = oy + n();
        path.lineTo(x, y);
      case 'c' || 's':
        final double ax, ay;
        if (cmd.toLowerCase() == 's') {
          (ax, ay) = (2 * x - cx, 2 * y - cy);
        } else {
          (ax, ay) = (ox + n(), oy + n());
        }
        cx = ox + n();
        cy = oy + n();
        x = ox + n();
        y = oy + n();
        path.cubicTo(ax, ay, cx, cy, x, y);
        smooth = true;
      case 'q':
        cx = ox + n();
        cy = oy + n();
        x = ox + n();
        y = oy + n();
        path.quadraticBezierTo(cx, cy, x, y);
        smooth = true;
      case 't':
        cx = 2 * x - cx;
        cy = 2 * y - cy;
        x = ox + n();
        y = oy + n();
        path.quadraticBezierTo(cx, cy, x, y);
        smooth = true;
      case 'a':
        final rx = n();
        final ry = n();
        final rot = n();
        final large = flag();
        final sweep = flag();
        final (px, py) = (x, y);
        x = ox + n();
        y = oy + n();
        _arc(path, px, py, rx, ry, rot, large, sweep, x, y);
      case 'z':
        path.close();
        x = sx;
        y = sy;
      default:
        throw FormatException('Unknown path command $cmd');
    }
    if (!smooth) {
      cx = x;
      cy = y;
    }
  }
  return path;
}

/// Arcs are turned into curves here: a nearly full circle ("0 1 0 .1 0") is too delicate for the engine's own arc call.
void _arc(Path path, double x1, double y1, double rx, double ry, double rotDeg, bool large, bool sweep, double x2, double y2) {
  if (rx == 0 || ry == 0) return path.lineTo(x2, y2);
  final phi = rotDeg * math.pi / 180;
  final c = math.cos(phi), s = math.sin(phi);
  final dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  final xp = c * dx + s * dy, yp = -s * dx + c * dy;
  final l = xp * xp / (rx * rx) + yp * yp / (ry * ry);
  if (l > 1) {
    rx *= math.sqrt(l);
    ry *= math.sqrt(l);
  }
  final num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
  final k = (large == sweep ? -1 : 1) * math.sqrt(math.max(0, num / (rx * rx * yp * yp + ry * ry * xp * xp)));
  final cxp = k * rx * yp / ry, cyp = -k * ry * xp / rx;
  final cx = c * cxp - s * cyp + (x1 + x2) / 2, cy = s * cxp + c * cyp + (y1 + y2) / 2;
  final a0 = math.atan2((yp - cyp) / ry, (xp - cxp) / rx);
  var da = math.atan2((-yp - cyp) / ry, (-xp - cxp) / rx) - a0;
  if (sweep && da < 0) da += 2 * math.pi;
  if (!sweep && da > 0) da -= 2 * math.pi;
  final parts = math.max(1, (da.abs() / (math.pi / 2)).ceil());
  final h = da / parts;
  final k2 = 4 / 3 * math.tan(h / 4);
  Offset at(double a, [double ta = 0]) {
    final px = rx * (math.cos(a) - ta * math.sin(a)), py = ry * (math.sin(a) + ta * math.cos(a));
    return Offset(c * px - s * py + cx, s * px + c * py + cy);
  }

  for (var i = 0; i < parts; i++) {
    final a = a0 + i * h;
    final p1 = at(a, k2), p2 = at(a + h, -k2), p = i == parts - 1 ? Offset(x2, y2) : at(a + h);
    path.cubicTo(p1.dx, p1.dy, p2.dx, p2.dy, p.dx, p.dy);
  }
}
