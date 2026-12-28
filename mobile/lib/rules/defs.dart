/// Shapes of the game's tables. The data itself is generated from the web game: see tool/generate.ts.
library;

class Named {
  const Named(this.name, this.desc);
  final String name;
  final String desc;
}

class HandDef {
  const HandDef(this.id, this.name, this.chips, this.mult, this.upChips, this.upMult, this.secret);
  final String id;
  final String name;
  final int chips;
  final int mult;
  final int upChips;
  final int upMult;
  final bool secret;
}

class EditionDef extends Named {
  const EditionDef(super.name, super.desc, this.cost);
  final int cost;
}

class CharmDef extends Named {
  const CharmDef(super.name, super.desc, this.lo, this.hi, {this.enh, this.suit});

  /// Smallest and largest number of hand cards to select. Zero needs none.
  final int lo;
  final int hi;
  final String? enh;
  final int? suit;
}

class BossDef extends Named {
  const BossDef(super.name, super.desc, {this.tgt, this.handSize = 0, this.noDiscards = false, this.solo = false, this.finale = false});
  final double? tgt;
  final int handSize;
  final bool noDiscards;
  final bool solo;
  final bool finale;
}

class TableDef {
  const TableDef(this.name, this.tgt, this.pay);
  final String name;
  final double tgt;
  final int pay;
}

class PackDef {
  const PackDef(this.name, this.cost, this.show);
  final String name;
  final int cost;
  final int show;
}
