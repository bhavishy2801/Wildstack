/// The rules engine. Port of shared/engine.ts, kept in the same order so the two are easy to compare.
/// test/parity_test.dart checks that both give the same result for the same actions.
library;

import 'content.g.dart';
import 'defs.dart';
import 'hands.dart';
import 'rng.dart';
import 'wilds.dart';

const rulesVersion = 1;
const finalRound = 24;
const maxPlay = 5;
const _cap = 1e300;

class Wild {
  Wild(this.id, this.k, this.n, [this.ed]);
  factory Wild.fromJson(Map<String, dynamic> j) => Wild(j['id'] as int, j['k'] as String, j['n'] as num, j['ed'] as String?);
  final int id;
  final String k;
  num n;
  String? ed;
  Wild copy() => Wild(id, k, n, ed);
  Map<String, dynamic> toJson() => {'id': id, 'k': k, 'n': n, 'ed': ?ed};
}

/// A charm or signal waiting in a pocket.
class Pocket {
  const Pocket(this.id, this.kind, this.k);
  factory Pocket.fromJson(Map<String, dynamic> j) => Pocket(j['id'] as int, j['kind'] as String, j['k'] as String);
  final int id;
  final String kind;
  final String k;
  Map<String, dynamic> toJson() => {'id': id, 'kind': kind, 'k': k};
}

/// Something on sale or in a pack: wild, charm, signal, card, pack or upgrade.
class ShopItem {
  const ShopItem(this.id, this.kind, this.cost, {this.k = '', this.ed, this.card, this.mega = false});
  factory ShopItem.fromJson(Map<String, dynamic> j) => ShopItem(j['id'] as int, j['kind'] as String, j['cost'] as int,
      k: (j['k'] as String?) ?? '', ed: j['ed'] as String?, card: j['card'] == null ? null : PlayCard.fromJson(j['card'] as Map<String, dynamic>), mega: (j['mega'] as bool?) ?? false);
  final int id;
  final String kind;
  final int cost;
  final String k;
  final String? ed;
  final PlayCard? card;
  final bool mega;
  ShopItem copy() => card == null ? this : ShopItem(id, kind, cost, card: card!.copy());
  Map<String, dynamic> toJson() => {
        'id': id, 'kind': kind, 'cost': cost,
        if (kind != 'card') 'k': k,
        'ed': ?ed,
        'card': ?card?.toJson(),
        if (kind == 'pack') 'mega': mega,
      };
}

class CashLine {
  const CashLine(this.label, this.amount);
  final String label;
  final int amount;
}

class Level {
  Level(this.lv, this.n);
  int lv;
  int n;
}

class Shop {
  Shop(this.items, this.rerolls);
  List<ShopItem> items;
  int rerolls;
}

class Pack {
  Pack(this.kind, this.picks, this.items);
  final String kind;
  int picks;
  List<ShopItem> items;
}

class Stats {
  double best = 0;
  String? bestHand;
  double total = 0;
  int played = 0;
  int cleared = 0;
}

List<T> _list<T>(Object? j, T Function(Map<String, dynamic>) f) => [for (final x in j as List) f(x as Map<String, dynamic>)];
List<int> _ints(Object? j) => (j as List).cast<int>().toList();

class Game implements RngHolder {
  Game(this.seed, this.mode, this.deckId);

  factory Game.fromJson(Map<String, dynamic> j) {
    final g = Game(j['seed'] as String, j['mode'] as String, j['deckId'] as String)
      ..v = j['v'] as int
      ..rng = (j['rng'] as Map).cast<String, int>().map(MapEntry.new)
      ..uid = j['uid'] as int
      ..phase = j['phase'] as String
      ..round = j['round'] as int
      ..target = (j['target'] as num).toDouble()
      ..score = (j['score'] as num).toDouble()
      ..hands = j['hands'] as int
      ..discards = j['discards'] as int
      ..money = (j['money'] as num).toInt()
      ..deck = _list(j['deck'], PlayCard.fromJson)
      ..draw = _ints(j['draw'])
      ..hand = _ints(j['hand'])
      ..wilds = _list(j['wilds'], Wild.fromJson)
      ..pocket = _list(j['pocket'], Pocket.fromJson)
      ..levels = {for (final e in (j['levels'] as Map<String, dynamic>).entries) e.key: Level((e.value as Map)['lv'] as int, (e.value as Map)['n'] as int)}
      ..upgrades = (j['upgrades'] as List).cast<String>().toList()
      ..boss = j['boss'] as String
      ..used = (j['used'] as List).cast<String>().toList()
      ..off = j['off'] as int?
      ..cash = _list(j['cash'], (l) => CashLine(l['label'] as String, (l['amount'] as num).toInt()))
      ..tip = j['tip'] as String
      ..stockup = j['stockup'] as bool
      ..won = j['won'] as bool;
    if (j['shop'] case final Map<String, dynamic> s) g.shop = Shop(_list(s['items'], ShopItem.fromJson), s['rerolls'] as int);
    if (j['pack'] case final Map<String, dynamic> p) g.pack = Pack(p['kind'] as String, p['picks'] as int, _list(p['items'], ShopItem.fromJson));
    final s = j['stats'] as Map<String, dynamic>;
    g.stats
      ..best = (s['best'] as num).toDouble()
      ..bestHand = s['bestHand'] as String?
      ..total = (s['total'] as num).toDouble()
      ..played = s['played'] as int
      ..cleared = s['cleared'] as int;
    return g;
  }

