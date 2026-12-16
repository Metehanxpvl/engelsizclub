import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:youtube_player_iframe/youtube_player_iframe.dart';

/// Aktif slayttaki YouTube denetleyicisi; dokununca oynat/duraklat.
class KesfetPlayback {
  YoutubePlayerController? controller;

  Future<void> toggle() async {
    final c = controller;
    if (c == null) return;
    try {
      final playing = c.value.playerState == PlayerState.playing ||
          c.value.playerState == PlayerState.buffering;
      if (playing) {
        await c.pauseVideo();
      } else {
        await c.playVideo();
      }
    } catch (_) {}
  }

  Future<void> pause() async {
    final c = controller;
    if (c == null) return;
    try {
      await c.pauseVideo();
    } catch (_) {}
  }
}

/// RAM dostu kayan pencere: aktif + geride 1 + önde 3 oynatıcı.
/// [activeIndex - 2] ve daha eski slotlar kapatılır; 10 eşzamanlı oynatıcı yok.
class KesfetControllerWindow extends ChangeNotifier {
  KesfetControllerWindow();

  static const int ahead = 3;
  static const int behind = 1;

  final Map<int, _WindowSlot> _slots = {};
  int _activeIndex = 0;
  int _epoch = 0;
  KesfetPlayback? _playback;
  bool _reduceMotion = false;
  bool _fullPreloadNext = false;

  int get activeIndex => _activeIndex;

  bool hasPlayer(int index) => _slots.containsKey(index);

  bool hasStarted(int index) => _slots[index]?.started ?? false;

  YoutubePlayerController? controllerAt(int index) => _slots[index]?.controller;

  /// Aktif indeks ve video listesine göre slotları senkronize eder.
  void sync({
    required int activeIndex,
    required List<String> videoIds,
    required bool enabled,
    required bool reduceMotion,
    required bool fullPreloadNext,
    KesfetPlayback? playback,
  }) {
    _activeIndex = activeIndex;
    _reduceMotion = reduceMotion;
    _fullPreloadNext = fullPreloadNext;
    _playback = playback;
    final epoch = ++_epoch;

    if (!enabled || videoIds.isEmpty) {
      _disposeAll();
      _unbindPlayback();
      notifyListeners();
      return;
    }

    final lo = math.max(0, activeIndex - behind);
    final hi = math.min(videoIds.length - 1, activeIndex + ahead);
    final keep = <int>{for (var i = lo; i <= hi; i++) i};

    for (final index in _slots.keys.toList()) {
      if (!keep.contains(index)) _disposeSlot(index);
    }

    for (final index in keep) {
      final id = videoIds[index];
      if (id.trim().isEmpty) continue;
      final existing = _slots[index];
      if (existing == null) {
        _createSlot(index, id, isActive: index == activeIndex);
      } else if (existing.videoId != id) {
        _disposeSlot(index);
        _createSlot(index, id, isActive: index == activeIndex);
      } else if (index == activeIndex && !existing.wasActive) {
        _activateSlot(existing);
      } else if (index != activeIndex && existing.wasActive) {
        _deactivateSlot(existing);
      }
    }

    if (epoch != _epoch) return;
    final active = _slots[activeIndex];
    if (active != null) {
      _playback?.controller = active.controller;
    } else {
      _unbindPlayback();
    }
    notifyListeners();
  }

  void markStarted(int index) {
    final slot = _slots[index];
    if (slot == null || slot.started) return;
    slot.started = true;
    notifyListeners();
  }

  void _createSlot(int index, String videoId, {required bool isActive}) {
    try {
      final bufferAhead =
          !isActive && _fullPreloadNext && index == _activeIndex + 1;
      final c = YoutubePlayerController.fromVideoId(
        videoId: videoId,
        autoPlay: isActive ? !_reduceMotion : bufferAhead,
        params: YoutubePlayerParams(
          mute: bufferAhead,
          loop: false,
          showControls: false,
          showFullscreenButton: false,
          enableKeyboard: false,
          strictRelatedVideos: true,
          enableCaption: true,
          pointerEvents: PointerEvents.none,
        ),
      );
      final slot = _WindowSlot(
        index: index,
        videoId: videoId,
        controller: c,
        mutedForPreload: bufferAhead,
        wasActive: isActive,
      );
      slot.sub = c.stream.listen((value) => _onValue(slot, value));
      _slots[index] = slot;
      if (!kIsWeb) {
        unawaited(_initNativeSurface(slot));
      }
      if (isActive) {
        _playback?.controller = c;
      } else if (!bufferAhead) {
        // Sessiz cue: oynatma yok, sadece iframe/WebView hazırlansın.
        unawaited(c.cueVideoById(videoId: videoId));
      }
    } catch (_) {}
  }

