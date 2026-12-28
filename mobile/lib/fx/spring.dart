import '../theme.dart';

/// A value that chases [to]. Steps are small and fixed, so it stays stable when frames are late.
class Spring {
  Spring(this.x, this.spec) : to = x;
  double x;
  double to;
  double v = 0;
  SpringSpec spec;
  static const _h = 1 / 240;

  void step(double dt) {
    for (var left = dt.clamp(0.0, 0.05); left > 1e-6; left -= _h) {
      final h = left < _h ? left : _h;
      v += (-spec.$1 * (x - to) - spec.$2 * v) * h;
      x += v * h;
    }
  }

  void snap([double? at]) {
    if (at != null) to = at;
    x = to;
    v = 0;
  }
}