  int v = rulesVersion;
  @override
  String seed;
  final String mode;
  final String deckId;
  @override
  Map<String, int> rng = {};
  int uid = 100;
  String phase = 'select';
  int round = 1;
  double target = 0;
  double score = 0;
  int hands = 0;
  int discards = 0;
  int money = 4;
  List<PlayCard> deck = [];
  List<int> draw = [];
  List<int> hand = [];
  List<Wild> wilds = [];
  List<Pocket> pocket = [];
  Map<String, Level> levels = {};
  List<String> upgrades = [];
  String boss = 'blackout';
  List<String> used = [];

  /// Wild switched off by the boss for the current hand.
  int? off;
  Shop? shop;
  Pack? pack;
  List<CashLine> cash = [];
  String tip = 'cash';
  bool stockup = false;
  bool won = false;
  Stats stats = Stats();

  Game copy() {
    final g = Game(seed, mode, deckId)
      ..v = v
      ..rng = {...rng}
      ..uid = uid
      ..phase = phase
      ..round = round
      ..target = target
      ..score = score
      ..hands = hands
      ..discards = discards
      ..money = money
      ..deck = [for (final c in deck) c.copy()]
      ..draw = [...draw]
      ..hand = [...hand]
      ..wilds = [for (final w in wilds) w.copy()]
      ..pocket = [...pocket]
      ..levels = {for (final e in levels.entries) e.key: Level(e.value.lv, e.value.n)}
      ..upgrades = [...upgrades]
      ..boss = boss
      ..used = [...used]
      ..off = off
      ..cash = [...cash]
      ..tip = tip
      ..stockup = stockup
      ..won = won;
    if (shop case final s?) g.shop = Shop([for (final i in s.items) i.copy()], s.rerolls);
    if (pack case final p?) g.pack = Pack(p.kind, p.picks, [for (final i in p.items) i.copy()]);
    g.stats
      ..best = stats.best
      ..bestHand = stats.bestHand
      ..total = stats.total
      ..played = stats.played
      ..cleared = stats.cleared;
    return g;
  }

  Map<String, dynamic> toJson() => {
        'v': v, 'seed': seed, 'mode': mode, 'deckId': deckId, 'rng': rng, 'uid': uid, 'phase': phase, 'round': round, 'target': target, 'score': score,
        'hands': hands, 'discards': discards, 'money': money,
        'deck': [for (final c in deck) c.toJson()],
        'draw': draw, 'hand': hand,
        'wilds': [for (final w in wilds) w.toJson()],
        'pocket': [for (final p in pocket) p.toJson()],
        'levels': {for (final e in levels.entries) e.key: {'lv': e.value.lv, 'n': e.value.n}},
        'upgrades': upgrades, 'boss': boss, 'used': used, 'off': off,
        'shop': shop == null ? null : {'items': [for (final i in shop!.items) i.toJson()], 'rerolls': shop!.rerolls},
        'pack': pack == null ? null : {'kind': pack!.kind, 'picks': pack!.picks, 'items': [for (final i in pack!.items) i.toJson()]},
        'cash': [for (final l in cash) {'label': l.label, 'amount': l.amount}],
        'tip': tip, 'stockup': stockup, 'won': won,
        'stats': {'best': stats.best, 'bestHand': stats.bestHand, 'total': stats.total, 'played': stats.played, 'cleared': stats.cleared},
      };

  /// Card by id, or null when it has left the deck.
  PlayCard? find(int id) {
    for (final c in deck) {
      if (c.id == id) return c;
    }
    return null;
  }
}

/// One player action, in the same shape the server accepts.
class Act {
  const Act(this.a, {this.i, this.c, this.to});
  factory Act.fromJson(Map<String, dynamic> j) => Act(j['a'] as String, i: j['i'] as int?, c: (j['c'] as List?)?.cast<int>(), to: j['to'] as int?);
  final String a;
  final int? i;
  final List<int>? c;
  final int? to;
  Map<String, dynamic> toJson() => {'a': a, 'i': ?i, 'c': ?c, 'to': ?to};
}

/// One line of the scoring log. [t] is what fired: a played card, a card held in hand, or a wild.
class Step {
  const Step(this.t, this.id, this.k, this.v, this.c, this.m);
  factory Step.fromJson(Map<String, dynamic> j) => Step(j['t'] as String, j['id'] as int, j['k'] as String, j['v'] as num, (j['c'] as num).toDouble(), (j['m'] as num).toDouble());
  final String t;
  final int id;

  /// chips, mult, times, cash, again, shatter or jam.
  final String k;
  final num v;
  final double c;
  final double m;
  Map<String, dynamic> toJson() => {'t': t, 'id': id, 'k': k, 'v': v, 'c': c, 'm': m};
}

sealed class Out {
  const Out();
  static Out fromJson(Map<String, dynamic> j) => switch (j['o']) {
        'hand' => OutHand(j['hand'] as String, j['lv'] as int, _ints(j['cards']), _ints(j['scoring']), j['c0'] as int, j['m0'] as int, _list(j['steps'], Step.fromJson), (j['total'] as num).toDouble(), j['blocked'] as String?),
        'level' => OutLevel(j['hand'] as String, j['lv'] as int),
        _ => OutNote('${j['text']}'),
      };
  Map<String, dynamic> toJson();
}

