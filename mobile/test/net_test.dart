// Plays two real matches against a running server: flutter test test/net_test.dart --dart-define=SERVER=http://localhost:5190
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:wildstack/app.dart' as app;
import 'package:wildstack/online/api.dart';
import 'package:wildstack/rules/engine.dart';
import 'package:wildstack/store.dart';

const _server = String.fromEnvironment('SERVER');

Future<Store> _player(String name) async {
  SharedPreferences.setMockInitialValues({'settings': '{"speed":4,"motion":false,"effects":"low"}'});
  final s = Store(await SharedPreferences.getInstance(), api: Api(base: _server));
  expect(await s.saveName(name), isTrue);
  expect(s.api.session, isNotNull);
  return s;
}

Future<void> _until(bool Function() ok, String what, [int seconds = 20]) async {
  final end = DateTime.now().add(Duration(seconds: seconds));
  while (!ok()) {
    if (DateTime.now().isAfter(end)) fail('Timed out: $what');
    await Future<void>.delayed(const Duration(milliseconds: 20));
  }
}

/// Plays whatever is allowed, badly but quickly.
void _step(Store s) {
  final st = s.st;
  if (st == null || s.waiting || s.play != null || !(s.room?.me?.alive ?? false)) return;
  switch (st.phase) {
    case 'play' when s.room!.phase == 'play':
      s.doAction(Act('play', c: st.hand.take(5).toList()));
    case 'shop' when s.room!.phase == 'shop':
      s.doAction(const Act('next'));
    case 'pack':
      s.doAction(const Act('skippack'));
  }
  s.skipPlayback();
}

void main() {
  test('account, daily, match, reconnect and rematch', skip: _server.isEmpty ? 'needs SERVER' : false, timeout: const Timeout(Duration(minutes: 2)), () async {
    TestWidgetsFlutterBinding.ensureInitialized();
    HttpOverrides.global = null;
    final a = app.store = await _player('Phone one'), b = await _player('Phone two');
    await a.loadMe();
    expect(a.me!.name, 'Phone one');
    await a.loadDaily();
    expect(a.daily!.seed, isNotEmpty);
    a.goOnline();
    b.goOnline();
    await _until(() => a.net == Net.on && b.net == Net.on, 'both connected');
    a.send({'t': 'create', 'mode': 'versus'});
    await _until(() => a.room != null, 'room');
    a.send({'t': 'setup', 'mode': 'versus', 'deck': 'gilded', 'lives': 1});
    b.send({'t': 'join', 'code': a.room!.code});
    await _until(() => a.room!.players.length == 2 && a.room!.deck == 'gilded', 'joined');
    a.send({'t': 'start'});
    await _until(() => a.st?.phase == 'play' && b.st?.phase == 'play', 'started');
    expect(a.st!.hand.length, 8);
    // Lose the connection in the middle of the round and come back to the same seat.
    final score = a.st!.hands;
    _step(a);
    await _until(() => a.st!.hands == score - 1 && a.play == null, 'first hand');
    final hand = [...a.st!.hand];
    a.connect();
    await _until(() => a.net == Net.on && a.room != null, 'reconnected');
    await Future<void>.delayed(const Duration(milliseconds: 300));
    expect(a.st!.hand, hand);
    await _until(() {
      _step(a);
      _step(b);
      return a.room!.phase == 'over' && b.room!.phase == 'over';
    }, 'match over', 60);
    expect({a.room!.me!.place, b.room!.me!.place}, {1, 2});
    final p = await a.api.call('/api/profile');
    expect(p['versusPlayed'], 1);
    a.send({'t': 'rematch'});
    await _until(() => a.room!.phase == 'lobby' && a.st == null, 'rematch lobby');
    a.goOffline();
    b.goOffline();
    // A finished solo run reaches the server and is replayed there.
    a.startRun('midnight');
    await Future<void>.delayed(const Duration(milliseconds: 400));
    a.doAction(const Act('start'));
    await _until(() {
      if (a.st!.phase == 'play' && a.play == null) a.doAction(Act('play', c: [a.st!.hand.first]));
      a.skipPlayback();
      return a.st!.phase == 'over';
    }, 'run over', 30);
    await Future<void>.delayed(const Duration(milliseconds: 600));
    expect(a.prefs.getString('outbox'), contains('[]'), reason: 'the server accepted the run');
    expect((await a.api.call('/api/profile'))['runs'], 1);
    expect(await a.leaveAccount(delete: true), isTrue);
    expect(a.api.session, isNull);
    expect(await b.leaveAccount(delete: true), isTrue);
    a.dispose();
    b.dispose();
  });
}
