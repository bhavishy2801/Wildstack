/// Stateless, seeded random numbers. Port of shared/rng.ts: every result must match it bit for bit,
/// because the server replays finished runs to check them.
library;

/// 32-bit multiply that is also right where numbers are doubles (Flutter on the web).
int _imul(int a, int b) => (((a >>> 16) * b % 0x10000) * 0x10000 + (a & 0xffff) * (b & 0xffff) + (((a & 0xffff) * (b >>> 16)) % 0x10000) * 0x10000) % 0x100000000;

int hash32(String text) {
  var h = 0x811c9dc5;
  for (var i = 0; i < text.length; i++) {
    h = (h ^ text.codeUnitAt(i)) & 0xffffffff;
    h = _imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = _imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = _imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h & 0xffffffff;
}

double rand(String seed, String stream, int n) => hash32('$seed|$stream|$n') / 4294967296;

class RngHolder {
  RngHolder(this.seed, this.rng);
  String seed;
  Map<String, int> rng;
}

/// Advance one named stream and return a number in [0, 1).
double roll(RngHolder st, String stream) {
  final n = st.rng[stream] ?? 0;
  st.rng[stream] = n + 1;
  return rand(st.seed, stream, n);
}

int rollInt(RngHolder st, String stream, int max) => (roll(st, stream) * max).floor();

T pick<T>(RngHolder st, String stream, List<T> list) {
  if (list.isEmpty) throw StateError('pick from empty list ($stream)');
  return list[rollInt(st, stream, list.length)];
}

List<T> shuffle<T>(RngHolder st, String stream, List<T> list) {
  for (var i = list.length - 1; i > 0; i--) {
    final j = rollInt(st, stream, i + 1);
    final t = list[i];
    list[i] = list[j];
    list[j] = t;
  }
  return list;
}