class OutHand extends Out {
  const OutHand(this.hand, this.lv, this.cards, this.scoring, this.c0, this.m0, this.steps, this.total, this.blocked);
  final String hand;
  final int lv;
  final List<int> cards;
  final List<int> scoring;
  final int c0;
  final int m0;
  final List<Step> steps;
  final double total;
  final String? blocked;
  @override
  Map<String, dynamic> toJson() => {'o': 'hand', 'hand': hand, 'lv': lv, 'cards': cards, 'scoring': scoring, 'c0': c0, 'm0': m0, 'steps': [for (final s in steps) s.toJson()], 'total': total, 'blocked': blocked};
}

class OutNote extends Out {
  const OutNote(this.text);
  final String text;
  @override
  Map<String, dynamic> toJson() => {'o': 'note', 'text': text};
}

class OutLevel extends Out {
  const OutLevel(this.hand, this.lv);
  final String hand;
  final int lv;
  @override
  Map<String, dynamic> toJson() => {'o': 'level', 'hand': hand, 'lv': lv};
}

/// An illegal move, with a message for the player.
class RuleError implements Exception {
  const RuleError(this.message);
  final String message;
  @override
  String toString() => message;
}

Never _deny(String msg) => throw RuleError(msg);

/* ---------- derived values ---------- */

int districtOf(int round) => (round / 3).ceil();
int slotOf(int round) => (round - 1) % 3;
bool isBossRound(Game st) => slotOf(st.round) == 2;
BossDef? activeBoss(Game st) => isBossRound(st) ? bosses[st.boss]! : null;

bool _bossJams(String boss, PlayCard c) => switch (boss) {
      'blackout' => c.r >= 11 && c.r <= 13,
      'jamspade' => c.s == 0,
      'jamheart' => c.s == 1,
      'jamclub' => c.s == 2,
      'jamdiamond' => c.s == 3,
      _ => false,
    };

const _base = [280, 750, 1900, 4500, 9500, 17000, 29000, 44000];
double _min(double a, double b) => a < b ? a : b;
int _maxI(int a, int b) => a > b ? a : b;
int _minI(int a, int b) => a < b ? a : b;

double targetFor(int round, String boss) {
  final d = districtOf(round);
  var base = _base[_minI(d, _base.length) - 1].toDouble();
  for (var k = _base.length + 1; k <= d; k++) {
    base = _min(_cap, base * (1.6 + 0.4 * (k - _base.length)));
  }
  final slot = slotOf(round);
  final mul = slot == 2 ? (bosses[boss]!.tgt ?? tables[2].tgt) : tables[slot].tgt;
  // Halves round up, as in JavaScript.
  final x = base * mul;
  final f = x.floorToDouble();
  return _min(_cap, x - f >= 0.5 ? f + 1 : f);
}

int _count(Game st, String k) => st.wilds.where((w) => w.k == k).length;
int _owns(Game st, String u) => st.upgrades.contains(u) ? 1 : 0;

int handSize(Game st) => _maxI(1, 8 + _count(st, 'deeppockets') + _owns(st, 'bigcoat') + (st.phase == 'pack' ? 0 : (activeBoss(st)?.handSize ?? 0)));
int wildSlots(Game st) => 5 + _owns(st, 'shelf');
int pocketSlots(Game st) => 2 + _owns(st, 'sidepocket');
int _maxHands(Game st) => _maxI(1, 4 + _count(st, 'extrashift') + _owns(st, 'overtime') + (st.deckId == 'overtime' ? 1 : 0));
int _maxDiscards(Game st) => (activeBoss(st)?.noDiscards ?? false) ? 0 : 3 + _count(st, 'sparebin') + _owns(st, 'binbags') + (st.deckId == 'midnight' ? 1 : 0);
int interestCap(Game st) => _owns(st, 'savings') == 1 ? 10 : 5;
int rerollCost(Game st) => _maxI(0, 5 - 2 * _owns(st, 'regular') + (st.shop?.rerolls ?? 0));
int minMoney(Game st) => _count(st, 'loanshark') > 0 ? -15 : 0;
bool canPay(Game st, int cost) => cost <= 0 || st.money - cost >= minMoney(st);

bool isOff(Game st, int id) => st.phase != 'shop' && st.phase != 'pack' && st.off == id;
bool isJammed(Game st, PlayCard c) => (st.phase == 'play' || st.phase == 'wait') && isBossRound(st) && _bossJams(st.boss, c);

HandRules rulesOf(Game st) {
  bool on(String k) => st.wilds.any((w) => w.k == k && !isOff(st, w.id));
  return HandRules(four: on('loosestitch'), gap: on('shortcut'), smear: on('colorfilter'), splash: on('splashzone'));
}

({int lv, int chips, int mult}) handBase(Game st, String h) {
  final lv = st.levels[h]!.lv;
  final d = handDefs[h]!;
  var chips = d.chips + d.upChips * (lv - 1);
  var mult = d.mult + d.upMult * (lv - 1);
  if (st.phase == 'play' && isBossRound(st) && st.boss == 'dampener') {
    chips = (chips + 1) ~/ 2;
    mult = (mult + 1) ~/ 2;
  }
  return (lv: lv, chips: chips, mult: mult);
}

int wildCost(String k, [String? ed]) => wildDef(k).cost + (ed == null ? 0 : editions[ed]!.cost);
int sellValue(Wild w) => _maxI(1, wildCost(w.k, w.ed) ~/ 2);
int _price(Game st, int base) => _owns(st, 'haggler') == 1 ? _maxI(1, (base * 0.75).floor()) : base;

PlayCard cardOf(Game st, int id) => st.find(id) ?? _deny('That card is not in your deck');

