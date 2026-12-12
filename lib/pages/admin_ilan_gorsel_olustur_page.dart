import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:image_picker/image_picker.dart';

import '../admin_config.dart';
import '../ilan_gorsel_okuma/ilan_gorsel_okuma_flag.dart';
import '../ilan_gorsel_okuma/ilan_gorsel_okuma_service.dart';
import '../ilan_gorsel_okuma/ilan_gorsel_taslak_models.dart';
import '../ilan_gorsel_okuma/ilan_gorsel_taslak_store.dart';
import '../l10n/l10n_text.dart';
import '../meto_theme.dart';
import '../services/image_optimize_service.dart';
import '../services/r2_storage_service.dart';
import '../widgets/catalog_media.dart';
import 'uzman_kosesi_kurum_ilan_form_page.dart';

class AdminIlanGorselOlusturPage extends StatefulWidget {
  const AdminIlanGorselOlusturPage({super.key, required this.adminEmail});

  final String adminEmail;

  static Future<void> open(BuildContext context, {required String adminEmail}) {
    return Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => AdminIlanGorselOlusturPage(adminEmail: adminEmail),
      ),
    );
  }

  @override
  State<AdminIlanGorselOlusturPage> createState() =>
      _AdminIlanGorselOlusturPageState();
}

class _AdminIlanGorselOlusturPageState extends State<AdminIlanGorselOlusturPage> {
  final _picker = ImagePicker();
  List<KurumGorselTaslak> _items = [];
  bool _loading = true;
  bool _picking = false;
  String? _sqlUyari;

  bool get _admin =>
      kIlanGorselOkumaAktif && isAppAdmin(widget.adminEmail);

  @override
  void initState() {
    super.initState();
    _reload();
  }

  Future<void> _reload() async {
    if (!_admin) {
      setState(() => _loading = false);
      return;
    }
    setState(() => _loading = true);
    try {
      final list = await loadKurumGorselTaslaklari();
      if (!mounted) return;
      setState(() {
        _items = list;
        _loading = false;
        _sqlUyari = null;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _sqlUyari = e is StateError ? e.message : '$e';
      });
    }
  }

  Future<void> _pick() async {
    if (_picking || !_admin) return;
    setState(() => _picking = true);
    try {
      final files = await _picker.pickMultiImage(
        maxWidth: 1500,
        imageQuality: 84,
      );
      if (files.isEmpty || !mounted) return;
      final take = files.take(20).toList();
      for (final file in take) {
        await _isleDosya(file);
      }
    } finally {
      if (mounted) setState(() => _picking = false);
    }
  }

