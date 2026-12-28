import 'dart:async';
import 'dart:math' as math;

import 'package:app_links/app_links.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart' hide Ink;
import 'package:shared_preferences/shared_preferences.dart';

import 'app.dart';
import 'art/cards.dart';
import 'audio.dart';
import 'fx/fx.dart';
import 'store.dart';
import 'theme.dart';
import 'ui/backdrop.dart';
import 'ui/home.dart';
import 'ui/kit.dart';
import 'ui/online.dart';
import 'ui/table.dart';
import 'ui/windows.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  LicenseRegistry.addLicense(() async* {
    for (final f in const ['Shrikhand', 'BarlowCondensed']) {
      yield LicenseEntryWithLineBreaks([f], await rootBundle.loadString('assets/fonts/OFL-$f.txt'));
    }
  });
  final view = PlatformDispatcher.instance.implicitView;
  final short = view == null ? 400.0 : view.physicalSize.shortestSide / view.devicePixelRatio;
  // Phones stay upright; tablets may turn.
  if (short < 600) await SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
  unawaited(SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge));
  SystemChrome.setSystemUIOverlayStyle(const SystemUiOverlayStyle(statusBarColor: Color(0x00000000), statusBarIconBrightness: Brightness.light, statusBarBrightness: Brightness.dark, systemNavigationBarColor: Color(0x00000000), systemNavigationBarIconBrightness: Brightness.light));
  final prefs = await SharedPreferences.getInstance();
  await Shaders.load();
  store = Store(prefs);
  runApp(const WildstackApp());
  if (!kDebugMode) {
    final watch = _FrameWatch();
    // The first seconds are always slow: pictures and shaders are being prepared.
    Timer(const Duration(seconds: 6), () => SchedulerBinding.instance.addTimingsCallback(watch.add));
  }
  unawaited(Audio.init());
  unawaited(store.loadMe());
}

/// Watches how long real frames take and asks for lighter effects when most of them are late.
class _FrameWatch {
  int _late = 0;
  int _seen = 0;
  void add(List<FrameTiming> list) {
    final hz = PlatformDispatcher.instance.implicitView?.display.refreshRate ?? 60;
    final budget = 1e6 / (hz.isFinite && hz > 20 ? hz.clamp(30, 60) : 60) * 1.15;
    for (final f in list) {
      _seen++;
      if (math.max(f.buildDuration.inMicroseconds, f.rasterDuration.inMicroseconds) > budget) _late++;
    }
    if (_seen < 180) return;
    if (_late > _seen * 0.35) store.easeEffects();
    _seen = _late = 0;
  }
}

class WildstackApp extends StatefulWidget {
  const WildstackApp({super.key, this.links = true});

  /// Off in tests, where there is no phone to send links.
  final bool links;
  @override
  State<WildstackApp> createState() => _WildstackAppState();
}

class _WildstackAppState extends State<WildstackApp> with SingleTickerProviderStateMixin, WidgetsBindingObserver {
  StreamSubscription<Uri>? _links;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    Fx.i.attach(this);
    if (widget.links && !kIsWeb) _links = AppLinks().uriLinkStream.listen((u) => unawaited(store.finishSignIn(u)), onError: (_) {});
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final away = state == AppLifecycleState.paused || state == AppLifecycleState.hidden;
    Audio.away(away);
    if (state == AppLifecycleState.resumed) store.resumed();
  }

  @override
  void didHaveMemoryPressure() => CardImages.clear();

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    unawaited(_links?.cancel());
    Fx.i.detach();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'Wildstack',
        debugShowCheckedModeBanner: false,
        navigatorKey: navigator,
        color: Ink.night,
        theme: ThemeData(brightness: Brightness.dark, fontFamily: 'Barlow', scaffoldBackgroundColor: Ink.night, colorScheme: const ColorScheme.dark(primary: Ink.amber, surface: Ink.night)),
        builder: (context, child) => ListenableBuilder(
          listenable: store,
          child: child,
          builder: (context, child) {
            final mq = MediaQuery.of(context);
            CardImages.scale = (mq.devicePixelRatio * 1.05).clamp(1.5, 3.2);
            final text = store.settings.text * mq.textScaler.scale(16) / 16;
            return MediaQuery(
              data: mq.copyWith(textScaler: TextScaler.linear(text.clamp(1.0, 1.5))),
              child: DefaultTextStyle(style: ink(17), child: Stack(children: [child!, _Toasts(), _Shutter()])),
            );
          },
        ),
        home: const _Root(),
      );
}