/* ---------- setup ---------- */

List<PlayCard> _startDeck(String id) {
  final out = <PlayCard>[];
  for (var s = 0; s < 4; s++) {
    for (var r = 2; r <= 14; r++) {
      if (id == 'backalley' && r >= 11 && r <= 13) continue;
      out.add(PlayCard(out.length + 1, r, id == 'duotone' ? s % 2 : s));
    }
  }
  return out;
}

Game newGame({required String seed, required String deck, String mode = 'solo'}) {
  if (!decks.containsKey(deck)) _deny('Unknown deck');
  final st = Game(seed, mode, deck)
    ..money = deck == 'gilded' ? 14 : 4
    ..deck = _startDeck(deck)
    ..levels = {for (final h in hands) h.id: Level(1, 0)};
  _setupRound(st);
  return st;
}

int _uid(Game st) => st.uid++;

/// Prepare the current round: choose the district boss when a new district opens.
void _setupRound(Game st) {
  if (slotOf(st.round) == 0) {
    final finale = districtOf(st.round) % 8 == 0;
    final pool = bosses.keys.where((b) {
      final def = bosses[b]!;
      if (def.finale != finale) return false;
      if (def.solo && st.mode != 'solo') return false;
      return b != st.boss || finale;
    }).toList();
    st.boss = pick(st, 'boss', pool);
  }
  st.tip = pick(st, 'tip', const ['cash', 'charm', 'signal', 'stockup']);
  st.target = targetFor(st.round, st.boss);
  st.score = 0;
  st.phase = 'select';
}

void _pickOff(Game st) {
  st.off = null;
  if (!isBossRound(st) || st.wilds.isEmpty) return;
  if (st.boss == 'deadletter') st.off = st.wilds[0].id;
  if (st.boss == 'thehouse') st.off = pick(st, 'off', st.wilds).id;
}

void _drawUp(Game st) {
  final size = handSize(st);
  while (st.hand.length < size && st.draw.isNotEmpty) {
    st.hand.add(st.draw.removeLast());
  }
}

List<int> _shuffledIds(Game st, String stream) => shuffle(st, stream, [for (final c in st.deck) c.id]..sort());

void beginRound(Game st) {
  st.shop = null;
  st.pack = null;
  st.cash = [];
  for (var i = 0; i < st.wilds.length; i++) {
    final w = st.wilds[i];
    if (w.k == 'shredder' && i + 1 < st.wilds.length) {
      w.n += 3 * sellValue(st.wilds[i + 1]);
      st.wilds.removeAt(i + 1);
    }
  }
  st.phase = 'play';
  st.score = 0;
  st.used = [];
  st.hands = _maxHands(st);
  st.discards = _maxDiscards(st);
  st.hand = [];
  st.draw = _shuffledIds(st, 'deck:${st.round}');
  _pickOff(st);
  _drawUp(st);
}

/* ---------- scoring ---------- */

/// The definition a wild acts as, after resolving Copycat chains.
({WildDef def, Wild w})? actsAs(Game st, int i) {
  var j = i;
  while (j < st.wilds.length && st.wilds[j].k == 'copycat') {
    j++;
  }
  if (j >= st.wilds.length) return null;
  final w = st.wilds[j];
  final def = wildDef(w.k);
  return j != i && def.nocopy ? null : (def: def, w: w);
}

class _Scorer implements Score {
  _Scorer(this.st, this.played, this.hand, int chips0, int mult0)
      : c = chips0.toDouble(),
        m = mult0.toDouble(),
        rules = rulesOf(st),
        allFace = st.wilds.any((w) => w.k == 'alleyes' && !isOff(st, w.id));
  @override
  final Game st;
  @override
  final List<PlayCard> played;
  @override
  final HandResult hand;
  final HandRules rules;
  final bool allFace;
  double c;
  double m;
  (String, int) src = ('card', 0);
  final steps = <Step>[];

  void log(String k, num v) => steps.add(Step(src.$1, src.$2, k, v, c, m));
  @override
  bool isFace(PlayCard card) => allFace || (card.r >= 11 && card.r <= 13);
  @override
  bool isSuit(PlayCard card, int s) => cardIsSuit(card, s, rules.smear);
  @override
  void chips(num n) {
    c = _min(_cap, c + n);
    log('chips', n);
  }

  @override
  void mult(num n) {
    m = _min(_cap, m + n);
    log('mult', n);
  }

  @override
  void times(num n) {
    m = _min(_cap, m * n);
    log('times', n);
  }

  @override
  void cash(int n) {
    st.money += n;
    log('cash', n);
  }

  @override
  bool chance(double p) => roll(st, 'luck') < p;
  @override
  int int_(int max) => rollInt(st, 'luck', max);

