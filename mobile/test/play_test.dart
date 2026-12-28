import 'dart:convert';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart' hide Ink;
import 'package:wildstack/app.dart';
import 'package:wildstack/art/cards.dart';
import 'package:wildstack/rules/content.g.dart';
import 'package:wildstack/rules/engine.dart';
import 'package:wildstack/theme.dart';
import 'package:wildstack/ui/card_field.dart';
import 'package:wildstack/ui/windows.dart';

import 'screen_kit.dart';

void main() {
  setUpAll(prepare);

  test('both shaders load', () {
    expect(Shaders.card, isNotNull);
    expect(Shaders.flow, isNotNull);
  });

  testWidgets('dragging reorders the hand and drops cleanly', (t) async {
    await start(t, const Size(393, 852));
    store.startRun('midnight');
    await wait(t, 900);
    store.doAction(const Act('start'));
    await wait(t, 2000);
    final first = store.order.first;
    final field = t.getTopLeft(find.byType(CardField));
    final g = await t.startGesture(field + cardAt(t, first));
    for (var i = 0; i < 14; i++) {
      await g.moveBy(const Offset(18, -2));
      await t.pump(const Duration(milliseconds: 16));
    }
    await g.up();
    await wait(t, 1200);
    expect(store.order.indexOf(first), greaterThan(3));
    expect(store.order.toSet(), store.st!.hand.toSet());
    expect(store.sort, 'manual');
    expect(store.sel, isEmpty);
    await stop(t);
  });

  testWidgets('a saved run continues exactly, and the menu offers it', (t) async {
    await start(t, const Size(393, 852));
    store.startRun('gilded');
    await wait(t, 900);
    store.doAction(const Act('start'));
    await wait(t, 1500);
    final was = jsonEncode(store.st!.toJson());
    final saved = {for (final k in store.prefs.getKeys()) k: store.prefs.get(k)!};
    await stop(t);
    await start(t, const Size(393, 852), saved: saved);
    await t.tap(find.text('Continue'));
    await wait(t, 1000);
    expect(jsonEncode(store.st!.toJson()), was);
    expect(store.run!.log, hasLength(1));
    await stop(t);
  });

  testWidgets('works with animation off and the phone back button', (t) async {
    await start(t, const Size(360, 640), motion: false);
    expect(Look.motion, isFalse);
    store.startRun('duotone');
    await wait(t, 300);
    store.doAction(const Act('start'));
    await wait(t, 300);
    store.toggleCard(store.order.first);
    store.doAction(Act('play', c: store.selected));
    await wait(t, 4000);
    expect(store.play, isNull);
    await t.binding.handlePopRoute();
    await wait(t, 500);
    expect(find.byType(PauseWindow), findsOneWidget);
    await t.binding.handlePopRoute();
    await wait(t, 500);
    expect(find.byType(PauseWindow), findsNothing);
    await stop(t);
  });

  testWidgets('rapid taps, plays and skips never leave the table stuck', (t) async {
    await start(t, const Size(393, 852));
    store.startRun('midnight');
    await wait(t, 900);
    store.doAction(const Act('start'));
    for (var i = 0; i < 60 && store.st!.phase == 'play'; i++) {
      if (store.order.isNotEmpty) store.toggleCard(store.order[i * 7 % store.order.length]);
      if (i % 5 == 4) store.doAction(Act(i % 2 == 0 ? 'play' : 'discard', c: store.selected));
      if (i % 6 == 0) store.skipPlayback();
      await t.pump(const Duration(milliseconds: 45));
    }
    store.skipPlayback();
    await wait(t, 6000);
    expect(store.play, isNull);
    final f = t.state<CardFieldState>(find.byType(CardField));
    expect(f.count, store.st!.phase == 'play' ? store.st!.hand.length : 0);
    await stop(t);
  });

  testWidgets('full effects draw a hand and a big score', (t) async {
    await start(t, const Size(360, 640), effects: 'high');
    store.startRun('midnight');
    await wait(t, 600);
    store.doAction(const Act('start'));
    for (final (i, e) in enhancements.keys.indexed) {
      store.st!.deck[i].e = e;
    }
    await wait(t, 600);
    store.st!.levels.forEach((_, l) => l.lv = 40);
    store.sel = store.order.take(5).toList();
    store.doAction(Act('play', c: store.selected));
    await wait(t, 3500);
    expect(store.st!.phase, 'cashout');
    await stop(t);
  });
}
