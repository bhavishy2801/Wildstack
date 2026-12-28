/// Building blocks shared by every screen: buttons, panels, numbers, card pictures and windows.
library;

import 'dart:math' as math;

import 'package:flutter/scheduler.dart';
import 'package:material_ui/material_ui.dart' hide Ink;

import '../app.dart';
import '../art/cards.dart';
import '../art/paths.g.dart';
import '../audio.dart';
import '../rules/engine.dart';
import '../rules/hands.dart';
import '../theme.dart';

/// One clock for everything that shimmers. It runs only while something is watching.
class Clock extends ChangeNotifier {
  Clock._();
  static final Clock i = Clock._();
  double t = 0;
  Ticker? _ticker;
  Duration _last = Duration.zero;
  bool _odd = false;

  @override
  void addListener(VoidCallback listener) {
    super.addListener(listener);
    _ticker ??= Ticker(_tick);
    if (!_ticker!.isActive) {
      _last = Duration.zero;
      _ticker!.start();
    }
  }

  @override
  void removeListener(VoidCallback listener) {
    super.removeListener(listener);
    if (!hasListeners) _ticker?.stop();
  }

  void _tick(Duration now) {
    final dt = (now - _last).inMicroseconds / 1e6;
    _last = now;
    if (!Look.motion) return;
    t += dt.clamp(0.0, 0.1);
    _odd = !_odd;
    if (Look.effects == 'high' || _odd) notifyListeners();
  }
}

/// A part of the screen that redraws itself whenever the store changes.
abstract class StoreView extends AnimatedWidget {
  StoreView({super.key}) : super(listenable: store);
}

/* ---------- text ---------- */

final _keyword = RegExp(r'([+×-]?\s?[\d.,]+\s(?:Chips|Mult)|×[\d.,]+|\$\d+|\bChips\b|\bMult\b|\b\d+ in \d+ chance\b)');

/// Colours the numbers and keywords in a description.
class Rich extends StatelessWidget {
  const Rich(this.text, {super.key, this.size = 17, this.color = Ink.text, this.align = TextAlign.start});
  final String text;
  final double size;
  final Color color;
  final TextAlign align;
  @override
  Widget build(BuildContext context) {
    final spans = <TextSpan>[];
    var at = 0;
    for (final m in _keyword.allMatches(text)) {
      if (m.start > at) spans.add(TextSpan(text: text.substring(at, m.start)));
      final s = m[0]!;
      spans.add(TextSpan(
        text: s,
        style: TextStyle(fontWeight: FontWeight.w700, color: s.contains('Chips') ? Ink.chips : s.contains('Mult') || s.contains('×') ? Ink.mult : s.startsWith(r'$') ? Ink.mint : Ink.rose),
      ));
      at = m.end;
    }
    if (at < text.length) spans.add(TextSpan(text: text.substring(at)));
    return Text.rich(TextSpan(children: spans), style: ink(size, w: FontWeight.w500, color: color, height: 1.25), textAlign: align);
  }
}

/// A number that rolls to its new value and always fits its box.
class Count extends StatefulWidget {
  const Count(this.value, this.format, {super.key, this.ms = 260, required this.style});
  final double value;
  final String Function(num) format;
  final int ms;
  final TextStyle style;
  @override
  State<Count> createState() => _CountState();
}

class _CountState extends State<Count> with SingleTickerProviderStateMixin {
  late final AnimationController _a = AnimationController(vsync: this)..addListener(() => setState(() {}));
  late double _from = widget.value;
  double get _now {
    if (!_a.isAnimating) return widget.value;
    final v = _from + (widget.value - _from) * Curves.easeOutCubic.transform(_a.value);
    return _from == _from.roundToDouble() && widget.value == widget.value.roundToDouble() ? v.roundToDouble() : v;
  }

  @override
  void didUpdateWidget(Count old) {
    super.didUpdateWidget(old);
    if (old.value == widget.value) return;
    final e = Curves.easeOutCubic.transform(_a.value);
    _from = _a.isAnimating ? _from + (old.value - _from) * e : old.value;
    if (Look.motion) {
      _a.duration = Duration(milliseconds: math.max(16, widget.ms ~/ Look.speed));
      _a.forward(from: 0);
    } else {
      _a.stop();
    }
  }

