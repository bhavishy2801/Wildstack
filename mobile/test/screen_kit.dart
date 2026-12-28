// Shared by the screen tests: a fake server, real fonts and a few helpers.
import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart' hide Ink;
import 'package:shared_preferences/shared_preferences.dart';
import 'package:wildstack/app.dart';
import 'package:wildstack/art/cards.dart';
import 'package:wildstack/online/api.dart';
import 'package:wildstack/store.dart';
import 'package:wildstack/main.dart';
import 'package:wildstack/ui/card_field.dart';

/// Screens the game must fit: a small old phone, a common one, a tall one and a tablet.
const sizes = [Size(320, 568), Size(360, 640), Size(393, 852), Size(820, 1180)];

final _fake = MockClient((r) async {
  final Object body = switch (r.url.path) {
    '/api/me' => {'me': {'name': 'A very long name', 'avatar': null, 'guest': true}, 'google': true, 'app': true},
    '/api/profile' => {'runs': 12, 'wins': 3, 'bestRound': 20, 'bestHand': 143718, 'versusPlayed': 4, 'versusWon': 2, 'coopPlayed': 0, 'coopWon': 0},
    '/api/daily' => {
        'date': '2026-01-01', 'seed': 'abc', 'deck': 'gilded', 'mine': {'place': 2, 'round': 7, 'total': 88000},
        'rows': [for (var i = 0; i < 12; i++) {'name': 'Player number $i', 'avatar': null, 'round': 24 - i, 'total': 900000 / (i + 1), 'won': i == 0, 'you': i == 1}],
      },
    _ => {'ok': true},
  };
  return http.Response(jsonEncode(body), 200, headers: {'content-type': 'application/json'});
});

Future<void> start(WidgetTester t, Size size, {double text = 1, bool motion = true, String effects = 'low', Map<String, Object> saved = const {}}) async {
  t.view.physicalSize = size * 2;
  t.view.devicePixelRatio = 2;
  addTearDown(t.view.reset);
  SharedPreferences.setMockInitialValues({'settings': jsonEncode({'text': text, 'motion': motion, 'effects': effects}), ...saved});
  store = Store(await SharedPreferences.getInstance(), api: Api(base: 'http://localhost', client: _fake));
  await t.pumpWidget(const WildstackApp(links: false));
  await t.pump(const Duration(milliseconds: 100));
  await t.pump(const Duration(milliseconds: 900));
}

Future<void> wait(WidgetTester t, int ms) async {
  for (var i = 0; i < ms ~/ 100; i++) {
    await t.pump(const Duration(milliseconds: 100));
  }
}

Future<void> stop(WidgetTester t) async {
  store.quitToMenu();
  await wait(t, 4000);
  await t.pumpWidget(const SizedBox());
  store.dispose();
}

/// Real fonts, or text would be measured with the test font's square letters.
Future<void> prepare() async {
  TestWidgetsFlutterBinding.ensureInitialized();
  for (final (f, files) in const [('Shrikhand', ['Shrikhand']), ('Barlow', ['BarlowCondensed-500', 'BarlowCondensed-600', 'BarlowCondensed-700'])]) {
    final l = FontLoader(f);
    for (final x in files) {
      l.addFont(File('assets/fonts/$x.ttf').readAsBytes().then((b) => ByteData.sublistView(b)));
    }
    await l.load();
  }
  await Shaders.load();
}

Offset cardAt(WidgetTester t, int id) {
  final s = t.state<CardFieldState>(find.byType(CardField));
  return s.grip(id);
}
