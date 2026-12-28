import 'package:flutter/widgets.dart';

import 'store.dart';

/// The one store of the running app.
late Store store;
final GlobalKey<NavigatorState> navigator = GlobalKey<NavigatorState>();

/// Close every open window, so the screen behind can change.
void closeWindows() => navigator.currentState?.popUntil((r) => r.isFirst);