  @override
  void dispose() {
    _a.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FittedBox(fit: BoxFit.scaleDown, child: Text(widget.format(_now), style: widget.style, maxLines: 1));
}

/* ---------- surfaces and buttons ---------- */

BoxDecoration panelBox({Color rim = Ink.line, double radius = 16, Color? tint}) => BoxDecoration(
      gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [tint == null ? Ink.panel : Color.lerp(Ink.panel, tint, 0.14)!, Ink.panelLow]),
      border: Border.all(color: rim, width: 1.5),
      borderRadius: BorderRadius.circular(radius),
      boxShadow: const [BoxShadow(color: Color(0x66000000), blurRadius: 14, offset: Offset(0, 6))],
    );

class Panel extends StatelessWidget {
  const Panel({super.key, required this.child, this.pad = const EdgeInsets.all(12), this.rim = Ink.line, this.tint});
  final Widget child;
  final EdgeInsets pad;
  final Color rim;
  final Color? tint;
  @override
  Widget build(BuildContext context) => Container(decoration: panelBox(rim: rim, tint: tint), padding: pad, child: child);
}

/// Shrinks under the finger and springs back.
class Press extends StatefulWidget {
  const Press({super.key, required this.child, required this.onTap, this.label, this.selected, this.hint});
  final Widget child;
  final VoidCallback? onTap;
  final String? label;
  final String? hint;
  final bool? selected;
  @override
  State<Press> createState() => _PressState();
}

class _PressState extends State<Press> {
  bool _down = false;
  void _set(bool v) {
    if (_down != v && mounted) setState(() => _down = v);
  }

  @override
  Widget build(BuildContext context) => Semantics(
        button: true,
        enabled: widget.onTap != null,
        selected: widget.selected,
        label: widget.label,
        hint: widget.hint,
        excludeSemantics: widget.label != null,
        onTap: widget.onTap,
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTapDown: widget.onTap == null ? null : (_) => _set(true),
          onTapUp: (_) => _set(false),
          onTapCancel: () => _set(false),
          onTap: widget.onTap,
          child: AnimatedScale(scale: _down ? 0.94 : 1, duration: Duration(milliseconds: _down ? 60 : 220), curve: _down ? Curves.easeOut : Curves.easeOutBack, child: widget.child),
        ),
      );
}

enum Tone { plain, go, red, cash, quiet }

class Btn extends StatelessWidget {
  const Btn(this.text, this.onTap, {super.key, this.tone = Tone.plain, this.big = false, this.sub, this.label, this.icon});
  final String text;
  final String? sub;
  final VoidCallback? onTap;
  final Tone tone;
  final bool big;
  final String? label;
  final IconData? icon;
  @override
  Widget build(BuildContext context) {
    final (hi, lo, edge, fg) = switch (tone) {
      Tone.go => (const Color(0xffffcf6b), const Color(0xffff9f1f), const Color(0xff9a5200), const Color(0xff2a1500)),
      Tone.red => (const Color(0xffff8a70), const Color(0xffe03c2c), const Color(0xff7a150c), const Color(0xffffffff)),
      Tone.cash => (const Color(0xff7af0b2), const Color(0xff2fbf78), const Color(0xff0f6038), const Color(0xff04251a)),
      Tone.quiet => (const Color(0xff1a2030), const Color(0xff131824), const Color(0xff0a0d15), Ink.text),
      Tone.plain => (const Color(0xff333d56), const Color(0xff232b3d), const Color(0xff10141f), Ink.text),
    };
    final face = Container(
      constraints: BoxConstraints(minHeight: big ? 54 : 46, minWidth: 46),
      padding: EdgeInsets.fromLTRB(big ? 16 : 12, 4, big ? 16 : 12, 5),
      decoration: BoxDecoration(
        gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [hi, lo]),
        borderRadius: BorderRadius.circular(12),
        border: tone == Tone.quiet ? Border.all(color: Ink.line, width: 1.2) : null,
        boxShadow: [BoxShadow(color: edge, offset: const Offset(0, 3.5))],
      ),
      child: Center(
        widthFactor: 1,
        heightFactor: 1,
        child: FittedBox(
          fit: BoxFit.scaleDown,
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Row(mainAxisSize: MainAxisSize.min, children: [
              if (icon != null) Padding(padding: EdgeInsets.only(right: text.isEmpty ? 0 : 6), child: Icon(icon, size: 20, color: fg)),
              if (text.isNotEmpty) Text(text, style: ink(big ? 21 : 17, w: FontWeight.w700, color: fg)),
            ]),
            if (sub != null) Text(sub!, style: ink(13.5, color: fg.withValues(alpha: 0.82))),
          ]),
        ),
      ),
    );
    return Padding(
      padding: const EdgeInsets.only(bottom: 3.5),
      child: Press(label: label ?? (sub == null ? text : '$text, $sub'), onTap: onTap, child: AnimatedOpacity(duration: const Duration(milliseconds: 150), opacity: onTap == null ? 0.42 : 1, child: face)),
    );
  }
}

