import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import '../data/duyuru_data.dart';
import '../duyuru_store.dart';
import '../features/global_news/global_news_model.dart';
import '../features/global_news/global_news_repository.dart';
import '../home_hero_store.dart';
import '../section_editors.dart';
import '../meto_theme.dart';
import '../services/app_catalog_service.dart';
import '../services/image_optimize_service.dart';
import '../services/r2_storage_service.dart';
import 'fullscreen_photo_viewer.dart';
import 'instagram_embed.dart';
import 'news_category_bar.dart';
import '../l10n/app_strings.dart';
import '../l10n/l10n_text.dart';
import '../l10n/locale_controller.dart';

part 'duyurular_all_screen.dart';

/// Katalog haberi story şeridine girsin. Negatif id, gerçek duyuru kaydı değildir.
int newsStoryId(String newsId) {
  var hash = 0;
  for (final code in newsId.codeUnits) {
    hash = (hash * 31 + code) & 0x3fffffff;
  }
  return -(hash + 1);
}

List<DuyuruItem> newsStoriesFromGlobalNews(
  Iterable<GlobalNewsItem> news, {
  int maxItems = 12,
}) {
  final sorted = news.where((e) => isUserVisibleGlobalNews(e.status)).toList()
    ..sort((a, b) {
      final da = a.publishedAt ?? DateTime.fromMillisecondsSinceEpoch(0);
      final db = b.publishedAt ?? DateTime.fromMillisecondsSinceEpoch(0);
      return db.compareTo(da);
    });
  return [
    for (final n in sorted.take(maxItems))
      DuyuruItem(
        id: newsStoryId(n.id),
        title: n.title,
        body: n.summary,
        imageUrl: n.imageUrl,
        sourceUrl: n.sourceUrl,
        createdAt: n.publishedAt ?? DateTime.now(),
        category: n.category,
      ),
  ];
}

/// Ana sayfa: disclaimer altı / hastalıklar üstü — story tarzı duyurular.
/// [mansetModu] true ise üst hero yerine haber manşeti gösterir.
class DuyurularSection extends StatefulWidget {
  const DuyurularSection({
    super.key,
    required this.userEmail,
    this.mansetModu = false,
    this.heroSlides = const [],
    this.heroSlideBuilder,
    this.onManageHeroSlides,
  });

  final String userEmail;
  final bool mansetModu;
  final List<HomeHeroSlide> heroSlides;
  final Widget Function(HomeHeroSlide slide)? heroSlideBuilder;
  final VoidCallback? onManageHeroSlides;

  @override
  State<DuyurularSection> createState() => _DuyurularSectionState();
}

class _DuyurularSectionState extends State<DuyurularSection> {
  List<DuyuruItem> _items = const [];
  List<DuyuruItem> _newsStories = const [];
  Set<int> _seen = {};
  bool _loading = true;
  bool _popupChecked = false;
  List<DuyuruItem> _stripItems = const [];
  String _stripVersion = '';

  bool get _isAdmin =>
      canEditSection(widget.userEmail, SectionKey.duyurular);

  bool get _hasAllScreenItems =>
      duyurularForAllScreen(_items, isEditor: _isAdmin).isNotEmpty;

  void _syncStripCache() {
    final visible = duyurularForHomeStrip(
      _items,
      seenIds: _seen,
      isEditor: _isAdmin,
    );
    final strip = [..._newsStories, ...visible];
    final version = strip
        .map(
          (d) =>
              '${d.id}|${d.imageUrl.hashCode}|${d.title.hashCode}|${_seen.contains(d.id)}',
        )
        .join(';');
    _stripItems = strip;
    _stripVersion = version;
  }

  @override
  void initState() {
    super.initState();
    // Önbellek varsa anında göster; arka planda sessiz yenile.
    final cached = cachedDuyurular;
    if (cached != null) {
      _items = cached;
      _loading = false;
      _syncStripCache();
      // Okundu bilgisi prefs'ten gelsin (sıralama doğru kalsın)
      loadSeenDuyuruIds(widget.userEmail).then((seen) async {
        if (!mounted) return;
        setState(() {
          _seen = seen;
          _syncStripCache();
        });
        await _maybeShowPopup();
      });
    }
    _reload(silent: cached != null);
    unawaited(_loadNewsStories());
  }

  Future<void> _loadNewsStories() async {
    try {
      final news = await GlobalNewsRepository().loadPublished();
      if (!mounted) return;
      final stories = newsStoriesFromGlobalNews(news);
      setState(() {
        _newsStories = stories;
        _syncStripCache();
      });
    } catch (_) {}
  }

  Future<void> _reload({bool silent = false}) async {
    if (!silent && mounted) setState(() => _loading = true);
    final items = await loadDuyurular(
      forceRefresh: !hasFreshDuyuruCache,
      viewerEmail: widget.userEmail,
    );
    final seen = await loadSeenDuyuruIds(widget.userEmail);
    if (!mounted) return;

    // Aynı veri ise setState yok → marquee / görseller flicker etmez
    final sameItems = items.length == _items.length &&
        items.asMap().entries.every((e) {
          final a = e.value;
          final b = _items[e.key];
          return a.id == b.id &&
              a.imageUrl == b.imageUrl &&
              a.title == b.title &&
              a.body == b.body &&
              a.isActive == b.isActive &&
              a.isPopup == b.isPopup &&
              a.publishAt == b.publishAt &&
              a.expiresAt == b.expiresAt;
        });
    final sameSeen =
        seen.length == _seen.length && seen.every(_seen.contains);
    if (sameItems && sameSeen && !_loading) {
      await _maybeShowPopup();
      return;
    }

    setState(() {
      _items = items;
      _seen = seen;
      _loading = false;
      _syncStripCache();
    });
    final popup = latestActivePopup(items);
    if (popup != null && !seen.contains(popup.id)) {
      _popupChecked = false;
    }
    await _maybeShowPopup();
  }

  List<DuyuruItem> get _visibleForStrip => _stripItems;

  void _onStorySeen(DuyuruItem item) {
    unawaited(markDuyuruSeen(email: widget.userEmail, id: item.id));
    if (!mounted || _seen.contains(item.id)) return;
    setState(() {
      _seen = {..._seen, item.id};
      _syncStripCache();
    });
  }

