/// The wilds and what they do. Port of shared/wilds.ts; the order of this map decides what the shop offers.
library;

import 'engine.dart';
import 'hands.dart';

/// What a wild can do while a hand is being scored. Each call is logged so the table can show it.
abstract class Score {
  Game get st;
  HandResult get hand;
  List<PlayCard> get played;
  bool isFace(PlayCard c);
  bool isSuit(PlayCard c, int s);
  void chips(num n);
  void mult(num n);
  void times(num n);
  void cash(int n);
  bool chance(double p);
  int int_(int max);
}

typedef First = ({bool scored, bool face});

class WildDef {
  const WildDef(
    this.name, this.rar, this.cost, this.desc, {
    this.solo = false, this.nocopy = false, this.n0 = 0, this.onCard, this.onHeld, this.onHand, this.again, this.onPlay, this.onDiscard, this.onShatter, this.onRoundEnd,
  });
  final String name;
  final String rar;
  final int cost;
  final String Function(Wild? w, Game? st) desc;

  /// Not offered in multiplayer, where the effect has no meaning.
  final bool solo;

  /// Passive rule or growth effects cannot be copied.
  final bool nocopy;

  /// Starting value of the counter `n`.
  final num n0;
  final void Function(Score x, PlayCard c, Wild w, First first)? onCard;
  final void Function(Score x, PlayCard c, Wild w)? onHeld;
  final void Function(Score x, Wild w)? onHand;
  final int Function(Score x, PlayCard c, Wild w, First first)? again;

  /// Runs once before scoring; used to grow counters. Never copied.
  final void Function(Game st, Wild w, HandResult h)? onPlay;
  final int Function(Game st, Wild w, List<PlayCard> cards)? onDiscard;
  final void Function(Game st, Wild w)? onShatter;

  /// Returns cash earned at the end of the round.
  final int Function(Game st, Wild w)? onRoundEnd;
}

/// Writes a number the way the web game does: no trailing ".0".
String numText(num n) => n is double && n == n.truncateToDouble() && n.abs() < 1e15 ? '${n.toInt()}' : '$n';
String _n2(num n) => numText((n * 100).round() / 100);
num _max0(num n) => n < 0 ? 0 : n;

WildDef _suitSign(String name, int s, String suit) => WildDef(name, 'common', 4, (_, _) => 'Each scored $suit gives +3 Mult', onCard: (x, c, _, _) {
      if (x.isSuit(c, s)) x.mult(3);
    });

WildDef _ifHas(String name, String rar, int cost, String k, String label, String kind, num v) => WildDef(
      name, rar, cost,
      (_, _) => '${kind == 'times' ? '×$v Mult' : '+$v ${kind == 'chips' ? 'Chips' : 'Mult'}'} if the hand contains a $label',
      onHand: (x, _) {
        if (!x.hand.has.contains(k)) return;
        switch (kind) {
          case 'chips': x.chips(v);
          case 'mult': x.mult(v);
          default: x.times(v);
        }
      },
    );

int _ballast(Game st) => st.deck.where((c) => c.e == 'ballast').length;