/// Buttons side by side, sharing the width.
class Acts extends StatelessWidget {
  const Acts(this.children, {super.key});
  final List<Widget> children;
  @override
  Widget build(BuildContext context) => Row(children: [
        for (var i = 0; i < children.length; i++) ...[if (i > 0) const SizedBox(width: 8), Expanded(child: children[i])],
      ]);
}

class Seg<T> extends StatelessWidget {
  const Seg({super.key, required this.value, required this.of, required this.pick, this.label});
  final T value;
  final List<(T, String)> of;
  final void Function(T) pick;
  final String? label;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(3),
        decoration: BoxDecoration(color: Ink.well, borderRadius: BorderRadius.circular(13), border: Border.all(color: Ink.line)),
        child: Row(children: [
          for (final (v, name) in of)
            Expanded(
              child: Press(
                label: label == null ? name : '$label: $name',
                selected: v == value,
                onTap: () {
                  if (v == value) return;
                  Audio.play('tick');
                  Audio.buzz(0);
                  pick(v);
                },
                child: AnimatedContainer(
                  duration: const Duration(milliseconds: 180),
                  height: 44,
                  alignment: Alignment.center,
                  padding: const EdgeInsets.symmetric(horizontal: 3),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(10),
                    gradient: v == value ? const LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Color(0xffffcf6b), Color(0xffff9f1f)]) : null,
                  ),
                  child: FittedBox(fit: BoxFit.scaleDown, child: Text(name, style: ink(16.5, w: FontWeight.w700, color: v == value ? const Color(0xff2a1500) : Ink.dim))),
                ),
              ),
            ),
        ]),
      );
}

/* ---------- cards and tiles as widgets ---------- */

class _FacePainter extends CustomPainter {
  _FacePainter(this.draw, this.base, this.seed, bool live) : super(repaint: live ? Clock.i : null);
  final void Function(Canvas c, double t, Offset tilt) draw;
  final Size base;
  final double seed;
  @override
  void paint(Canvas canvas, Size size) {
    final t = Clock.i.t;
    canvas.scale(size.width / base.width);
    draw(canvas, t, Offset(math.sin(t * 0.9 + seed) * 0.6, math.cos(t * 0.7 + seed * 2) * 0.5));
  }

  @override
  bool shouldRepaint(_FacePainter old) => true;
}

class CardView extends StatelessWidget {
  const CardView(this.card, {super.key, required this.width, this.dim = false});
  final PlayCard card;
  final double width;
  final bool dim;
  @override
  Widget build(BuildContext context) => RepaintBoundary(
        child: CustomPaint(
          size: Size(width, width * 1.4),
          painter: _FacePainter((c, t, tilt) => paintCard(c, card, time: t, tilt: tilt, dim: dim), cardSize, (card.id % 13).toDouble(), card.e != null && Look.effects != 'low'),
        ),
      );
}

class BackView extends StatelessWidget {
  const BackView(this.deck, {super.key, required this.width});
  final String deck;
  final double width;
  @override
  Widget build(BuildContext context) => CustomPaint(size: Size(width, width * 1.4), painter: _FacePainter((c, _, _) => drawCardImage(c, CardImages.back(deck)), cardSize, 0, false));
}

class TileView extends StatelessWidget {
  const TileView(this.art, this.tone, {super.key, required this.width, this.edition, this.seed = 0});
  final String art;
  final String tone;
  final String? edition;
  final double width;
  final int seed;
  @override
  Widget build(BuildContext context) => RepaintBoundary(
        child: CustomPaint(
          size: Size(width, width * 4 / 3),
          painter: _FacePainter((c, t, tilt) => paintTile(c, art, tone, edition: edition, time: t, tilt: tilt, seed: seed.toDouble()), tileSize, seed.toDouble(), edition != null && Look.effects != 'low'),
        ),
      );
}

