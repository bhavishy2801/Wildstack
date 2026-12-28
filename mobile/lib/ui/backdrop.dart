import 'dart:ui' as ui;

import 'package:flutter/scheduler.dart';
import 'package:flutter/widgets.dart';

import '../art/cards.dart';
import '../fx/fx.dart';
import '../theme.dart';

/// The flowing neon water behind the table.
///
/// It is painted into one small picture about 30 times a second and stretched over the screen, so the cost does not
/// depend on how many pixels the phone has. The last good picture stays up until the next one is ready.
class Backdrop extends StatefulWidget {
  const Backdrop({super.key, required this.mood});
  final String mood;
  @override
  State<Backdrop> createState() => _BackdropState();
}

class _BackdropState extends State<Backdrop> with SingleTickerProviderStateMixin {
  late final Ticker _ticker = createTicker(_tick);
  final ValueNotifier<ui.Image?> _image = ValueNotifier(null);
  ui.FragmentShader? _shader;
  late final List<List<double>> _now = [for (final c in palettes[widget.mood]!) [...c]];
  double _time = 0;
  Duration _last = Duration.zero;
  double _due = 0;
  double _aspect = 0.5;

  @override
  void initState() {
    super.initState();
    _shader = Shaders.flow?.fragmentShader();
    if (_shader != null) _ticker.start();
  }

  void _tick(Duration now) {
    final dt = ((now - _last).inMicroseconds / 1e6).clamp(0.0, 0.1);
    _last = now;
    final want = palettes[widget.mood]!;
    var far = 0.0;
    for (var i = 0; i < 3; i++) {
      for (var k = 0; k < 3; k++) {
        final d = want[i][k] - _now[i][k];
        far += d.abs();
        _now[i][k] += d * (Look.motion ? (dt * 2.2).clamp(0.0, 1.0) : 1);
      }
    }
    final still = !Look.motion || Look.effects == 'low';
    if (still && far < 0.004 && _image.value != null) return;
    if (!still) _time += dt;
    _due -= dt;
    if (_due > 0) return;
    _due = 1 / 32;
    _render();
  }

  void _render() {
    final h = Look.effects == 'high' ? 460.0 : 340.0;
    final size = Size((h * _aspect).clamp(120, 600).roundToDouble(), h);
    final s = _shader!;
    final f = [size.width, size.height, _time, Fx.i.heat, Look.motion && Look.effects != 'low' ? 0.5 : 0.0, ..._now[0], ..._now[1], ..._now[2]];
    for (var i = 0; i < f.length; i++) {
      s.setFloat(i, f[i]);
    }
    final rec = ui.PictureRecorder();
    Canvas(rec).drawRect(Offset.zero & size, Paint()..shader = s);
    final pic = rec.endRecording();
    try {
      final next = pic.toImageSync(size.width.toInt(), size.height.toInt());
      final old = _image.value;
      _image.value = next;
      old?.dispose();
    } catch (e) {
      debugPrint('Background is off: $e');
      _ticker.stop();
    } finally {
      pic.dispose();
    }
  }

  @override
  void dispose() {
    _ticker.dispose();
    _image.value?.dispose();
    _image.dispose();
    _shader?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (_, box) {
        _aspect = box.maxWidth / box.maxHeight;
        return RepaintBoundary(child: CustomPaint(size: Size.infinite, painter: _BackPainter(_image, widget.mood)));
      });
}

class _BackPainter extends CustomPainter {
  _BackPainter(this.image, this.mood) : super(repaint: image);
  final ValueNotifier<ui.Image?> image;
  final String mood;
  static Color _c(List<double> v, double k) => Color.fromRGBO((255 * (v[0] * k).clamp(0, 1)).round(), (255 * (v[1] * k).clamp(0, 1)).round(), (255 * (v[2] * k).clamp(0, 1)).round(), 1);
  @override
  void paint(Canvas canvas, Size size) {
    final img = image.value;
    if (img == null) {
      final p = palettes[mood]!;
      canvas.drawRect(Offset.zero & size, Paint()..shader = ui.Gradient.linear(Offset.zero, Offset(0, size.height), [_c(p[1], 2.2), _c(p[0], 1.6)]));
      return;
    }
    canvas.drawImageRect(img, Rect.fromLTWH(0, 0, img.width.toDouble(), img.height.toDouble()), Offset.zero & size, Paint()..filterQuality = FilterQuality.medium);
  }

  @override
  bool shouldRepaint(_BackPainter old) => old.mood != mood || old.image != image;
}
