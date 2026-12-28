/// Every colour, spring, duration and strength used by the visual layer. Change the look here.
library;

import 'package:flutter/widgets.dart';

abstract final class Ink {
  static const night = Color(0xff0b0d14);
  static const panel = Color(0xf0141926);
  static const panelLow = Color(0xf00d1019);
  static const well = Color(0xff0a0d15);
  static const raised = Color(0xff1f2637);
  static const line = Color(0xff30384c);
  static const text = Color(0xfff0ebe3);
  static const dim = Color(0xffa5aebf);
  static const cream = Color(0xfffff3da);
  static const amber = Color(0xffffb43a);
  static const red = Color(0xffff5c4b);
  static const sky = Color(0xff67bcff);
  static const mint = Color(0xff4bdc92);
  static const rose = Color(0xffff6f9c);
  static const chips = amber;
  static const mult = sky;
  static const suits = [Color(0xff1f3f8f), Color(0xffc5211b), Color(0xff12703f), Color(0xffb05a00)];
  static const suitsStrong = [Color(0xff06145e), Color(0xffb40000), Color(0xff00562a), Color(0xff7d3600)];

  /// Suit colours that read on a dark background.
  static const suitsLit = [Color(0xff86aaff), Color(0xffff7a70), Color(0xff5fd896), Color(0xffffb35c)];
}

/// Stiffness and damping.
typedef SpringSpec = (double, double);

abstract final class Springs {
  static const position = (300.0, 20.0);
  static const rotation = (220.0, 14.0);
  static const scale = (400.0, 18.0);
  static const tilt = (260.0, 20.0);
  static const drag = (900.0, 46.0);
}

abstract final class Motion {
  static const dragTilt = 18.0;
  static const hoverTilt = 12.0;
  static const swayDeg = 1.3;
  static const swayPx = 2.0;
  static const dealGap = 0.06;
  static const discardGap = 0.04;
  static const flip = 0.28;
  static const leave = 0.5;
}

/// Milliseconds at normal speed.
abstract final class Beat {
  static const gather = 420.0;
  static const slam = 380.0;
  static const blocked = 1100.0;
  static const step = 300.0;
  static const stepMin = 70.0;
  static const stepDecay = 0.94;
  static const clash = 300.0;
  static const freeze = 60.0;
  static const total = 640.0;
  static const bank = 340.0;
  static const settle = 260.0;
  static const boss = 1900.0;
  static const shutter = 250.0;
  static const trail = 230.0;
}

/// Impact tier of a score, as a share of the target.
int tierOf(double ratio) => ratio < 0.25 ? 0 : ratio < 1 ? 1 : ratio <= 5 ? 2 : 3;

/// What each impact tier sets off.
const impactTiers = [
  (shake: 0.12, sparks: 14, embers: 0, confetti: 0, rings: 0, heat: 0.2, flash: 0.0),
  (shake: 0.34, sparks: 40, embers: 10, confetti: 0, rings: 1, heat: 0.5, flash: 0.0),
  (shake: 0.58, sparks: 80, embers: 40, confetti: 0, rings: 2, heat: 0.9, flash: 0.10),
  (shake: 0.85, sparks: 120, embers: 70, confetti: 100, rings: 3, heat: 1.0, flash: 0.16),
];

/// Most particles alive at once, for low, medium and high effects.
const particleCap = {'low': 90, 'medium': 260, 'high': 480};

/// Three colours of linear light for the flowing background: depth, body and filament.
const palettes = <String, List<List<double>>>{
  'home': [[0.012, 0.008, 0.030], [0.075, 0.018, 0.085], [0.95, 0.16, 0.12]],
  'calm': [[0.006, 0.014, 0.045], [0.01, 0.06, 0.15], [0.08, 0.5, 0.95]],
  'dusk': [[0.026, 0.009, 0.04], [0.16, 0.035, 0.12], [1.2, 0.42, 0.1]],
  'boss': [[0.02, 0.003, 0.006], [0.11, 0.006, 0.014], [1.1, 0.08, 0.05]],
  'shop': [[0.006, 0.026, 0.03], [0.015, 0.12, 0.1], [1.0, 0.62, 0.14]],
  'win': [[0.045, 0.02, 0.005], [0.26, 0.11, 0.012], [1.5, 1.0, 0.35]],
  'lose': [[0.01, 0.012, 0.018], [0.03, 0.036, 0.055], [0.16, 0.2, 0.3]],
};

/// Live switches, copied from the player's settings.
abstract final class Look {
  static bool motion = true;
  static bool flashes = true;
  static bool haptics = true;
  static bool contrast = false;
  static double shake = 0.8;
  static double speed = 1;
  static String effects = 'medium';
}

TextStyle ink(double size, {FontWeight w = FontWeight.w600, Color color = Ink.text, double? height, double? spacing}) =>
    TextStyle(fontFamily: 'Barlow', fontSize: size, fontWeight: w, color: color, height: height ?? 1.15, letterSpacing: spacing, decoration: TextDecoration.none);
TextStyle show(double size, {Color color = Ink.text, double height = 1.2, List<Shadow>? shadows}) =>
    TextStyle(fontFamily: 'Shrikhand', fontSize: size, color: color, height: height, leadingDistribution: TextLeadingDistribution.even, shadows: shadows, decoration: TextDecoration.none);
