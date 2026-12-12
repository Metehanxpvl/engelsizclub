import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:intl/intl.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../admin_config.dart';
import '../../l10n/l10n_text.dart';
import '../../meto_theme.dart';
import '../../widgets/guest_timed_guard.dart';
import '../../widgets/medical_info_card.dart';
import 'admin_review_screen.dart';
import 'useful_content_model.dart';
import 'useful_content_repository.dart';

class OpportunitiesScreen extends StatefulWidget {
  const OpportunitiesScreen({
    super.key,
    this.adminEmail,
    this.repository,
  });

  final String? adminEmail;
  final UsefulContentRepository? repository;

  static Future<void> open(
    BuildContext context, {
    String? adminEmail,
    bool isGuest = false,
    VoidCallback? onRequireLogin,
    bool reviewQueue = false,
  }) {
    final child = reviewQueue && isAppAdmin(adminEmail)
        ? AdminReviewScreen(adminEmail: adminEmail)
        : OpportunitiesScreen(adminEmail: adminEmail);
    return Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        builder: (_) => GuestTimedGuard(
          isGuest: isGuest,
          tab: 'daha_fazlasi',
          onRequireLogin: onRequireLogin,
          child: child,
        ),
      ),
    );
  }

  @override
  State<OpportunitiesScreen> createState() => _OpportunitiesScreenState();
}

class _OpportunitiesScreenState extends State<OpportunitiesScreen> {
  late final UsefulContentRepository _repo =
      widget.repository ?? UsefulContentRepository();
  final _search = TextEditingController();
  List<UsefulContentItem> _items = const [];
  var _loading = true;
  String? _error;
  var _category = '';
  List<UsefulContentItem> get _visibleItems => _category.isEmpty
      ? const []
      : usefulContentInCategory(_items, _category);

  bool get _isAdmin => isAppAdmin(widget.adminEmail);

