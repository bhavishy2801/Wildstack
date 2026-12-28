import 'package:flutter_test/flutter_test.dart';
import 'package:wildstack/app.dart';
import 'package:wildstack/rules/engine.dart';
import 'package:wildstack/ui/card_field.dart';

import 'screen_kit.dart';

void main() {
  setUpAll(prepare);

  for (final size in sizes) {
    testWidgets('a whole run is played by touch at ${size.width.toInt()}x${size.height.toInt()}', (t) async {
      await start(t, size, text: size.width < 330 ? 1.5 : 1);
      store.change((s) => s.speed = 4);
      store.startRun('midnight');
      await wait(t, 900);
      final seen = <String>{};
      var done = 0;
      for (var i = 0; i < 40 && store.st != null && !(done >= 4 && seen.length >= 5); i++) {
        final st = store.st!;
        seen.add(st.phase);
        switch (st.phase) {
          case 'select':
            await t.ensureVisible(find.text('Sit down'));
            await wait(t, 500);
            await t.tap(find.text('Sit down'));
          case 'play':
            // Rich enough to win, so every phase is reached.
            st.levels.forEach((_, l) => l.lv = 40);
            final field = t.getTopLeft(find.byType(CardField));
            for (final id in store.order.take(5).toList()) {
              final p = cardAt(t, id);
              await t.tapAt(field + p);
              await t.pump(const Duration(milliseconds: 60));
            }
            expect(store.sel, hasLength(5), reason: 'every tap selects one card');
            await t.tap(find.text('Play hand'));
            for (var k = 0; k < 40 && store.play != null; k++) {
              await wait(t, 200);
            }
            done++;
            expect(store.play, isNull, reason: 'scoring finished');
          case 'cashout' || 'won':
            final f = st.phase == 'won' ? find.text('Keep playing') : find.textContaining('Collect');
            await t.ensureVisible(f);
            await wait(t, 800);
            await t.tap(f);
          case 'shop':
            final buy = st.shop!.items.where((x) => canPay(st, x.cost) && (x.kind == 'pack' || (x.kind == 'wild' && st.wilds.length < 5))).firstOrNull;
            if (buy == null || i > 25) {
              await t.tap(find.text('Next table'));
            } else {
              store.doAction(Act('buy', i: buy.id));
            }
          case 'pack':
            await wait(t, 1200);
            await t.tap(find.text('Skip pack'));
          case 'over':
            i = 999;
        }
        await wait(t, 900);
      }
      expect(seen, containsAll(['select', 'play', 'cashout', 'shop', 'pack']));
      await stop(t);
    });
  }
}
