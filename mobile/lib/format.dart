import 'dart:math' as math;

import 'rules/content.g.dart';
import 'rules/engine.dart';
import 'rules/hands.dart';
import 'rules/wilds.dart';

String _group(String digits) => digits.replaceAllMapped(RegExp(r'(\d)(?=(\d{3})+$)'), (m) => '${m[1]},');
String _short(double n) {
  final s = n.toStringAsFixed(2);
  return s.replaceFirst(RegExp(r'\.?0+$'), '');
}

/// 1,234,567 and 1.23e9 from a billion up.
String fmt(num n) {
  if (n.abs() < 1e9) {
    final v = n.round();
    return v < 0 ? '-${_group('${-v}')}' : _group('$v');
  }
  var e = (math.log(n) / math.ln10).floor();
  var m = n / math.pow(10, e);
  if (m >= 9.995) {
    m /= 10;
    e++;
  }
  return '${_short(m)}e$e';
}

String fmtMult(num n) {
  if (n >= 1e6) return fmt(n);
  final whole = n.truncate();
  final tail = _short((n - whole).toDouble());
  return tail == '1' ? _group('${whole + 1}') : _group('$whole') + tail.substring(1);
}

String money(num n) => n < 0 ? '-\$${fmt(-n)}' : '\$${fmt(n)}';
String cardName(PlayCard c) => '${rankName(c.r)} of ${suitNames[c.s]}${c.e != null ? ', ${enhancements[c.e]!.name}' : ''}';
String handName(Game st) => st.stats.bestHand == null ? 'None' : handDefs[st.stats.bestHand]!.name;
String clock(int ms) {
  final s = math.max(0, (ms / 1000).ceil());
  return '${s ~/ 60}:${'${s % 60}'.padLeft(2, '0')}';
}

typedef Described = ({String name, String kind, String desc});

/// Name, kind and rules text of anything that can be sold or picked.
Described describe(ShopItem i, Game st) {
  switch (i.kind) {
    case 'wild':
      final d = wildDef(i.k);
      return (name: d.name, kind: '${d.rar[0].toUpperCase()}${d.rar.substring(1)} wild', desc: d.desc(null, st) + editionText(i.ed));
    case 'charm':
      return (name: charms[i.k]!.name, kind: 'Charm', desc: charms[i.k]!.desc);
    case 'signal':
      final h = handDefs[i.k]!;
      final to = st.levels[i.k]!.lv + (st.upgrades.contains('tuner') ? 2 : 1);
      return (name: h.name, kind: 'Signal, ${signalNames[i.k]}', desc: 'Raises ${h.name} to level $to. Each level adds +${h.upChips} Chips and +${h.upMult} Mult');
    case 'card':
      return (name: cardName(i.card!), kind: 'Playing card', desc: i.card!.e != null ? enhancements[i.card!.e]!.desc : 'Joins your deck');
    case 'pack':
      final p = packs[i.k]!;
      final what = const {'cards': 'playing cards', 'charms': 'charms, used at once', 'signals': 'signals, used at once', 'wilds': 'wilds'}[i.k];
      return (name: '${i.mega ? 'Big ' : ''}${p.name}', kind: 'Pack', desc: 'Choose ${i.mega ? 2 : 1} of ${p.show + (i.mega ? 2 : 0)} $what');
    default:
      return (name: upgrades[i.k]!.name, kind: 'Upgrade, lasts all run', desc: upgrades[i.k]!.desc);
  }
}

String editionText(String? ed) => ed == null ? '' : '. ${editions[ed]!.name}: ${editions[ed]!.desc}';