  @override
  void initState() {
    super.initState();
    _reload();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _searchAndReload() {
    if (_category.isEmpty) {
      setState(() => _category = 'tumu');
    }
    return _reload();
  }

  Future<void> _reload() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final items = await _repo.loadPublished(
        query: _search.text,
      );
      if (!mounted) return;
      setState(() {
        _items = items;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  Future<void> _openAdmin() async {
    if (!_isAdmin) return;
    await Navigator.of(context).push<void>(
      MaterialPageRoute<void>(
        builder: (_) => AdminReviewScreen(adminEmail: widget.adminEmail),
      ),
    );
    if (mounted) await _reload();
  }

  Future<void> _openSource(String url) async {
    final uri = Uri.tryParse(url);
    if (uri == null) return;
    final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: L10nText('Bağlantı açılamadı')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final dateFmt = DateFormat('dd.MM.yyyy HH:mm');
    return Scaffold(
      backgroundColor: MetoColors.background,
      appBar: AppBar(
        backgroundColor: MetoColors.card,
        foregroundColor: MetoColors.foreground,
        title: Text(
          'Fırsatlar ve Destekler',
          style: GoogleFonts.nunito(fontWeight: FontWeight.w800),
        ),
        actions: [
          if (_isAdmin)
            IconButton(
              tooltip: 'İnceleme',
              onPressed: _openAdmin,
              icon: const Icon(Icons.rate_review_outlined),
            ),
          IconButton(
            tooltip: 'Yenile',
            onPressed: _loading ? null : _reload,
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: Column(
        children: [
          _kategoriIzgarasi(),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 10, 12, 0),
            child: TextField(
              controller: _search,
              onSubmitted: (_) => _searchAndReload(),
              decoration: InputDecoration(
                hintText: 'Ara: burs, hak, haber, şehir…',
                prefixIcon: const Icon(Icons.search),
                suffixIcon: IconButton(
                  onPressed: _searchAndReload,
                  icon: const Icon(Icons.arrow_forward),
                ),
                filled: true,
                fillColor: MetoColors.card,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
                isDense: true,
              ),
            ),
          ),
          const Padding(
            padding: EdgeInsets.fromLTRB(12, 10, 12, 0),
            child: MedicalInfoCard(
              title: 'Bilgilendirme',
              body:
                  'Bu kayıtlar resmi kaynak özetidir; tıbbi teşhis veya hukuki '
                  'danışmanlık değildir. Başvuru öncesi kaynağı kendiniz doğrulayın.',
              icon: Icons.info_outline,
            ),
          ),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _error != null
                    ? Center(
                        child: Padding(
                          padding: const EdgeInsets.all(24),
                          child: Column(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              L10nText(
                                'Liste yüklenemedi. SQL henüz çalıştırılmamış olabilir.',
                                textAlign: TextAlign.center,
                                style: GoogleFonts.nunito(
                                  color: MetoColors.mutedFg,
                                ),
                              ),
                              const SizedBox(height: 12),
                              FilledButton(
                                onPressed: _reload,
                                child: const L10nText('Tekrar dene'),
                              ),
                            ],
                          ),
                        ),
                      )
                    : _visibleItems.isEmpty
                        ? Center(
                            child: Padding(
                              padding: const EdgeInsets.all(32),
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  L10nText(
                                    _category.isEmpty
                                        ? 'Aradığınız kaydı görmek için üstten bir kategori seçin.'
                                        : _items.isEmpty
                                            ? (_isAdmin
                                                ? 'Kullanıcı listesi boş. Toplanan kayıtlar sağ üstteki İnceleme ikonunda onay bekliyor.'
                                                : 'Henüz yayınlanmış fırsat yok. Admin onayından sonra burada görünür.')
                                            : 'Bu kategoride henüz kayıt yok. Başka bir kategori seçin.',
                                    textAlign: TextAlign.center,
                                    style: GoogleFonts.nunito(
                                      color: MetoColors.mutedFg,
                                    ),
                                  ),
                                  if (_isAdmin && _items.isEmpty) ...[
                                    const SizedBox(height: 16),
                                    FilledButton.icon(
                                      onPressed: _openAdmin,
                                      icon: const Icon(Icons.rate_review_outlined),
                                      label: const L10nText('İnceleme'),
                                    ),
                                  ],
                                ],
                              ),
                            ),
                          )
                        : RefreshIndicator(
                            color: MetoColors.primary,
                            onRefresh: _reload,
                            child: ListView.separated(
                              padding: const EdgeInsets.fromLTRB(12, 8, 12, 24),
                              itemCount: _visibleItems.length,
                              separatorBuilder: (_, __) =>
                                  const SizedBox(height: 8),
                              itemBuilder: (context, i) {
                                final item = _visibleItems[i];
                                final showCatChip = _category == 'tumu';
                                return Material(
                                  color: MetoColors.card,
                                  borderRadius: BorderRadius.circular(14),
                                  child: InkWell(
                                    borderRadius: BorderRadius.circular(14),
                                    onTap: () => _showDetail(item, dateFmt),
                                    child: Padding(
                                      padding: const EdgeInsets.all(14),
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          if (showCatChip ||
                                              item.city.isNotEmpty) ...[
                                            Row(
                                              children: [
                                                if (showCatChip)
                                                  Chip(
                                                    label: Text(
                                                      item.categoryLabel,
                                                    ),
                                                    visualDensity:
                                                        VisualDensity.compact,
                                                  ),
                                                if (item.city.isNotEmpty) ...[
                                                  if (showCatChip)
                                                    const SizedBox(width: 8),
                                                  Text(
                                                    item.city,
                                                    style: GoogleFonts.nunito(
                                                      color: MetoColors.mutedFg,
                                                      fontWeight:
                                                          FontWeight.w700,
                                                    ),
                                                  ),
                                                ],
                                              ],
                                            ),
                                            const SizedBox(height: 6),
                                          ],
                                          Text(
                                            item.title,
                                            style: GoogleFonts.nunito(
                                              fontWeight: FontWeight.w800,
                                              fontSize: 16,
                                              color: MetoColors.foreground,
                                            ),
                                          ),
                                          if (item.summary.isNotEmpty) ...[
                                            const SizedBox(height: 6),
                                            Text(
                                              item.summary,
                                              maxLines: 3,
                                              overflow: TextOverflow.ellipsis,
                                              style: GoogleFonts.nunito(
                                                height: 1.35,
                                                color: MetoColors.mutedFg,
                                              ),
                                            ),
                                          ],
                                          if (item.sourceName.isNotEmpty) ...[
                                            const SizedBox(height: 6),
                                            Text(
                                              item.sourceName,
                                              style: GoogleFonts.nunito(
                                                color: MetoColors.mutedFg,
                                                fontWeight: FontWeight.w700,
                                              ),
                                            ),
                                          ],
                                          if (item.collectedAtLabel.isNotEmpty) ...[
                                            const SizedBox(height: 6),
                                            Text(
                                              'Geldi: ${item.collectedAtLabel}',
                                              style: GoogleFonts.nunito(
                                                color: MetoColors.mutedFg,
                                                fontWeight: FontWeight.w700,
                                              ),
                                            ),
                                          ],
                                          if (item.publishedAtLabel.isNotEmpty &&
                                              item.publishedAtLabel !=
                                                  item.collectedAtLabel) ...[
                                            const SizedBox(height: 4),
                                            Text(
                                              'Yayın: ${item.publishedAtLabel}',
                                              style: GoogleFonts.nunito(
                                                color: MetoColors.mutedFg,
                                                fontWeight: FontWeight.w700,
                                              ),
                                            ),
                                          ],
                                          if (item.deadlineAt != null) ...[
                                            const SizedBox(height: 8),
                                            Text(
                                              'Son tarih: ${dateFmt.format(item.deadlineAt!)}',
                                              style: GoogleFonts.nunito(
                                                fontWeight: FontWeight.w700,
                                                color: MetoColors.primary,
                                              ),
                                            ),
                                          ],
                                        ],
                                      ),
                                    ),
                                  ),
                                );
                              },
                            ),
                          ),
          ),
        ],
      ),
    );
  }

  Widget _kategoriIzgarasi() {
    final entries = kUsefulContentCategories.entries.toList();
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 10, 12, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'Kategoriler',
            style: GoogleFonts.nunito(
              fontSize: 16,
              fontWeight: FontWeight.w800,
              color: MetoColors.foreground,
            ),
          ),
          const SizedBox(height: 8),
          for (var r = 0; r < entries.length; r += 3) ...[
            if (r > 0) const SizedBox(height: 8),
            Row(
              children: [
                for (var c = 0; c < 3; c++) ...[
                  if (c > 0) const SizedBox(width: 8),
                  Expanded(
                    child: r + c < entries.length
                        ? _kategoriKutusu(entries[r + c])
                        : const SizedBox.shrink(),
                  ),
                ],
              ],
            ),
          ],
        ],
      ),
    );
  }

  Widget _kategoriKutusu(MapEntry<String, String> entry) {
    final on = _category == entry.key;
    return Material(
      color: on ? MetoColors.selectedBg : MetoColors.card,
      borderRadius: BorderRadius.circular(12),
      child: InkWell(
        onTap: () => setState(() => _category = entry.key),
        borderRadius: BorderRadius.circular(12),
        child: DecoratedBox(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(12),
            border: Border.all(
              color: on ? MetoColors.primary : MetoColors.border,
              width: on ? 1.5 : 1,
            ),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 12),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(
                  _kategoriIkon(entry.key),
                  size: 20,
                  color: on ? MetoColors.primary : MetoColors.mutedFg,
                ),
                const SizedBox(height: 4),
                Text(
                  entry.value,
                  textAlign: TextAlign.center,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.nunito(
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                    height: 1.2,
                    color: on ? MetoColors.primary : MetoColors.foreground,
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  IconData _kategoriIkon(String key) {
    switch (key) {
      case 'tumu':
        return Icons.apps_rounded;
      case 'firsat':
        return Icons.star_outline_rounded;
      case 'destek':
        return Icons.volunteer_activism_outlined;
      case 'hak':
        return Icons.balance_outlined;
      case 'burs':
        return Icons.school_outlined;
      case 'egitim':
        return Icons.menu_book_outlined;
      case 'istihdam':
        return Icons.work_outline_rounded;
      case 'haber':
        return Icons.newspaper_outlined;
      default:
        return Icons.category_outlined;
    }
  }

  Future<void> _showDetail(
    UsefulContentItem item,
    DateFormat dateFmt,
  ) async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: MetoColors.card,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
      ),
      builder: (ctx) {
        return Padding(
          padding: EdgeInsets.fromLTRB(
            20,
            16,
            20,
            20 + MediaQuery.paddingOf(ctx).bottom,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                item.title,
                style: GoogleFonts.nunito(
                  fontWeight: FontWeight.w800,
                  fontSize: 18,
                ),
              ),
              const SizedBox(height: 8),
              if (item.summary.isNotEmpty)
                Text(
                  item.summary,
                  style: GoogleFonts.nunito(height: 1.4),
                ),
              if (item.body.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text(item.body, style: GoogleFonts.nunito(height: 1.4)),
              ],
              const SizedBox(height: 12),
              if (item.sourceName.isNotEmpty)
                Text(
                  'Kaynak: ${item.sourceName}',
                  style: GoogleFonts.nunito(color: MetoColors.mutedFg),
                ),
              if (item.collectedAtLabel.isNotEmpty)
                Text(
                  'Geldi: ${item.collectedAtLabel}',
                  style: GoogleFonts.nunito(color: MetoColors.mutedFg),
                ),
              if (item.publishedAtLabel.isNotEmpty)
                Text(
                  'Yayın: ${item.publishedAtLabel}',
                  style: GoogleFonts.nunito(color: MetoColors.mutedFg),
                ),
              if (item.deadlineAt != null)
                Text(
                  'Son tarih: ${dateFmt.format(item.deadlineAt!)}',
                  style: GoogleFonts.nunito(fontWeight: FontWeight.w700),
                ),
              const SizedBox(height: 16),
              if (item.sourceUrl.isNotEmpty)
                SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: () {
                      Navigator.pop(ctx);
                      _openSource(item.sourceUrl);
                    },
                    style: FilledButton.styleFrom(
                      backgroundColor: MetoColors.primary,
                    ),
                    child: const L10nText('Kaynağı aç'),
                  ),
                ),
            ],
          ),
        );
      },
    );
  }
}