  void _activateSlot(_WindowSlot slot) {
    final c = slot.controller;
    if (slot.mutedForPreload) {
      slot.mutedForPreload = false;
      unawaited(c.unMute());
    }
    if (slot.preloadBuffered) {
      unawaited(c.seekTo(seconds: 0, allowSeekAhead: true));
    }
    if (!_reduceMotion) unawaited(c.playVideo());
    slot.wasActive = true;
    _playback?.controller = c;
  }

  void _deactivateSlot(_WindowSlot slot) {
    slot.bufferTimer?.cancel();
    slot.bufferTimer = null;
    if (_playback?.controller == slot.controller) {
      _playback?.controller = null;
    }
    unawaited(slot.controller.pauseVideo());
    slot.wasActive = false;
    slot.started = false;
  }

  void _onValue(_WindowSlot slot, YoutubePlayerValue value) {
    final playing = value.playerState == PlayerState.playing;
    if (slot.index == _activeIndex) {
      if (playing && !slot.started) {
        slot.started = true;
        notifyListeners();
      }
      return;
    }
    if (playing &&
        slot.mutedForPreload &&
        !slot.preloadBuffered &&
        slot.bufferTimer == null) {
      slot.bufferTimer = Timer(const Duration(seconds: 2), () {
        slot.bufferTimer = null;
        if (!_slots.containsKey(slot.index) || slot.index == _activeIndex) {
          return;
        }
        slot.preloadBuffered = true;
        unawaited(slot.controller.pauseVideo());
        unawaited(
          slot.controller.seekTo(seconds: 0, allowSeekAhead: true),
        );
      });
    }
  }

  Future<void> _initNativeSurface(_WindowSlot slot) async {
    final c = slot.controller;
    try {
      await c.webViewController.setBackgroundColor(Colors.black);
      await c.initWithParams(params: c.params);
    } catch (_) {}
    if (_slots[slot.index] != slot) return;
    notifyListeners();
  }

  void _disposeSlot(int index) {
    final slot = _slots.remove(index);
    if (slot == null) return;
    slot.bufferTimer?.cancel();
    unawaited(slot.sub?.cancel());
    if (_playback?.controller == slot.controller) {
      _playback?.controller = null;
    }
    unawaited(slot.controller.pauseVideo());
    unawaited(slot.controller.close());
  }

  void _disposeAll() {
    for (final index in _slots.keys.toList()) {
      _disposeSlot(index);
    }
  }

  void _unbindPlayback() {
    _playback?.controller = null;
  }

  @override
  void dispose() {
    _epoch++;
    _disposeAll();
    _unbindPlayback();
    super.dispose();
  }
}

class _WindowSlot {
  _WindowSlot({
    required this.index,
    required this.videoId,
    required this.controller,
    required this.mutedForPreload,
    required this.wasActive,
  });

  final int index;
  final String videoId;
  final YoutubePlayerController controller;
  StreamSubscription<YoutubePlayerValue>? sub;
  Timer? bufferTimer;
  bool mutedForPreload;
  bool preloadBuffered = false;
  bool wasActive;
  bool started = false;
}

/// Pencere slotundaki denetleyiciyi çizer; kareler gelene kadar HQ kapak üstte kalır.
class KesfetWindowPlayer extends StatelessWidget {
  const KesfetWindowPlayer({
    super.key,
    required this.window,
    required this.index,
    required this.thumbnailUrl,
    required this.title,
    required this.isActive,
  });