  Future<void> _isleDosya(XFile file) async {
    final raw = await file.readAsBytes();
    if (raw.isEmpty) return;
    final opt = await ImageOptimizeService.forVision(raw);
    final hash = ilanGorselHashBytes(opt.bytes);
    final hashVar = await kurumGorselHashKayitli(hash);
    var taslak = KurumGorselTaslak(
      gorselHash: hash,
      durum: kIlanGorselTaslakDurumOkunuyor,
      hashUyarisi: hashVar,
    );
    try {
      taslak = await upsertKurumGorselTaslak(taslak);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e is StateError ? e.message : '$e')),
      );
      return;
    }
    if (!mounted) return;
    setState(() {
      _items = [taslak, ..._items.where((e) => e.id != taslak.id)];
    });
    try {
      final url = await R2StorageService.uploadBytes(
        bytes: opt.bytes,
        fileName: opt.fileName,
        contentType: opt.contentType,
      );
      taslak = taslak.copyWith(
        gorselUrl: url,
        durum: kIlanGorselTaslakDurumOkunuyor,
      );
      taslak = await upsertKurumGorselTaslak(taslak);
      if (mounted) {
        setState(() {
          _items = [
            for (final e in _items)
              if (e.id == taslak.id) taslak else e,
          ];
        });
      }
      final sonuc = await okuIlanGorseli(imageUrl: url);
      final mukerrer = await kurumGorselOlasiMukerrer(
        kurum: sonuc.kurum,
        pozisyon: sonuc.baslik.isNotEmpty ? sonuc.baslik : sonuc.meslek,
        il: sonuc.il,
        exceptId: taslak.id,
      );
      taslak = KurumGorselTaslak.fromOkuma(
        s: sonuc,
        gorselUrl: url,
        gorselHash: hash,
        id: taslak.id,
        hashUyarisi: hashVar,
        mukerrerUyarisi: mukerrer,
      );
      taslak = await upsertKurumGorselTaslak(taslak);
    } catch (e) {
      final msg = e is IlanGorselOkumaException
          ? e.message
          : (e is StateError ? e.message : kIlanGorselOkunamadi);
      taslak = taslak.copyWith(
        durum: kIlanGorselTaslakDurumHata,
        hataMesaji: msg,
      );
      try {
        taslak = await upsertKurumGorselTaslak(taslak);
      } catch (_) {}
    }
    if (!mounted) return;
    setState(() {
      _items = [
        for (final e in _items)
          if (e.id == taslak.id) taslak else e,
      ];
    });
  }

  Future<void> _retry(KurumGorselTaslak t) async {
    if (t.gorselUrl.isEmpty) return;
    var next = t.copyWith(
      durum: kIlanGorselTaslakDurumOkunuyor,
      hataMesaji: '',
    );
    setState(() {
      _items = [for (final e in _items) if (e.id == t.id) next else e];
    });
    try {
      next = await upsertKurumGorselTaslak(next);
      final sonuc = await okuIlanGorseli(imageUrl: t.gorselUrl);
      final mukerrer = await kurumGorselOlasiMukerrer(
        kurum: sonuc.kurum,
        pozisyon: sonuc.baslik.isNotEmpty ? sonuc.baslik : sonuc.meslek,
        il: sonuc.il,
        exceptId: t.id,
      );
      next = KurumGorselTaslak.fromOkuma(
        s: sonuc,
        gorselUrl: t.gorselUrl,
        gorselHash: t.gorselHash,
        id: t.id,
        hashUyarisi: t.hashUyarisi,
        mukerrerUyarisi: mukerrer,
      );
      next = await upsertKurumGorselTaslak(next);
    } catch (e) {
      final msg = e is IlanGorselOkumaException
          ? e.message
          : (e is StateError ? e.message : kIlanGorselOkunamadi);
      next = t.copyWith(durum: kIlanGorselTaslakDurumHata, hataMesaji: msg);
      try {
        next = await upsertKurumGorselTaslak(next);
      } catch (_) {}
    }
    if (!mounted) return;
    setState(() {
      _items = [for (final e in _items) if (e.id == t.id) next else e];
    });
  }

  Future<void> _saveCard(KurumGorselTaslak t) async {
    try {
      final next = await upsertKurumGorselTaslak(t);
      if (!mounted) return;
      setState(() {
        _items = [for (final e in _items) if (e.id == t.id) next else e];
      });
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(e is StateError ? e.message : '$e')),
      );
    }
  }

  Future<void> _delete(KurumGorselTaslak t) async {
    await deleteKurumGorselTaslak(t.id);
    if (!mounted) return;
    setState(() => _items = [for (final e in _items) if (e.id != t.id) e]);
  }

  Future<void> _publish(KurumGorselTaslak t) async {
    final ok = await UzmanKosesKurumIlanFormPage.open(
      context,
      userEmail: widget.adminEmail,
      existing: t.toKurumIlani(),
    );
    if (ok == true) {
      await deleteKurumGorselTaslak(t.id);
      if (!mounted) return;
      setState(() => _items = [for (final e in _items) if (e.id != t.id) e]);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: MetoColors.background,
      appBar: AppBar(
        backgroundColor: MetoColors.card,
        foregroundColor: MetoColors.foreground,
        title: L10nText(
          'Görsel oluştur',
          style: GoogleFonts.nunito(fontWeight: FontWeight.w800),
        ),
      ),
      body: !_admin
          ? const Center(child: L10nText('Yalnızca admin.'))
          : _loading
              ? const Center(child: CircularProgressIndicator())
              : ListView(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
                  children: [
                    const L10nText(
                      'İş ilanı görsellerini seçin. Her görsel taslak olarak doldurulur; yayınlamaz.',
                      style: TextStyle(color: MetoColors.mutedFg, height: 1.35),
                    ),
                    const SizedBox(height: 12),
                    FilledButton.icon(
                      onPressed: _picking ? null : _pick,
                      icon: _picking
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Colors.white,
                              ),
                            )
                          : const Icon(Icons.add_photo_alternate_outlined),
                      label: L10nText(
                        _picking ? 'Yükleniyor…' : 'Görselleri seç (en fazla 20)',
                      ),
                    ),
                    if (_sqlUyari != null) ...[
                      const SizedBox(height: 12),
                      Text(
                        _sqlUyari!,
                        style: const TextStyle(color: Color(0xFFB42318)),
                      ),
                    ],
                    const SizedBox(height: 16),
                    for (final t in _items) ...[
                      _TaslakKart(
                        key: ValueKey(t.id),
                        taslak: t,
                        onSave: (n) => _saveCard(n),
                        onRetry: () => _retry(t),
                        onDelete: () => _delete(t),
                        onPublish: (n) => _publish(n),
                      ),
                      const SizedBox(height: 12),
                    ],
                  ],
                ),
    );
  }
}