/// The picture that belongs to anything sold in the shop or found in a pack.
Widget picture(ShopItem i, double width) => switch (i.kind) {
      'card' => CardView(i.card!, width: width),
      'wild' => TileView(wildArt[i.k]!, wildTone(i.k), width: width, edition: i.ed, seed: i.id),
      'charm' => TileView(charmArt[i.k]!, 'charm', width: width),
      'signal' => TileView(signalArt, 'signal', width: width),
      'pack' => TileView(packArt[i.k]!, 'pack', width: width),
      _ => TileView(upgradeArt[i.k]!, 'upgrade', width: width),
    };

class SuitMark extends StatelessWidget {
  const SuitMark(this.s, {super.key, this.size = 18, this.color});
  final int s;
  final double size;
  final Color? color;
  @override
  Widget build(BuildContext context) => CustomPaint(size: Size.square(size), painter: _SuitPainter(s, color ?? Ink.suitsLit[s]));
}

class _SuitPainter extends CustomPainter {
  const _SuitPainter(this.s, this.color);
  final int s;
  final Color color;
  @override
  void paint(Canvas canvas, Size size) => paintSuit(canvas, s, size.center(Offset.zero), size.width, color);
  @override
  bool shouldRepaint(_SuitPainter old) => old.s != s || old.color != color;
}

/// A tiny card with only its rank and suit.
class Mini extends StatelessWidget {
  const Mini(this.r, this.s, {super.key, this.spent = false, this.finish});
  final int r;
  final int s;
  final bool spent;
  final String? finish;
  @override
  Widget build(BuildContext context) => Opacity(
        opacity: spent ? 0.32 : 1,
        child: Container(
          width: 27,
          height: 37,
          decoration: BoxDecoration(color: finish == null ? const Color(0xfffbf4e6) : const Color(0xffffdf94), borderRadius: BorderRadius.circular(5)),
          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
            Text(rankLabel(r), textScaler: TextScaler.noScaling, style: ink(17, w: FontWeight.w700, color: Ink.suits[s], height: 1)),
            SuitMark(s, size: 13, color: Ink.suits[s]),
          ]),
        ),
      );
}

class Avatar extends StatelessWidget {
  const Avatar(this.name, this.url, {super.key, this.size = 34});
  final String name;
  final String? url;
  final double size;
  @override
  Widget build(BuildContext context) {
    final hue = name.codeUnits.fold(0, (a, b) => (a * 31 + b) % 360).toDouble();
    final letter = Container(
      color: HSLColor.fromAHSL(1, hue, 0.5, 0.36).toColor(),
      alignment: Alignment.center,
      child: Text(name.isEmpty ? '?' : String.fromCharCode(name.runes.first).toUpperCase(), textScaler: TextScaler.noScaling, style: ink(size * 0.56, w: FontWeight.w700, color: const Color(0xffffffff), height: 1)),
    );
    return ExcludeSemantics(
      child: SizedBox.square(
        dimension: size,
        child: ClipOval(child: url == null ? letter : Image.network(url!, fit: BoxFit.cover, errorBuilder: (_, _, _) => letter, frameBuilder: (_, child, frame, sync) => sync || frame != null ? child : letter)),
      ),
    );
  }
}

/// Appears with a small drop, one after another.
class Dealt extends StatelessWidget {
  const Dealt({super.key, this.i = 0, required this.child});
  final int i;
  final Widget child;
  @override
  Widget build(BuildContext context) {
    if (!Look.motion) return child;
    final total = 340 + i * 60;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: Duration(milliseconds: total),
      child: child,
      builder: (_, v, child) {
        final t = ((v * total - i * 60) / 340).clamp(0.0, 1.0);
        final e = Curves.easeOutBack.transform(t);
        return Opacity(opacity: math.min(1, t * 2.5), child: Transform.translate(offset: Offset(0, (1 - e) * 34), child: Transform.rotate(angle: (1 - e) * 0.05, child: child)));
      },
    );
  }
}

/* ---------- windows ---------- */

/// Text grows with the player's setting and the phone's own setting, up to 150%.
TextScaler scaleOf(BuildContext context, [double max = 1.5]) =>
    TextScaler.linear((MediaQuery.textScalerOf(context).scale(16) / 16).clamp(1.0, max));