  ({double total, List<int> shattered}) run() {
    final held = [for (final id in st.hand) cardOf(st, id)];
    final crew = <({Wild self, WildDef def, Wild w})>[];
    for (var i = 0; i < st.wilds.length; i++) {
      if (isOff(st, st.wilds[i].id)) continue;
      if (actsAs(st, i) case final a?) crew.add((self: st.wilds[i], def: a.def, w: a.w));
    }
    final scoring = hand.scoring.toSet();
    var sawScored = false;
    var sawFace = false;
    for (final card in played) {
      if (!scoring.contains(card.id)) continue;
      src = ('card', card.id);
      if (isJammed(st, card)) {
        log('jam', 0);
        continue;
      }
      final face = isFace(card);
      final first = (scored: !sawScored, face: face && !sawFace);
      sawScored = true;
      if (face) sawFace = true;
      final repeats = <(String, int)>[];
      if (card.e == 'echo') repeats.add(('card', card.id));
      for (final a in crew) {
        final n = a.def.again?.call(this, card, a.w, first) ?? 0;
        for (var k = 0; k < n; k++) {
          repeats.add(('wild', a.self.id));
        }
      }
      for (var rep = 0; rep <= repeats.length; rep++) {
        if (rep > 0) {
          src = repeats[rep - 1];
          log('again', 1);
        }
        src = ('card', card.id);
        chips(cardChips(card.r));
        if (card.e == 'chrome') chips(40);
        if (card.e == 'live') mult(5);
        if (card.e == 'glass') times(2);
        for (final a in crew) {
          src = ('wild', a.self.id);
          a.def.onCard?.call(this, card, a.w, first);
        }
      }
    }
    for (final card in held) {
      if (isJammed(st, card)) continue;
      src = ('held', card.id);
      if (card.e == 'ballast') times(1.5);
      for (final a in crew) {
        src = ('wild', a.self.id);
        a.def.onHeld?.call(this, card, a.w);
      }
    }
    for (var i = 0; i < st.wilds.length; i++) {
      final w = st.wilds[i];
      if (isOff(st, w.id)) continue;
      src = ('wild', w.id);
      if (w.ed == 'neon') chips(50);
      if (w.ed == 'aurora') mult(10);
      final a = actsAs(st, i);
      a?.def.onHand?.call(this, a.w);
      if (w.ed == 'spectrum') times(1.5);
    }
    final shattered = <int>[];
    for (final card in played) {
      if (card.e == 'glass' && scoring.contains(card.id) && !isJammed(st, card) && chance(0.25)) {
        src = ('card', card.id);
        shattered.add(card.id);
        log('shatter', 0);
      }
    }
    return (total: _min(_cap, (c * m).floorToDouble()), shattered: shattered);
  }
}

List<PlayCard> _takeFromHand(Game st, List<int> ids) {
  if (ids.isEmpty) _deny('Select at least 1 card');
  if (ids.length > maxPlay) _deny('Select at most 5 cards');
  if (ids.toSet().length != ids.length || ids.any((id) => !st.hand.contains(id))) _deny('Those cards are not in your hand');
  return [for (final id in ids) cardOf(st, id)];
}

void _destroy(Game st, List<int> ids) {
  st.deck.removeWhere((c) => ids.contains(c.id));
  st.hand.removeWhere(ids.contains);
  st.draw.removeWhere(ids.contains);
}

void _play(Game st, List<int> ids, List<Out> out) {
  final cards = _takeFromHand(st, ids);
  if (st.hands <= 0) _deny('No hands left');
  final res = evaluate(cards, rulesOf(st));
  final boss = isBossRound(st) ? st.boss : null;
  final blocked = boss == 'crowd' && cards.length != 5
      ? 'Full Crowd: only 5 cards score'
      : boss == 'encore' && st.used.contains(res.type)
          ? 'No Encore: ${handDefs[res.type]!.name} already played'
          : null;
  st.hand.removeWhere(ids.contains);
  st.hands -= 1;
  st.levels[res.type]!.n += 1;
  if (!st.used.contains(res.type)) st.used.add(res.type);
  st.stats.played += 1;
  if (boss == 'tollgate') st.money = _maxI(_minI(st.money, 0), st.money - cards.length);

  final b = handBase(st, res.type);
  var steps = const <Step>[];
  var total = 0.0;
  if (blocked == null) {
    for (final w in st.wilds) {
      if (!isOff(st, w.id)) wildDef(w.k).onPlay?.call(st, w, res);
    }
    final x = _Scorer(st, cards, res, b.chips, b.mult);
    final r = x.run();
    steps = x.steps;
    total = r.total;
    if (r.shattered.isNotEmpty) {
      _destroy(st, r.shattered);
      for (final _ in r.shattered) {
        for (final w in st.wilds) {
          if (!isOff(st, w.id)) wildDef(w.k).onShatter?.call(st, w);
        }
      }
    }
  }
  st.score = _min(_cap, st.score + total);
  st.stats.total = _min(_cap, st.stats.total + total);
  if (total > st.stats.best) {
    st.stats.best = total;
    st.stats.bestHand = res.type;
  }
  out.add(OutHand(res.type, b.lv, ids, res.scoring, b.chips, b.mult, steps, total, blocked));

  if (st.mode == 'solo' && st.score >= st.target) return settleRound(st);
  if (st.hands > 0) {
    _drawUp(st);
    _pickOff(st);
  }
  _checkStuck(st, out);
}

/// End the round when no further hand can be played.
void _checkStuck(Game st, List<Out> out) {
  if (st.phase != 'play' || (st.hands > 0 && st.hand.isNotEmpty)) return;
  if (st.mode != 'solo') {
    st.phase = 'wait';
    return;
  }
  final ins = st.wilds.indexWhere((w) => w.k == 'insurance' && !isOff(st, w.id));
  if (ins >= 0 && st.score >= st.target * 0.25) {
    st.wilds.removeAt(ins);
    out.add(const OutNote('Insurance Policy paid out. You survive this round'));
    return settleRound(st);
  }
  st.phase = 'over';
}