  Future<void> _maybeShowPopup() async {
    if (!mounted || _popupChecked) return;
    _popupChecked = true;
    final popup = latestActivePopup(_items);
    if (popup == null) return;
    if (_seen.contains(popup.id)) return;

    // Ana sayfa yerleşsin diye kısa gecikme
    await Future<void>.delayed(const Duration(milliseconds: 450));
    if (!mounted) return;

    await showDialog<void>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => _DuyuruPopupDialog(
        item: popup,
        onClosed: () {
          markDuyuruSeen(email: widget.userEmail, id: popup.id);
          if (!mounted) return;
          setState(() {
            _seen = {..._seen, popup.id};
            _syncStripCache();
          });
        },
      ),
    );
  }

  Future<void> _openAdminForm({DuyuruItem? edit}) async {
    final result = await showModalBottomSheet<DuyuruItem>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => _AdminDuyuruSheet(
        adminEmail: widget.userEmail,
        edit: edit,
      ),
    );
    if (result == null || !mounted) return;
    setState(() {
      final rest = _items.where((d) => d.id != result.id).toList();
      _items = [result, ...rest];
      if (edit == null) {
        _seen = {..._seen}..remove(result.id);
      }
      _syncStripCache();
    });
  }

  Future<void> _openAdminManage() async {
    // Yönetim paneli için pasifler dahil taze liste
    final all = await loadDuyurular(
      forceRefresh: true,
      viewerEmail: widget.userEmail,
    );
    if (!mounted) return;
    setState(() {
      _items = all;
      _syncStripCache();
    });

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) => _AdminManageSheet(
        items: List<DuyuruItem>.from(_items),
        onChanged: (next) {
          if (!mounted) return;
          setState(() {
            _items = next;
            _syncStripCache();
          });
        },
        onAdd: () async {
          Navigator.pop(ctx);
          await _openAdminForm();
        },
        onEdit: (item) async {
          Navigator.pop(ctx);
          await _openAdminForm(edit: item);
        },
        onDelete: (item) async {
          await deleteDuyuru(item.id);
          if (!mounted) return;
          setState(() {
            _items = _items.where((d) => d.id != item.id).toList();
            _syncStripCache();
          });
        },
        onToggleActive: (item) async {
          final updated = await updateDuyuru(
            id: item.id,
            title: item.title,
            body: item.body,
            imageUrl: item.imageUrl,
            sourceUrl: item.sourceUrl,
            isActive: !item.isActive,
            isPopup: item.isPopup,
            publishAt: item.publishAt ?? item.createdAt,
            expiresAt: item.expiresAt,
          );
          if (!mounted) return;
          setState(() {
            _items = [
              for (final d in _items)
                if (d.id == updated.id) updated else d,
            ];
            _syncStripCache();
          });
        },
      ),
    );
    // Manage sheet içindeki sil/toggle local state'i güncelledi; yeniden yükle
    await _reload(silent: true);
  }

  Future<void> _confirmDelete(DuyuruItem item) async {
    if (!_isAdmin) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: L10nText(
          'Duyuruyu sil?',
          style: GoogleFonts.nunito(fontWeight: FontWeight.w800),
        ),
        content: L10nText(
          '"${item.title}" kalıcı olarak silinecek.',
          style: GoogleFonts.nunito(fontSize: 14),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const L10nText('Vazgeç'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFFDC2626),
            ),
            child: const L10nText('Sil'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await deleteDuyuru(item.id);
      if (!mounted) return;
      setState(() {
        _items = _items.where((d) => d.id != item.id).toList();
        _seen = {..._seen}..remove(item.id);
        _syncStripCache();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: L10nText('Duyuru silindi.')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: L10nText('Silinemedi: $e')),
      );
    }
  }

  Future<void> _openAll() async {
    await DuyurularAllScreen.open(context, userEmail: widget.userEmail);
    if (!mounted) return;
    await _reload(silent: true);
  }

  void _openRingPlaylist(
    List<DuyuruItem> items,
    int startIndex,
    List<String> ringCategories,
  ) {
    if (items.isEmpty || startIndex < 0 || startIndex >= items.length) return;
    _showDuyuruStoryViewer(
      context: context,
      items: items,
      item: items[startIndex],
      startIndex: startIndex,
      ringCategories: ringCategories,
      isAdmin: _isAdmin,
      onSeen: _onStorySeen,
      onDelete: _confirmDelete,
      onEdit: _isAdmin ? (it) => _openAdminForm(edit: it) : null,
    ).then((_) {
      if (mounted) setState(() {});
    });
  }

  Future<void> _openViewer(
    DuyuruItem item, {
    List<DuyuruItem>? scope,
  }) async {
    final source = scope ?? _visibleForStrip;
    await _showDuyuruStoryViewer(
      context: context,
      items: List<DuyuruItem>.from(source),
      item: item,
      isAdmin: _isAdmin,
      onSeen: _onStorySeen,
      onDelete: _confirmDelete,
      onEdit: _isAdmin ? (it) => _openAdminForm(edit: it) : null,
    );
    if (mounted) setState(() {});
  }

  List<DuyuruItem> get _ringFeed {
    final now = DateTime.now();
    final cutoff = now.subtract(const Duration(days: 30));
    bool shown(DuyuruItem item) =>
        item.isVisibleNow(now) && !item.isPopup && !isDidYouKnowDuyuru(item);
    final own = _items.where((item) {
      if (!shown(item)) return false;
      final at = item.publishAt ?? item.createdAt;
      return !at.isBefore(cutoff);
    });
    return [..._newsStories.where(shown), ...own];
  }

  List<DuyuruItem> get _mansetNewsItems {
    final withImage = _visibleForStrip.where((d) {
      if (d.isInstagramEmbed) return true;
      return d.imageUrl.trim().isNotEmpty;
    });
    return sortDuyurularByDate(withImage, newestFirst: true).take(6).toList();
  }

  @override
  Widget build(BuildContext context) {
    if (widget.mansetModu) {
      return _HaberManseti(
        heroSlides: widget.heroSlides,
        heroSlideBuilder: widget.heroSlideBuilder,
        onManageHeroSlides: widget.onManageHeroSlides,
        newsItems: _mansetNewsItems,
        feedItems: _visibleForStrip,
        ringItems: _ringFeed,
        seenIds: _seen,
        isAdmin: _isAdmin,
        onOpenNews: (item, scope) => _openViewer(item, scope: scope),
        onOpenRing: _openRingPlaylist,
        onEditNews: _isAdmin
            ? (item) {
                if (item.id <= 0) return;
                _openAdminForm(edit: item);
              }
            : null,
        onOpenAll: _openAll,
        onAddDuyuru: _isAdmin ? () => _openAdminForm() : null,
        onManageStories: _isAdmin ? _openAdminManage : null,
      );
    }
    return Padding(
      padding: const EdgeInsets.fromLTRB(0, 0, 0, 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
            child: ListenableBuilder(
              listenable: LocaleController.instance,
              builder: (context, _) {
                return Row(
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    Expanded(
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        alignment: Alignment.centerLeft,
                        child: Text(
                          S.t('duyuru_section_title'),
                          maxLines: 1,
                          softWrap: false,
                          overflow: TextOverflow.ellipsis,
                          style: GoogleFonts.nunito(
                            fontSize: 16,
                            fontWeight: FontWeight.w800,
                            color: MetoColors.foreground,
                            height: 1.2,
                          ),
                        ),
                      ),
                    ),
                    TextButton(
                        onPressed: _openAll,
                        style: TextButton.styleFrom(
                          foregroundColor: MetoColors.primary,
                          visualDensity: VisualDensity.compact,
                          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                          padding: const EdgeInsets.symmetric(horizontal: 8),
                          minimumSize: Size.zero,
                        ),
                        child: Text(
                          S.t('duyuru_view'),
                          maxLines: 1,
                          softWrap: false,
                          overflow: TextOverflow.ellipsis,
                          style: GoogleFonts.nunito(
                            fontWeight: FontWeight.w800,
                            fontSize: 13,
                          ),
                        ),
                      ),
                    if (_isAdmin) ...[
                  IconButton(
                    tooltip: S.auto('Story yönetimi'),
                    onPressed: _openAdminManage,
                    style: IconButton.styleFrom(
                      backgroundColor: MetoColors.primary.withValues(alpha: 0.1),
                      foregroundColor: MetoColors.primary,
                    ),
                    icon: const Icon(Icons.tune, size: 20),
                  ),
                  IconButton(
                    tooltip: S.auto('Duyuru ekle'),
                    onPressed: () => _openAdminForm(),
                    style: IconButton.styleFrom(
                      backgroundColor: MetoColors.primary.withValues(alpha: 0.1),
                      foregroundColor: MetoColors.primary,
                    ),
                    icon: const Icon(Icons.add_circle_outline, size: 22),
                  ),
                    ],
                  ],
                );
              },
            ),
          ),
          if (_loading)
            SizedBox(
              height: 180,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                physics: const NeverScrollableScrollPhysics(),
                padding: const EdgeInsets.symmetric(horizontal: 16),
                itemCount: 3,
                separatorBuilder: (_, __) => const SizedBox(width: 10),
                itemBuilder: (_, __) => Container(
                  width: 110,
                  height: 180,
                  decoration: BoxDecoration(
                    color: MetoColors.muted,
                    borderRadius: BorderRadius.circular(14),
                  ),
                ),
              ),
            )
          else if (_visibleForStrip.isEmpty)
            _hasAllScreenItems
                ? const SizedBox.shrink()
                : Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: MetoColors.card,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: MetoColors.border),
                ),
                child: Text(
                  _isAdmin
                      ? 'Henüz aktif story yok. + veya Yönet ile ekleyin.'
                      : 'Şu an görüntülenecek duyuru yok.',
                  style: GoogleFonts.nunito(
                    fontSize: 13,
                    color: MetoColors.mutedFg,
                  ),
                ),
              ),
            )
          else
            SizedBox(
              height: 180,
              child: ListView.separated(
                key: ValueKey(_stripVersion),
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.symmetric(horizontal: 16),
                itemCount: _visibleForStrip.length,
                separatorBuilder: (_, __) => const SizedBox(width: 10),
                itemBuilder: (context, i) {
                  final item = _visibleForStrip[i];
                  final seen = _seen.contains(item.id);
                  return _StoryKart(
                    key: ValueKey('story_${item.id}'),
                    item: item,
                    seen: seen,
                    onTap: () => _openViewer(item),
                    onLongPress: _isAdmin
                        ? () {
                            if (item.id <= 0) return;
                            _openAdminForm(edit: item);
                          }
                        : null,
                  );
                },
              ),
            ),
        ],
      ),
    );
  }
}

String _mansetDateLabel(DateTime dt) {
  const months = [
    'Oca',
    'Şub',
    'Mar',
    'Nis',
    'May',
    'Haz',
    'Tem',
    'Ağu',
    'Eyl',
    'Eki',
    'Kas',
    'Ara',
  ];
  return '${dt.day} ${months[dt.month - 1]} ${dt.year}';
}

class _MansetEntry {
  const _MansetEntry.hero(this.hero)
      : news = null,
        isHero = true;
  const _MansetEntry.news(this.news)
      : hero = null,
        isHero = false;

  final HomeHeroSlide? hero;
  final DuyuruItem? news;
  final bool isHero;
}

class _HaberManseti extends StatefulWidget {
  const _HaberManseti({
    required this.heroSlides,
    required this.heroSlideBuilder,
    required this.onManageHeroSlides,
    required this.newsItems,
    required this.feedItems,
    required this.ringItems,
    required this.seenIds,
    required this.isAdmin,
    required this.onOpenNews,
    required this.onOpenRing,
    required this.onEditNews,
    required this.onOpenAll,
    required this.onAddDuyuru,
    required this.onManageStories,
  });

  final List<HomeHeroSlide> heroSlides;
  final Widget Function(HomeHeroSlide slide)? heroSlideBuilder;
  final VoidCallback? onManageHeroSlides;
  final List<DuyuruItem> newsItems;
  final List<DuyuruItem> feedItems;
  final List<DuyuruItem> ringItems;
  final Set<int> seenIds;
  final bool isAdmin;
  final void Function(DuyuruItem item, List<DuyuruItem> scope) onOpenNews;
  final void Function(
    List<DuyuruItem> items,
    int startIndex,
    List<String> ringCategories,
  ) onOpenRing;
  final ValueChanged<DuyuruItem>? onEditNews;
  final VoidCallback onOpenAll;
  final VoidCallback? onAddDuyuru;
  final VoidCallback? onManageStories;

  @override
  State<_HaberManseti> createState() => _HaberMansetiState();
}

class _HaberMansetiState extends State<_HaberManseti> {
  late final PageController _pageController;
  Timer? _autoTimer;
  int _page = 0;
  bool _paused = false;
  bool _autoAnimating = false;
  DateTime? _manualCooldownUntil;
  int _lastSlideCount = 0;

  List<DuyuruItem> _itemsForPortal(String id) {
    final matched = [
      for (final n in widget.ringItems)
        if (newsMatchesPortal(n, mainId: id)) n,
    ];
    final sorted = sortDuyurularByDate(matched);
    if (id == kNewsMainTumu) return sorted;
    return sorted.take(12).toList();
  }

  List<_MansetEntry> get _slides => [
        for (final h in widget.heroSlides) _MansetEntry.hero(h),
        for (final n in widget.newsItems) _MansetEntry.news(n),
      ];