class _Root extends StatelessWidget {
  const _Root();

  /// The phone's back button.
  void _back() {
    if (store.shut) return;
    switch (store.screen) {
      case Screen.solo:
        unawaited(openWindow(const PauseWindow()));
      case Screen.online when store.st == null && store.room == null:
        store.goOffline();
      case Screen.online when store.room?.phase == 'lobby':
        store.send({'t': 'leave'});
      case Screen.online:
        unawaited(openWindow(const LeaveWindow()));
      case Screen.home:
        break;
    }
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: store,
        builder: (context, _) {
          final st = store.st;
          return PopScope(
            canPop: store.screen == Screen.home,
            onPopInvokedWithResult: (popped, _) {
              if (!popped) _back();
            },
            child: ColoredBox(
              color: Ink.night,
              child: Stack(children: [
                Positioned.fill(child: Backdrop(mood: store.mood)),
                Positioned.fill(
                  child: Shaker(
                    child: switch (store.screen) {
                      Screen.home => HomeScreen(),
                      _ when st != null => TableScreen(st: st),
                      _ => OnlineHome(),
                    },
                  ),
                ),
                Positioned.fill(child: IgnorePointer(child: RepaintBoundary(child: CustomPaint(painter: FxPainter())))),
                Positioned.fill(child: BossBanner()),
                Positioned.fill(child: ResultOverlay()),
                Positioned.fill(child: NetBanner()),
              ]),
            ),
          );
        },
      );
}

class _Toasts extends StoreView {
  _Toasts();
  @override
  Widget build(BuildContext context) => Positioned(
        left: 0,
        right: 0,
        top: 0,
        child: IgnorePointer(
          child: SafeArea(
            minimum: const EdgeInsets.only(top: 60),
            child: Column(children: [
              for (final t in store.toasts)
                Dealt(
                  key: ObjectKey(t),
                  child: Semantics(
                    liveRegion: true,
                    child: Container(
                      margin: const EdgeInsets.fromLTRB(20, 0, 20, 7),
                      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                      constraints: const BoxConstraints(maxWidth: 440),
                      decoration: panelBox(rim: t.bad ? Ink.red : Ink.mint, tint: t.bad ? Ink.red : Ink.mint),
                      child: Text(t.text, textAlign: TextAlign.center, style: ink(18, w: FontWeight.w700)),
                    ),
                  ),
                ),
            ]),
          ),
        ),
      );
}

/// Neon slats that close while one screen replaces another.
class _Shutter extends StoreView {
  _Shutter();
  @override
  Widget build(BuildContext context) => Positioned.fill(
        child: IgnorePointer(
          ignoring: !store.shut,
          child: TweenAnimationBuilder<double>(
            tween: Tween(end: store.shut ? 1 : 0),
            duration: Duration(milliseconds: Look.motion ? Beat.shutter.toInt() : 0),
            curve: Curves.easeInOut,
            builder: (_, v, _) => v == 0 ? const SizedBox.shrink() : ExcludeSemantics(child: CustomPaint(painter: _ShutterPainter(v), child: Center(child: Opacity(opacity: (v * 2 - 1).clamp(0.0, 1.0), child: const Padding(padding: EdgeInsets.all(40), child: Logo()))))),
          ),
        ),
      );
}

class _ShutterPainter extends CustomPainter {
  const _ShutterPainter(this.v);
  final double v;
  @override
  void paint(Canvas canvas, Size size) {
    const n = 12;
    final h = size.height / n;
    for (var i = 0; i < n; i++) {
      final from = i.isEven ? -size.width : size.width;
      final r = Rect.fromLTWH(from * (1 - v), i * h, size.width, h + 1);
      canvas.drawRect(r, Paint()..color = i.isEven ? const Color(0xff100a1c) : const Color(0xff150d24));
      canvas.drawRect(Rect.fromLTWH(r.left, r.bottom - 2, r.width, 1.5), Paint()..color = i % 3 == 0 ? const Color(0x66ff3d6e) : const Color(0x332fb4ff));
    }
  }

  @override
  bool shouldRepaint(_ShutterPainter old) => old.v != v;
}