  final KesfetControllerWindow window;
  final int index;
  final String thumbnailUrl;
  final String title;
  final bool isActive;

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: window,
      builder: (context, _) {
        final c = window.controllerAt(index);
        final started = window.hasStarted(index);
        final thumb = KesfetThumb(
          url: thumbnailUrl,
          semanticLabel: title,
          loading: isActive && c != null && !started,
          showPlayIcon: !isActive || c == null,
        );
        if (c == null) return thumb;
        return Stack(
          fit: StackFit.expand,
          children: [
            // Kapak altta; iframe siyahken üstteki kapak sıfır siyah ekran sağlar.
            thumb,
            _KesfetPlayerSurface(controller: c),
            if (!started) thumb,
          ],
        );
      },
    );
  }
}

class _KesfetPlayerSurface extends StatelessWidget {
  const _KesfetPlayerSurface({required this.controller});

  final YoutubePlayerController controller;

  @override
  Widget build(BuildContext context) {
    if (kIsWeb) {
      return ColoredBox(
        color: Colors.black,
        child: IgnorePointer(
          child: YoutubePlayer(
            controller: controller,
            aspectRatio: 9 / 16,
            enableFullScreenOnVerticalDrag: false,
          ),
        ),
      );
    }
    return ColoredBox(
      color: Colors.black,
      child: WebViewWidget(
        controller: controller.webViewController,
        gestureRecognizers: const <Factory<OneSequenceGestureRecognizer>>{},
      ),
    );
  }
}

/// Aktif slaytta oynatıcı; [preload] ile öndeki slaytlarda sessizce hazırlanır.
/// Wi-Fi'de ([fullPreload]) videonun ilk saniyeleri sessizce indirilip durdurulur.
/// Web + mobil: kareler gelene kadar HQ kapak (siyah ekran yok).
class KesfetYoutubePlayer extends StatefulWidget {
  const KesfetYoutubePlayer({
    super.key,
    required this.videoId,
    required this.isActive,
    this.preload = false,
    this.fullPreload = false,
    this.reduceMotion = false,
    this.playback,
    this.placeholder,
  });

  final String videoId;
  final bool isActive;

  /// Pencere içi: oynatıcıyı şimdiden hazırla (görünmez / sessiz).
  final bool preload;

  /// Wi-Fi: ön yüklemede videonun başını da indir.
  final bool fullPreload;
  final bool reduceMotion;
  final KesfetPlayback? playback;

  /// Video oynamaya başlayana kadar üstte gösterilir (kapak resmi).
  final Widget? placeholder;

  @override
  State<KesfetYoutubePlayer> createState() => _KesfetYoutubePlayerState();
}

class _KesfetYoutubePlayerState extends State<KesfetYoutubePlayer> {
  YoutubePlayerController? _controller;
  StreamSubscription<YoutubePlayerValue>? _sub;
  Timer? _bufferTimer;

  /// Ön yükleme için sessize alındı; aktif olunca ses açılır.
  bool _mutedForPreload = false;

  /// Ön yüklemede baştaki saniyeler indirildi ve durduruldu.
  bool _preloadBuffered = false;

  /// Aktifken oynamaya başladı → kapak resmi kalkar.
  bool _started = false;

  bool get _wanted => widget.isActive || widget.preload;

  @override
  void initState() {
    super.initState();
    if (_wanted) _create();
  }

  @override
  void didUpdateWidget(covariant KesfetYoutubePlayer oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (!_wanted) {
      _teardown();
      return;
    }
    if (_controller == null) {
      _create();
      return;
    }
    if (oldWidget.videoId != widget.videoId) {
      _resetFlags();
      if (widget.isActive) {
        _controller!.loadVideoById(videoId: widget.videoId);
      } else {
        _controller!.cueVideoById(videoId: widget.videoId);
      }
    } else if (!oldWidget.isActive && widget.isActive) {
      _activate();
    } else if (oldWidget.isActive && !widget.isActive) {
      // Aktiften "sonraki" konumuna döndü (geri kaydırma): durdur, hazır tut.
      _unbind();
      unawaited(_controller!.pauseVideo());
      if (_started) setState(() => _started = false);
      return;
    }
    if (widget.isActive) _bind();
  }

  void _resetFlags() {
    _bufferTimer?.cancel();
    _bufferTimer = null;
    _mutedForPreload = false;
    _preloadBuffered = false;
    _started = false;
  }

