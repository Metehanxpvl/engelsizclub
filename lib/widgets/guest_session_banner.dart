import 'dart:async';

import 'package:flutter/material.dart';

import '../guest_limit_store.dart';
import '../l10n/l10n_text.dart';
import '../meto_theme.dart';

/// Misafir oturumu üst bandı: kalan süre + üye ol linki.
/// Kapatılamaz; [remainingMs] dışarıdan da verilebilir.
class GuestSessionBanner extends StatefulWidget {
  const GuestSessionBanner({
    super.key,
    required this.onSignup,
    this.remainingMs,
    this.onExpired,
  });

  final VoidCallback onSignup;
  /// null ise store’dan okunur.
  final int? remainingMs;
  final VoidCallback? onExpired;

  @override
  State<GuestSessionBanner> createState() => _GuestSessionBannerState();
}

class _GuestSessionBannerState extends State<GuestSessionBanner> {
  Timer? _timer;
  int _remainingMs = GuestLimitStore.sessionTimedAccess.inMilliseconds;
  bool _expiredNotified = false;

  @override
  void initState() {
    super.initState();
    _remainingMs =
        widget.remainingMs ?? GuestLimitStore.sessionTimedAccess.inMilliseconds;
    unawaited(_refresh());
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      unawaited(_refresh());
    });
  }

  @override
  void didUpdateWidget(GuestSessionBanner oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.remainingMs != null &&
        widget.remainingMs != oldWidget.remainingMs) {
      _remainingMs = widget.remainingMs!;
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _refresh() async {
    final left = widget.remainingMs ?? await GuestLimitStore.sessionRemainingMs();
    if (!mounted) return;
    setState(() => _remainingMs = left);
    if (left <= 0 && !_expiredNotified) {
      _expiredNotified = true;
      widget.onExpired?.call();
    }
  }

  String get _clock {
    final totalSec = (_remainingMs / 1000).ceil().clamp(0, 60 * 60);
    final m = totalSec ~/ 60;
    final s = totalSec % 60;
    return '$m:${s.toString().padLeft(2, '0')}';
  }

  @override
  Widget build(BuildContext context) {
    return Material(
      color: MetoColors.primary.withValues(alpha: 0.12),
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          child: Row(
            children: [
              Expanded(
                child: Text.rich(
                  TextSpan(
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: MetoColors.foreground,
                      height: 1.25,
                    ),
                    children: [
                      const TextSpan(text: 'Misafir modundasın · Kalan süre '),
                      TextSpan(
                        text: _clock,
                        style: TextStyle(
                          fontWeight: FontWeight.w900,
                          color: MetoColors.primary,
                        ),
                      ),
                      const TextSpan(text: ' · '),
                      WidgetSpan(
                        alignment: PlaceholderAlignment.baseline,
                        baseline: TextBaseline.alphabetic,
                        child: GestureDetector(
                          onTap: widget.onSignup,
                          child: Text(
                            'Ücretsiz üye ol',
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w900,
                              color: MetoColors.primary,
                              decoration: TextDecoration.underline,
                              decorationColor: MetoColors.primary,
                            ),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Kalan süreyi `M:SS` olarak biçimlendirir (test / paylaşım).
String formatGuestRemainingClock(int remainingMs) {
  final totalSec = (remainingMs / 1000).ceil().clamp(0, 60 * 60);
  final m = totalSec ~/ 60;
  final s = totalSec % 60;
  return '$m:${s.toString().padLeft(2, '0')}';
}

/// L10n sarmalayıcısı — banner metni sabit TR; çeviri gerekirse buradan.
class GuestSessionBannerLabel extends StatelessWidget {
  const GuestSessionBannerLabel({super.key, required this.clock});

  final String clock;

  @override
  Widget build(BuildContext context) {
    return L10nText('Misafir modundasın · Kalan süre $clock · Ücretsiz üye ol');
  }
}
