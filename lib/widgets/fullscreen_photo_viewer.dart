import 'package:flutter/material.dart';

/// Karanlık tam ekran fotoğraf: pinch/pan ([InteractiveViewer]), X veya boş alan kapatır.
Future<void> openFullscreenPhotoViewer(
  BuildContext context, {
  required Widget image,
}) {
  return Navigator.of(context).push<void>(
    PageRouteBuilder<void>(
      opaque: false,
      barrierDismissible: true,
      barrierColor: Colors.black.withValues(alpha: 0.92),
      transitionDuration: const Duration(milliseconds: 200),
      reverseTransitionDuration: const Duration(milliseconds: 160),
      pageBuilder: (ctx, anim, secondary) {
        return FadeTransition(
          opacity: CurvedAnimation(parent: anim, curve: Curves.easeOut),
          child: FullscreenPhotoViewer(image: image),
        );
      },
    ),
  );
}

class FullscreenPhotoViewer extends StatelessWidget {
  const FullscreenPhotoViewer({
    super.key,
    required this.image,
  });

  final Widget image;

  void _close(BuildContext context) {
    Navigator.of(context).maybePop();
  }

  @override
  Widget build(BuildContext context) {
    final topPad = MediaQuery.paddingOf(context).top;
    return Material(
      color: Colors.black,
      child: Stack(
        fit: StackFit.expand,
        children: [
          // Boş alan (harf kutusu dışı) → kapat
          GestureDetector(
            behavior: HitTestBehavior.opaque,
            onTap: () => _close(context),
            child: const SizedBox.expand(),
          ),
          Center(
            child: InteractiveViewer(
              minScale: 1,
              maxScale: 4,
              child: image,
            ),
          ),
          Positioned(
            top: topPad + 8,
            right: 8,
            child: Material(
              color: Colors.black54,
              shape: const CircleBorder(),
              child: IconButton(
                tooltip: 'Kapat',
                onPressed: () => _close(context),
                icon: const Icon(Icons.close, color: Colors.white, size: 22),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