  void _activate() {
    final c = _controller;
    if (c == null) return;
    _bufferTimer?.cancel();
    _bufferTimer = null;
    if (_mutedForPreload) {
      _mutedForPreload = false;
      unawaited(c.unMute());
    }
    if (_preloadBuffered) {
      unawaited(c.seekTo(seconds: 0, allowSeekAhead: true));
    }
    if (!widget.reduceMotion) unawaited(c.playVideo());
    _bind();
  }

  void _bind() {
    widget.playback?.controller = _controller;
  }

  void _unbind() {
    if (widget.playback?.controller == _controller) {
      widget.playback?.controller = null;
    }
  }

  void _create() {
    try {
      final bufferAhead = !widget.isActive && widget.fullPreload;
      _mutedForPreload = bufferAhead;
      final c = YoutubePlayerController.fromVideoId(
        videoId: widget.videoId,
        autoPlay: widget.isActive ? !widget.reduceMotion : bufferAhead,
        params: YoutubePlayerParams(
          mute: bufferAhead,
          loop: false,
          showControls: false,
          showFullscreenButton: false,
          enableKeyboard: false,
          strictRelatedVideos: true,
          enableCaption: true,
          pointerEvents: PointerEvents.none,
        ),
      );
      _controller = c;
      _sub = c.stream.listen(_onValue);
      if (widget.isActive) {
        _bind();
      } else if (!bufferAhead) {
        unawaited(c.cueVideoById(videoId: widget.videoId));
      }
      // YoutubePlayer widget on Android/iOS lifts the WebView into OverlayPortal,
      // which sits above the Keşfet swipe layer and eats vertical drags.
      if (!kIsWeb) {
        unawaited(_initNativeSurface());
      }
    } catch (_) {
      _controller = null;
      _unbind();
    }
  }

  void _onValue(YoutubePlayerValue v) {
    if (!mounted) return;
    final playing = v.playerState == PlayerState.playing;
    if (widget.isActive) {
      if (playing && !_started) setState(() => _started = true);
      return;
    }
    // Ön yükleme: sessiz oynamaya başladı → ~2 sn indirip başa sar ve durdur.
    if (playing &&
        _mutedForPreload &&
        !_preloadBuffered &&
        _bufferTimer == null) {
      _bufferTimer = Timer(const Duration(seconds: 2), () {
        _bufferTimer = null;
        final c = _controller;
        if (!mounted || c == null || widget.isActive) return;
        _preloadBuffered = true;
        unawaited(c.pauseVideo());
        unawaited(c.seekTo(seconds: 0, allowSeekAhead: true));
      });
    }
  }

  Future<void> _initNativeSurface() async {
    final c = _controller;
    if (c == null) return;
    try {
      await c.webViewController.setBackgroundColor(Colors.black);
      await c.initWithParams(params: c.params);
    } catch (_) {}
    if (!mounted || _controller != c) return;
    setState(() {});
  }

  void _teardown() {
    final c = _controller;
    if (c == null) return;
    _bufferTimer?.cancel();
    _bufferTimer = null;
    unawaited(_sub?.cancel());
    _sub = null;
    _unbind();
    unawaited(c.pauseVideo());
    unawaited(c.close());
    _controller = null;
    _mutedForPreload = false;
    _preloadBuffered = false;
    _started = false;
  }

  @override
  void dispose() {
    _bufferTimer?.cancel();
    unawaited(_sub?.cancel());
    _unbind();
    _controller?.close();
    super.dispose();
  }

