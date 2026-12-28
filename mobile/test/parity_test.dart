// Replays games recorded from the web game's rules and checks every step gives exactly the same state.
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:wildstack/rules/engine.dart';
import 'package:wildstack/rules/rng.dart';
import 'package:wildstack/rules/wilds.dart';

String canon(Object? v) {
  if (v is List) return '[${v.map(canon).join(',')}]';
  if (v is Map) {
    final keys = v.keys.cast<String>().toList()..sort();
    return '{${keys.map((k) => '${jsonEncode(k)}:${canon(v[k])}').join(',')}}';
  }
  if (v is double) {
    final s = numText(v);
    return s.endsWith('.0') ? s.substring(0, s.length - 2) : s;
  }
  return jsonEncode(v);
}

void patch(Game st, Map<String, dynamic> p) {
  st
    ..round = p['round'] as int
    ..boss = p['boss'] as String
    ..money = p['money'] as int
    ..target = targetFor(p['round'] as int, p['boss'] as String)
    ..upgrades = (p['upgrades'] as List).cast<String>().toList();
  for (final (i, w) in (p['wilds'] as List).indexed) {
    final k = (w as Map)['k'] as String;
    st.wilds.add(Wild(5000 + i, k, wildDef(k).n0, w['ed'] as String?));
  }
  for (final (i, k) in (p['pocket'] as List).cast<String>().indexed) {
    st.pocket.add(Pocket(6000 + i, 'charm', k));
  }
  for (final e in (p['enh'] as List).cast<List<dynamic>>()) {
    st.find(e[0] as int)!.e = e[1] as String;
  }
  for (final e in (p['levels'] as List).cast<List<dynamic>>()) {
    st.levels[e[0]]!.lv = e[1] as int;
  }
  if (st.mode != 'solo') st.phase = 'cashout';
}

void main() {
  final data = jsonDecode(File(Platform.environment['PARITY'] ?? 'test/parity.json').readAsStringSync()) as Map<String, dynamic>;

  test('wild descriptions match', () {
    final texts = data['texts'] as Map<String, dynamic>;
    expect(texts.keys, wildIds);
    for (final k in wildIds) {
      expect([for (final n in const [0, 1, 3, 7, 1.75]) wildDef(k).desc(Wild(1, k, n), null), wildDef(k).desc(null, null)], texts[k], reason: k);
    }
  });

  test('every recorded action gives the same state', () {
    var steps = 0;
    for (final run in (data['runs'] as List).cast<Map<String, dynamic>>()) {
      var st = newGame(seed: run['seed'] as String, deck: run['deck'] as String, mode: run['mode'] as String);
      if (run['patch'] case final Map<String, dynamic> p) patch(st, p);
      for (final (i, e) in (run['log'] as List).cast<List<dynamic>>().indexed) {
        final a = Act.fromJson(e[0] as Map<String, dynamic>);
        Object mark;
        try {
          final r = act(st, a);
          mark = hash32(canon({'st': r.st.toJson(), 'out': [for (final o in r.out) o.toJson()]}));
          st = r.st;
        } on RuleError catch (x) {
          mark = x.message;
        }
        expect(mark, e[1], reason: 'run ${run['seed']} step $i ${a.toJson()}');
        steps++;
      }
      expect(canon(st.toJson()), run['end']);
      expect(canon(Game.fromJson(jsonDecode(jsonEncode(st.toJson())) as Map<String, dynamic>).toJson()), run['end'], reason: 'saving and loading changes nothing');
    }
    // ignore: avoid_print
    print('$steps actions match');
  });
}