/// Pay out a finished round. Solo waits on the receipt; multiplayer goes straight to the shop.
void settleRound(Game st) {
  final table = tables[slotOf(st.round)];
  final lines = [CashLine(table.name, table.pay)];
  if (st.hands > 0) lines.add(CashLine('${st.hands} unused hand${st.hands > 1 ? 's' : ''}', st.hands));
  final gilt = st.hand.where((id) {
    final c = cardOf(st, id);
    return c.e == 'gilt' && !isJammed(st, c);
  }).length;
  if (gilt > 0) lines.add(CashLine('Gilt cards in hand', 3 * gilt));
  for (var i = 0; i < st.wilds.length; i++) {
    final w = st.wilds[i];
    if (isOff(st, w.id)) continue;
    final a = actsAs(st, i);
    if (a?.def.onRoundEnd == null) continue;
    // A copy earns the same cash but must not grow the original a second time.
    final amount = a!.def.onRoundEnd!(st, identical(a.w, w) ? w : a.w.copy());
    if (amount != 0) lines.add(CashLine(wildDef(w.k).name, amount));
  }
  final interest = _minI(interestCap(st), _maxI(0, st.money) ~/ 5);
  if (interest > 0) lines.add(CashLine('Interest (\$1 per \$5)', interest));
  st.cash = lines;
  st.stats.cleared += 1;
  st.hand = [];
  st.draw = [];
  st.off = null;
  if (st.mode == 'solo') {
    st.phase = 'cashout';
    if (st.round == finalRound) {
      st.won = true;
      st.phase = 'won';
    }
  } else {
    _collect(st);
  }
}

void _collect(Game st) {
  for (final l in st.cash) {
    st.money += l.amount;
  }
  _openShop(st);
}

void advanceRound(Game st) {
  st.shop = null;
  st.pack = null;
  st.hand = [];
  st.draw = [];
  st.round += 1;
  _setupRound(st);
}

/* ---------- shop ---------- */

({String k, String? ed})? _rollWild(Game st, String stream, Set<String> taken) {
  final r = roll(st, stream);
  final want = r < 0.68 ? 'common' : r < 0.94 ? 'uncommon' : r < 0.992 ? 'rare' : 'legendary';
  final ok = wildIds.where((k) => !taken.contains(k) && !(wildDef(k).solo && st.mode != 'solo')).toList();
  if (ok.isEmpty) return null;
  final tier = ok.where((k) => wildDef(k).rar == want).toList();
  final k = pick(st, stream, tier.isNotEmpty ? tier : ok);
  final e = roll(st, stream);
  return (k: k, ed: e < 0.015 ? 'spectrum' : e < 0.04 ? 'aurora' : e < 0.08 ? 'neon' : null);
}

/// Secret hands only appear as signals once you have played them.
List<String> _signalPool(Game st) => [for (final h in hands) if (!h.secret || st.levels[h.id]!.n > 0) h.id];
final List<String> charmIds = charms.keys.toList(growable: false);
final List<String> enhIds = enhancements.keys.toList(growable: false);

ShopItem _wildItem(Game st, ({String k, String? ed}) w, int cost) => ShopItem(_uid(st), 'wild', cost, k: w.k, ed: w.ed);

ShopItem _rollItem(Game st, String stream, Set<String> taken) {
  final r = roll(st, stream);
  if (r < 0.7) {
    final w = _rollWild(st, stream, taken);
    if (w != null) {
      taken.add(w.k);
      return _wildItem(st, w, _price(st, wildCost(w.k, w.ed)));
    }
  }
  if (r < 0.86) return ShopItem(_uid(st), 'charm', _price(st, 3), k: pick(st, stream, charmIds));
  return ShopItem(_uid(st), 'signal', _price(st, 3), k: pick(st, stream, _signalPool(st)));
}

Set<String> _takenWilds(Game st) => {
      for (final w in st.wilds) w.k,
      for (final i in st.shop?.items ?? const <ShopItem>[])
        if (i.kind == 'wild') i.k,
    };

List<ShopItem> _stockShelf(Game st) {
  final taken = _takenWilds(st);
  return [for (var i = 0; i < 2 + _owns(st, 'widecounter'); i++) _rollItem(st, 'shop:${st.round}', taken)];
}

void _openShop(Game st) {
  st.phase = 'shop';
  st.shop = Shop([], 0);
  final items = _stockShelf(st);
  final stream = 'packs:${st.round}';
  if (st.stockup) {
    st.stockup = false;
    final w = _rollWild(st, stream, {..._takenWilds(st), for (final i in items) if (i.kind == 'wild') i.k});
    if (w != null) items.add(_wildItem(st, w, 0));
  }
  for (var i = 0; i < 2; i++) {
    // The first pack of a run is always a Wild Pack, so nobody starts without a chance to build.
    final k = st.stats.cleared == 1 && i == 0 ? 'wilds' : pick(st, stream, const ['cards', 'charms', 'charms', 'signals', 'signals', 'wilds']);
    final mega = roll(st, stream) < 0.2;
    items.add(ShopItem(_uid(st), 'pack', _price(st, packs[k]!.cost + (mega ? 3 : 0)), k: k, mega: mega));
  }
  if (upgrades.keys.any((u) => !st.upgrades.contains(u))) {
    // One upgrade per district: the same offer stays until the district changes or you buy it.
    final d = districtOf(st.round);
    final order = shuffle(RngHolder(st.seed, {}), 'upgrade:$d', upgrades.keys.toList());
    final offer = order.firstWhere((u) => !st.upgrades.contains(u));
    if ((st.rng['bought:$d'] ?? 0) == 0) items.add(ShopItem(_uid(st), 'upgrade', _price(st, 10), k: offer));
  }
  st.shop!.items = items;
}

