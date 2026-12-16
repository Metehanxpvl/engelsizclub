import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';

import 'package:url_launcher/url_launcher.dart';

import '../admin_config.dart';
import '../guest_limit_store.dart';
import '../l10n/l10n_text.dart';
import '../meto_theme.dart';
import 'kesfet_models.dart';
import 'kesfet_network.dart';
import 'kesfet_player.dart';
import 'kesfet_related.dart';
import 'kesfet_store.dart';
import 'kesfet_web_pointers.dart';

class KesfetPage extends StatefulWidget {
  const KesfetPage({
    super.key,
    required this.userEmail,
    required this.userName,
    required this.isGuest,
    required this.isTabActive,
    this.onRequireLogin,
    this.onOpenAdmin,
  });

  final String userEmail;
  final String userName;
  final bool isGuest;
  final bool isTabActive;
  final VoidCallback? onRequireLogin;
  final VoidCallback? onOpenAdmin;

  @override
  State<KesfetPage> createState() => _KesfetPageState();
}

class _KesfetPageState extends State<KesfetPage> with WidgetsBindingObserver {
  final _store = KesfetStore.instance;
  final _pageCtrl = PageController();
  final _playback = KesfetPlayback();
  final _playerWindow = KesfetControllerWindow();
  final _focus = FocusNode();
  List<KesfetVideo> _videos = const [];
  bool _loading = true;
  String? _error;
  int _index = 0;
  DateTime? _lastWheel;
  final _viewed = <String>{};
  bool _wrapping = false;
  Timer? _guestTimer;
  DateTime? _guestSegmentStart;
  bool _quotaExhausted = false;
  bool _guestQuotaReady = false;
  String _category = 'sana-ozel';
  bool _savedOnly = false;
  int _loadGen = 0;
  DateTime? _loadedAt;
  bool _silentRefreshing = false;
  bool _loadingMore = false;
  bool _hasMore = true;
  final Set<String> _saving = {};

  bool get _guestLimited =>
      widget.isGuest && !isAppAdmin(widget.userEmail);

  bool get _kesfetSurfaceActive {
    if (!widget.isTabActive || _quotaExhausted) return false;
    return ModalRoute.of(context)?.isCurrent ?? true;
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    if (!kIsWeb) KesfetNetwork.ensureStarted();
    _guestQuotaReady = !_guestLimited;
    unawaited(_reload(preferPrefetch: true));
    unawaited(_bootstrapGuestQuota());
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncWebPointers();
    _syncGuestTimer();
  }

