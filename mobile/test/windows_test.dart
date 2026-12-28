import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart' hide Ink;
import 'package:wildstack/app.dart';
import 'package:wildstack/rules/content.g.dart';
import 'package:wildstack/rules/engine.dart';
import 'package:wildstack/rules/wilds.dart';
import 'package:wildstack/ui/windows.dart';
import 'package:wildstack/ui/kit.dart';

import 'screen_kit.dart';

void main() {
  setUpAll(prepare);

  for (final size in sizes) {
    for (final text in const [1.0, 1.5]) {
      testWidgets('every window fits ${size.width.toInt()}x${size.height.toInt()} at ${(text * 100).toInt()}%', (t) async {
        await start(t, size, text: text);
        await store.loadMe();
        store.startRun('midnight');
        await wait(t, 900);
        final g = store.st!;
        g.wilds.addAll([for (final (i, k) in wildIds.take(5).indexed) Wild(900 + i, k, 0, i == 1 ? 'aurora' : null)]);
        g.pocket.add(const Pocket(950, 'charm', 'x'));
        g.pocket[0] = Pocket(950, 'charm', charms.keys.first);
        g.upgrades.addAll(upgrades.keys.take(3));
        store.bump();
        await wait(t, 300);
        for (final w in <Widget>[
          const PauseWindow(), const InfoWindow(), const PileWindow(), const HelpWindow(), const OptionsWindow(), const DeckWindow(), const DailyWindow(),
          const ProfileWindow(), const DeleteWindow(), const LeaveWindow(), const AbandonWindow(), JoinWindow(why: 'Why', done: () {}), const OwnedWindow(id: 900), const OwnedWindow(id: 950),
        ]) {
          openWindow(w);
          await wait(t, 800);
          expect(find.byType(Win), findsOneWidget, reason: '$w');
          for (final tab in const ['Hands', 'Cards', 'Wilds', 'Touch', 'Picture', 'Comfort']) {
            final f = find.descendant(of: find.byType(Win), matching: find.text(tab));
            if (f.evaluate().isEmpty) continue;
            await t.tap(f.first, warnIfMissed: false);
            await wait(t, 300);
          }
          closeWindows();
          await wait(t, 700);
          expect(find.byType(Win), findsNothing, reason: '$w');
        }
        await stop(t);
      });
    }
  }
}
