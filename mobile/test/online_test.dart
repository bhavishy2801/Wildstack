import 'package:flutter_test/flutter_test.dart';
import 'package:wildstack/app.dart';
import 'package:wildstack/online/models.dart';
import 'package:wildstack/rules/engine.dart';
import 'package:wildstack/store.dart';
import 'package:wildstack/ui/online.dart';
import 'package:wildstack/ui/kit.dart';

import 'screen_kit.dart';

void main() {
  setUpAll(prepare);

  for (final size in sizes) {
    testWidgets('online screens fit ${size.width.toInt()}x${size.height.toInt()}', (t) async {
      await start(t, size, text: 1.5);
      store.screen = Screen.online;
      store.net = Net.on;
      Map<String, dynamic> room(String phase, String mode) => {
            'code': 'WXYZ9', 'mode': mode, 'open': false, 'deck': 'midnight', 'lives': 5, 'phase': phase, 'round': 3, 'left': 95000,
            'players': [for (var i = 0; i < 8; i++) {'pid': i, 'name': 'Long player nm $i', 'avatar': null, 'you': i == 0, 'host': i == 0, 'online': i != 3, 'ready': i.isEven, 'alive': i < 6, 'lives': i < 6 ? 3 : 0, 'score': 123456 * i, 'hands': 2, 'done': i == 2, 'place': i < 6 ? null : i + 1, 'wilds': <Object>[]}],
            'team': mode == 'coop' ? {'score': 5000, 'target': 90000, 'lives': 1} : null,
            'last': {'round': 2, 'rows': [for (var i = 0; i < 8; i++) {'pid': i, 'score': 999 * i, 'lost': i == 1, 'out': false}], 'team': mode == 'coop' ? {'score': 5000, 'target': 9000, 'passed': false} : null},
            'teamWon': false,
          };
      store.bump();
      await wait(t, 500);
      expect(find.text('Find players'), findsOneWidget);
      for (final mode in const ['versus', 'coop']) {
        store.room = RoomView.fromJson(room('lobby', mode));
        store.bump();
        await wait(t, 500);
        expect(find.text('Start game'), findsOneWidget);
        final g = newGame(seed: 'x', deck: 'midnight', mode: mode);
        beginRound(g);
        store
          ..st = g
          ..syncOrder()
          ..deadline = DateTime.now().add(const Duration(minutes: 1))
          ..room = RoomView.fromJson(room('play', mode))
          ..bump();
        await wait(t, 1200);
        if (mode == 'versus') {
          await t.tap(find.text('Stand'));
          await wait(t, 400);
          expect(find.text('Tap again to end your round'), findsOneWidget, reason: 'one tap must not end the round');
          await wait(t, 3200);
          expect(find.text('Stand'), findsOneWidget);
        }
        openWindow(const StandingsWindow());
        await wait(t, 700);
        closeWindows();
        await wait(t, 600);
        store
          ..showResult = true
          ..bump();
        await wait(t, 600);
        expect(find.text('Continue'), findsOneWidget);
        store
          ..showResult = false
          ..room = RoomView.fromJson(room('over', mode))
          ..bump();
        await wait(t, 600);
        expect(find.text('Play again'), findsOneWidget);
        store
          ..st = null
          ..room = null
          ..net = Net.lost
          ..bump();
        await wait(t, 300);
        store.net = Net.on;
      }
      await stop(t);
    });
  }
}