  @override
  void didUpdateWidget(covariant KesfetPage oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.isGuest && !widget.isGuest) {
      _guestTimer?.cancel();
      _guestTimer = null;
      _guestSegmentStart = null;
      _guestQuotaReady = true;
      if (_quotaExhausted) {
        setState(() => _quotaExhausted = false);
      }
      _syncPlayerWindow();
    }
    if (oldWidget.isTabActive && !widget.isTabActive) {
      unawaited(_playback.pause());
      unawaited(_flushGuestSegment());
      _syncPlayerWindow();
    }
    if (oldWidget.userEmail != widget.userEmail ||
        oldWidget.isGuest != widget.isGuest) {
      setState(() {
        _category = 'sana-ozel';
        _savedOnly = false;
      });
      unawaited(_reload(preferPrefetch: true));
    } else if (!oldWidget.isTabActive && widget.isTabActive) {
      _syncPlayerWindow();
      unawaited(_silentRefreshIfStale());
    }
    if (widget.isTabActive && _videos.isNotEmpty && !_quotaExhausted) {
      unawaited(_maybeRecordView(_index));
      _focus.requestFocus();
    }
    _syncWebPointers();
    _syncGuestTimer();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) {
      _syncGuestTimer();
      return;
    }
    unawaited(_flushGuestSegment());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _guestTimer?.cancel();
    final start = _guestSegmentStart;
    _guestSegmentStart = null;
    if (start != null && _guestLimited) {
      final ms = DateTime.now().difference(start).inMilliseconds;
      if (ms > 0) unawaited(GuestLimitStore.addKesfetUsedMs(ms));
    }
    setKesfetIframePointerPassthrough(false);
    _playerWindow.dispose();
    _focus.dispose();
    _pageCtrl.dispose();
    super.dispose();
  }

  bool get _playersEnabled =>
      widget.isTabActive &&
      !_quotaExhausted &&
      (_guestQuotaReady || !_guestLimited) &&
      _videos.isNotEmpty;

  void _syncPlayerWindow() {
    _playerWindow.sync(
      activeIndex: _index,
      videoIds: [for (final v in _videos) v.youtubeVideoId],
      enabled: _playersEnabled,
      reduceMotion: mounted && MediaQuery.disableAnimationsOf(context),
      fullPreloadNext: !kIsWeb && KesfetNetwork.isUnmetered,
      playback: _playback,
    );
  }

  /// Paket sonuna 3 kala (ör. 10'luk pakette index 7) sonraki 10'u sessizce ekler.
  Future<void> _maybePrefetchNextPack() async {
    if (_loadingMore || !_hasMore || _loading || _videos.isEmpty) return;
    if (_index < _videos.length - KesfetStore.feedPrefetchLead) return;
    _loadingMore = true;
    final gen = _loadGen;
    final category = _category;
    final savedOnly = _savedOnly;
    final offset = _videos.length;
    try {
      final next = await _store.fetchApproved(
        category: category,
        savedOnly: savedOnly,
        offset: offset,
        limit: KesfetStore.feedPackSize,
      );
      if (!mounted || gen != _loadGen) return;
      if (_category != category || _savedOnly != savedOnly) return;
      if (next.isEmpty) {
        _hasMore = false;
        return;
      }
      final seen = {for (final v in _videos) v.id};
      final appended = [for (final v in next) if (!seen.contains(v.id)) v];
      if (appended.isEmpty) {
        _hasMore = next.length >= KesfetStore.feedPackSize;
        return;
      }
      setState(() {
        _videos = [..._videos, ...appended];
        if (next.length < KesfetStore.feedPackSize) _hasMore = false;
      });
      _syncPlayerWindow();
      if (!savedOnly && category == 'sana-ozel') {
        _store.rememberPrefetch(_videos);
      }
    } catch (_) {
      // Sessiz prefetch: hata olursa mevcut liste durur; sonra tekrar dener.
    } finally {
      _loadingMore = false;
    }
  }

  void _syncWebPointers() {
    final top = ModalRoute.of(context)?.isCurrent ?? true;
    setKesfetIframePointerPassthrough(
      widget.isTabActive &&
          top &&
          !_loading &&
          _videos.isNotEmpty &&
          !_quotaExhausted,
    );
  }

  Future<void> _bootstrapGuestQuota() async {
    if (!_guestLimited) {
      if (mounted && !_guestQuotaReady) {
        setState(() => _guestQuotaReady = true);
        _syncPlayerWindow();
      }
      return;
    }
    final left = await GuestLimitStore.kesfetRemainingMs();
    if (!mounted) return;
    _guestQuotaReady = true;
    if (left <= 0) {
      _expireGuestQuota();
      return;
    }
    if (mounted) {
      setState(() {});
      _syncPlayerWindow();
    }
    _syncGuestTimer();
  }

  void _syncGuestTimer() {
    if (!_guestLimited || _quotaExhausted || !_kesfetSurfaceActive) {
      unawaited(_flushGuestSegment());
      _guestTimer?.cancel();
      _guestTimer = null;
      return;
    }
    _guestSegmentStart ??= DateTime.now();
    _guestTimer ??= Timer.periodic(const Duration(seconds: 1), (_) {
      unawaited(_tickGuestQuota());
    });
  }

  Future<void> _flushGuestSegment() async {
    final start = _guestSegmentStart;
    _guestSegmentStart = null;
    if (start == null || !_guestLimited) return;
    final ms = DateTime.now().difference(start).inMilliseconds;
    if (ms <= 0) return;
    final used = await GuestLimitStore.addKesfetUsedMs(ms);
    if (!mounted) return;
    if (used >= GuestLimitStore.kesfetTimedAccess.inMilliseconds) {
      _expireGuestQuota();
    }
  }

  Future<void> _tickGuestQuota() async {
    if (!mounted || !_guestLimited || _quotaExhausted) return;
    if (!_kesfetSurfaceActive) {
      await _flushGuestSegment();
      return;
    }
    _guestSegmentStart ??= DateTime.now();
    final start = _guestSegmentStart!;
    final ms = DateTime.now().difference(start).inMilliseconds;
    if (ms < 250) return;
    _guestSegmentStart = DateTime.now();
    final used = await GuestLimitStore.addKesfetUsedMs(ms);
    if (!mounted) return;
    if (used >= GuestLimitStore.kesfetTimedAccess.inMilliseconds) {
      _expireGuestQuota();
    }
  }

  void _expireGuestQuota() {
    if (_quotaExhausted) return;
    _guestTimer?.cancel();
    _guestTimer = null;
    _guestSegmentStart = null;
    unawaited(_playback.pause());
    setState(() => _quotaExhausted = true);
    _syncPlayerWindow();
    _syncWebPointers();
  }

  void _showLoaded(List<KesfetVideo> list) {
    if (!mounted) return;
    setState(() {
      _videos = list;
      _loading = false;
      _error = null;
      _index = 0;
      _loadedAt = DateTime.now();
      _hasMore = list.length >= KesfetStore.feedPackSize;
      _loadingMore = false;
    });
    if (_pageCtrl.hasClients) {
      _pageCtrl.jumpToPage(0);
    }
    _syncPlayerWindow();
    _syncWebPointers();
    if (widget.isTabActive && list.isNotEmpty) {
      unawaited(_maybeRecordView(0));
    }
    unawaited(_maybePrefetchNextPack());
  }

  Future<void> _reload({bool preferPrefetch = false}) async {
    final gen = ++_loadGen;
    final category = _category;
    final savedOnly = _savedOnly;
    if (preferPrefetch && !savedOnly && category == 'sana-ozel') {
      final ready = _store.peekPrefetchedFeed();
      if (ready != null) {
        _showLoaded(ready);
        return;
      }
    }
    setState(() {
      _loading = true;
      _error = null;
      _hasMore = true;
      _loadingMore = false;
    });
    _syncPlayerWindow();
    try {
      final List<KesfetVideo> list;
      if (preferPrefetch && !savedOnly && category == 'sana-ozel') {
        await _store.prefetchApprovedFeed();
        if (!mounted || gen != _loadGen) return;
        final cached = await _store.awaitPrefetchedFeed();
        list = cached ??
            await _store.fetchApproved(
              offset: 0,
              limit: KesfetStore.feedPackSize,
            );
        if (cached == null && gen == _loadGen) {
          _store.rememberPrefetch(list);
        }
      } else {
        list = await _store.fetchApproved(
          category: category,
          savedOnly: savedOnly,
          offset: 0,
          limit: KesfetStore.feedPackSize,
        );
      }
      if (!mounted || gen != _loadGen) return;
      _showLoaded(list);
    } catch (e) {
      if (!mounted || gen != _loadGen) return;
      setState(() {
        _loading = false;
        _error = e.toString();
        _videos = const [];
        _hasMore = false;
      });
      _syncPlayerWindow();
      _syncWebPointers();
    }
  }

  Future<void> _silentRefreshIfStale() async {
    final at = _loadedAt;
    if (at == null || _loading || _silentRefreshing) return;
    if (DateTime.now().difference(at) < const Duration(minutes: 15)) return;
    _silentRefreshing = true;
    final gen = _loadGen;
    final category = _category;
    final savedOnly = _savedOnly;
    final keepId =
        _videos.isEmpty ? null : _videos[_index.clamp(0, _videos.length - 1)].id;
    final refreshLimit = math.max(
      _videos.length,
      KesfetStore.feedPackSize,
    );
    try {
      final fresh = await _store.fetchApproved(
        category: category,
        savedOnly: savedOnly,
        offset: 0,
        limit: refreshLimit,
      );
      if (!mounted || gen != _loadGen) return;
      if (_category != category || _savedOnly != savedOnly) return;
      final merged = _mergeKesfetFeed(
        current: _videos,
        keepId: keepId,
        fresh: fresh,
      );
      var next = 0;
      if (keepId != null) {
        final found = merged.indexWhere((v) => v.id == keepId);
        if (found >= 0) next = found;
      }
      setState(() {
        _videos = merged;
        _index = merged.isEmpty ? 0 : next.clamp(0, merged.length - 1);
        _loadedAt = DateTime.now();
        _error = null;
        _hasMore = fresh.length >= refreshLimit;
      });
      if (_pageCtrl.hasClients && merged.isNotEmpty) {
        _pageCtrl.jumpToPage(_index);
      }
      if (!savedOnly && category == 'sana-ozel') {
        _store.rememberPrefetch(merged);
      }
      _syncPlayerWindow();
      _syncWebPointers();
      unawaited(_maybePrefetchNextPack());
    } catch (_) {
      // Yenileme olmazsa ekrandaki liste durur.
    } finally {
      _silentRefreshing = false;
    }
  }

  void _selectFeed({required String category, required bool savedOnly}) {
    if (savedOnly && widget.isGuest) {
      _showSaveLogin();
      return;
    }
    if (_category == category && _savedOnly == savedOnly) return;
    setState(() {
      _category = category;
      _savedOnly = savedOnly;
    });
    unawaited(_reload());
  }

  void _showSaveLogin() {
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: L10nText(
          'Video kaydetmek için giriş yapın veya üye olun.',
        ),
      ),
    );
  }

  Future<void> _toggleSave(KesfetVideo video) async {
    if (widget.isGuest) {
      _showSaveLogin();
      return;
    }
    if (_saving.contains(video.id)) return;
    final wasSaved = video.savedByMe;
    setState(() {
      _saving.add(video.id);
      _videos = [
        for (final item in _videos)
          if (item.id == video.id)
            item.copyWith(savedByMe: !wasSaved)
          else
            item,
      ];
    });
    try {
      final result = await _store.toggleSave(video);
      if (!mounted) return;
      setState(() {
        _videos = [
          for (final item in _videos)
            if (item.id == video.id)
              item.copyWith(savedByMe: result.saved, saveCount: result.saves)
            else
              item,
        ];
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _videos = [
          for (final item in _videos)
            if (item.id == video.id)
              item.copyWith(savedByMe: wasSaved)
            else
              item,
        ];
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: L10nText('Video kaydedilemedi.')),
      );
    } finally {
      _saving.remove(video.id);
    }
  }

  Future<void> _maybeRecordView(int i) async {
    if (_quotaExhausted) return;
    if (i < 0 || i >= _videos.length) return;
    final id = _videos[i].id;
    if (_viewed.contains(id)) return;
    _viewed.add(id);
    await _store.recordView(id);
  }

  /// New permutation when the feed loops. Current clip is not first in the
  /// next pass so the same sequence does not restart.
  void _wrapWithNewShuffle() {
    if (_quotaExhausted || _wrapping || _videos.length < 2) return;
    if (_hasMore) {
      unawaited(_maybePrefetchNextPack());
      return;
    }
    _wrapping = true;
    final currentId = _videos[_index].id;
    final mixed = shuffleKesfetVideos(_videos);
    if (mixed.first.id == currentId) {
      final tmp = mixed[0];
      mixed[0] = mixed[1];
      mixed[1] = tmp;
    }
    setState(() {
      _videos = mixed;
      _index = 0;
    });
    if (_pageCtrl.hasClients) {
      _pageCtrl.jumpToPage(0);
    }
    _syncPlayerWindow();
    unawaited(_maybeRecordView(0));
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _wrapping = false;
    });
  }

  void _goPage(int delta) {
    if (_quotaExhausted || !_pageCtrl.hasClients || _videos.isEmpty) return;
    if (delta > 0 && _index >= _videos.length - 1) {
      if (_hasMore) {
        unawaited(_maybePrefetchNextPack());
        return;
      }
      _wrapWithNewShuffle();
      return;
    }
    final next = (_index + delta).clamp(0, _videos.length - 1);
    if (next == _index) return;
    final reduce = MediaQuery.disableAnimationsOf(context);
    if (reduce) {
      _pageCtrl.jumpToPage(next);
    } else {
      unawaited(
        _pageCtrl.animateToPage(
          next,
          duration: const Duration(milliseconds: 280),
          curve: Curves.easeOutCubic,
        ),
      );
    }
  }

  void _onWheel(PointerScrollEvent e) {
    final now = DateTime.now();
    if (_lastWheel != null &&
        now.difference(_lastWheel!) < const Duration(milliseconds: 380)) {
      return;
    }
    if (e.scrollDelta.dy > 28) {
      _lastWheel = now;
      _goPage(1);
    } else if (e.scrollDelta.dy < -28) {
      _lastWheel = now;
      _goPage(-1);
    }
  }

  @override
  Widget build(BuildContext context) {
    final reduce = MediaQuery.disableAnimationsOf(context);
    final adminOpen = isAppAdmin(widget.userEmail) ? widget.onOpenAdmin : null;
    return ColoredBox(
      color: Colors.black,
      child: Stack(
        fit: StackFit.expand,
        children: [
          _body(reduce),
          _KesfetCategoryBar(
            category: _category,
            savedOnly: _savedOnly,
            reserveRight: adminOpen != null,
            onSelect: _selectFeed,
          ),
          if (_quotaExhausted)
            _KesfetGuestLimitOverlay(
              onSignIn: widget.onRequireLogin ?? () {},
            ),
        ],
      ),
    );
  }

  Widget _body(bool reduce) {
    if (_loading) {
      return Center(
        child: CircularProgressIndicator(color: MetoColors.primary),
      );
    }
    final adminOpen = isAppAdmin(widget.userEmail) ? widget.onOpenAdmin : null;
    if (_error != null && _videos.isEmpty) {
      final missing = _error!.toLowerCase().contains('kesfet_') ||
          _error!.toLowerCase().contains('does not exist') ||
          _error!.toLowerCase().contains('schema cache');
      return _EmptyKesfet(
        title: missing
            ? 'Keşfet henüz kurulmadı'
            : 'Videolar yüklenemedi',
        body: missing
            ? 'Yöneticinin Supabase SQL Editor’de kesfet_schema.sql, kesfet_scoring.sql, kesfet_seed.sql ve kesfet_admin.sql dosyalarını çalıştırması gerekir. Sahte video gösterilmez.'
            : _error!,
        onRetry: () => unawaited(_reload()),
        onOpenAdmin: adminOpen,
      );
    }
    if (_videos.isEmpty) {
      final filtered = _savedOnly || _category != 'sana-ozel';
      return _EmptyKesfet(
        title: _savedOnly
            ? 'Henüz video kaydetmedin'
            : _category != 'sana-ozel'
                ? 'Bu kategoride henüz video yok'
                : 'Henüz onaylanmış video yok',
        body: filtered
            ? ''
            : 'Engelsiz Club Keşfet’te yalnızca engellilik, sağlık, haklar ve aileyle ilgili, editör onaylı kısa videolar yer alır.\n\nEğlence veya alakasız içerik yayınlanmaz. Onaylanan videolar burada görünecek.',
        onRetry: () => unawaited(_reload()),
        onOpenAdmin: adminOpen,
      );
    }

    Widget pages = PageView.builder(
      controller: _pageCtrl,
      scrollDirection: Axis.vertical,
      // Web: iframe overlay owns the swipe. Android/iOS: native PageView.
      physics: kIsWeb
          ? const NeverScrollableScrollPhysics()
          : const PageScrollPhysics(parent: ClampingScrollPhysics()),
      // Hız: bir sonraki sayfa önceden kurulsun (oynatıcı ön yüklemesi).
      allowImplicitScrolling: !kIsWeb,
      itemCount: _videos.length,
      onPageChanged: (i) {
        setState(() => _index = i);
        _syncPlayerWindow();
        unawaited(_maybeRecordView(i));
        unawaited(_maybePrefetchNextPack());
        WidgetsBinding.instance.addPostFrameCallback((_) {
          if (mounted) _syncWebPointers();
        });
      },
      itemBuilder: (context, i) {
        final v = _videos[i];
        final active = widget.isTabActive &&
            i == _index &&
            !_quotaExhausted &&
            (_guestQuotaReady || !_guestLimited);
        // Kayan pencere: aktif-1..aktif+3 (PageView dışı hub oynatıcıları tutar).
        final inWindow = i >= _index - KesfetControllerWindow.behind &&
            i <= _index + KesfetControllerWindow.ahead;
        final preload = inWindow && !active && _playersEnabled;
        return _KesfetSlide(
          video: v,
          isActive: active,
          preload: preload,
          fullPreload: !kIsWeb && KesfetNetwork.isUnmetered && i == _index + 1,
          reduceMotion: reduce,
          pageController: _pageCtrl,
          itemCount: _videos.length,
          playback: _playback,
          playerWindow: _playerWindow,
          windowIndex: i,
          onWheel: _onWheel,
          onWrapForward: _wrapWithNewShuffle,
          onRelated: v.hasRelatedArticle
              ? () => openKesfetRelated(
                    context,
                    video: v,
                    isGuest: widget.isGuest,
                    onRequireLogin: widget.onRequireLogin,
                  )
              : null,
          onToggleSave: () => unawaited(_toggleSave(v)),
        );
      },
    );
    if (!kIsWeb) {
      pages = NotificationListener<OverscrollNotification>(
        onNotification: (n) {
          if (n.overscroll > 20 && _index >= _videos.length - 1) {
            _wrapWithNewShuffle();
          }
          return false;
        },
        child: pages,
      );
    }
    final feed = CallbackShortcuts(
      bindings: {
        const SingleActivator(LogicalKeyboardKey.arrowDown): () => _goPage(1),
        const SingleActivator(LogicalKeyboardKey.arrowUp): () => _goPage(-1),
        const SingleActivator(LogicalKeyboardKey.space): _playback.toggle,
      },
      child: Focus(
        focusNode: _focus,
        autofocus: widget.isTabActive,
        child: pages,
      ),
    );
    if (adminOpen == null) return feed;
    return Stack(
      children: [
        feed,
        Positioned(
          top: 10,
          right: 10,
          child: Material(
            color: const Color(0xCC111827),
            borderRadius: BorderRadius.circular(99),
            child: InkWell(
              borderRadius: BorderRadius.circular(99),
              onTap: adminOpen,
              child: const Padding(
                padding: EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                child: L10nText(
                  'Keşfet İçerikleri',
                  style: TextStyle(
                    color: Colors.white,
                    fontWeight: FontWeight.w800,
                    fontSize: 12,
                  ),
                ),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _KesfetGuestLimitOverlay extends StatelessWidget {
  const _KesfetGuestLimitOverlay({required this.onSignIn});

  final VoidCallback onSignIn;

  @override
  Widget build(BuildContext context) {
    final limit = GuestLimitStore.kesfetTimedAccess;
    final limitLabel = limit.inMinutes >= 1
        ? '${limit.inMinutes} dakika'
        : '${limit.inSeconds} saniye';
    return Semantics(
      namesRoute: true,
      label: 'Keşfet misafir süresi doldu',
      child: Material(
        color: Colors.black.withValues(alpha: 0.78),
        child: SafeArea(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 400),
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: MetoColors.card,
                    borderRadius: BorderRadius.circular(20),
                    boxShadow: const [
                      BoxShadow(
                        color: Color(0x33000000),
                        blurRadius: 24,
                        offset: Offset(0, 8),
                      ),
                    ],
                  ),
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(22, 24, 22, 20),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(
                          Icons.lock_outline,
                          size: 40,
                          color: MetoColors.primary,
                        ),
                        const SizedBox(height: 14),
                        L10nText(
                          'Keşfet için üye olun',
                          textAlign: TextAlign.center,
                          style: GoogleFonts.nunito(
                            fontSize: 20,
                            fontWeight: FontWeight.w800,
                            color: MetoColors.foreground,
                          ),
                        ),
                        const SizedBox(height: 10),
                        L10nText(
                          'Misafir olarak Keşfet’i en fazla $limitLabel izleyebilirsiniz. '
                          'Videolara devam etmek için giriş yapın veya üye olun.',
                          textAlign: TextAlign.center,
                          style: GoogleFonts.nunito(
                            fontSize: 14,
                            height: 1.45,
                            fontWeight: FontWeight.w600,
                            color: MetoColors.mutedFg,
                          ),
                        ),
                        const SizedBox(height: 20),
                        SizedBox(
                          width: double.infinity,
                          child: FilledButton(
                            onPressed: onSignIn,
                            style: FilledButton.styleFrom(
                              backgroundColor: MetoColors.primary,
                              minimumSize: const Size(48, 48),
                            ),
                            child: const L10nText('Giriş yap / Üye ol'),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _EmptyKesfet extends StatelessWidget {
  const _EmptyKesfet({
    required this.title,
    required this.body,
    required this.onRetry,
    this.onOpenAdmin,
  });

  final String title;
  final String body;
  final VoidCallback onRetry;
  final VoidCallback? onOpenAdmin;

  @override
  Widget build(BuildContext context) {
    return ColoredBox(
      color: MetoColors.background,
      child: Center(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 420),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(Icons.play_circle_outline,
                    size: 56, color: MetoColors.primary),
                const SizedBox(height: 16),
                L10nText(
                  title,
                  textAlign: TextAlign.center,
                  style: GoogleFonts.nunito(
                    fontSize: 18,
                    fontWeight: FontWeight.w800,
                    color: MetoColors.foreground,
                  ),
                ),
                if (body.trim().isNotEmpty) ...[
                  const SizedBox(height: 10),
                  L10nText(
                    body,
                    textAlign: TextAlign.center,
                    style: GoogleFonts.nunito(
                      fontSize: 14,
                      height: 1.45,
                      fontWeight: FontWeight.w600,
                      color: MetoColors.mutedFg,
                    ),
                  ),
                ],
                const SizedBox(height: 18),
                FilledButton(
                  onPressed: onRetry,
                  style: FilledButton.styleFrom(
                    backgroundColor: MetoColors.primary,
                    minimumSize: const Size(48, 48),
                  ),
                  child: const L10nText('Yenile'),
                ),
                if (onOpenAdmin != null) ...[
                  const SizedBox(height: 12),
                  OutlinedButton.icon(
                    onPressed: onOpenAdmin,
                    icon: const Icon(Icons.admin_panel_settings_outlined),
                    label: const L10nText('Keşfet İçerikleri'),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _KesfetSlide extends StatelessWidget {
  const _KesfetSlide({
    required this.video,
    required this.isActive,
    this.preload = false,
    this.fullPreload = false,
    required this.reduceMotion,
    required this.pageController,
    required this.itemCount,
    required this.playback,
    required this.onWheel,
    this.playerWindow,
    this.windowIndex,
    this.onWrapForward,
    this.onRelated,
    this.onToggleSave,
  });

  final KesfetVideo video;
  final bool isActive;
  final bool preload;
  final bool fullPreload;
  final bool reduceMotion;
  final PageController pageController;
  final int itemCount;
  final KesfetPlayback playback;
  final KesfetControllerWindow? playerWindow;
  final int? windowIndex;
  final void Function(PointerScrollEvent e) onWheel;
  final VoidCallback? onWrapForward;
  final VoidCallback? onRelated;
  final VoidCallback? onToggleSave;

  @override
  Widget build(BuildContext context) {
    final channel = video.channelName.trim().isEmpty
        ? 'Kanal'
        : video.channelName.trim();
    // Live chrome sits on the video (not a band below). Player is always
    // IgnorePointer so the native WebView cannot steal Kaynak taps.
    return ColoredBox(
      color: Colors.black,
      child: Stack(
        fit: StackFit.expand,
        children: [
          IgnorePointer(
            child: KesfetStage(
              videoId: video.youtubeVideoId,
              thumbnailUrl: video.resolvedThumb,
              isActive: isActive,
              preload: preload,
              fullPreload: fullPreload,
              reduceMotion: reduceMotion,
              title: video.title,
              playback: playback,
              playerWindow: playerWindow,
              windowIndex: windowIndex,
            ),
          ),
          IgnorePointer(
            child: DecoratedBox(
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [
                    Colors.black.withValues(alpha: 0.15),
                    Colors.transparent,
                    Colors.transparent,
                    Colors.black.withValues(alpha: 0.72),
                  ],
                  stops: const [0, 0.25, 0.45, 1],
                ),
              ),
            ),
          ),
          Positioned.fill(
            child: _KesfetSwipeLayer(
              controller: pageController,
              itemCount: itemCount,
              reduceMotion: reduceMotion,
              onTogglePlay: playback.toggle,
              onWheel: onWheel,
              onWrapForward: onWrapForward,
            ),
          ),
          Positioned(
            left: 16,
            right: 8,
            bottom: 16,
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Expanded(
                  child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                IgnorePointer(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        video.title,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.nunito(
                          color: Colors.white,
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                          height: 1.25,
                        ),
                      ),
                      if (video.description.trim().isNotEmpty) ...[
                        const SizedBox(height: 4),
                        Text(
                          video.description.trim(),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: GoogleFonts.nunito(
                            color: Colors.white.withValues(alpha: 0.88),
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            height: 1.3,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 8,
                  runSpacing: 6,
                  children: [
                    IgnorePointer(child: _MetaPill(video.categoryTitle)),
                    _MetaPill(
                      'Kaynak: YouTube · $channel',
                      onTap: () =>
                          unawaited(_openKesfetYoutube(context, video)),
                      semanticLabel:
                          'Kaynak: YouTube, orijinal videoyu tarayıcıda aç',
                    ),
                  ],
                ),
                if (onRelated != null) ...[
                  const SizedBox(height: 8),
                  _TextLink(
                    label: 'Detayları Engelsiz Club’da Gör',
                    onTap: onRelated!,
                  ),
                ],
              ],
                  ),
                ),
                _KesfetSaveButton(
                  saved: video.savedByMe,
                  onPressed: onToggleSave,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _KesfetCategoryBar extends StatelessWidget {
  const _KesfetCategoryBar({
    required this.category,
    required this.savedOnly,
    required this.reserveRight,
    required this.onSelect,
  });

  final String category;
  final bool savedOnly;
  final bool reserveRight;
  final void Function({required String category, required bool savedOnly})
      onSelect;

  @override
  Widget build(BuildContext context) {
    final chips = <({String title, String slug, bool saved})>[
      (title: 'Sana Özel', slug: 'sana-ozel', saved: false),
      (title: 'Kaydedilenler', slug: '', saved: true),
      for (final item in KesfetCategory.feed.skip(1))
        (title: item.title, slug: item.slug, saved: false),
    ];
    return Positioned(
      top: 8,
      left: 0,
      right: reserveRight ? 168 : 0,
      height: 48,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 8),
        itemCount: chips.length,
        separatorBuilder: (context, index) => const SizedBox(width: 6),
        itemBuilder: (context, i) {
          final chip = chips[i];
          final selected =
              chip.saved ? savedOnly : (!savedOnly && category == chip.slug);
          final label = selected ? '${chip.title}, seçili' : chip.title;
          return Semantics(
            button: true,
            selected: selected,
            label: label,
            child: Material(
              color: Colors.black.withValues(alpha: selected ? 0.62 : 0.38),
              borderRadius: BorderRadius.circular(99),
              child: InkWell(
                onTap: () => onSelect(
                  category: chip.saved ? 'sana-ozel' : chip.slug,
                  savedOnly: chip.saved,
                ),
                borderRadius: BorderRadius.circular(99),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minWidth: 48, minHeight: 48),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    child: Center(
                      child: L10nText(
                        chip.title,
                        style: GoogleFonts.nunito(
                          color: Colors.white,
                          fontSize: 12,
                          fontWeight:
                              selected ? FontWeight.w800 : FontWeight.w700,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}

class _KesfetSaveButton extends StatelessWidget {
  const _KesfetSaveButton({required this.saved, required this.onPressed});

  final bool saved;
  final VoidCallback? onPressed;

  @override
  Widget build(BuildContext context) {
    final label = saved ? 'Kaydı kaldır' : 'Kaydet';
    return Semantics(
      button: true,
      label: label,
      child: Material(
        color: Colors.black.withValues(alpha: 0.45),
        shape: const CircleBorder(),
        child: InkWell(
          onTap: onPressed,
          customBorder: const CircleBorder(),
          child: SizedBox(
            width: 48,
            height: 48,
            child: Icon(
              saved ? Icons.bookmark : Icons.bookmark_border,
              color: Colors.white,
              size: 24,
            ),
          ),
        ),
      ),
    );
  }
}

List<KesfetVideo> _mergeKesfetFeed({
  required List<KesfetVideo> current,
  required String? keepId,
  required List<KesfetVideo> fresh,
}) {
  final byId = {for (final video in fresh) video.id: video};
  final kept = <KesfetVideo>[];
  for (final video in current) {
    final updated = byId[video.id];
    if (updated != null) {
      kept.add(updated);
    } else if (keepId != null && video.id == keepId) {
      kept.add(video);
    }
  }
  final keptIds = {for (final video in kept) video.id};
  for (final video in fresh) {
    if (!keptIds.contains(video.id)) kept.add(video);
  }
  return kept;
}

/// Full-screen transparent layer: tap plays/pauses.
/// On web, vertical drag also changes video (iframe cannot host PageView).
/// On Android/iOS, PageView owns the swipe so YouTube's overlay cannot eat it.
class _KesfetSwipeLayer extends StatelessWidget {
  const _KesfetSwipeLayer({
    required this.controller,
    required this.itemCount,
    required this.reduceMotion,
    required this.onTogglePlay,
    required this.onWheel,
    this.onWrapForward,
  });

  final PageController controller;
  final int itemCount;
  final bool reduceMotion;
  final VoidCallback onTogglePlay;
  final void Function(PointerScrollEvent e) onWheel;
  final VoidCallback? onWrapForward;

  void _onDragUpdate(DragUpdateDetails d) {
    if (!controller.hasClients) return;
    final pos = controller.position;
    final next = (pos.pixels - d.delta.dy).clamp(0.0, pos.maxScrollExtent);
    controller.jumpTo(next);
  }

  void _onDragEnd(DragEndDetails d) {
    if (!controller.hasClients || itemCount <= 0) return;
    final page = controller.page ?? 0;
    final v = d.primaryVelocity ?? 0;
    if (itemCount > 1 && page >= itemCount - 1.05 && v < -280) {
      onWrapForward?.call();
      return;
    }
    int target;
    if (v < -280) {
      target = page.ceil();
    } else if (v > 280) {
      target = page.floor();
    } else {
      target = page.round();
    }
    target = target.clamp(0, itemCount - 1);
    if (reduceMotion) {
      controller.jumpToPage(target);
    } else {
      controller.animateToPage(
        target,
        duration: const Duration(milliseconds: 280),
        curve: Curves.easeOutCubic,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    return Listener(
      behavior: HitTestBehavior.opaque,
      onPointerSignal: (e) {
        if (e is PointerScrollEvent) onWheel(e);
      },
      child: GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: onTogglePlay,
        onVerticalDragUpdate: kIsWeb ? _onDragUpdate : null,
        onVerticalDragEnd: kIsWeb ? _onDragEnd : null,
        child: const ColoredBox(color: Color(0x00000000)),
      ),
    );
  }
}

Future<void> _openKesfetYoutube(BuildContext context, KesfetVideo video) async {
  final uri = Uri.tryParse(video.externalYoutubeUrl);
  if (uri == null) return;
  Future<bool> open(LaunchMode mode) async {
    return launchUrl(
      uri,
      mode: mode,
      webOnlyWindowName: '_blank',
    );
  }

  try {
    var ok = await open(LaunchMode.externalApplication);
    if (!ok) ok = await open(LaunchMode.platformDefault);
    if (!ok && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('YouTube açılamadı')),
      );
    }
  } catch (_) {
    try {
      final ok = await open(LaunchMode.platformDefault);
      if (!ok && context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('YouTube açılamadı')),
        );
      }
    } catch (_) {
      if (context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('YouTube açılamadı')),
        );
      }
    }
  }
}

class _MetaPill extends StatelessWidget {
  const _MetaPill(this.text, {this.onTap, this.semanticLabel});
  final String text;
  final VoidCallback? onTap;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    final pill = Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: Colors.black.withValues(alpha: 0.45),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(
        text,
        style: GoogleFonts.nunito(
          color: Colors.white,
          fontSize: 11,
          fontWeight: FontWeight.w700,
          decoration:
              onTap == null ? TextDecoration.none : TextDecoration.underline,
          decorationColor: Colors.white,
        ),
      ),
    );
    if (onTap == null) return pill;
    return Semantics(
      button: true,
      link: true,
      label: semanticLabel ?? text,
      child: MouseRegion(
        cursor: SystemMouseCursors.click,
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            onTap: onTap,
            borderRadius: BorderRadius.circular(8),
            child: pill,
          ),
        ),
      ),
    );
  }
}

class _TextLink extends StatelessWidget {
  const _TextLink({required this.label, required this.onTap});
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      label: label,
      child: Material(
        color: MetoColors.primary,
        borderRadius: BorderRadius.circular(10),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(10),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
            child: Text(
              label,
              style: GoogleFonts.nunito(
                color: Colors.white,
                fontSize: 12,
                fontWeight: FontWeight.w800,
              ),
            ),
          ),
        ),
      ),
    );
  }
}