final Map<String, WildDef> wilds = {
  'streetlamp': WildDef('Street Lamp', 'common', 3, (_, _) => '+4 Mult', onHand: (x, _) => x.mult(4)),
  'lantern': _suitSign('Red Lantern', 1, 'Heart'),
  'awning': _suitSign('Amber Awning', 3, 'Diamond'),
  'exitsign': _suitSign('Exit Sign', 2, 'Club'),
  'payphone': _suitSign('Blue Payphone', 0, 'Spade'),
  'twinbrolly': _ifHas('Twin Umbrellas', 'common', 4, 'pair', 'Pair', 'mult', 8),
  'espresso': _ifHas('Triple Espresso', 'common', 4, 'trips', 'Three of a Kind', 'mult', 14),
  'nighttrain': _ifHas('Night Train', 'common', 4, 'straight', 'Straight', 'mult', 14),
  'paintjob': _ifHas('Paint Job', 'common', 4, 'flush', 'Flush', 'mult', 12),
  'loosechange': _ifHas('Loose Change', 'common', 3, 'pair', 'Pair', 'chips', 50),
  'longqueue': _ifHas('Long Queue', 'common', 4, 'straight', 'Straight', 'chips', 110),
  'spraycan': _ifHas('Spray Can', 'common', 4, 'flush', 'Flush', 'chips', 90),
  'smalltalk': WildDef('Small Talk', 'common', 5, (_, _) => '+18 Mult if you play 3 or fewer cards', onHand: (x, _) {
    if (x.played.length <= 3) x.mult(18);
  }),
  'oddjob': WildDef('Odd Job', 'common', 4, (_, _) => 'Each scored A, 3, 5, 7 or 9 gives +30 Chips', onCard: (x, c, _, _) {
    if (c.r == 14 || (c.r < 10 && c.r.isOdd)) x.chips(30);
  }),
  'evenkeel': WildDef('Even Keel', 'common', 4, (_, _) => 'Each scored 2, 4, 6, 8 or 10 gives +4 Mult', onCard: (x, c, _, _) {
    if (c.r <= 10 && c.r.isEven) x.mult(4);
  }),
  'paparazzi': WildDef('Paparazzi', 'common', 4, (_, _) => 'Each scored face card gives +30 Chips', onCard: (x, c, _, _) {
    if (x.isFace(c)) x.chips(30);
  }),
  'acepilot': WildDef('Ace Pilot', 'common', 4, (_, _) => 'Each scored Ace gives +20 Chips and +4 Mult', onCard: (x, c, _, _) {
    if (c.r == 14) {
      x.chips(20);
      x.mult(4);
    }
  }),
  'coatcheck': WildDef('Coat Check', 'common', 4, (_, _) => '+30 Chips for each discard you have left', onHand: (x, _) {
    if (x.st.discards > 0) x.chips(30 * x.st.discards);
  }),
  'dryspell': WildDef('Dry Spell', 'common', 4, (_, _) => '+15 Mult when you have no discards left', onHand: (x, _) {
    if (x.st.discards == 0) x.mult(15);
  }),
  'straycat': WildDef('Stray Cat', 'common', 4, (_, _) => '+3 Mult for each wild you own', onHand: (x, _) => x.mult(3 * x.st.wilds.length)),
  'slotreel': WildDef('Jammed Reel', 'common', 4, (_, _) => '+0 to +23 Mult, picked at random', onHand: (x, _) {
    final v = x.int_(24);
    if (v != 0) x.mult(v);
  }),
  'tipjar': WildDef('Tip Jar', 'common', 4, (_, _) => 'Each scored face card has a 1 in 2 chance to pay \$2', onCard: (x, c, _, _) {
    if (x.isFace(c) && x.chance(0.5)) x.cash(2);
  }),
  'nightshift': WildDef('Night Shift', 'common', 5, (_, _) => 'Earn \$4 at the end of each round', onRoundEnd: (_, _) => 4),
  'recycler': WildDef('Bottle Return', 'common', 4, (_, _) => 'Earn \$2 each time you discard 5 cards', onDiscard: (_, _, cards) => cards.length == 5 ? 2 : 0),
  'deeppockets': WildDef('Deep Pockets', 'common', 4, nocopy: true, (_, _) => '+1 hand size'),
  'sparebin': WildDef('Spare Bin', 'common', 4, nocopy: true, (_, _) => '+1 discard each round'),
  'noodlecart': WildDef('Noodle Cart', 'common', 5, n0: 110, (w, _) => '+${numText(w?.n ?? 110)} Chips. Loses 5 Chips each hand played', onHand: (x, w) {
    if (w.n > 0) x.chips(w.n);
  }, onPlay: (_, w, _) => w.n = _max0(w.n - 5)),
  'vending': WildDef('Vending Machine', 'uncommon', 6, (_, st) => '+3 Chips for each \$1 you have${st != null ? ' (now +${_max0(st.money) * 3})' : ''}', onHand: (x, _) {
    if (x.st.money > 0) x.chips(3 * x.st.money);
  }),
  'lastcall': WildDef('Last Call', 'uncommon', 6, (_, _) => '×3 Mult on the final hand of the round', onHand: (x, _) {
    if (x.st.hands == 0) x.times(3);
  }),
  'echochamber': WildDef('Echo Chamber', 'uncommon', 6, (_, _) => 'The first scored card scores 2 extra times', again: (_, _, _, f) => f.scored ? 2 : 0),
  'lowrider': WildDef('Low Rider', 'uncommon', 6, (_, _) => 'Each scored 2, 3, 4 or 5 scores again', again: (_, c, _, _) => c.r <= 5 ? 1 : 0),
  'stagedoor': WildDef('Stage Door', 'uncommon', 6, (_, _) => 'Each scored face card scores again', again: (x, c, _, _) => x.isFace(c) ? 1 : 0),
  'turnstile': WildDef('Turnstile', 'uncommon', 6, (w, _) => 'Gains +1 Mult each hand you play (now +${numText(w?.n ?? 0)})', onPlay: (_, w, _) => w.n += 1, onHand: _growMult),
  'scaffold': WildDef('Scaffold', 'uncommon', 5, (w, _) => 'Gains +20 Chips when you play a Straight (now +${numText(w?.n ?? 0)})', onPlay: (_, w, h) {
    if (h.has.contains('straight')) w.n += 20;
  }, onHand: (x, w) {
    if (w.n != 0) x.chips(w.n);
  }),
  'twotimer': WildDef('Two-Timer', 'uncommon', 5, (w, _) => 'Gains +3 Mult when you play a hand with Two Pair (now +${numText(w?.n ?? 0)})', onPlay: (_, w, h) {
    if (h.has.contains('twopair')) w.n += 3;
  }, onHand: _growMult),
  'glassblower': WildDef('Glassblower', 'uncommon', 6, n0: 1, (w, _) => 'Gains ×0.75 Mult each time a Glass card shatters (now ×${_n2(w?.n ?? 1)})', onShatter: (_, w) => w.n += 0.75, onHand: (x, w) {
    if (w.n > 1) x.times(w.n);
  }),
  'anvil': WildDef('Anvil', 'uncommon', 7, (_, st) => '×0.25 Mult for each Ballast card in your deck${st != null ? ' (now ×${_n2(1 + 0.25 * _ballast(st))})' : ''}', onHand: (x, _) {
    final n = _ballast(x.st);
    if (n > 0) x.times(1 + 0.25 * n);
  }),
  'shortcut': WildDef('Shortcut Map', 'uncommon', 6, nocopy: true, (_, _) => 'Straights may skip one rank between cards, such as 2 4 6 7 9'),
  'loosestitch': WildDef('Loose Stitch', 'uncommon', 6, nocopy: true, (_, _) => 'Flushes and Straights need only 4 cards'),
  'colorfilter': WildDef('Color Filter', 'uncommon', 6, nocopy: true, (_, _) => 'Hearts and Diamonds count as one suit. So do Spades and Clubs'),
  'alleyes': WildDef('All Eyes', 'uncommon', 5, nocopy: true, (_, _) => 'Every card counts as a face card'),
  'splashzone': WildDef('Splash Zone', 'common', 3, nocopy: true, (_, _) => 'Every card you play scores'),
  'loanshark': WildDef('Loan Shark', 'common', 1, nocopy: true, (_, _) => 'You can go down to -\$15'),
  'brokenclock': WildDef('Broken Clock', 'uncommon', 6, (w, _) {
    if (w == null) return '×4 Mult on every 4th hand you play (counts across rounds)';
    final left = 3 - w.n % 4;
    return '×4 Mult on every 4th hand you play (${left == 0 ? 'next hand' : '${numText(left)} hands before it'})';
  }, onPlay: (_, w, _) => w.n += 1, onHand: (x, w) {
    if (w.n > 0 && w.n % 4 == 0) x.times(4);
  }),
  'soloact': WildDef('Solo Act', 'uncommon', 6, (_, _) => 'The first scored face card gives ×2 Mult', onCard: (x, _, _, f) {
    if (f.face) x.times(2);
  }),
  'insurance': WildDef('Insurance Policy', 'uncommon', 5, solo: true, nocopy: true, (_, _) => 'If you miss a target but reach 25% of it, you survive and this is destroyed'),
  'extrashift': WildDef('Extra Shift', 'uncommon', 7, nocopy: true, (_, _) => '+1 hand each round'),
  'copycat': WildDef('Copycat', 'rare', 10, (_, _) => 'Copies the effect of the wild to its right'),
  'throneroom': WildDef('Throne Room', 'rare', 8, (_, _) => 'Each King held in hand gives ×1.5 Mult', onHeld: (x, c, _) {
    if (c.r == 13) x.times(1.5);
  }),
  'queenbee': WildDef('Queen Bee', 'uncommon', 6, (_, _) => 'Each Queen held in hand gives +13 Mult', onHeld: (x, c, _) {
    if (c.r == 12) x.mult(13);
  }),
  'twinmoons': _ifHas('Twin Moons', 'rare', 8, 'pair', 'Pair', 'times', 2),
  'trinity': _ifHas('Trinity', 'rare', 8, 'trips', 'Three of a Kind', 'times', 3),
  'theloop': _ifHas('The Loop', 'rare', 8, 'straight', 'Straight', 'times', 3),
  'floodlight': _ifHas('Floodlight', 'rare', 8, 'flush', 'Flush', 'times', 2.5),
  'shredder': WildDef('Shredder', 'rare', 7, nocopy: true, (w, _) => 'When a round starts, destroys the wild to its right and gains Mult equal to 3 times its sale price (now +${numText(w?.n ?? 0)})', onHand: _growMult),
  'neondragon': WildDef('Neon Dragon', 'legendary', 16, (_, _) => 'Each scored card with a finish gives ×1.5 Mult', onCard: (x, c, _, _) {
    if (c.e != null) x.times(1.5);
  }),
  'rainmaker': WildDef('Rainmaker', 'legendary', 16, n0: 1.5, (w, _) => 'Gains ×0.5 Mult when a round ends (now ×${_n2(w?.n ?? 1.5)})', onRoundEnd: (_, w) {
    w.n += 0.5;
    return 0;
  }, onHand: (x, w) => x.times(w.n)),
};

void _growMult(Score x, Wild w) {
  if (w.n != 0) x.mult(w.n);
}

final List<String> wildIds = wilds.keys.toList(growable: false);
WildDef wildDef(String k) => wilds[k]!;