  void _openRing(String id) {
    if (id == kNewsMainTumu) return;
    final seen = Set<int>.from(widget.seenIds);
    final pages = newsRingPlaylist(
      categoryIds: newsRingCategoryIds(),
      itemsFor: _itemsForPortal,
      seenIds: seen,
    );
    final start = newsRingStartIndex(pages, id);
    if (start < 0) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          duration: Duration(seconds: 2),
          content: L10nText('Bu kategoride haber yok'),
        ),
      );
      return;
    }
    widget.onOpenRing(
      [for (final page in pages) page.item],
      start,
      [for (final page in pages) page.categoryId],
    );
  }

  String _chromeDate(List<_MansetEntry> slides) {
    if (slides.isEmpty) return '';
    final i = _page.clamp(0, slides.length - 1);
    final entry = slides[i];
    final news = entry.news;
    if (news == null) return '';
    final dt = news.publishAt ?? news.createdAt;
    return 'Duyuru · ${_mansetDateLabel(dt)}';
  }

  @override
  void initState() {
    super.initState();
    _pageController = PageController();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final reduce = MediaQuery.disableAnimationsOf(context);
      if (reduce) {
        setState(() => _paused = true);
      } else {
        _restartAutoTimer();
      }
    });
  }

  @override
  void didUpdateWidget(covariant _HaberManseti oldWidget) {
    super.didUpdateWidget(oldWidget);
    final n = _slides.length;
    if (n != _lastSlideCount) {
      _lastSlideCount = n;
      if (n == 0) return;
      if (_page >= n) {
        _page = n - 1;
        if (_pageController.hasClients) {
          _pageController.jumpToPage(_page);
        }
      }
      _restartAutoTimer();
    }
  }

  @override
  void dispose() {
    _autoTimer?.cancel();
    _pageController.dispose();
    super.dispose();
  }

  void _restartAutoTimer() {
    _autoTimer?.cancel();
    if (!mounted || _paused) return;
    if (MediaQuery.disableAnimationsOf(context)) return;
    final slides = _slides;
    if (slides.length <= 1) return;

    Duration delay = const Duration(seconds: 6);
    final until = _manualCooldownUntil;
    if (until != null) {
      final left = until.difference(DateTime.now());
      if (left > Duration.zero) {
        delay = left;
      } else {
        _manualCooldownUntil = null;
      }
    }

    _autoTimer = Timer(delay, () {
      if (!mounted || _paused) return;
      _manualCooldownUntil = null;
      _advance();
      _restartAutoTimer();
    });
  }

  void _advance() {
    final slides = _slides;
    if (slides.isEmpty || !_pageController.hasClients) return;
    final next = (_page + 1) % slides.length;
    _autoAnimating = true;
    _pageController.animateToPage(
      next,
      duration: const Duration(milliseconds: 450),
      curve: Curves.easeInOut,
    );
  }

  void _onPageChanged(int i) {
    setState(() => _page = i);
    if (_autoAnimating) {
      _autoAnimating = false;
      return;
    }
    _manualCooldownUntil = DateTime.now().add(const Duration(seconds: 10));
    _restartAutoTimer();
  }

  void _togglePause() {
    setState(() => _paused = !_paused);
    if (_paused) {
      _autoTimer?.cancel();
    } else {
      _manualCooldownUntil = null;
      _restartAutoTimer();
    }
  }

  Widget _adminChip({
    required String label,
    required IconData icon,
    required VoidCallback onTap,
  }) {
    return Material(
      color: Colors.black54,
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 16, color: Colors.white),
              const SizedBox(width: 6),
              L10nText(
                label,
                style: const TextStyle(
                  color: Colors.white,
                  fontSize: 12,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _newsSlide(DuyuruItem item) {
    final title = item.title.trim().isEmpty ? 'Duyuru' : item.title;
    final dt = item.publishAt ?? item.createdAt;
    final dateLabel = _mansetDateLabel(dt);
    final unseen = item.id > 0 && !widget.seenIds.contains(item.id);
    final semantics =
        'Duyuru: $title, $dateLabel${unseen ? ', yeni' : ''}';

    return Semantics(
      button: true,
      label: semantics,
      child: GestureDetector(
        onTap: () => widget.onOpenNews(item, widget.feedItems),
        onLongPress: widget.onEditNews == null
            ? null
            : () {
                if (item.id <= 0) return;
                widget.onEditNews!(item);
              },
        child: Stack(
          fit: StackFit.expand,
          children: [
            if (item.isInstagramEmbed)
              const FittedBox(
                fit: BoxFit.cover,
                clipBehavior: Clip.hardEdge,
                child: _InstagramStoryThumb(size: 260),
              )
            else
              _DuyuruImage(
                source: item.imageUrl,
                fit: BoxFit.cover,
              ),
            const Positioned(
              left: 0,
              right: 0,
              bottom: 0,
              height: 150,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment.topCenter,
                    end: Alignment.bottomCenter,
                    colors: [
                      Color(0x00000000),
                      Color(0x8C000000),
                      Color(0xD1000000),
                    ],
                    stops: [0, 0.45, 1],
                  ),
                ),
              ),
            ),
            if (unseen)
              Positioned(
                top: 12,
                left: 12,
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0xFF15573E),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    'Yeni',
                    style: GoogleFonts.nunito(
                      color: Colors.white,
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
              ),
            Positioned(
              left: 16,
              right: 16,
              bottom: 58,
              child: Text(
                title,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: GoogleFonts.nunito(
                  color: Colors.white,
                  fontSize: 20,
                  fontWeight: FontWeight.w800,
                  height: 1.2,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _heroSlide(HomeHeroSlide slide) {
    final builder = widget.heroSlideBuilder;
    final child = builder != null
        ? builder(slide)
        : ColoredBox(color: MetoColors.primaryDark);
    return Semantics(
      label: slide.altText,
      child: child,
    );
  }

  @override
  Widget build(BuildContext context) {
    final slides = _slides;
    _lastSlideCount = slides.length;
    if (_page >= slides.length && slides.isNotEmpty) {
      _page = slides.length - 1;
    }

    final chromeDate = _chromeDate(slides);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        NewsCategoryBar(
          itemsForPortal: _itemsForPortal,
          seenIds: widget.seenIds,
          onOpenCategory: _openRing,
          imageBuilder: (source, fallback) => _DuyuruImage(
            source: source,
            width: 58,
            height: 58,
            fit: BoxFit.cover,
            fallback: fallback,
          ),
        ),
        if (slides.isNotEmpty)
        SizedBox(
          height: 240,
          width: double.infinity,
          child: Stack(
            fit: StackFit.expand,
            children: [
              PageView.builder(
                  controller: _pageController,
                  onPageChanged: _onPageChanged,
                  itemCount: slides.length,
                  itemBuilder: (context, i) {
                    final entry = slides[i];
                    if (entry.isHero) {
                      return _heroSlide(entry.hero!);
                    }
                    return _newsSlide(entry.news!);
                  },
                ),
              if (widget.isAdmin)
                Positioned(
                  top: 12,
                  right: 12,
                  child: Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    alignment: WrapAlignment.end,
                    children: [
                      if (widget.onManageHeroSlides != null)
                        _adminChip(
                          label: 'Görselleri yönet',
                          icon: Icons.photo_library_outlined,
                          onTap: widget.onManageHeroSlides!,
                        ),
                      if (widget.onAddDuyuru != null)
                        _adminChip(
                          label: 'Duyuru ekle',
                          icon: Icons.add_circle_outline,
                          onTap: widget.onAddDuyuru!,
                        ),
                      if (widget.onManageStories != null)
                        _adminChip(
                          label: 'Story yönetimi',
                          icon: Icons.tune,
                          onTap: widget.onManageStories!,
                        ),
                    ],
                  ),
                ),
              Positioned(
                left: 8,
                right: 8,
                bottom: 4,
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        chromeDate,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.nunito(
                          color: Colors.white,
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    IconButton(
                      tooltip: _paused ? 'Oynat' : 'Duraklat',
                      onPressed: _togglePause,
                      style: IconButton.styleFrom(
                        minimumSize: const Size(48, 48),
                      ),
                      icon: Icon(
                        _paused ? Icons.play_arrow : Icons.pause,
                        color: Colors.white,
                        size: 22,
                      ),
                    ),
                    Material(
                      color: const Color(0x99000000),
                      borderRadius: BorderRadius.circular(12),
                      child: InkWell(
                        onTap: widget.onOpenAll,
                        borderRadius: BorderRadius.circular(12),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 10,
                            vertical: 8,
                          ),
                          child: Text(
                            'Tümünü gör →',
                            style: GoogleFonts.nunito(
                              color: Colors.white,
                              fontSize: 13,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        if (slides.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 8, bottom: 6),
            child: Semantics(
              label: 'Slayt ${_page + 1} / ${slides.length}',
              child: Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  for (var i = 0; i < slides.length; i++)
                    Container(
                      margin: const EdgeInsets.symmetric(horizontal: 3),
                      width: i == _page ? 18 : 6,
                      height: 6,
                      decoration: BoxDecoration(
                        color: i == _page
                            ? const Color(0xFF15573E)
                            : const Color(0xFF15573E).withValues(alpha: 0.28),
                        borderRadius: BorderRadius.circular(999),
                      ),
                    ),
                ],
              ),
            ),
          ),
        if (slides.isEmpty)
          const Padding(
            padding: EdgeInsets.fromLTRB(16, 8, 16, 8),
            child: L10nText(
              'Bu kategoride haber yok',
              style: TextStyle(
                color: Color(0xFF15573E),
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
      ],
    );
  }
}

Future<void> _showDuyuruStoryViewer({
  required BuildContext context,
  required List<DuyuruItem> items,
  required DuyuruItem item,
  required bool isAdmin,
  required ValueChanged<DuyuruItem> onSeen,
  Future<void> Function(DuyuruItem current)? onDelete,
  Future<void> Function(DuyuruItem current)? onEdit,
  int? startIndex,
  List<String>? ringCategories,
}) async {
  if (items.isEmpty) return;
  var start = startIndex ?? items.indexWhere((d) => d.id == item.id);
  if (start < 0) start = 0;

  await showGeneralDialog<void>(
    context: context,
    barrierDismissible: true,
    barrierLabel: 'Kapat',
    barrierColor: Colors.black.withValues(alpha: 0.72),
    transitionDuration: const Duration(milliseconds: 220),
    pageBuilder: (ctx, anim, secondary) {
      return _DuyuruFullscreen(
        items: items,
        initialIndex: start,
        ringCategories: ringCategories,
        isAdmin: isAdmin,
        onClose: () => Navigator.of(ctx).pop(),
        onSeen: onSeen,
        onDelete: onDelete == null
            ? null
            : (current) {
                Navigator.of(ctx).pop();
                onDelete(current);
              },
        onEdit: onEdit == null
            ? null
            : (current) {
                Navigator.of(ctx).pop();
                onEdit(current);
              },
      );
    },
    transitionBuilder: (ctx, anim, secondary, child) {
      final curved = CurvedAnimation(parent: anim, curve: Curves.easeOutCubic);
      return FadeTransition(
        opacity: curved,
        child: SlideTransition(
          position: Tween<Offset>(
            begin: const Offset(0, 0.06),
            end: Offset.zero,
          ).animate(curved),
          child: child,
        ),
      );
    },
  );
}

class _StoryKart extends StatelessWidget {
  const _StoryKart({
    super.key,
    required this.item,
    required this.seen,
    required this.onTap,
    this.onLongPress,
  });

  final DuyuruItem item;
  final bool seen;
  final VoidCallback onTap;
  final VoidCallback? onLongPress;

  @override
  Widget build(BuildContext context) {
    final title = item.title.trim();
    final borderW = seen ? 1.0 : 2.5;
    final semanticsLabel =
        seen ? 'Duyuru: $title' : 'Duyuru: $title, yeni';

    return Semantics(
      button: true,
      label: semanticsLabel,
      child: GestureDetector(
        onTap: onTap,
        onLongPress: onLongPress,
        child: Container(
          width: 110,
          height: 180,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              width: borderW,
              color: seen ? MetoColors.border : MetoColors.primary,
            ),
          ),
          child: ClipRRect(
            borderRadius: BorderRadius.circular(14 - borderW),
            child: Stack(
              fit: StackFit.expand,
              children: [
                _cover(),
                Positioned(
                  left: 0,
                  right: 0,
                  bottom: 0,
                  child: Container(
                    width: double.infinity,
                    color: const Color(0xD104342C),
                    padding: const EdgeInsets.all(8),
                    child: Text(
                      title,
                      maxLines: 3,
                      overflow: TextOverflow.ellipsis,
                      style: GoogleFonts.nunito(
                        color: Colors.white,
                        fontSize: 12,
                        fontWeight: FontWeight.w800,
                        height: 1.25,
                      ),
                    ),
                  ),
                ),
                if (!seen)
                  Positioned(
                    top: 6,
                    left: 6,
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 2,
                      ),
                      decoration: BoxDecoration(
                        color: MetoColors.primary,
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(
                        'Yeni',
                        style: GoogleFonts.nunito(
                          color: Colors.white,
                          fontSize: 11,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _cover() {
    if (item.isInstagramEmbed) {
      return const FittedBox(
        fit: BoxFit.cover,
        clipBehavior: Clip.hardEdge,
        child: _InstagramStoryThumb(size: 180),
      );
    }
    final src = item.imageUrl.trim();
    if (src.isEmpty) {
      return ColoredBox(
        color: MetoColors.muted,
        child: Center(
          child: Icon(
            Icons.campaign_outlined,
            color: MetoColors.primary,
            size: 30,
          ),
        ),
      );
    }
    return _DuyuruImage(
      source: item.imageUrl,
      width: 110,
      height: 180,
      fit: BoxFit.cover,
    );
  }
}

// Kept intentionally (strip uses _StoryKart); do not delete.
// ignore: unused_element
class _StoryCircle extends StatelessWidget {
  // ignore: unused_element_parameter
  const _StoryCircle({
    // ignore: unused_element_parameter
    super.key,
    required this.item,
    required this.seen,
    // ignore: unused_element_parameter
    this.isAdmin = false,
  });

  final DuyuruItem item;
  final bool seen;
  final bool isAdmin;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 6),
      child: SizedBox(
        width: 78,
        child: Column(
          children: [
            Stack(
              clipBehavior: Clip.none,
              children: [
                Container(
                  width: 68,
                  height: 68,
                  padding: const EdgeInsets.all(3),
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    gradient: seen
                        ? null
                        : LinearGradient(
                            begin: Alignment.topLeft,
                            end: Alignment.bottomRight,
                            colors: [
                              MetoColors.primary,
                              const Color(0xFF2F9B6A),
                              MetoColors.accentGold,
                            ],
                          ),
                    color: seen ? const Color(0xFFCBD5E1) : null,
                  ),
                  child: Container(
                    padding: const EdgeInsets.all(2.5),
                    decoration: BoxDecoration(
                      color: MetoColors.background,
                      shape: BoxShape.circle,
                    ),
                    child: ClipOval(
                      child: item.isInstagramEmbed
                          ? const _InstagramStoryThumb(size: 58)
                          : _DuyuruImage(
                              source: item.imageUrl,
                              width: 58,
                              height: 58,
                            ),
                    ),
                  ),
                ),
                if (isAdmin)
                  const Positioned(
                    top: -2,
                    right: -2,
                    child: Material(
                      color: Color(0xFFDC2626),
                      shape: CircleBorder(),
                      child: Padding(
                        padding: EdgeInsets.all(4),
                        child: Icon(
                          Icons.close,
                          size: 12,
                          color: Colors.white,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            if (item.title.trim().isNotEmpty) ...[
              const SizedBox(height: 6),
              L10nText(
                item.title,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                textAlign: TextAlign.center,
                style: GoogleFonts.nunito(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  height: 1.2,
                  color: seen
                      ? MetoColors.mutedFg
                      : MetoColors.foreground,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

/// data:image ve network görselleri için basit bellek önbelleği.
final Map<String, Uint8List> _duyuruMemoryImageCache = {};
const int _duyuruMemoryImageCacheMax = 40;

Uint8List? _cachedDataImageBytes(String src) {
  final hit = _duyuruMemoryImageCache[src];
  if (hit != null) return hit;
  try {
    final b64 = src.contains(',') ? src.split(',').last : src;
    final bytes = base64Decode(b64);
    if (_duyuruMemoryImageCache.length >= _duyuruMemoryImageCacheMax) {
      _duyuruMemoryImageCache.remove(_duyuruMemoryImageCache.keys.first);
    }
    _duyuruMemoryImageCache[src] = bytes;
    return bytes;
  } catch (_) {
    return null;
  }
}

class _DuyuruImage extends StatelessWidget {
  const _DuyuruImage({
    super.key,
    required this.source,
    this.width,
    this.height,
    this.fit = BoxFit.cover,
    this.fallback,
  });

  final String source;
  final double? width;
  final double? height;
  final BoxFit fit;
  final Widget? fallback;

  @override
  Widget build(BuildContext context) {
    final src = source.trim();
    Widget fallbackBox() =>
        fallback ??
        ColoredBox(
          color: MetoColors.muted,
          child: SizedBox(
            width: width,
            height: height,
            child: Icon(
              Icons.campaign_outlined,
              color: MetoColors.primary,
            ),
          ),
        );

    if (src.isEmpty) return fallbackBox();

    final dpr = MediaQuery.devicePixelRatioOf(context);
    final cacheW = width != null ? (width! * dpr).round() : null;
    final cacheH = height != null ? (height! * dpr).round() : null;

    Widget image;
    if (src.startsWith('data:image')) {
      final bytes = _cachedDataImageBytes(src);
      if (bytes == null) return fallbackBox();
      image = Image.memory(
        bytes,
        width: width,
        height: height,
        fit: fit,
        gaplessPlayback: true,
        filterQuality: FilterQuality.medium,
        cacheWidth: cacheW,
        cacheHeight: cacheH,
        errorBuilder: (context, error, stack) => fallbackBox(),
      );
    } else if (src.startsWith('http://') || src.startsWith('https://')) {
      image = Image.network(
        src,
        width: width,
        height: height,
        fit: fit,
        gaplessPlayback: true,
        filterQuality: FilterQuality.medium,
        cacheWidth: cacheW,
        cacheHeight: cacheH,
        webHtmlElementStrategy: WebHtmlElementStrategy.prefer,
        frameBuilder: (context, child, frame, wasSynchronouslyLoaded) {
          if (wasSynchronouslyLoaded || frame != null) return child;
          if (fallback != null) return fallback!;
          return ColoredBox(
            color: MetoColors.muted,
            child: SizedBox(width: width, height: height),
          );
        },
        errorBuilder: (context, error, stack) => fallbackBox(),
      );
    } else {
      image = Image.asset(
        src,
        width: width,
        height: height,
        fit: fit,
        gaplessPlayback: true,
        errorBuilder: (context, error, stack) => fallbackBox(),
      );
    }

    if (fit == BoxFit.contain) {
      return ColoredBox(color: MetoColors.card, child: image);
    }
    return image;
  }
}

class _InstagramStoryThumb extends StatelessWidget {
  const _InstagramStoryThumb({this.size = 58});

  final double size;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: const BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topRight,
          end: Alignment.bottomLeft,
          colors: [
            Color(0xFFF58529),
            Color(0xFFDD2A7B),
            Color(0xFF8134AF),
            Color(0xFF515BD4),
          ],
        ),
      ),
      child: Icon(
        Icons.camera_alt_outlined,
        color: Colors.white.withValues(alpha: 0.95),
        size: size * 0.42,
      ),
    );
  }
}

class _DuyuruFullscreen extends StatefulWidget {
  const _DuyuruFullscreen({
    required this.items,
    required this.initialIndex,
    required this.onClose,
    required this.onSeen,
    this.ringCategories,
    this.isAdmin = false,
    this.onDelete,
    this.onEdit,
  });

  final List<DuyuruItem> items;
  final int initialIndex;
  final List<String>? ringCategories;
  final VoidCallback onClose;
  final ValueChanged<DuyuruItem> onSeen;
  final bool isAdmin;
  final ValueChanged<DuyuruItem>? onDelete;
  final ValueChanged<DuyuruItem>? onEdit;

  @override
  State<_DuyuruFullscreen> createState() => _DuyuruFullscreenState();
}

class _DuyuruFullscreenState extends State<_DuyuruFullscreen>
    with SingleTickerProviderStateMixin {
  int get _storyAutoSeconds =>
      AppCatalogService.instance.settingInt('story_auto_advance_seconds', 0);
  bool get _autoAdvanceOn => _storyAutoSeconds > 0;

  late final AnimationController _progress;
  late final PageController _pageController;
  late int _index;
  int _holdCount = 0;
  double _dragY = 0;
  bool _photoZoomOpen = false;

  DuyuruItem get item => widget.items[_index];
  bool get isAdmin => widget.isAdmin;
  VoidCallback get onClose => widget.onClose;
  VoidCallback? get onDelete {
    final cb = widget.onDelete;
    if (cb == null) return null;
    return () => cb(item);
  }

  VoidCallback? get onEdit {
    final cb = widget.onEdit;
    if (cb == null) return null;
    return () => cb(item);
  }

  bool get _canSendBildirim {
    if (!isAdmin || item.id <= 0 || !item.isActive) return false;
    final pub = item.publishAt;
    if (pub != null && pub.isAfter(DateTime.now())) return false;
    return true;
  }

  Future<void> _sendBildirim() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: L10nText(
          'Bildirim gönderilsin mi?',
          style: GoogleFonts.nunito(fontWeight: FontWeight.w800),
        ),
        content: L10nText(
          'Bu duyuru tüm kullanıcılara bildirim olarak gönderilecek.',
          style: GoogleFonts.nunito(fontSize: 14),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const L10nText('Vazgeç'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const L10nText('Gönder'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    try {
      await duyuruBildirimiGonder(item);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: L10nText('Bildirim gönderildi.')),
      );
    } catch (_) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: L10nText('Bildirim gönderilemedi.')),
      );
    }
  }

  Widget _bildirimButton({Color bg = Colors.black54}) {
    return Material(
      color: bg,
      shape: const CircleBorder(),
      child: IconButton(
        tooltip: S.auto('Bildirim gönder'),
        onPressed: _sendBildirim,
        icon: const Icon(
          Icons.notifications_active_outlined,
          color: Colors.white,
          size: 22,
        ),
      ),
    );
  }

  @override
  void initState() {
    super.initState();
    _index = widget.initialIndex.clamp(0, widget.items.length - 1);
    _pageController = PageController(initialPage: _index);
    _progress = AnimationController(
      vsync: this,
      duration: Duration(seconds: _autoAdvanceOn ? _storyAutoSeconds : 1),
    )..addStatusListener(_onProgressStatus);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      _startCurrent();
    });
  }

  @override
  void dispose() {
    _progress.removeStatusListener(_onProgressStatus);
    _progress.dispose();
    _pageController.dispose();
    super.dispose();
  }

  void _onProgressStatus(AnimationStatus status) {
    if (!_autoAdvanceOn) return;
    if (status == AnimationStatus.completed) _goNext();
  }

  void _startCurrent() {
    widget.onSeen(item);
    _progress.stop();
    _progress.value = 0;
    if (_autoAdvanceOn && _holdCount == 0 && !_photoZoomOpen) {
      _progress.duration = Duration(seconds: _storyAutoSeconds);
      _progress.forward();
    }
  }

  void _goTo(int i) {
    if (!mounted) return;
    final next = i.clamp(0, widget.items.length - 1);
    if (next == _index) {
      if (i < 0) _startCurrent();
      return;
    }
    if (_pageController.hasClients) {
      _pageController.animateToPage(
        next,
        duration: const Duration(milliseconds: 240),
        curve: Curves.easeOutCubic,
      );
    } else {
      setState(() {
        _index = next;
        _dragY = 0;
      });
      _startCurrent();
    }
  }

  void _goNext() {
    if (!mounted) return;
    if (_index + 1 < widget.items.length) {
      _goTo(_index + 1);
    } else {
      onClose();
    }
  }

  void _goPrev() {
    if (!mounted) return;
    if (_index > 0) {
      _goTo(_index - 1);
    } else {
      _startCurrent();
    }
  }

  void _onPageChanged(int i) {
    if (!mounted || i == _index) return;
    setState(() {
      _index = i;
      _dragY = 0;
    });
    _startCurrent();
  }

  void _onHorizontalDragEnd(DragEndDetails details) {
    final v = details.primaryVelocity ?? 0;
    if (v <= -280) {
      _goNext();
    } else if (v >= 280) {
      _goPrev();
    }
  }

  void _pauseHold() {
    _holdCount++;
    _progress.stop();
  }

  void _resumeHold() {
    if (_holdCount > 0) _holdCount--;
    if (_photoZoomOpen) return;
    if (_autoAdvanceOn &&
        _holdCount == 0 &&
        mounted &&
        _progress.value < 1) {
      _progress.forward();
    }
  }

  void _openPhotoZoom() {
    final src = item.imageUrl.trim();
    if (src.isEmpty || _photoZoomOpen) return;
    _progress.stop();
    setState(() => _photoZoomOpen = true);
  }

  void _closePhotoZoom() {
    if (!_photoZoomOpen) return;
    setState(() => _photoZoomOpen = false);
    if (_autoAdvanceOn &&
        _holdCount == 0 &&
        mounted &&
        _progress.value < 1) {
      _progress.forward();
    }
  }

  String _sourceHost(DuyuruItem target) {
    final raw = target.sourceUrl?.trim() ?? '';
    final uri = Uri.tryParse(raw);
    if (uri == null || uri.host.isEmpty) return '';
    return uri.host.startsWith('www.') ? uri.host.substring(4) : uri.host;
  }

  bool get _ringNav => widget.ringCategories != null;

  String? _ringIdAt(int index) {
    final ids = widget.ringCategories;
    if (ids == null || index < 0 || index >= ids.length) return null;
    return ids[index];
  }

  void _onRingTapUp(TapUpDetails details) {
    final width = MediaQuery.sizeOf(context).width;
    final x = details.globalPosition.dx;
    if (x <= width * 0.25) {
      _goPrev();
    } else if (x >= width * 0.75) {
      _goNext();
    } else {
      _openPhotoZoom();
    }
  }

  Widget _readerTopBar(DuyuruItem pageItem, {String? ringCategoryId}) {
    final dt = pageItem.publishAt ?? pageItem.createdAt;
    final host = _sourceHost(pageItem);
    final labelSource = ringCategoryId ?? portalMainIdOfItem(pageItem);
    final name = newsPortalLabel(labelSource);
    final sourceLine = [
      if (host.isNotEmpty) host,
      _mansetDateLabel(dt),
    ].join(' · ');
    final current = pageItem.id == item.id;
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 6, 4, 4),
      child: Row(
        children: [
          Container(
            width: 40,
            height: 40,
            decoration: const BoxDecoration(
              color: Color(0xFFE6F0EC),
              shape: BoxShape.circle,
            ),
            child: Icon(
              newsPortalIcon(labelSource),
              color: const Color(0xFF15573E),
              size: 20,
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                L10nText(
                  name,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.nunito(
                    color: const Color(0xFF15573E),
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                if (sourceLine.isNotEmpty)
                  Text(
                    sourceLine,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: GoogleFonts.nunito(
                      color: const Color(0xFF15573E).withValues(alpha: 0.72),
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
              ],
            ),
          ),
          if (current && _canSendBildirim) _bildirimButton(),
          if (current && isAdmin && onEdit != null && pageItem.id > 0)
            IconButton(
              tooltip: 'Düzenle',
              onPressed: onEdit,
              icon: const Icon(Icons.edit_outlined, color: Color(0xFF15573E)),
            ),
          if (current && isAdmin && onDelete != null)
            IconButton(
              tooltip: S.auto('Sil'),
              onPressed: onDelete,
              icon: const Icon(Icons.delete_outline, color: Color(0xFFDC2626)),
            ),
          IconButton(
            tooltip: S.auto('Kapat'),
            onPressed: onClose,
            icon: const Icon(Icons.close, color: Color(0xFF15573E)),
          ),
        ],
      ),
    );
  }

  Future<void> _openSourceOf(BuildContext context, DuyuruItem target) async {
    final raw = target.sourceUrl?.trim() ?? '';
    final uri = Uri.tryParse(raw);
    if (uri == null) return;
    final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!ok && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: L10nText('Bağlantı açılamadı.')),
      );
    }
  }

  void _onVerticalDragUpdate(DragUpdateDetails details) {
    setState(() {
      _dragY = (_dragY + details.delta.dy).clamp(-220.0, 480.0);
    });
  }

  void _onVerticalDragEnd(DragEndDetails details) {
    final velocity = details.primaryVelocity ?? 0;
    if (_dragY > 120 || velocity > 900) {
      onClose();
      return;
    }
    if (_dragY < -50 || velocity < -450) {
      setState(() => _dragY = 0);
      _goNext();
      return;
    }
    if (velocity > 450 && _dragY < 80) {
      setState(() => _dragY = 0);
      _goPrev();
      return;
    }
    setState(() => _dragY = 0);
  }

  Widget _progressRow({
    required int pageIndex,
    required Color track,
    required Color fill,
  }) {
    final ringId = _ringIdAt(pageIndex);
    final slots = <int>[];
    if (ringId == null) {
      for (var i = 0; i < widget.items.length; i++) {
        slots.add(i);
      }
    } else {
      final ids = widget.ringCategories!;
      for (var i = 0; i < ids.length; i++) {
        if (ids[i] == ringId) slots.add(i);
      }
    }
    final pos = slots.indexOf(pageIndex);
    return AnimatedBuilder(
      animation: _progress,
      builder: (context, _) {
        return Row(
          children: [
            for (var i = 0; i < slots.length; i++) ...[
              if (i > 0) const SizedBox(width: 3),
              Expanded(
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(99),
                  child: LinearProgressIndicator(
                    minHeight: 3,
                    value: i < pos
                        ? 1
                        : i > pos
                            ? 0
                            : (pageIndex == _index && _autoAdvanceOn
                                ? _progress.value
                                : 1),
                    backgroundColor: track,
                    color: fill,
                  ),
                ),
              ),
            ],
          ],
        );
      },
    );
  }

  Widget _closeChrome({required bool dark}) {
    final fg = dark ? Colors.white : MetoColors.foreground;
    final btnBg = dark ? Colors.black54 : MetoColors.muted.withValues(alpha: 0.85);
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onVerticalDragUpdate: _onVerticalDragUpdate,
      onVerticalDragEnd: _onVerticalDragEnd,
      onHorizontalDragEnd: _onHorizontalDragEnd,
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
        color: dark ? const Color(0xFF0F172A) : MetoColors.card,
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Center(
                    child: Container(
                      width: 40,
                      height: 4,
                      margin: const EdgeInsets.only(bottom: 8),
                      decoration: BoxDecoration(
                        color: fg.withValues(alpha: 0.35),
                        borderRadius: BorderRadius.circular(999),
                      ),
                    ),
                  ),
                  L10nText(
                    'Aşağı kapat · sağa/sola kaydır',
                    style: GoogleFonts.nunito(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: fg.withValues(alpha: 0.75),
                    ),
                  ),
                ],
              ),
            ),
            if (_canSendBildirim) ...[
              _bildirimButton(bg: btnBg),
              const SizedBox(width: 8),
            ],
            if (isAdmin && onEdit != null && item.id > 0) ...[
              Material(
                color: const Color(0xCC1A6B4A),
                shape: const CircleBorder(),
                child: IconButton(
                  tooltip: 'Düzenle',
                  onPressed: onEdit,
                  icon: const Icon(
                    Icons.edit_outlined,
                    color: Colors.white,
                    size: 22,
                  ),
                ),
              ),
              const SizedBox(width: 8),
            ],
            if (isAdmin && onDelete != null) ...[
              Material(
                color: const Color(0xCCDC2626),
                shape: const CircleBorder(),
                child: IconButton(
                  tooltip: S.auto('Sil'),
                  onPressed: onDelete,
                  icon: const Icon(
                    Icons.delete_outline,
                    color: Colors.white,
                    size: 22,
                  ),
                ),
              ),
              const SizedBox(width: 8),
            ],
            Material(
              color: btnBg,
              shape: const CircleBorder(),
              child: IconButton(
                tooltip: S.auto('Kapat'),
                onPressed: onClose,
                icon: Icon(Icons.close, color: fg, size: 22),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _photoZoomOverlay() {
    final topPad = MediaQuery.paddingOf(context).top;
    return Positioned.fill(
      child: Material(
        color: Colors.black,
        child: Stack(
          fit: StackFit.expand,
          children: [
            GestureDetector(
              behavior: HitTestBehavior.opaque,
              onTap: _closePhotoZoom,
              child: InteractiveViewer(
                minScale: 1,
                maxScale: 4,
                child: Center(
                  child: _DuyuruImage(
                    key: ValueKey('photo-zoom-${item.id}'),
                    source: item.imageUrl,
                    fit: BoxFit.contain,
                  ),
                ),
              ),
            ),
            Positioned(
              top: topPad + 8,
              right: 8,
              child: Material(
                color: Colors.black54,
                shape: const CircleBorder(),
                child: IconButton(
                  tooltip: S.auto('Kapat'),
                  onPressed: _closePhotoZoom,
                  icon: const Icon(Icons.close, color: Colors.white, size: 22),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final dragOpacity = (1 - (_dragY / 320)).clamp(0.35, 1.0);

    return Material(
      color: Colors.transparent,
      child: Stack(
        fit: StackFit.expand,
        children: [
          Listener(
            behavior: HitTestBehavior.translucent,
            onPointerDown: (_) => _pauseHold(),
            onPointerUp: (_) => _resumeHold(),
            onPointerCancel: (_) => _resumeHold(),
            child: SafeArea(
              child: Opacity(
                opacity: dragOpacity,
                child: Transform.translate(
                  offset: Offset(0, _dragY),
                  child: GestureDetector(
                    onVerticalDragUpdate: _onVerticalDragUpdate,
                    onVerticalDragEnd: _onVerticalDragEnd,
                    behavior: HitTestBehavior.deferToChild,
                    child: PageView.builder(
                      controller: _pageController,
                      onPageChanged: _onPageChanged,
                      itemCount: widget.items.length,
                      itemBuilder: (context, i) {
                        return Center(
                          child: _storyCard(context, widget.items[i], i),
                        );
                      },
                    ),
                  ),
                ),
              ),
            ),
          ),
          if (_photoZoomOpen) _photoZoomOverlay(),
        ],
      ),
    );
  }

  Widget _storyCard(BuildContext context, DuyuruItem pageItem, int pageIndex) {
    final body = pageItem.body.trim();
    final ig = pageItem.isInstagramEmbed;
    final hasBody = !ig && body.isNotEmpty;
    final screenH = MediaQuery.sizeOf(context).height;

    return ConstrainedBox(
      constraints: BoxConstraints(
        maxWidth: ig ? 440 : 520,
        maxHeight: screenH * 0.92,
      ),
      child: Container(
        margin: const EdgeInsets.fromLTRB(12, 8, 12, 12),
        height: screenH * 0.88,
        decoration: BoxDecoration(
          color: MetoColors.card,
          borderRadius: BorderRadius.circular(20),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.25),
              blurRadius: 24,
              offset: const Offset(0, 8),
            ),
          ],
        ),
        clipBehavior: ig ? Clip.hardEdge : Clip.antiAlias,
        child: ig
            ? Column(
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(12, 10, 12, 0),
                    child: _progressRow(
                      pageIndex: pageIndex,
                      track: Colors.white24,
                      fill: Colors.white,
                    ),
                  ),
                  _closeChrome(dark: true),
                  Expanded(
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        InstagramEmbedView(
                          key: ValueKey('ig_story_${pageItem.id}'),
                          pageUrl: pageItem.instagramUrl ??
                              pageItem.sourceUrl?.trim() ??
                              '',
                          embedUrl: instagramEmbedUrl(
                            pageItem.instagramUrl ?? pageItem.sourceUrl,
                          ),
                          initialVideoUrl: pageItem.playableVideoUrl,
                        ),
                        Positioned(
                          left: 0,
                          top: 0,
                          bottom: 0,
                          width: 52,
                          child: GestureDetector(
                            behavior: HitTestBehavior.translucent,
                            onHorizontalDragEnd: _onHorizontalDragEnd,
                            onTap: _goPrev,
                          ),
                        ),
                        Positioned(
                          right: 0,
                          top: 0,
                          bottom: 0,
                          width: 52,
                          child: GestureDetector(
                            behavior: HitTestBehavior.translucent,
                            onHorizontalDragEnd: _onHorizontalDragEnd,
                            onTap: _goNext,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              )
            : Column(
                children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
                    child: _progressRow(
                      pageIndex: pageIndex,
                      track: const Color(0x3315573E),
                      fill: const Color(0xFF15573E),
                    ),
                  ),
                  _readerTopBar(
                    pageItem,
                    ringCategoryId: _ringIdAt(pageIndex),
                  ),
                  SizedBox(
                    height: screenH * 0.32,
                    width: double.infinity,
                    child: _ringNav
                        ? GestureDetector(
                            behavior: HitTestBehavior.opaque,
                            onTapUp: _onRingTapUp,
                            child: IgnorePointer(
                              child: _DuyuruImage(
                                key: ValueKey(
                                  'reader-${pageItem.id}-$pageIndex',
                                ),
                                source: pageItem.imageUrl,
                                fit: BoxFit.cover,
                              ),
                            ),
                          )
                        : _DuyuruImage(
                            source: pageItem.imageUrl,
                            fit: BoxFit.cover,
                          ),
                  ),
                  Expanded(
                    child: GestureDetector(
                      behavior: HitTestBehavior.translucent,
                      onTapUp: _ringNav ? _onRingTapUp : null,
                      child: SingleChildScrollView(
                      padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 3,
                            ),
                            decoration: BoxDecoration(
                              color: const Color(0xFFE6F0EC),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: L10nText(
                              newsPortalLabel(
                                _ringIdAt(pageIndex) ??
                                    portalMainIdOfItem(pageItem),
                              ),
                              style: GoogleFonts.nunito(
                                color: const Color(0xFF15573E),
                                fontSize: 12,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ),
                          const SizedBox(height: 8),
                          Text(
                            pageItem.title.trim().isEmpty
                                ? 'Duyuru'
                                : pageItem.title.trim(),
                            style: GoogleFonts.nunito(
                              fontSize: 22,
                              height: 1.2,
                              fontWeight: FontWeight.w800,
                              color: const Color(0xFF15573E),
                            ),
                          ),
                          if (hasBody) ...[
                            const SizedBox(height: 10),
                            Text(
                              body,
                              style: GoogleFonts.nunito(
                                fontSize: 15,
                                height: 1.45,
                                fontWeight: FontWeight.w600,
                                color: MetoColors.mutedFg,
                              ),
                            ),
                          ],
                        ],
                      ),
                      ),
                    ),
                  ),
                  if (pageItem.hasSource)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                      child: SizedBox(
                        width: double.infinity,
                        child: FilledButton(
                          onPressed: () => _openSourceOf(context, pageItem),
                          style: FilledButton.styleFrom(
                            backgroundColor: const Color(0xFF15573E),
                            foregroundColor: Colors.white,
                            minimumSize: const Size(48, 48),
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(14),
                            ),
                          ),
                          child: L10nText(
                            'Haberin Devamı',
                            style: GoogleFonts.nunito(
                              fontWeight: FontWeight.w800,
                              fontSize: 15,
                            ),
                          ),
                        ),
                      ),
                    ),
                ],
              ),
      ),
    );
  }

}

enum _DuyuruKind { haber, popup, instagram }

/// Ana sayfa ortasında gösterilen pop-up duyuru (5 sn otomatik / X ile kapat).
class _DuyuruPopupDialog extends StatefulWidget {
  const _DuyuruPopupDialog({
    required this.item,
    required this.onClosed,
  });

  final DuyuruItem item;
  final VoidCallback onClosed;

  @override
  State<_DuyuruPopupDialog> createState() => _DuyuruPopupDialogState();
}

class _DuyuruPopupDialogState extends State<_DuyuruPopupDialog> {
  bool _closed = false;

  @override
  void initState() {
    super.initState();
    Future<void>.delayed(const Duration(seconds: 5), _close);
  }

  void _close() {
    if (_closed || !mounted) return;
    _closed = true;
    widget.onClosed();
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final h = MediaQuery.sizeOf(context).height * 0.5;
    final item = widget.item;
    final body = item.body.trim();
    final hasBody = body.isNotEmpty;

    return Center(
      child: Material(
        color: Colors.transparent,
        child: Container(
          height: h,
          width: MediaQuery.sizeOf(context).width * 0.88,
          constraints: const BoxConstraints(maxWidth: 420),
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
          clipBehavior: Clip.antiAlias,
          child: Column(
            children: [
              Expanded(
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    Positioned.fill(
                      child: _DuyuruImage(
                        source: item.imageUrl,
                        fit: BoxFit.contain,
                      ),
                    ),
                    Positioned(
                      top: 8,
                      left: 8,
                      child: Material(
                        color: Colors.black54,
                        shape: const CircleBorder(),
                        child: IconButton(
                          tooltip: S.auto('Kapat'),
                          onPressed: _close,
                          icon: const Icon(
                            Icons.close,
                            color: Colors.white,
                            size: 20,
                          ),
                          constraints: const BoxConstraints(
                            minWidth: 40,
                            minHeight: 40,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              if (hasBody)
                ConstrainedBox(
                  constraints: BoxConstraints(maxHeight: h * 0.42),
                  child: DecoratedBox(
                    decoration: BoxDecoration(
                      color: MetoColors.background,
                      border: Border(
                        top: BorderSide(color: MetoColors.border),
                      ),
                    ),
                    child: SizedBox(
                      width: double.infinity,
                      child: SingleChildScrollView(
                        padding: const EdgeInsets.fromLTRB(16, 12, 16, 14),
                        child: Text(
                          body,
                          style: GoogleFonts.nunito(
                            fontSize: 13.5,
                            height: 1.45,
                            fontWeight: FontWeight.w600,
                            color: MetoColors.mutedFg,
                          ),
                        ),
                      ),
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

class _AdminDuyuruSheet extends StatefulWidget {
  const _AdminDuyuruSheet({
    required this.adminEmail,
    this.edit,
  });

  final String adminEmail;
  final DuyuruItem? edit;

  @override
  State<_AdminDuyuruSheet> createState() => _AdminDuyuruSheetState();
}

class _AdminDuyuruSheetState extends State<_AdminDuyuruSheet> {
  late final TextEditingController _title;
  late final TextEditingController _body;
  late final TextEditingController _imageUrl;
  late final TextEditingController _sourceUrl;
  Uint8List? _pickedBytes;
  bool _isActive = true;
  bool _isPopup = false;
  bool _isInstagram = false;
  bool _saving = false;
  bool _bildirimGonder = false;
  late DateTime _publishAt;
  DateTime? _expiresAt;

  bool get _isEdit => widget.edit != null;

  bool get _isPublishFuture => _publishAt.isAfter(DateTime.now());

  @override
  void initState() {
    super.initState();
    final e = widget.edit;
    _title = TextEditingController(text: e?.title ?? '');
    _body = TextEditingController(text: e?.body ?? '');
    _imageUrl = TextEditingController(
      text: (e != null && e.isInstagramEmbed) ? '' : (e?.imageUrl ?? ''),
    );
    _sourceUrl = TextEditingController(text: e?.sourceUrl ?? '');
    _isActive = e?.isActive ?? true;
    _isPopup = e?.isPopup ?? false;
    _isInstagram = e?.isInstagramEmbed ?? false;
    _publishAt = e?.publishAt ?? e?.createdAt ?? DateTime.now();
    _expiresAt = e?.expiresAt;
  }

  @override
  void dispose() {
    _title.dispose();
    _body.dispose();
    _imageUrl.dispose();
    _sourceUrl.dispose();
    super.dispose();
  }

  Future<void> _pickImage() async {
    final file = await ImagePicker().pickImage(
      source: ImageSource.gallery,
      maxWidth: 1200,
      imageQuality: 82,
    );
    if (file == null) return;
    final bytes = await file.readAsBytes();
    if (!mounted) return;
    setState(() {
      _pickedBytes = bytes;
      _imageUrl.clear();
    });
  }

  Future<String> _resolveImagePayload() async {
    if (_pickedBytes != null && _pickedBytes!.isNotEmpty) {
      // Push için https URL gerekir — R2’ye yükle (DB’de base64 yok).
      final optimized = await ImageOptimizeService.forCatalogCard(_pickedBytes!);
      return R2StorageService.uploadBytes(
        bytes: optimized.bytes,
        fileName:
            'duyuru_${DateTime.now().millisecondsSinceEpoch}.jpg',
        contentType: optimized.contentType,
      );
    }
    return _imageUrl.text.trim();
  }

  Future<void> _pickPublishAt() async {
    final date = await showDatePicker(
      context: context,
      initialDate: _publishAt,
      firstDate: DateTime(2020),
      lastDate: DateTime(2100),
    );
    if (date == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(_publishAt),
    );
    if (!mounted) return;
    setState(() {
      _publishAt = DateTime(
        date.year,
        date.month,
        date.day,
        time?.hour ?? _publishAt.hour,
        time?.minute ?? _publishAt.minute,
      );
      if (_publishAt.isAfter(DateTime.now())) {
        _bildirimGonder = false;
      }
    });
  }

  Future<void> _pickExpiresAt() async {
    final initial = _expiresAt ?? _publishAt.add(const Duration(days: 7));
    final date = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime(2020),
      lastDate: DateTime(2100),
    );
    if (date == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(initial),
    );
    if (!mounted) return;
    setState(() {
      _expiresAt = DateTime(
        date.year,
        date.month,
        date.day,
        time?.hour ?? 23,
        time?.minute ?? 59,
      );
    });
  }

  String _fmtDateTime(DateTime dt) {
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(dt.day)}.${two(dt.month)}.${dt.year} ${two(dt.hour)}:${two(dt.minute)}';
  }

  Future<void> _save() async {
    final title = _title.text.trim();
    final body = _body.text.trim();
    final src = _sourceUrl.text.trim().isEmpty ? null : _sourceUrl.text.trim();

    if (_expiresAt != null && !_expiresAt!.isAfter(_publishAt)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: L10nText('Bitiş tarihi, başlangıç tarihinden sonra olmalı.'),
        ),
      );
      return;
    }

    String image;
    if (_isInstagram) {
      if (normalizeInstagramUrl(src) == null) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: L10nText(
              'Geçerli Instagram gönderi/reel/hikaye linki yapıştırın.',
            ),
          ),
        );
        return;
      }
      // DB'ye yalnız marker; video istemci tarafında çözülür / oynatılır.
      image = kInstagramEmbedMarker;
    } else {
      image = await _resolveImagePayload();
      if (image.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: L10nText('Görsel yükleyin veya URL girin.')),
        );
        return;
      }
    }

    setState(() => _saving = true);
    try {
      final DuyuruItem item;
      if (_isEdit) {
        item = await updateDuyuru(
          id: widget.edit!.id,
          title: title.isEmpty && _isInstagram ? 'Instagram' : title,
          body: _isInstagram ? '' : body,
          imageUrl: image,
          sourceUrl: src,
          isActive: _isActive,
          isPopup: _isInstagram ? false : _isPopup,
          publishAt: _publishAt,
          expiresAt: _expiresAt,
        );
      } else if (_isInstagram) {
        item = await addDuyuru(
          title: title.trim().isEmpty ? 'Instagram' : title,
          body: '',
          imageUrl: kInstagramEmbedMarker,
          sourceUrl: normalizeInstagramUrl(src),
          adminEmail: widget.adminEmail,
          isActive: _isActive,
          isPopup: false,
          publishAt: _publishAt,
          expiresAt: _expiresAt,
          bildirimGonder: _bildirimGonder && !_isPublishFuture,
        );
      } else {
        item = await addDuyuru(
          title: title,
          body: body,
          imageUrl: image,
          sourceUrl: src,
          adminEmail: widget.adminEmail,
          isActive: _isActive,
          isPopup: _isPopup,
          publishAt: _publishAt,
          expiresAt: _expiresAt,
          bildirimGonder: _bildirimGonder && !_isPublishFuture,
        );
      }
      if (!mounted) return;
      Navigator.of(context).pop(item);
    } catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            e.toString().contains('duyurular') ||
                    e.toString().contains('PGRST') ||
                    e.toString().contains('schema')
                ? 'Tablo yok. duyurular.sql / duyurular_schedule.sql çalıştırın.'
                : 'Kaydedilemedi: $e',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final bottom = MediaQuery.viewInsetsOf(context).bottom;
    return Padding(
      padding: EdgeInsets.only(bottom: bottom),
      child: Container(
        decoration: BoxDecoration(
          color: MetoColors.card,
          borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
        ),
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
        child: SingleChildScrollView(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            mainAxisSize: MainAxisSize.min,
            children: [
              Center(
                child: Container(
                  width: 40,
                  height: 4,
                  decoration: BoxDecoration(
                    color: MetoColors.border,
                    borderRadius: BorderRadius.circular(999),
                  ),
                ),
              ),
              const SizedBox(height: 14),
              Text(
                _isEdit ? 'Duyuru düzenle' : 'Yeni Duyuru / Haber',
                style: GoogleFonts.nunito(
                  fontSize: 18,
                  fontWeight: FontWeight.w800,
                  color: MetoColors.foreground,
                ),
              ),
              const SizedBox(height: 14),
              L10nText(
                'İçerik türü',
                style: GoogleFonts.nunito(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: MetoColors.mutedFg,
                ),
              ),
              const SizedBox(height: 6),
              RadioGroup<_DuyuruKind>(
                groupValue: _isInstagram
                    ? _DuyuruKind.instagram
                    : (_isPopup ? _DuyuruKind.popup : _DuyuruKind.haber),
                onChanged: (v) {
                  if (_saving || v == null) return;
                  setState(() {
                    _isInstagram = v == _DuyuruKind.instagram;
                    _isPopup = v == _DuyuruKind.popup;
                    if (_isInstagram) {
                      _pickedBytes = null;
                      _imageUrl.clear();
                    }
                  });
                },
                child: Column(
                  children: [
                    RadioListTile<_DuyuruKind>(
                      contentPadding: EdgeInsets.zero,
                      dense: true,
                      title: L10nText(
                        'Güncel Haber Ekle',
                        style: GoogleFonts.nunito(
                          fontWeight: FontWeight.w700,
                          fontSize: 14,
                        ),
                      ),
                      subtitle: L10nText(
                        'Yatay listede görünür (is_popup = false)',
                        style: GoogleFonts.nunito(
                          fontSize: 11,
                          color: MetoColors.mutedFg,
                        ),
                      ),
                      value: _DuyuruKind.haber,
                      activeColor: MetoColors.primary,
                    ),
                    RadioListTile<_DuyuruKind>(
                      contentPadding: EdgeInsets.zero,
                      dense: true,
                      title: L10nText(
                        'Pop-up Haber Ekle',
                        style: GoogleFonts.nunito(
                          fontWeight: FontWeight.w700,
                          fontSize: 14,
                        ),
                      ),
                      subtitle: L10nText(
                        'Ana sayfada otomatik pop-up (is_popup = true)',
                        style: GoogleFonts.nunito(
                          fontSize: 11,
                          color: MetoColors.mutedFg,
                        ),
                      ),
                      value: _DuyuruKind.popup,
                      activeColor: MetoColors.primary,
                    ),
                    RadioListTile<_DuyuruKind>(
                      contentPadding: EdgeInsets.zero,
                      dense: true,
                      title: L10nText(
                        'Instagram Story / Gönderi',
                        style: GoogleFonts.nunito(
                          fontWeight: FontWeight.w700,
                          fontSize: 14,
                        ),
                      ),
                      subtitle: L10nText(
                        'Sadece link — görsel/video DB\'ye yüklenmez',
                        style: GoogleFonts.nunito(
                          fontSize: 11,
                          color: MetoColors.mutedFg,
                        ),
                      ),
                      value: _DuyuruKind.instagram,
                      activeColor: MetoColors.primary,
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 8),
              if (_isInstagram) ...[
                TextField(
                  controller: _sourceUrl,
                  enabled: !_saving,
                  keyboardType: TextInputType.url,
                  decoration: InputDecoration(
                    labelText: S.auto('Instagram linki (yalnızca URL)'),
                    hintText:
                        'https://www.instagram.com/reel/... veya /p/...',
                    border: OutlineInputBorder(),
                    helperText: S.auto('Görsel/video sunucuya yüklenmez. Gönderi/Reel Instagram üzerinden oynar; geçici Stories Instagram\'da açılır.'),
                    helperMaxLines: 4,
                  ),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: _title,
                  enabled: !_saving,
                  maxLength: 40,
                  decoration: InputDecoration(
                    labelText: S.auto('Kısa liste başlığı (opsiyonel)'),
                    border: OutlineInputBorder(),
                  ),
                ),
              ] else ...[
              L10nText(
                'Dairesel görsel',
                style: GoogleFonts.nunito(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: MetoColors.mutedFg,
                ),
              ),
              const SizedBox(height: 8),
              Row(
                children: [
                  ClipOval(
                    child: SizedBox(
                      width: 64,
                      height: 64,
                      child: _pickedBytes != null
                          ? Image.memory(_pickedBytes!, fit: BoxFit.cover)
                          : _DuyuruImage(
                              source: _imageUrl.text,
                              width: 64,
                              height: 64,
                            ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: _saving ? null : _pickImage,
                      icon: const Icon(Icons.photo_library_outlined, size: 18),
                      label: const L10nText('Galeriden yükle'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _imageUrl,
                enabled: !_saving && _pickedBytes == null,
                decoration: InputDecoration(
                  hintText: S.auto('veya görsel URL (https://...)'),
                  border: OutlineInputBorder(),
                ),
                onChanged: (_) => setState(() {}),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _title,
                enabled: !_saving,
                maxLength: 40,
                decoration: InputDecoration(
                  labelText: S.auto('Kısa liste başlığı'),
                  helperText: S.auto(
                    'Dairesel listede görünür. Tam ekranda resim büyür.',
                  ),
                  helperMaxLines: 2,
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: _body,
                enabled: !_saving,
                minLines: 4,
                maxLines: 8,
                decoration: InputDecoration(
                  labelText: S.auto('Tam ekran detay metni'),
                  helperText: S.auto(
                    'Yazarsanız resmin altında ayrı bölümde görünür; boşsa resim alanı kaplar.',
                  ),
                  helperMaxLines: 2,
                  alignLabelWithHint: true,
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: _sourceUrl,
                enabled: !_saving,
                keyboardType: TextInputType.url,
                decoration: InputDecoration(
                  labelText: S.auto('Hedef link / kaynak (target_link)'),
                  hintText: 'https://...',
                  border: OutlineInputBorder(),
                ),
              ),
              ],
              const SizedBox(height: 8),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.event_available_outlined),
                title: L10nText(
                  'İlan başlangıç tarihi',
                  style: GoogleFonts.nunito(
                    fontWeight: FontWeight.w700,
                    fontSize: 14,
                  ),
                ),
                subtitle: Text(
                  _fmtDateTime(_publishAt),
                  style: GoogleFonts.nunito(
                    fontSize: 13,
                    color: MetoColors.mutedFg,
                  ),
                ),
                trailing: IconButton(
                  tooltip: S.auto('Tarih seç'),
                  onPressed: _saving ? null : _pickPublishAt,
                  icon: const Icon(Icons.edit_calendar_outlined),
                ),
                onTap: _saving ? null : _pickPublishAt,
              ),
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.event_busy_outlined),
                title: L10nText(
                  'İlan bitiş tarihi',
                  style: GoogleFonts.nunito(
                    fontWeight: FontWeight.w700,
                    fontSize: 14,
                  ),
                ),
                subtitle: Text(
                  _expiresAt == null
                      ? 'Süresiz (bitiş yok)'
                      : _fmtDateTime(_expiresAt!),
                  style: GoogleFonts.nunito(
                    fontSize: 13,
                    color: MetoColors.mutedFg,
                  ),
                ),
                trailing: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (_expiresAt != null)
                      IconButton(
                        tooltip: S.auto('Bitişi kaldır'),
                        onPressed: _saving
                            ? null
                            : () => setState(() => _expiresAt = null),
                        icon: const Icon(Icons.clear),
                      ),
                    IconButton(
                      tooltip: S.auto('Tarih seç'),
                      onPressed: _saving ? null : _pickExpiresAt,
                      icon: const Icon(Icons.edit_calendar_outlined),
                    ),
                  ],
                ),
                onTap: _saving ? null : _pickExpiresAt,
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: L10nText(
                  'Aktif (is_active)',
                  style: GoogleFonts.nunito(
                    fontWeight: FontWeight.w700,
                    fontSize: 14,
                  ),
                ),
                subtitle: L10nText(
                  'Kapalıysa normal kullanıcılar görmez.',
                  style: GoogleFonts.nunito(
                    fontSize: 12,
                    color: MetoColors.mutedFg,
                  ),
                ),
                value: _isActive,
                activeThumbColor: MetoColors.primary,
                onChanged: _saving
                    ? null
                    : (v) => setState(() => _isActive = v),
              ),
              if (!_isEdit) ...[
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: L10nText(
                    'Kullanıcılara bildirim gönder',
                    style: GoogleFonts.nunito(
                      fontWeight: FontWeight.w700,
                      fontSize: 14,
                    ),
                  ),
                  subtitle: L10nText(
                    _isPublishFuture
                        ? 'Zamanlanmış duyurularda bildirim, yayınlandıktan sonra tam ekran görünümdeki \'Bildirim gönder\' ile gönderilir.'
                        : 'Kapalıysa duyuru sessizce yayınlanır.',
                    style: GoogleFonts.nunito(
                      fontSize: 12,
                      color: MetoColors.mutedFg,
                    ),
                  ),
                  value: _isPublishFuture ? false : _bildirimGonder,
                  activeThumbColor: MetoColors.primary,
                  onChanged: (_saving || _isPublishFuture)
                      ? null
                      : (v) => setState(() => _bildirimGonder = v),
                ),
              ],
              const SizedBox(height: 12),
              FilledButton(
                onPressed: _saving ? null : _save,
                style: FilledButton.styleFrom(
                  backgroundColor: MetoColors.primary,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                  ),
                ),
                child: _saving
                    ? const SizedBox(
                        width: 22,
                        height: 22,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : Text(
                        _isEdit ? 'Güncelle' : 'Kaydet',
                        style: GoogleFonts.nunito(fontWeight: FontWeight.w800),
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _AdminManageSheet extends StatefulWidget {
  const _AdminManageSheet({
    required this.items,
    required this.onChanged,
    required this.onAdd,
    required this.onEdit,
    required this.onDelete,
    required this.onToggleActive,
  });

  final List<DuyuruItem> items;
  final ValueChanged<List<DuyuruItem>> onChanged;
  final VoidCallback onAdd;
  final ValueChanged<DuyuruItem> onEdit;
  final Future<void> Function(DuyuruItem item) onDelete;
  final Future<void> Function(DuyuruItem item) onToggleActive;

  @override
  State<_AdminManageSheet> createState() => _AdminManageSheetState();
}

class _AdminManageSheetState extends State<_AdminManageSheet> {
  late List<DuyuruItem> _items;
  int? _busyId;

  @override
  void initState() {
    super.initState();
    _items = List<DuyuruItem>.from(widget.items);
  }

  String _shortDt(DateTime dt) {
    String two(int n) => n.toString().padLeft(2, '0');
    return '${two(dt.day)}.${two(dt.month)} ${two(dt.hour)}:${two(dt.minute)}';
  }

  void _emit(List<DuyuruItem> next) {
    setState(() => _items = next);
    widget.onChanged(next);
  }

  Future<void> _toggle(DuyuruItem item) async {
    setState(() => _busyId = item.id);
    try {
      await widget.onToggleActive(item);
      _emit([
        for (final d in _items)
          if (d.id == item.id) d.copyWith(isActive: !d.isActive) else d,
      ]);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: L10nText('Güncellenemedi: $e')),
      );
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  Future<void> _delete(DuyuruItem item) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: L10nText(
          'Story sil?',
          style: GoogleFonts.nunito(fontWeight: FontWeight.w800),
        ),
        content: L10nText(
          '"${item.title}" kalıcı olarak silinecek.',
          style: GoogleFonts.nunito(fontSize: 14),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const L10nText('Vazgeç'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFFDC2626),
            ),
            child: const L10nText('Sil'),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    setState(() => _busyId = item.id);
    try {
      await widget.onDelete(item);
      _emit(_items.where((d) => d.id != item.id).toList());
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: L10nText('Silinemedi: $e')),
      );
    } finally {
      if (mounted) setState(() => _busyId = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final h = MediaQuery.sizeOf(context).height * 0.72;
    return Container(
      height: h,
      decoration: BoxDecoration(
        color: MetoColors.card,
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      child: Column(
        children: [
          const SizedBox(height: 12),
          Container(
            width: 40,
            height: 4,
            decoration: BoxDecoration(
              color: MetoColors.border,
              borderRadius: BorderRadius.circular(999),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 14, 12, 8),
            child: Row(
              children: [
                Expanded(
                  child: L10nText(
                    'Story yönetimi',
                    style: GoogleFonts.nunito(
                      fontSize: 18,
                      fontWeight: FontWeight.w800,
                      color: MetoColors.foreground,
                    ),
                  ),
                ),
                TextButton.icon(
                  onPressed: widget.onAdd,
                  icon: const Icon(Icons.add, size: 18),
                  label: const L10nText('Ekle'),
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: _items.isEmpty
                ? Center(
                    child: L10nText(
                      'Henüz story yok.',
                      style: GoogleFonts.nunito(color: MetoColors.mutedFg),
                    ),
                  )
                : ListView.separated(
                    padding: const EdgeInsets.fromLTRB(12, 8, 12, 24),
                    itemCount: _items.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 8),
                    itemBuilder: (context, i) {
                      final item = _items[i];
                      final busy = _busyId == item.id;
                      return Material(
                        color: MetoColors.background,
                        borderRadius: BorderRadius.circular(14),
                        child: Padding(
                          padding: const EdgeInsets.fromLTRB(10, 10, 6, 10),
                          child: Row(
                            children: [
                              ClipOval(
                                child: item.isInstagramEmbed
                                    ? const _InstagramStoryThumb(size: 48)
                                    : _DuyuruImage(
                                        source: item.imageUrl,
                                        width: 48,
                                        height: 48,
                                      ),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    L10nText(
                                      item.title,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: GoogleFonts.nunito(
                                        fontWeight: FontWeight.w800,
                                        fontSize: 14,
                                      ),
                                    ),
                                    const SizedBox(height: 2),
                                    Text(
                                      [
                                        if (item.isInstagramEmbed)
                                          'Instagram'
                                        else if (item.isPopup)
                                          'Pop-up'
                                        else
                                          'Haber',
                                        item.isActive ? 'Aktif' : 'Pasif',
                                        if (!item.isVisibleNow()) 'Zamanlı',
                                      ].join(' · '),
                                      style: GoogleFonts.nunito(
                                        fontSize: 12,
                                        fontWeight: FontWeight.w600,
                                        color: item.isActive
                                            ? MetoColors.primary
                                            : MetoColors.mutedFg,
                                      ),
                                    ),
                                    if (item.publishAt != null ||
                                        item.expiresAt != null) ...[
                                      const SizedBox(height: 2),
                                      Text(
                                        [
                                          if (item.publishAt != null)
                                            'Baş: ${_shortDt(item.publishAt!)}',
                                          if (item.expiresAt != null)
                                            'Bit: ${_shortDt(item.expiresAt!)}'
                                          else
                                            'Bit: süresiz',
                                        ].join(' · '),
                                        style: GoogleFonts.nunito(
                                          fontSize: 11,
                                          color: MetoColors.mutedFg,
                                        ),
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                              if (busy)
                                const Padding(
                                  padding: EdgeInsets.all(12),
                                  child: SizedBox(
                                    width: 18,
                                    height: 18,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                    ),
                                  ),
                                )
                              else ...[
                                IconButton(
                                  tooltip: item.isActive
                                      ? 'Pasife al'
                                      : 'Aktif et',
                                  onPressed: () => _toggle(item),
                                  icon: Icon(
                                    item.isActive
                                        ? Icons.visibility
                                        : Icons.visibility_off_outlined,
                                    color: item.isActive
                                        ? MetoColors.primary
                                        : MetoColors.mutedFg,
                                  ),
                                ),
                                IconButton(
                                  tooltip: S.auto('Düzenle'),
                                  onPressed: () => widget.onEdit(item),
                                  icon: const Icon(Icons.edit_outlined),
                                ),
                                IconButton(
                                  tooltip: S.auto('Sil'),
                                  onPressed: () => _delete(item),
                                  icon: const Icon(
                                    Icons.delete_outline,
                                    color: Color(0xFFDC2626),
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}

/// Bildirime (push) basılınca: ilgili duyuru/haberi story görünümünde açar.
/// Kayıt bulunamazsa «Tüm duyurular» ekranına gider.
Future<void> openDuyuruFromPush(
  BuildContext context, {
  required String userEmail,
  int? id,
}) async {
  List<DuyuruItem> items = const [];
  try {
    items = await loadDuyurular(forceRefresh: true, viewerEmail: userEmail);
  } catch (_) {}
  if (!context.mounted) return;
  final list = sortDuyurularByDate(items, newestFirst: true).toList();
  final idx = id == null ? -1 : list.indexWhere((d) => d.id == id);
  if (idx < 0) {
    await DuyurularAllScreen.open(context, userEmail: userEmail);
    return;
  }
  await _showDuyuruStoryViewer(
    context: context,
    items: list,
    item: list[idx],
    isAdmin: canEditSection(userEmail, SectionKey.duyurular),
    onSeen: (it) =>
        unawaited(markDuyuruSeen(email: userEmail, id: it.id)),
  );
}