/// A window is thrown in like a card, turns face up, and turns away when it closes.
Future<T?> openWindow<T>(Widget child) {
  Audio.play('tick');
  return navigator.currentState!.push(RawDialogRoute<T>(
    barrierDismissible: true,
    barrierLabel: 'Close window',
    barrierColor: const Color(0xb005070d),
    transitionDuration: Duration(milliseconds: Look.motion ? 440 : 90),
    pageBuilder: (_, _, _) => child,
    transitionBuilder: (_, a, _, child) {
      if (!Look.motion) return FadeTransition(opacity: a, child: child);
      return AnimatedBuilder(
        animation: a,
        child: child,
        builder: (_, child) {
          final e = a.status == AnimationStatus.reverse ? Curves.easeOut.transform(a.value) : Curves.easeOutBack.transform(a.value);
          return Opacity(
            opacity: (a.value * 3).clamp(0.0, 1.0),
            child: Transform(
              alignment: Alignment.center,
              transform: Matrix4.identity()
                ..setEntry(3, 2, 0.0011)
                ..translateByDouble(0, (1 - e) * 140, 0, 1)
                ..rotateY((1 - e) * 1.25)
                ..rotateZ((1 - e) * -0.12),
              child: child,
            ),
          );
        },
      );
    },
  ));
}

/// Frame of a window. Rebuilds with the store.
class Win extends StatelessWidget {
  const Win({super.key, required this.title, required this.suit, required this.body, this.foot, this.top});
  final String title;
  final int suit;
  final List<Widget> Function(BuildContext) body;

  /// Stays in place while [body] scrolls.
  final Widget Function(BuildContext)? top;
  final Widget Function(BuildContext)? foot;
  @override
  Widget build(BuildContext context) {
    final tone = Ink.suitsLit[suit];
    return AnimatedPadding(
      duration: const Duration(milliseconds: 120),
      padding: MediaQuery.viewInsetsOf(context),
      child: SafeArea(
        minimum: const EdgeInsets.all(12),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: Material(
              type: MaterialType.transparency,
              child: Semantics(
                scopesRoute: true,
                namesRoute: true,
                label: title,
                explicitChildNodes: true,
                child: MediaQuery(
                  data: MediaQuery.of(context).copyWith(textScaler: scaleOf(context)),
                  child: Container(
                    decoration: panelBox(rim: tone.withValues(alpha: 0.7), radius: 22, tint: tone),
                    clipBehavior: Clip.antiAlias,
                    child: Stack(children: [
                      Positioned(right: -26, top: -22, child: IgnorePointer(child: Transform.rotate(angle: 0.3, child: SuitMark(suit, size: 130, color: tone.withValues(alpha: 0.09))))),
                      ListenableBuilder(
                        listenable: store,
                        builder: (context, _) => Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                          Padding(
                            padding: const EdgeInsets.fromLTRB(18, 10, 8, 4),
                            child: Row(children: [
                              SuitMark(suit, size: 24),
                              const SizedBox(width: 10),
                              Expanded(child: Text(title, textScaler: scaleOf(context, 1.15), style: show(27, color: Ink.cream, shadows: const [Shadow(color: Color(0xff000000), offset: Offset(0, 2.5))]))),
                              Press(label: 'Close', onTap: () => Navigator.of(context).maybePop(), child: const SizedBox.square(dimension: 48, child: Icon(Icons.close_rounded, color: Ink.dim, size: 27))),
                            ]),
                          ),
                          if (top != null) Padding(padding: const EdgeInsets.fromLTRB(16, 2, 16, 6), child: top!(context)),
                          Flexible(
                            child: SingleChildScrollView(
                              padding: const EdgeInsets.fromLTRB(16, 6, 16, 16),
                              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: _spaced(body(context))),
                            ),
                          ),
                          if (foot != null) Padding(padding: const EdgeInsets.fromLTRB(16, 4, 16, 14), child: foot!(context)),
                        ]),
                      ),
                    ]),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  static List<Widget> _spaced(List<Widget> w) => [for (var i = 0; i < w.length; i++) ...[if (i > 0) const SizedBox(height: 12), w[i]]];
}

/// A plain paragraph.
class Say extends StatelessWidget {
  const Say(this.text, {super.key, this.color = Ink.text, this.size = 17, this.align = TextAlign.start});
  final String text;
  final Color color;
  final double size;
  final TextAlign align;
  @override
  Widget build(BuildContext context) => Text(text, textAlign: align, style: ink(size, w: FontWeight.w500, color: color, height: 1.25));
}