  Widget _withPlaceholder(Widget player) {
    final ph = widget.placeholder;
    if (ph == null) return player;
    // Kapak altta + kareler gelene kadar üstte: iframe siyahken boş ekran yok.
    return Stack(
      fit: StackFit.expand,
      children: [
        ph,
        player,
        if (!widget.isActive || !_started) ph,
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final c = _controller;
    if (!_wanted || c == null) {
      return widget.placeholder ?? const ColoredBox(color: Colors.black);
    }
    if (kIsWeb) {
      return _withPlaceholder(
        ColoredBox(
          color: Colors.black,
          child: IgnorePointer(
            child: YoutubePlayer(
              controller: c,
              aspectRatio: 9 / 16,
              enableFullScreenOnVerticalDrag: false,
            ),
          ),
        ),
      );
    }
    // Keep the WebView in the PageView tree so vertical swipes reach Flutter.
    return _withPlaceholder(
      ColoredBox(
        color: Colors.black,
        child: WebViewWidget(
          controller: c.webViewController,
          gestureRecognizers: const <Factory<OneSequenceGestureRecognizer>>{},
        ),
      ),
    );
  }
}

class KesfetThumb extends StatelessWidget {
  const KesfetThumb({
    super.key,
    required this.url,
    this.semanticLabel,
    this.loading = false,
    this.showPlayIcon = true,
  });

  final String url;
  final String? semanticLabel;

  /// Video yüklenirken: oynat ikonu yerine küçük yükleniyor göstergesi.
  final bool loading;

  /// Kapak üstünde oynat ikonu (aktif yüklemede gizlenebilir).
  final bool showPlayIcon;

  @override
  Widget build(BuildContext context) {
    final img = url.trim().isEmpty
        ? const ColoredBox(color: Colors.black)
        : Image.network(
            url,
            fit: BoxFit.cover,
            width: double.infinity,
            height: double.infinity,
            errorBuilder: (_, __, ___) => const ColoredBox(
              color: Colors.black,
              child: Center(
                child: Icon(Icons.play_circle_outline,
                    color: Colors.white70, size: 64),
              ),
            ),
          );
    return Semantics(
      label: semanticLabel ?? 'Video önizlemesi',
      image: true,
      child: ColoredBox(
        color: Colors.black,
        child: Stack(
          fit: StackFit.expand,
          children: [
            img,
            if (loading)
              const Center(
                child: SizedBox(
                  width: 34,
                  height: 34,
                  child: CircularProgressIndicator(
                    strokeWidth: 3,
                    color: Colors.white70,
                  ),
                ),
              )
            else if (showPlayIcon)
              const Center(
                child: Icon(
                  Icons.play_circle_fill,
                  color: Colors.white70,
                  size: 72,
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// 9:16 alan; kayan penceredeki oynatıcı veya yalnız kapak.
class KesfetStage extends StatelessWidget {
  const KesfetStage({
    super.key,
    required this.videoId,
    required this.thumbnailUrl,
    required this.isActive,
    required this.reduceMotion,
    this.title = 'Video',
    this.playback,
    this.preload = false,
    this.fullPreload = false,
    this.playerWindow,
    this.windowIndex,
  });

  final String videoId;
  final String thumbnailUrl;
  final bool isActive;

  /// Sonraki slayt(lar): oynatıcı önceden hazırlanır.
  final bool preload;

  /// Wi-Fi: ön yüklemede videonun başı da indirilir.
  final bool fullPreload;
  final bool reduceMotion;
  final String title;
  final KesfetPlayback? playback;

  /// Varsa PageView dışı kayan pencere denetleyicileri kullanılır.
  final KesfetControllerWindow? playerWindow;
  final int? windowIndex;

  @override
  Widget build(BuildContext context) {
    final window = playerWindow;
    final index = windowIndex;
    return Semantics(
      label: title,
      child: ColoredBox(
        color: Colors.black,
        child: Center(
          child: AspectRatio(
            aspectRatio: 9 / 16,
            child: window != null && index != null
                ? KesfetWindowPlayer(
                    window: window,
                    index: index,
                    thumbnailUrl: thumbnailUrl,
                    title: title,
                    isActive: isActive,
                  )
                : (isActive || preload)
                    ? KesfetYoutubePlayer(
                        videoId: videoId,
                        isActive: isActive,
                        preload: preload,
                        fullPreload: fullPreload,
                        reduceMotion: reduceMotion,
                        playback: playback,
                        placeholder: KesfetThumb(
                          url: thumbnailUrl,
                          semanticLabel: title,
                          loading: isActive,
                          showPlayIcon: !isActive,
                        ),
                      )
                    : KesfetThumb(url: thumbnailUrl, semanticLabel: title),
          ),
        ),
      ),
    );
  }
}