void _openPack(Game st, String kind, bool mega) {
  final stream = 'open:${st.round}';
  final n = packs[kind]!.show + (mega ? 2 : 0);
  final items = <ShopItem>[];
  final taken = _takenWilds(st);
  final seen = <String>{};
  while (items.length < n) {
    if (kind == 'cards') {
      final id = _uid(st);
      final r = 2 + rollInt(st, stream, 13);
      final card = PlayCard(id, r, rollInt(st, stream, 4));
      if (roll(st, stream) < 0.45) card.e = pick(st, stream, enhIds);
      items.add(ShopItem(id, 'card', 0, card: card));
    } else if (kind == 'wilds') {
      final w = _rollWild(st, stream, taken);
      if (w == null) break;
      taken.add(w.k);
      items.add(_wildItem(st, w, 0));
    } else {
      final k = pick(st, stream, (kind == 'charms' ? charmIds : _signalPool(st)).where((c) => !seen.contains(c)).toList());
      seen.add(k);
      items.add(ShopItem(_uid(st), kind == 'charms' ? 'charm' : 'signal', 0, k: k));
    }
  }
  st.pack = Pack(kind, mega ? 2 : 1, items);
  st.phase = 'pack';
  if (kind == 'charms') {
    st.draw = _shuffledIds(st, stream);
    st.hand = [];
    _drawUp(st);
  }
}

void _closePack(Game st) {
  st.pack = null;
  st.hand = [];
  st.draw = [];
  st.phase = 'shop';
}

void _gain(Game st, ShopItem item) {
  if (item.kind == 'wild') {
    if (st.wilds.length >= wildSlots(st)) _deny('No free wild slot. Sell one first');
    st.wilds.add(Wild(item.id, item.k, wildDef(item.k).n0, item.ed));
  } else if (item.kind == 'charm' || item.kind == 'signal') {
    if (st.pocket.length >= pocketSlots(st)) _deny('Your pockets are full. Use or sell something first');
    st.pocket.add(Pocket(item.id, item.kind, item.k));
  } else if (item.kind == 'card') {
    st.deck.add(item.card!);
  }
}

ShopItem _itemIn(List<ShopItem> items, int id) {
  for (final i in items) {
    if (i.id == id) return i;
  }
  _deny('That item is gone');
}

void _buy(Game st, int id) {
  final shop = st.shop ?? _deny('The shop is closed');
  final item = _itemIn(shop.items, id);
  if (!canPay(st, item.cost)) _deny('Not enough money');
  if (item.kind == 'upgrade') {
    st.upgrades.add(item.k);
    st.rng['bought:${districtOf(st.round)}'] = 1;
  } else if (item.kind != 'pack') {
    _gain(st, item);
  }
  st.money -= item.cost;
  shop.items = shop.items.where((i) => i.id != id).toList();
  if (item.kind == 'pack') _openPack(st, item.k, item.mega);
}

/* ---------- charms and signals ---------- */

void _levelUp(Game st, String h, List<Out> out) {
  st.levels[h]!.lv += 1 + _owns(st, 'tuner');
  out.add(OutLevel(h, st.levels[h]!.lv));
}

void _useCharm(Game st, String k, List<int> ids, List<Out> out, int freeing) {
  final d = charms[k]!;
  if (d.hi > 0) {
    if (st.hand.isEmpty) _deny('You need cards in hand to use this');
    if (ids.length < d.lo || ids.length > d.hi) _deny(d.lo == d.hi ? 'Select exactly ${d.lo} card${d.lo > 1 ? 's' : ''}' : 'Select ${d.lo} to ${d.hi} cards');
    _takeFromHand(st, ids);
  }
  final cards = d.hi > 0 ? [for (final id in ids) cardOf(st, id)] : const <PlayCard>[];
  for (final c in cards) {
    if (d.enh != null) c.e = d.enh;
    if (d.suit != null) c.s = d.suit!;
  }
  switch (k) {
    case 'ladder':
      for (final c in cards) {
        c.r = c.r == 14 ? 2 : c.r + 1;
      }
    case 'matchbook':
      if (st.deck.length - cards.length < 5) _deny('Your deck cannot go below 5 cards');
      _destroy(st, ids);
      if (st.phase == 'play') {
        _drawUp(st);
        _checkStuck(st, out);
      }
    case 'carbon':
      cards[0]
        ..r = cards[1].r
        ..s = cards[1].s
        ..e = cards[1].e;
    case 'payday':
      st.money += _minI(20, _maxI(0, st.money));
    case 'stranger':
      if (st.wilds.length >= wildSlots(st)) _deny('No free wild slot. Sell one first');
      final w = _rollWild(st, 'stranger', _takenWilds(st)) ?? _deny('No wilds left to find');
      _gain(st, _wildItem(st, w, 0));
      out.add(OutNote('${wildDef(w.k).name} joins your wilds'));
    case 'antenna':
      final room = pocketSlots(st) - (st.pocket.length - freeing);
      if (room <= 0) _deny('You need a free pocket');
      for (var i = 0; i < _minI(2, room); i++) {
        st.pocket.add(Pocket(_uid(st), 'signal', pick(st, 'antenna', _signalPool(st))));
      }
    case 'tubebender':
      final plain = st.wilds.where((w) => w.ed == null).toList();
      if (plain.isEmpty) _deny('You have no plain wild to upgrade');
      final w = pick(st, 'bender', plain);
      w.ed = pick(st, 'bender', const ['neon', 'neon', 'aurora', 'aurora', 'spectrum']);
      out.add(OutNote('${wildDef(w.k).name} is now ${editions[w.ed]!.name}'));
  }
}

