/// Poker hands. Port of shared/hands.ts.
library;

import 'content.g.dart';
import 'defs.dart';

class PlayCard {
  PlayCard(this.id, this.r, this.s, [this.e]);
  factory PlayCard.fromJson(Map<String, dynamic> j) => PlayCard(j['id'] as int, j['r'] as int, j['s'] as int, j['e'] as String?);
  final int id;

  /// 2 to 14, where 14 is the ace.
  int r;

  /// Spades, hearts, clubs, diamonds.
  int s;
  String? e;
  PlayCard copy() => PlayCard(id, r, s, e);
  Map<String, dynamic> toJson() => {'id': id, 'r': r, 's': s, 'e': ?e};
}

const suitNames = ['Spades', 'Hearts', 'Clubs', 'Diamonds'];
String rankLabel(int r) => r <= 10 ? '$r' : const ['J', 'Q', 'K', 'A'][r - 11];
String rankName(int r) => r <= 10 ? '$r' : const ['Jack', 'Queen', 'King', 'Ace'][r - 11];

class HandRules {
  const HandRules({this.four = false, this.gap = false, this.smear = false, this.splash = false});
  final bool four;
  final bool gap;
  final bool smear;
  final bool splash;
}

class HandResult {
  HandResult(this.type, this.scoring, this.has);
  final String type;

  /// Ids of the cards that score, in the order they were played.
  final List<int> scoring;

  /// Every simpler pattern present in the cards.
  final Set<String> has;
}

/// Odd suits are red, even suits are black.
bool cardIsSuit(PlayCard c, int s, [bool smear = false]) => c.e == 'prism' || (smear ? (c.s & 1) == (s & 1) : c.s == s);

int cardChips(int r) => r == 14 ? 11 : r > 10 ? 10 : r;

List<PlayCard>? _findStraight(List<PlayCard> cards, int need, bool gap) {
  final vals = <int>{};
  for (final c in cards) {
    vals.add(c.r);
    if (c.r == 14) vals.add(1);
  }
  final sorted = [...vals]..sort((a, b) => b - a);
  final step = gap ? 2 : 1;
  var run = <int>[];
  var best = <int>[];
  for (final v in sorted) {
    if (run.isNotEmpty && run.last - v > step) run = [];
    run.add(v);
    if (run.length > best.length) best = [...run];
  }
  if (best.length < need) return null;
  return cards.where((c) => best.contains(c.r) || (c.r == 14 && best.contains(1))).toList();
}

List<PlayCard>? _findFlush(List<PlayCard> cards, int need, bool smear) {
  for (var s = 0; s < 4; s++) {
    final hit = cards.where((c) => cardIsSuit(c, s, smear)).toList();
    if (hit.length >= need) return hit;
  }
  return null;
}

HandResult evaluate(List<PlayCard> cards, [HandRules rules = const HandRules()]) {
  final byRank = <int, List<PlayCard>>{};
  for (final c in cards) {
    (byRank[c.r] ??= []).add(c);
  }
  final groups = [...byRank.values]..sort((a, b) => b.length != a.length ? b.length - a.length : b[0].r - a[0].r);
  final n0 = groups.isNotEmpty ? groups[0].length : 0;
  final n1 = groups.length > 1 ? groups[1].length : 0;
  final need = rules.four ? 4 : 5;
  final flush = _findFlush(cards, need, rules.smear);
  final straight = _findStraight(cards, need, rules.gap);
  final isFull = n0 >= 3 && n1 >= 2;

  final (String type, List<PlayCard> hit) = switch (0) {
    _ when n0 >= 5 && flush != null => ('ffive', cards),
    _ when isFull && flush != null => ('fhouse', cards),
    _ when n0 >= 5 => ('five', cards),
    _ when straight != null && flush != null => ('sflush', [...straight, ...flush]),
    _ when n0 >= 4 => ('quads', groups[0]),
    _ when isFull => ('full', cards),
    _ when flush != null => ('flush', flush),
    _ when straight != null => ('straight', straight),
    _ when n0 == 3 => ('trips', groups[0]),
    _ when n0 == 2 && n1 == 2 => ('twopair', [...groups[0], ...groups[1]]),
    _ when n0 == 2 => ('pair', groups[0]),
    _ => ('high', groups.isEmpty ? <PlayCard>[] : [groups[0][0]]),
  };
  final ids = {for (final c in hit) c.id};
  return HandResult(type, [for (final c in cards) if (rules.splash || ids.contains(c.id)) c.id], {
    if (n0 >= 2) 'pair',
    if (n0 >= 2 && n1 >= 2) 'twopair',
    if (n0 >= 3) 'trips',
    if (n0 >= 4) 'quads',
    if (isFull) 'full',
    if (straight != null) 'straight',
    if (flush != null) 'flush',
  });
}

final Map<String, HandDef> handDefs = {for (final h in hands) h.id: h};
