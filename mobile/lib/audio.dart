import 'dart:async';
import 'dart:math' as math;

import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

import 'theme.dart';

/// Sound effects and music. Every call is safe when a phone has no sound or refuses to play.
abstract final class Audio {
  static const _voices = {
    'tick': 2, 'select': 2, 'deal': 2, 'chips': 3, 'mult': 3, 'times': 2, 'cash': 2, 'buy': 1, 'level': 1, 'total': 1, 'slam': 1,
    'shutter': 1, 'open': 1, 'boss': 1, 'win': 1, 'lose': 1, 'shatter': 1, 'deny': 1, 'join': 1,
  };
  static final Map<String, List<AudioPlayer>> _pool = {};
  static final Map<String, int> _next = {};
  static AudioPlayer? _music;
  static double sound = 0.7;
  static double ambience = 0.4;
  static bool _ready = false;
  static bool _away = false;

  static Future<void> init() async {
    try {
      AudioLogger.logLevel = AudioLogLevel.none;
      // Never take the sound from other apps, and never let one effect silence another.
      await AudioPlayer.global.setAudioContext(AudioContext(
        android: const AudioContextAndroid(contentType: AndroidContentType.sonification, usageType: AndroidUsageType.game, audioFocus: AndroidAudioFocus.none),
        iOS: AudioContextIOS(category: AVAudioSessionCategory.ambient),
      ));
      for (final e in _voices.entries) {
        _pool[e.key] = [for (var i = 0; i < e.value; i++) AudioPlayer()];
        for (final p in _pool[e.key]!) {
          await p.setPlayerMode(kIsWeb ? PlayerMode.mediaPlayer : PlayerMode.lowLatency);
          await p.setReleaseMode(ReleaseMode.stop);
          await p.setSource(AssetSource('sound/${e.key}.wav'));
        }
      }
      _ready = true;
      final m = _music = AudioPlayer();
      await m.setReleaseMode(ReleaseMode.loop);
      await m.setSource(AssetSource('sound/music.wav'));
      await _tune();
    } catch (e) {
      debugPrint('Sound is off: $e');
    }
  }

  static Future<void> _tune() async {
    final m = _music;
    if (m == null) return;
    try {
      await m.setVolume(ambience * ambience);
      if (ambience > 0 && !_away) {
        await m.resume();
      } else {
        await m.pause();
      }
    } catch (_) {/* no sound on this device */}
  }

  static void setVolume(double s, double a) {
    final same = a == ambience;
    sound = s;
    ambience = a;
    if (!same) unawaited(_tune());
  }

  /// Silence while the app is in the background.
  static void away(bool v) {
    _away = v;
    unawaited(_tune());
  }

  /// [step] raises the pitch by semitones, so long scoring chains climb.
  static void play(String name, [int step = 0]) {
    if (!_ready || sound == 0 || _away) return;
    final voices = _pool[name];
    if (voices == null) return;
    final i = _next[name] = ((_next[name] ?? -1) + 1) % voices.length;
    unawaited(_fire(voices[i], math.pow(2, math.min(step, 12) / 12).toDouble()));
  }

  static Future<void> _fire(AudioPlayer p, double rate) async {
    try {
      await p.stop();
      await p.setVolume(sound);
      await p.setPlaybackRate(rate);
      await p.resume();
    } catch (_) {/* a missed sound must never stop the game */}
  }

  static void buzz(int strength) {
    if (!Look.haptics) return;
    unawaited(switch (strength) { 0 => HapticFeedback.selectionClick(), 1 => HapticFeedback.lightImpact(), 2 => HapticFeedback.mediumImpact(), _ => HapticFeedback.heavyImpact() });
  }
}