void _usePocket(Game st, int id, List<int> ids, List<Out> out) {
  final at = st.pocket.indexWhere((q) => q.id == id);
  if (at < 0) _deny('You do not have that');
  final p = st.pocket[at];
  if (p.kind == 'signal') {
    _levelUp(st, p.k, out);
  } else {
    _useCharm(st, p.k, ids, out, 1);
  }
  st.pocket.removeWhere((q) => q.id == id);
}

void _pickFromPack(Game st, int id, List<int> ids, List<Out> out) {
  final pack = st.pack ?? _deny('No pack is open');
  final item = _itemIn(pack.items, id);
  if (item.kind == 'signal') {
    _levelUp(st, item.k, out);
  } else if (item.kind == 'charm') {
    _useCharm(st, item.k, ids, out, 0);
  } else {
    _gain(st, item);
  }
  pack.items = pack.items.where((i) => i.id != id).toList();
  pack.picks -= 1;
  if (pack.picks <= 0 || pack.items.isEmpty) _closePack(st);
}

/* ---------- actions ---------- */

void _need(Game st, List<String> p) {
  if (!p.contains(st.phase)) _deny('You cannot do that right now');
}

void _soloOnly(Game st) {
  if (st.mode != 'solo') _deny('Not available in online games');
}

const _arrange = ['select', 'play', 'shop', 'pack'];

/// Apply one player action. The input is never modified; an illegal action throws [RuleError].
({Game st, List<Out> out}) act(Game prev, Act action) {
  final st = prev.copy();
  final out = <Out>[];
  switch (action.a) {
    case 'start':
      _soloOnly(st);
      _need(st, const ['select']);
      beginRound(st);
    case 'skip':
      _soloOnly(st);
      _need(st, const ['select']);
      if (isBossRound(st)) _deny('A boss table cannot be skipped');
      final tip = st.tip;
      if (tip == 'cash') {
        st.money += 6;
      } else if (tip == 'stockup') {
        st.stockup = true;
      } else if (st.pocket.length < pocketSlots(st)) {
        final id = _uid(st);
        st.pocket.add(Pocket(id, tip, pick(st, 'tipgift', tip == 'charm' ? charmIds : _signalPool(st))));
      } else {
        out.add(const OutNote('Your pockets were full, so the tip was lost'));
      }
      advanceRound(st);
    case 'play':
      _need(st, const ['play']);
      _play(st, [...action.c!], out);
    case 'discard':
      _need(st, const ['play']);
      final cards = _takeFromHand(st, action.c!);
      if (st.discards <= 0) _deny('No discards left');
      st.discards -= 1;
      st.hand.removeWhere(action.c!.contains);
      for (var i = 0; i < st.wilds.length; i++) {
        final w = st.wilds[i];
        final a = isOff(st, w.id) ? null : actsAs(st, i);
        final cash = a?.def.onDiscard?.call(st, a.w, cards) ?? 0;
        if (cash != 0) {
          st.money += cash;
          out.add(OutNote('${wildDef(w.k).name}: +\$$cash'));
        }
      }
      _drawUp(st);
      _checkStuck(st, out);
    case 'stand':
      if (st.mode == 'solo') _deny('Not available in solo runs');
      _need(st, const ['play']);
      st.phase = 'wait';
    case 'collect':
      _need(st, const ['cashout']);
      _collect(st);
    case 'endless':
      _need(st, const ['won']);
      st.phase = 'cashout';
    case 'buy':
      _need(st, const ['shop']);
      _buy(st, action.i!);
    case 'reroll':
      _need(st, const ['shop']);
      final cost = rerollCost(st);
      if (!canPay(st, cost)) _deny('Not enough money');
      st.money -= cost;
      final shop = st.shop!;
      final keep = shop.items.where((i) => i.kind == 'pack' || i.kind == 'upgrade').toList();
      shop.items = keep;
      shop.items = [..._stockShelf(st), ...keep];
      shop.rerolls += 1;
    case 'sell':
      _need(st, _arrange);
      final at = st.wilds.indexWhere((q) => q.id == action.i);
      if (at >= 0) {
        st.money += sellValue(st.wilds.removeAt(at));
      } else if (st.pocket.any((q) => q.id == action.i)) {
        st.money += 1;
        st.pocket.removeWhere((q) => q.id == action.i);
      } else {
        _deny('You do not have that');
      }
    case 'use':
      _need(st, _arrange);
      _usePocket(st, action.i!, action.c!, out);
    case 'pick':
      _need(st, const ['pack']);
      _pickFromPack(st, action.i!, action.c!, out);
    case 'skippack':
      _need(st, const ['pack']);
      _closePack(st);
    case 'move':
      _need(st, _arrange);
      final from = st.wilds.indexWhere((w) => w.id == action.i);
      if (from < 0) _deny('You do not have that wild');
      final w = st.wilds.removeAt(from);
      st.wilds.insert(_maxI(0, _minI(st.wilds.length, action.to!)), w);
    case 'next':
      _need(st, const ['shop']);
      if (st.mode == 'solo') {
        advanceRound(st);
      } else {
        st.shop = null;
        st.phase = 'ready';
      }
    default:
      _deny('You cannot do that right now');
  }
  return (st: st, out: out);
}