class _TaslakKart extends StatefulWidget {
  const _TaslakKart({
    super.key,
    required this.taslak,
    required this.onSave,
    required this.onRetry,
    required this.onDelete,
    required this.onPublish,
  });

  final KurumGorselTaslak taslak;
  final ValueChanged<KurumGorselTaslak> onSave;
  final VoidCallback onRetry;
  final VoidCallback onDelete;
  final ValueChanged<KurumGorselTaslak> onPublish;

  @override
  State<_TaslakKart> createState() => _TaslakKartState();
}

class _TaslakKartState extends State<_TaslakKart> {
  late final TextEditingController _baslik;
  late final TextEditingController _kurum;
  late final TextEditingController _il;
  late final TextEditingController _ilce;
  late final TextEditingController _calisma;
  late final TextEditingController _telefon;
  late final TextEditingController _eposta;
  late final TextEditingController _aciklama;

  KurumGorselTaslak get taslak => widget.taslak;

  @override
  void initState() {
    super.initState();
    _baslik = TextEditingController(text: taslak.baslik);
    _kurum = TextEditingController(text: taslak.kurumAdi);
    _il = TextEditingController(text: taslak.il);
    _ilce = TextEditingController(text: taslak.ilce);
    _calisma = TextEditingController(text: taslak.calismaTipi);
    _telefon = TextEditingController(text: taslak.telefon);
    _eposta = TextEditingController(text: taslak.eposta);
    _aciklama = TextEditingController(text: taslak.aciklama);
  }

  @override
  void didUpdateWidget(covariant _TaslakKart oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.taslak.durum != taslak.durum ||
        oldWidget.taslak.id != taslak.id) {
      _baslik.text = taslak.baslik;
      _kurum.text = taslak.kurumAdi;
      _il.text = taslak.il;
      _ilce.text = taslak.ilce;
      _calisma.text = taslak.calismaTipi;
      _telefon.text = taslak.telefon;
      _eposta.text = taslak.eposta;
      _aciklama.text = taslak.aciklama;
    }
  }

  @override
  void dispose() {
    _baslik.dispose();
    _kurum.dispose();
    _il.dispose();
    _ilce.dispose();
    _calisma.dispose();
    _telefon.dispose();
    _eposta.dispose();
    _aciklama.dispose();
    super.dispose();
  }

  KurumGorselTaslak _edited() => taslak.copyWith(
        baslik: _baslik.text,
        kurumAdi: _kurum.text,
        il: _il.text,
        ilce: _ilce.text,
        calismaTipi: _calisma.text,
        telefon: _telefon.text,
        eposta: _eposta.text,
        aciklama: _aciklama.text,
      );

  String get _durumEtiket {
    switch (taslak.durum) {
      case kIlanGorselTaslakDurumBekliyor:
        return 'Bekliyor';
      case kIlanGorselTaslakDurumOkunuyor:
        return 'Okunuyor';
      case kIlanGorselTaslakDurumHazir:
        return 'Hazır';
      case kIlanGorselTaslakDurumHata:
        return 'Hata';
      default:
        return taslak.durum;
    }
  }

  @override
  Widget build(BuildContext context) {
    final busy = taslak.durum == kIlanGorselTaslakDurumOkunuyor ||
        taslak.durum == kIlanGorselTaslakDurumBekliyor;
    return Material(
      color: MetoColors.card,
      borderRadius: BorderRadius.circular(16),
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                ClipRRect(
                  borderRadius: BorderRadius.circular(10),
                  child: SizedBox(
                    width: 72,
                    height: 72,
                    child: taslak.gorselUrl.isEmpty
                        ? ColoredBox(
                            color: MetoColors.muted,
                            child: busy
                                ? const Center(
                                    child: SizedBox(
                                      width: 18,
                                      height: 18,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                      ),
                                    ),
                                  )
                                : const Icon(Icons.image_outlined),
                          )
                        : CatalogImage(
                            source: taslak.gorselUrl,
                            fit: BoxFit.cover,
                            width: 72,
                            height: 72,
                          ),
                  ),
                ),
                const SizedBox(width: 10),
                Chip(
                  label: Text(_durumEtiket),
                  visualDensity: VisualDensity.compact,
                ),
              ],
            ),
            if (taslak.hashUyarisi)
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: Text(
                  'Bu görsel daha önce işlendi.',
                  style: TextStyle(
                    color: Color(0xFFB45309),
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            if (taslak.mukerrerUyarisi)
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: Text(
                  'Olası mükerrer: aynı kurum + pozisyon + il.',
                  style: TextStyle(
                    color: Color(0xFFB45309),
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            if (taslak.hata)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  taslak.hataMesaji.isEmpty
                      ? kIlanGorselOkunamadi
                      : taslak.hataMesaji,
                  style: const TextStyle(color: Color(0xFFB42318)),
                ),
              ),
            if (!busy) ...[
              const SizedBox(height: 8),
              _alan('Pozisyon', _baslik),
              _alan('Kurum', _kurum),
              _alan('İl', _il),
              _alan('İlçe', _ilce),
              _alan('Çalışma tipi', _calisma),
              _alan('Telefon', _telefon),
              _alan('E-posta', _eposta),
              _alan('Açıklama', _aciklama, minLines: 3),
              if (taslak.okunamayanAlanlar.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Text(
                    'Okunamayan: ${taslak.okunamayanAlanlar.join(', ')}',
                    style: const TextStyle(
                      fontSize: 12,
                      color: MetoColors.mutedFg,
                    ),
                  ),
                ),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton(
                    onPressed: () => widget.onSave(_edited()),
                    child: const L10nText('Kaydet'),
                  ),
                  if (taslak.hata)
                    OutlinedButton(
                      onPressed: widget.onRetry,
                      child: const L10nText('Tekrar dene'),
                    ),
                  FilledButton(
                    onPressed: taslak.hazir || taslak.hata
                        ? () => widget.onPublish(_edited())
                        : null,
                    child: const L10nText('Onayla ve yayınla'),
                  ),
                  TextButton(
                    onPressed: widget.onDelete,
                    child: const L10nText('Sil'),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _alan(
    String label,
    TextEditingController controller, {
    int minLines = 1,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: TextFormField(
        controller: controller,
        minLines: minLines,
        maxLines: minLines > 1 ? minLines + 2 : 1,
        decoration: InputDecoration(
          labelText: label,
          filled: true,
          fillColor: MetoColors.background,
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
        ),
      ),
    );
  }
}
