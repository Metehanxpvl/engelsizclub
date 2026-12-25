import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:image_picker/image_picker.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart' hide AuthUser;
import 'package:flutter_svg/flutter_svg.dart';
import 'package:url_launcher/url_launcher.dart';

import 'admin_config.dart';
import 'bildirim_store.dart';
import 'feed_seen_store.dart';
import 'forum_store.dart' show prefetchForumFeed;
import 'guest_limit_store.dart';
import 'home_page.dart';
import 'widgets/duyurular_section.dart' show openDuyuruFromPush;
import 'widgets/guest_gate.dart';
import 'widgets/guest_session_banner.dart';
import 'cocuk_profil_store.dart';
import 'data/ilanlar_data.dart'
    show
        SohbetKisi,
        chatPeerDisplayName,
        contactAvatarLetter,
        scrubEmailsInText;
import 'data/location_models.dart';
import 'ilan_store.dart';
import 'content_view_store.dart';
import 'kesfet/kesfet_page.dart';
import 'kesfet/kesfet_store.dart';
import 'iyilik_market_store.dart';
import 'kredi_store.dart';
import 'kullanici_profil_store.dart';
import 'l10n/app_strings.dart';
import 'l10n/locale_controller.dart';
import 'medical_disclaimer_store.dart';
import 'meto_theme.dart';
import 'renk_temasi_store.dart';
import 'cvi/cvi2_entry.dart';
import 'cvi/cvi_entry.dart';
import 'aile_kocu/aile_kocu_entry.dart';
import 'mchat/mchat_entry.dart';
import 'metobot/metobot_page.dart';
import 'pages/besin_karnesi_page.dart';
import 'data/more_menu_data.dart';
import 'more_menu_store.dart';
import 'pages/in_app_web_page.dart';
import 'pages/boyama_page.dart';
import 'features/daily_news/admin_daily_news_screen.dart';
import 'features/scientific_research/admin_science_review_screen.dart';
import 'features/useful_opportunities/opportunities_screen.dart';
import 'features/city_posters/admin_city_posters_screen.dart';
import 'features/harita_kontrol/harita_kontrol_screen.dart';
import 'remote/app_screen_config.dart';
import 'pages/gelisim_etkinlikleri_page.dart';
import 'pages/barcode_scanner_screen.dart';
import 'pages/engelsiz_kariyer_page.dart';
import 'pages/etkinlikler_page.dart';
import 'pages/gezi_rehberi_page.dart';
import 'pages/kampanyalar_page.dart';
import 'services/broadcast_push_service.dart';
import 'services/push_open_router.dart';
import 'widgets/admin_did_you_know_sheet.dart';
import 'widgets/admin_more_menu_sheet.dart';
import 'widgets/taramalar_group_sheet.dart';
import 'pages/admin_uzman_cv_page.dart';
import 'pages/uzman_kosesi_cv_detail_page.dart';
import 'pages/uzman_kosesi_kurum_ilan_form_page.dart';
import 'pages/uzman_kosesi_page.dart';
import 'uzman_kosesi/ilan_gorsel_oku_service.dart';
import 'pages/forum_page.dart';
import 'pages/haklar_page.dart';
import 'pages/ilanlar_page.dart';
import 'pages/legal_document_page.dart';
import 'widgets/location_picker.dart';
import 'legal/legal_texts.dart';
import 'pages/kartlar_page.dart';
import 'pages/merkezler_page.dart';
import 'pages/tibbi_sorumluluk_reddi_page.dart';
import 'presence_store.dart';
import 'profil_foto_store.dart';
import 'services/google_play_availability.dart';
import 'services/play_billing_service.dart';
import 'services/push_notification_service.dart';
import 'services/image_optimize_service.dart';
import 'services/r2_storage_service.dart';
import 'sohbet_store.dart';
import 'user_cloud_store.dart';
import 'user_safety_store.dart';
import 'utils/price_format.dart';
import 'widgets/user_avatar.dart';
import 'widgets/user_safety_sheet.dart';
import 'widgets/admin_kesfet_panel.dart';
import 'widgets/admin_iyilik_liderleri_panel.dart';
import 'widgets/admin_users_panel.dart';
import 'widgets/admin_account_deletion_panel.dart';
import 'widgets/account_deletion_user_flow.dart';
import 'account_deletion_store.dart';
import 'widgets/section_editors_panel.dart';
import 'section_editors.dart';
import 'package:showcaseview/showcaseview.dart';
import 'l10n/l10n_text.dart';
import 'utils/web_session_tab.dart';

/// Kaydırılan sekmeler önce: Ana · İlanlar · Keşfet · Forum.
/// tarama Hızlı Erişim / Daha Fazlası üzerinden; merkezler / haklar / kartlar overlay.
enum MetoTab { home, ilanlar, tarama, kesfet, forum, merkezler, haklar, kartlar }

const _swipeTabs = <MetoTab>[
  MetoTab.home,
  MetoTab.ilanlar,
  MetoTab.kesfet,
  MetoTab.forum,
];

int _swipePageOf(MetoTab t) => _swipeTabs.indexOf(t);

MetoTab? _tabFromSwipePage(int index) {
  if (index < 0 || index >= _swipeTabs.length) return null;
  return _swipeTabs[index];
}

bool _isMoreOverlayTab(MetoTab t) =>
    t == MetoTab.merkezler || t == MetoTab.haklar || t == MetoTab.kartlar;

MetoTab? _metoTabFromName(String? name) {
  if (name == null || name.isEmpty) return null;
  for (final t in MetoTab.values) {
    if (t.name == name) return t;
  }
  return null;
}

Showcase _navCoachMark({
  required GlobalKey key,
  required String title,
  required String description,
  required Widget child,
  TooltipPosition tooltipPosition = TooltipPosition.top,
}) {
  return Showcase(
    key: key,
    title: title,
    description: description,
    tooltipPosition: tooltipPosition,
    tooltipBackgroundColor: MetoColors.card,
    textColor: MetoColors.foreground,
    overlayColor: MetoColors.foreground,
    overlayOpacity: 0.58,
    tooltipBorderRadius: BorderRadius.circular(16),
    tooltipPadding: const EdgeInsets.fromLTRB(14, 12, 14, 10),
    titleTextStyle: GoogleFonts.nunito(
      fontSize: 15,
      fontWeight: FontWeight.w800,
      color: MetoColors.primary,
    ),
    descTextStyle: GoogleFonts.nunito(
      fontSize: 13,
      fontWeight: FontWeight.w600,
      height: 1.35,
      color: MetoColors.foreground,
    ),
    targetBorderRadius: BorderRadius.circular(12),
    child: child,
  );
}

enum _KrediStep { paket, odeme }

typedef _KrediPaket = ({
  int adet,
  String fiyat,
  String birim,
  String desc,
  bool popular,
});

/// Figma Make `App` shell — bottom nav + profil paneli.
class MainShell extends StatefulWidget {
  const MainShell({
    super.key,
    required this.user,
    required this.onLogout,
    this.onUserChanged,
    this.onRequireLogin,
    this.onRequireSignup,
    this.onSignupFromGuestBanner,
    this.openDestekOnStart = false,
    this.onDestekOpened,
  });

  final AuthUser user;
  final VoidCallback onLogout;
  final ValueChanged<AuthUser>? onUserChanged;
  /// Misafir kısıtında Giriş ekranına dön.
  final VoidCallback? onRequireLogin;
  /// Misafir 5 dk doldu → Üye Ol sekmesi (kota tükenmiş).
  final VoidCallback? onRequireSignup;
  /// Banner “Ücretsiz üye ol” — kota dolmadan kayıt ekranı.
  final VoidCallback? onSignupFromGuestBanner;
  /// `?misafir=destek` veya eşdeğer: açılışta Destek Sorgulama.
  final bool openDestekOnStart;
  final VoidCallback? onDestekOpened;

  @override
  State<MainShell> createState() => _MainShellState();
}

class _MainShellState extends State<MainShell> with WidgetsBindingObserver {
  MetoTab _activeTab = MetoTab.home;
  /// Alt menüden hedef sekmeye giderken ara sayfaların (ör. Mesajlar) guest
  /// kilidini tetiklememesi için.
  MetoTab? _programmaticNavTarget;
  late final PageController _tabPageController;
  bool _showProfilPanel = false;
  bool _krediSatin = false;
  bool _showCocukProfil = false;
  bool _showIlanlarim = false;
  bool _showKullaniciProfil = false;
  bool _showKaydedilenler = false;
  bool _showBildirimler = false;
  bool _showHakkinda = false;
  bool _showEngellenenler = false;
  bool _showIyilikLiderleri = false;
  bool _showMarketLiderleri = false;
  bool _showAdminUsers = false;
  bool _showKesfetAdmin = false;
  bool _showSectionEditors = false;
  bool _showAccountDeletionAdmin = false;
  int _pendingDeletionCount = 0;
  bool _showDilSecimi = false;
  /// Android geri: ana sayfadayken ikinci basışta çıkış için zaman damgası.
  DateTime? _lastExitBackAt;
  /// Profil panelini aşağı kaydırarak kapatırken biriken dikey ofset.
  double _profilDragY = 0;
  CocukProfil _cocukProfil = const CocukProfil();
  KullaniciProfil _kullaniciProfil = const KullaniciProfil();
  List<FavoriIlanRef> _favoriler = const [];
  String? _openIlanKind;
  int? _openIlanId;
  int _openIlanToken = 0;
  int? _openForumPostId;
  int? _openForumCommentId;
  int _openForumToken = 0;
  String? _openEditIlanKind;
  int? _openEditIlanId;
  int _openEditIlanToken = 0;
  BildirimAyarlari _bildirimler = const BildirimAyarlari();
  String? _profilFoto;
  late int _userKredi;
  int _iyilikMarketPuan = 0;
  bool _krediHosBonusGosterildi = false;
  int _ilanlarUnread = 0;
  int _newIlanlarCount = 0;
  int _newForumCount = 0;
  bool _navTourStarted = false;

  final _navTourKeys = <MetoTab, GlobalKey>{
    for (final t in MetoTab.values) t: GlobalKey(),
  };
  final _moreNavTourKey = GlobalKey();
  final _messagesTourKey = GlobalKey();
  final _forumPageKey = GlobalKey<ForumPageState>();
  final _ilanlarPageKey = GlobalKey<IlanlarPageState>();
  bool _showMesajlar = false;

  static const _navTourDoneKey = 'navTour_1_0_87';

  _KrediStep _krediStep = _KrediStep.paket;
  _KrediPaket? _seciliPaket;
  bool _odemeYukleniyor = false;

  /// Logoya basınca ana sayfayı sıfırdan kurmak için artan sayaç.
  int _homeRefreshToken = 0;

  // Mesajlarım sekmesi
  List<SohbetOzet> _sohbetOzetleri = const [];
  List<AppBildirim> _bildirimlerInbox = const [];
  Map<String, bool> _peerOnline = const {};
  Map<String, String> _peerNames = const {};
  Timer? _sohbetTimer;
  RealtimeChannel? _inboxChannel;
  Timer? _guestTabTimer;
  Timer? _guestSessionTimer;
  bool _guestSessionExpired = false;
  bool _guestExpiryDialogOpen = false;
  int _guestRemainingMs = GuestLimitStore.sessionTimedAccess.inMilliseconds;
  StreamSubscription<Map<String, String>>? _pushOpenSub;

  bool get _isGuest => widget.user.isGuest;

  void _requireLogin([String? message]) {
    if (!_isGuest) return;
    final msg = message ?? kGuestMemberRequiredMessage;
    unawaited(
      showGuestMemberRequiredDialog(
        context,
        message: msg,
        onSignup: () =>
            (widget.onRequireSignup ?? widget.onRequireLogin)?.call(),
        onSignIn: () => widget.onRequireLogin?.call(),
      ),
    );
  }

  void _requireSignup([String? message]) {
    if (!_isGuest || _guestSessionExpired) return;
    _guestSessionExpired = true;
    _guestSessionTimer?.cancel();
    _guestSessionTimer = null;
    if (kIsWeb) {
      if (_guestExpiryDialogOpen) return;
      _guestExpiryDialogOpen = true;
      unawaited(
        showGuestExpiredDialog(
          context,
          message: message ?? kGuestExpiredDialogBody,
          onSignup: () {
            _guestExpiryDialogOpen = false;
            (widget.onRequireSignup ?? widget.onRequireLogin)?.call();
          },
          onSignIn: () {
            _guestExpiryDialogOpen = false;
            widget.onRequireLogin?.call();
          },
        ),
      );
      return;
    }
    final msg = message ?? GuestLimitStore.sessionExpiredMessage;
    ScaffoldMessenger.of(context).hideCurrentSnackBar();
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(msg), duration: const Duration(seconds: 3)),
    );
    (widget.onRequireSignup ?? widget.onRequireLogin)?.call();
  }

  Future<void> _flushGuestSession({bool notify = true}) async {
    if (!_isGuest || _guestSessionExpired) return;
    await GuestLimitStore.markSessionStarted();
    final left = await GuestLimitStore.sessionRemainingMs();
    if (!mounted || _guestSessionExpired) return;
    setState(() => _guestRemainingMs = left);
    if (notify && left <= 0) {
      _requireSignup();
    }
  }

  void _armGuestSessionWatch() {
    _guestSessionTimer?.cancel();
    if (!_isGuest || _guestSessionExpired) return;
    _guestSessionTimer = Timer.periodic(const Duration(seconds: 1), (_) {
      unawaited(_flushGuestSession());
    });
  }

  Future<void> _enforceGuestSession() async {
    if (!_isGuest || _guestSessionExpired) return;
    await GuestLimitStore.markSessionStarted();
    if (await GuestLimitStore.sessionAllowed()) {
      final left = await GuestLimitStore.sessionRemainingMs();
      if (mounted) {
        setState(() => _guestRemainingMs = left);
        _armGuestSessionWatch();
      }
      return;
    }
    if (mounted) _requireSignup();
  }

  Future<bool> _gateTimedTab(MetoTab t) async {
    if (!_isGuest) return true;
    final key = t == MetoTab.haklar
        ? 'haklar'
        : t == MetoTab.kartlar
            ? 'kartlar'
            : null;
    if (key == null) return true;
    final ok = await GuestLimitStore.allowTimedTab(key);
    if (ok) return true;
    if (!mounted) return false;
    // Süre dolmuş — uyarı + üyelik ekranı
    _requireLogin(
      'Misafir erişimi 2 dakika ile sınırlıdır. Devam etmek için üye olun.',
    );
    return false;
  }

  void _armGuestTabTimer(MetoTab t) {
    _guestTabTimer?.cancel();
    _guestTabTimer = null;
    if (!_isGuest) return;
    if (t != MetoTab.haklar && t != MetoTab.kartlar) return;
    _guestTabTimer = Timer.periodic(const Duration(seconds: 3), (_) async {
      if (!mounted || !_isGuest) return;
      if (_activeTab != MetoTab.haklar && _activeTab != MetoTab.kartlar) {
        _guestTabTimer?.cancel();
        return;
      }
      final key = _activeTab == MetoTab.haklar ? 'haklar' : 'kartlar';
      final left = await GuestLimitStore.remainingTimedSeconds(key);
      if (!mounted) return;
      if (left <= 0) {
        _guestTabTimer?.cancel();
        _requireLogin(
          'Misafir süresi doldu (2 dk). Devam etmek için giriş yapın veya üye olun.',
        );
      }
    });
  }

  int get _sohbetUnreadCount =>
      _sohbetOzetleri.fold<int>(0, (s, o) => s + o.unreadCount);

  /// Header zil rozeti: mesaj haricindeki okunmamis bildirimler.
  int get _bellUnreadCount => _bildirimlerInbox
      .where((b) => !b.read && !b.isMesaj)
      .length
      .clamp(0, 99);

  int get _teklifBildirimUnread =>
      _bildirimlerInbox.where((b) => !b.read && b.isTeklif).length;

  List<AppBildirim> _tekliflerForIlan(int ilanId) => _bildirimlerInbox
      .where((b) => b.isTeklif && b.ilanId == ilanId)
      .toList();

  /// Yedek fiyatlar (mağaza fiyatı okunamazsa / web). Asıl fiyat Play / App Store'dan gelir.
  static const List<_KrediPaket> _krediPaketleri = [
    (
      adet: 1,
      fiyat: '₺83,99',
      birim: '₺83,99/puan',
      desc: '1 teklif = 1 puan',
      popular: false,
    ),
    (
      adet: 5,
      fiyat: '₺377,96',
      birim: '₺75,59/puan',
      desc: '%10 indirim',
      popular: true,
    ),
    (
      adet: 10,
      fiyat: '₺713,92',
      birim: '₺71,39/puan',
      desc: '%15 indirim',
      popular: false,
    ),
    (
      adet: 30,
      fiyat: '₺2.015,76',
      birim: '₺67,19/puan',
      desc: '%20 indirim',
      popular: false,
    ),
    (
      adet: 50,
      fiyat: '₺3.149,63',
      birim: '₺62,99/puan',
      desc: '%25 indirim',
      popular: false,
    ),
    (
      adet: 100,
      fiyat: '₺5.879,30',
      birim: '₺58,79/puan',
      desc: 'En avantajlı · %30 indirim',
      popular: false,
    ),
  ];

  String get _role =>
      (widget.user.userType ?? 'aile').trim().toLowerCase();

  bool get _isProf => _role == 'uzman' || _role == 'bakici';
  /// Rol bazlı; admin aile rolündeyken puan fiyatı / teklif metni gösterilmez.
  bool get _isAileRole => !_isProf;
  bool get _canBuyKredi =>
      _isProf || _isAileRole || isAppAdmin(widget.user.email);
  String get _krediBirimLabel => _isAileRole ? 'iyilik puanı' : 'puan';
  String get _krediBirimLabelCap =>
      _isAileRole ? 'İyilik Puanı' : 'Puan';
  String get _krediYukleLabel =>
      _isAileRole ? 'İyilik Puanı Yükle' : 'Puan Yükle';

  String _paketFiyatLabel(_KrediPaket p) =>
      StoreBillingService.instance.storePriceForAdet(p.adet) ?? p.fiyat;

  /// 1 puan fiyatı: mağazadan, yoksa yedek.
  String get _birPuanFiyat => _paketFiyatLabel(_krediPaketleri.first);

  String _paketBirimLabel(_KrediPaket p) {
    final store = StoreBillingService.instance.storeUnitPriceForAdet(p.adet);
    return store != null ? '$store/puan' : p.birim;
  }

  String _paketDescLabel(_KrediPaket p) {
    final pct = StoreBillingService.instance.storeDiscountPctForAdet(p.adet);
    if (pct == null) return p.desc;
    if (pct == 0) {
      return p.desc
          .replaceAll(RegExp(r'\s*·?\s*%\d+ indirim'), '')
          .trim();
    }
    return p.desc.replaceAll(RegExp(r'%\d+'), '%$pct');
  }

  String get _krediPrefsKey =>
      krediPrefsKeyFor(widget.user.email, fallback: widget.user.name);

  String get _welcomeDismissKey => '${_krediPrefsKey}_welcome_dismissed';

  void _onLocaleChanged() {
    if (mounted) setState(() {});
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (!_isGuest || _guestSessionExpired) return;
    if (state == AppLifecycleState.resumed) {
      unawaited(_flushGuestSession());
      _armGuestSessionWatch();
      return;
    }
    if (state == AppLifecycleState.paused ||
        state == AppLifecycleState.hidden ||
        state == AppLifecycleState.detached) {
      // Duvar saati arka planda da akar; timer’ı durdurmak yeterli.
      _guestSessionTimer?.cancel();
    }
  }

  @override
  void didUpdateWidget(MainShell oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.user.isGuest && !widget.user.isGuest) {
      _guestSessionTimer?.cancel();
      _guestSessionTimer = null;
      WidgetsBinding.instance.removeObserver(this);
      unawaited(GuestLimitStore.clearAll());
      // Mobil açılış misafirle başlar; oturum gelince bildirim dinleyicisini kur.
      if (_pushOpenSub == null) _listenPushOpens();
    }
    if (oldWidget.user.email != widget.user.email ||
        oldWidget.user.isGuest != widget.user.isGuest) {
      KesfetStore.instance.clearPrefetch();
      unawaited(KesfetStore.instance.prefetchApprovedFeed());
    }
    if (!oldWidget.openDestekOnStart && widget.openDestekOnStart) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        unawaited(_openPendingDestek());
      });
    }
  }

  @override
  void initState() {
    super.initState();
    LocaleController.instance.addListener(_onLocaleChanged);
    unawaited(LocaleController.instance.ensureLoaded());
    final restored = _metoTabFromName(readWebSessionTab());
    if (restored != null) {
      _activeTab = restored;
    }
    final swipe = _swipePageOf(_activeTab);
    _tabPageController = PageController(initialPage: swipe >= 0 ? swipe : 0);
    if (_isGuest) {
      _userKredi = 0;
      WidgetsBinding.instance.addObserver(this);
      WidgetsBinding.instance.addPostFrameCallback((_) {
        unawaited(_maybeShowMedicalWelcome());
        unawaited(_enforceGuestSession());
        unawaited(_openPendingDestek());
        unawaited(KesfetStore.instance.prefetchApprovedFeed());
        unawaited(loadAllIlanlar(preferEmail: widget.user.email));
        unawaited(prefetchForumFeed(widget.user.email));
      });
      return;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(_openPendingDestek());
    });
    // Herkese rolüne göre başlangıç · Admin: 10000
    _userKredi = startingKrediFor(widget.user.email, userType: widget.user.userType);
    _loadKredi();
    _loadUserCloud();
    _loadIlanlarVeFoto();
    _loadSohbetOzetleri();
    // Hız: Forum listesini arka planda hazırla (sekmeye geçince beklemesin).
    unawaited(prefetchForumFeed(widget.user.email));
    unawaited(ensureSectionEditorsLoaded(widget.user.email).then((_) {
      if (mounted) setState(() {});
    }));
    startPresenceHeartbeat();
    _inboxChannel = subscribeInboxRealtime(
      myEmail: widget.user.email,
      onChange: () {
        if (mounted) unawaited(_loadSohbetOzetleri());
      },
    );
    // Realtime yedek poll (ağ kopması / publication eksikse)
    _sohbetTimer = Timer.periodic(
      const Duration(seconds: 12),
      (_) {
        _loadSohbetOzetleri();
        unawaited(_refreshFeedDots());
      },
    );
    unawaited(_refreshFeedDots());
    _listenPushOpens();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || _isGuest) return;
      unawaited(KesfetStore.instance.prefetchApprovedFeed());
      unawaited(maybeShowPendingDeletionCancelDialog(
        context,
        userEmail: widget.user.email,
      ));
      if (isAppAdmin(widget.user.email)) {
        unawaited(_refreshDeletionBadge());
      }
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(_maybeShowMedicalWelcome());
      unawaited(_initStoreBilling());
    });
  }

  Future<void> _maybeShowMedicalWelcome() async {
    if (!mounted) return;
    final accepted = await isMedicalWelcomeAccepted();
    if (accepted || !mounted) {
      unawaited(_maybeStartNavTour());
      return;
    }
    await showMedicalWelcomeDialog(context);
    await acceptMedicalWelcome();
    if (!mounted) return;
    unawaited(_maybeStartNavTour());
  }

  Future<void> _refreshFeedDots() async {
    final ilan = await FeedSeenStore.countNewIlanlar();
    final forum = await FeedSeenStore.countNewForum();
    if (!mounted) return;
    if (_newIlanlarCount == ilan && _newForumCount == forum) return;
    setState(() {
      _newIlanlarCount = ilan;
      _newForumCount = forum;
    });
  }

  Future<void> _maybeStartNavTour() async {
    if (!mounted || _navTourStarted) return;
    final prefs = await SharedPreferences.getInstance();
    if (prefs.getBool(_navTourDoneKey) == true) return;
    _navTourStarted = true;
    await Future<void>.delayed(const Duration(milliseconds: 600));
    if (!mounted) return;
    ShowcaseView.get().startShowCase([
      _navTourKeys[MetoTab.home]!,
      _navTourKeys[MetoTab.ilanlar]!,
      _navTourKeys[MetoTab.kesfet]!,
      _navTourKeys[MetoTab.forum]!,
      _moreNavTourKey,
      _messagesTourKey,
    ]);
  }

  Future<void> _finishNavTour() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_navTourDoneKey, true);
  }

  void _showCenteredNotice(String message) {
    if (!mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    messenger.clearSnackBars();
    final h = MediaQuery.sizeOf(context).height;
    messenger.showSnackBar(
      SnackBar(
        behavior: SnackBarBehavior.floating,
        margin: EdgeInsets.fromLTRB(24, 0, 24, h * 0.42),
        duration: const Duration(seconds: 4),
        content: Text(
          message,
          textAlign: TextAlign.center,
          style: const TextStyle(fontWeight: FontWeight.w600),
        ),
      ),
    );
  }

  Future<void> _initStoreBilling() async {
    try {
      await StoreBillingService.instance.init(
        onPurchased: (purchase, adet) async {
          if (!mounted) return;
          setState(() => _userKredi += adet);
          await _saveKredi();
          if (!mounted) return;
          _showCenteredNotice(
            '${StoreBillingService.instance.storeName} ödemesi alındı · +$adet $_krediBirimLabel',
          );
          setState(() {
            _krediStep = _KrediStep.paket;
            _krediSatin = false;
            _seciliPaket = null;
            _showProfilPanel = false;
          });
        },
        onError: (msg) {
          debugPrint('Store billing: $msg');
          if (!mounted) return;
          _showCenteredNotice(msg);
        },
      );
    } catch (e) {
      debugPrint('Store billing init: $e');
    }
  }

  @override
  void dispose() {
    LocaleController.instance.removeListener(_onLocaleChanged);
    WidgetsBinding.instance.removeObserver(this);
    unawaited(StoreBillingService.instance.dispose());
    stopPresenceHeartbeat();
    _sohbetTimer?.cancel();
    _guestTabTimer?.cancel();
    _guestSessionTimer?.cancel();
    unawaited(_pushOpenSub?.cancel());
    unawaited(unsubscribeRealtime(_inboxChannel));
    _inboxChannel = null;
    _tabPageController.dispose();
    super.dispose();
  }

  Future<void> _openPendingDestek() async {
    if (!widget.openDestekOnStart || !mounted) return;
    widget.onDestekOpened?.call();
    await InAppWebPage.open(
      context,
      title: 'Destek Sorgulama',
      url: kDestekSorguHtmlUrl,
      isGuest: _isGuest,
      onRequireLogin: () => _requireLogin(),
    );
  }

  void _openMesajlar() {
    if (_isGuest) {
      _requireLogin(kGuestMemberRequiredMessage);
      return;
    }
    if (_showMesajlar) {
      _closeMesajlar();
      return;
    }
    _lastExitBackAt = null;
    setState(() {
      _showMesajlar = true;
      _showProfilPanel = false;
      _showCocukProfil = false;
      _showIlanlarim = false;
      _showKullaniciProfil = false;
      _showKaydedilenler = false;
      _showBildirimler = false;
      _showHakkinda = false;
      _showEngellenenler = false;
      _showIyilikLiderleri = false;
      _showMarketLiderleri = false;
      _showAdminUsers = false;
      _showKesfetAdmin = false;
      _showSectionEditors = false;
      _showAccountDeletionAdmin = false;
      _showDilSecimi = false;
      _profilDragY = 0;
    });
    _loadSohbetOzetleri();
  }

  void _closeMesajlar() {
    if (!_showMesajlar) return;
    setState(() => _showMesajlar = false);
  }

  void _openMoreSheet() {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: MetoColors.card,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) {
        final maxH = MediaQuery.sizeOf(ctx).height * 0.88;
        final isAdmin = isAppAdmin(widget.user.email);
        return SafeArea(
          child: ConstrainedBox(
            constraints: BoxConstraints(maxHeight: maxH),
            child: FutureBuilder<List<MoreMenuItem>>(
              future: loadMoreMenu(forceRefresh: true),
              builder: (context, snap) {
                final items = withBesinKarnesiMenuItem(
                  snap.data ??
                      cachedMoreMenu ??
                      prepareUserMoreMenu(
                        defaultMoreMenuItems()
                            .where((e) => e.isActive)
                            .toList(),
                      ),
                  forMember: !_isGuest,
                );
                final allForGroups = cachedMoreMenuAll ??
                    defaultMoreMenuItems()
                        .where((e) => e.isActive)
                        .toList();
                return Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: 40,
                      height: 4,
                      margin: const EdgeInsets.only(top: 8, bottom: 12),
                      decoration: BoxDecoration(
                        color: MetoColors.border,
                        borderRadius: BorderRadius.circular(99),
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(20, 0, 12, 8),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              S.t('nav_more'),
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w800,
                                color: MetoColors.foreground,
                              ),
                            ),
                          ),
                          if (isAdmin) ...[
                            IconButton(
                              tooltip: 'Bölüm yöneticileri',
                              onPressed: () {
                                Navigator.pop(ctx);
                                setState(() {
                                  _showProfilPanel = true;
                                  _showSectionEditors = true;
                                  _showIyilikLiderleri = false;
                                  _showMarketLiderleri = false;
                                  _showAdminUsers = false;
                                  _showKesfetAdmin = false;
                                  _showAccountDeletionAdmin = false;
                                });
                              },
                              icon: const Icon(
                                Icons.manage_accounts_outlined,
                                size: 20,
                              ),
                            ),
                            TextButton.icon(
                              onPressed: () {
                                Navigator.pop(ctx);
                                unawaited(_openMoreMenuAdmin());
                              },
                              icon: const Icon(Icons.tune, size: 18),
                              label: const Text('Yönet'),
                            ),
                          ],
                        ],
                      ),
                    ),
                    if (snap.connectionState == ConnectionState.waiting &&
                        snap.data == null)
                      const Padding(
                        padding: EdgeInsets.all(24),
                        child: CircularProgressIndicator(),
                      )
                    else
                      Flexible(
                        child: ListView.builder(
                          shrinkWrap: true,
                          padding: const EdgeInsets.fromLTRB(8, 0, 8, 16),
                          itemCount: items.length,
                          itemBuilder: (_, i) {
                            final item = items[i];
                            return ListTile(
                              leading: CircleAvatar(
                                backgroundColor: item.link == 'aile_kocu'
                                    ? MetoColors.selectedBg
                                    : MetoColors.primary
                                        .withValues(alpha: 0.12),
                                child: _moreMenuLeading(item),
                              ),
                              title: Text(
                                moreMenuDisplayTitle(item),
                                style: const TextStyle(
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              subtitle: item.subtitle.isEmpty
                                  ? null
                                  : Text(
                                      item.subtitle,
                                      style: const TextStyle(fontSize: 12),
                                    ),
                              trailing: Icon(
                                item.isFolder ||
                                        childrenForMoreMenuGroup(
                                          item,
                                          allForGroups,
                                        ).isNotEmpty
                                    ? Icons.keyboard_arrow_down
                                    : Icons.chevron_right,
                              ),
                              onTap: () {
                                final kids = childrenForMoreMenuGroup(
                                  item,
                                  allForGroups,
                                );
                                if (item.isFolder || kids.isNotEmpty) {
                                  unawaited(
                                    _openMoreMenuGroupSheet(
                                      item,
                                      parentSheet: ctx,
                                    ),
                                  );
                                  return;
                                }
                                Navigator.pop(ctx);
                                unawaited(_openMoreMenuItem(item));
                              },
                            );
                          },
                        ),
                      ),
                  ],
                );
              },
            ),
          ),
        );
      },
    );
  }

  Widget _moreMenuLeading(MoreMenuItem item) {
    if (item.icon == 'eye' || item.link == 'cvi' || item.link == 'cvi2') {
      return SvgPicture.asset(
        'assets/cvi/eye_icon.svg',
        width: 22,
        height: 22,
      );
    }
    if (item.icon == '🎨' ||
        item.icon == 'palette' ||
        item.link == 'boyama') {
      return const Text('🎨', style: TextStyle(fontSize: 22));
    }
    final IconData icon;
    final Color color;
    switch (item.icon) {
      case 'family':
        icon = Icons.family_restroom;
        color = Colors.green.shade700;
      case 'balance':
        icon = Icons.balance_outlined;
        color = MetoColors.primary;
      case 'grid':
        icon = Icons.grid_view_outlined;
        color = MetoColors.primary;
      case 'search':
        icon = Icons.search;
        color = MetoColors.primary;
      case 'place':
        icon = Icons.place_outlined;
        color = MetoColors.primary;
      case 'extension':
        icon = Icons.extension_outlined;
        color = MetoColors.primary;
      case 'barcode':
        icon = Icons.qr_code_scanner;
        color = MetoColors.primary;
      case 'apps':
      case 'folder':
        icon = Icons.folder_outlined;
        color = MetoColors.primary;
      case 'games':
        icon = Icons.extension_outlined;
        color = Colors.green.shade700;
      case 'smart_toy':
      case 'robot':
      case 'chatbot':
        icon = Icons.smart_toy_outlined;
        color = MetoColors.primary;
      case 'nutrition':
      case 'restaurant':
      case 'apple':
        icon = Icons.restaurant_outlined;
        color = MetoColors.primary;
      default:
        icon = item.link == 'metobot'
            ? Icons.smart_toy_outlined
            : item.link == 'besin_karnesi'
                ? Icons.restaurant_outlined
                : Icons.link;
        color = MetoColors.primary;
    }
    return Icon(icon, color: color);
  }

  Future<void> _openMoreMenuAdmin() async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      enableDrag: false,
      backgroundColor: MetoColors.card,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (_) => AdminMoreMenuSheet(adminEmail: widget.user.email),
    );
    invalidateMoreMenuCache();
  }

  Future<void> _openMoreMenuGroupSheet(
    MoreMenuItem parent, {
    BuildContext? parentSheet,
  }) async {
    final all = cachedMoreMenuAll ??
        await loadMoreMenuAll(forceRefresh: false);
    if (!mounted) return;
    final children = childrenForMoreMenuGroup(parent, all);
    await showModalBottomSheet<void>(
      context: parentSheet ?? context,
      backgroundColor: MetoColors.card,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (nestedCtx) {
        return MoreMenuGroupSheet(
          title: moreMenuDisplayTitle(parent),
          items: children,
          onSelect: (child) {
            final nestedKids = childrenForMoreMenuGroup(child, all);
            if (child.isFolder || nestedKids.isNotEmpty) {
              Navigator.pop(nestedCtx);
              unawaited(
                _openMoreMenuGroupSheet(child, parentSheet: parentSheet),
              );
              return;
            }
            Navigator.pop(nestedCtx);
            if (parentSheet != null) {
              Navigator.pop(parentSheet);
            }
            unawaited(_openMoreMenuItem(child));
          },
        );
      },
    );
  }

  Future<void> _openMoreMenuItem(MoreMenuItem item) async {
    final wizard = hostedHtmlWizardUrl(item.link);
    if (wizard != null) {
      if (!mounted) return;
      await InAppWebPage.open(
        context,
        title: item.title,
        url: wizard,
      );
      return;
    }

    final route = item.routeKey;
    final link = route ?? item.link.trim();
    final wizardFromRoute = hostedHtmlWizardUrl(link);
    if (wizardFromRoute != null) {
      if (!mounted) return;
      await InAppWebPage.open(
        context,
        title: item.title,
        url: wizardFromRoute,
      );
      return;
    }

    final extraApp = item.isUrl ||
        link == 'aile_kocu' ||
        link == 'gelisim' ||
        link == 'puzzle' ||
        link == 'boyama' ||
        link.startsWith('http') ||
        link.startsWith('/');
    if (_isGuest &&
        extraApp &&
        hostedHtmlWizardUrl(item.link) == null &&
        hostedHtmlWizardUrl(link) == null &&
        link != 'haklar' &&
        link != 'kartlar' &&
        link != 'mchat' &&
        link != 'cvi' &&
        link != 'cvi2') {
      final ok = await GuestLimitStore.allowTimedTab('daha_fazlasi');
      if (!ok) {
        if (mounted) {
          _requireLogin(
            'Misafir erişimi 2 dakika ile sınırlıdır. Devam etmek için üye olun.',
          );
        }
        return;
      }
      if (!mounted) return;
      final left = await GuestLimitStore.remainingTimedSeconds('daha_fazlasi');
      if (mounted && left > 0) {
        final mins = (left / 60).ceil().clamp(1, 2);
        ScaffoldMessenger.of(context).hideCurrentSnackBar();
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: L10nText(
              'Misafir erişimi: yaklaşık $mins dk. Süre bitince üyelik gerekir.',
            ),
            duration: const Duration(seconds: 2),
          ),
        );
      }
    }

    if (!mounted) return;

    if (item.isUrl) {
      await InAppWebPage.open(
        context,
        title: item.title,
        url: item.link,
        isGuest: _isGuest,
        onRequireLogin: () => _requireLogin(
          'Misafir süresi doldu (2 dk). Devam etmek için giriş yapın veya üye olun.',
        ),
      );
      return;
    }

    switch (route ?? link) {
      case 'metobot':
        await openMetoBot(
          context,
          isGuest: _isGuest,
          onRequireLogin: () => _requireLogin(
            'MetoBot için giriş yapmanız veya üye olmanız gerekiyor.',
          ),
        );
        return;
      case 'besin_karnesi':
      case 'nutrition':
        if (_isGuest) {
          _requireLogin(
            'Vitamin karnesi için giriş yapmanız veya üye olmanız gerekiyor.',
          );
          return;
        }
        await BesinKarnesiPage.open(
          context,
          userEmail: widget.user.email,
        );
        return;
      case 'aile_kocu':
        await openAileKocu(
          context,
          isGuest: _isGuest,
          onRequireLogin: () => _requireLogin(
            'Misafir süresi doldu (2 dk). Devam etmek için giriş yapın veya üye olun.',
          ),
        );
        return;
      case 'harita':
      case 'merkezler':
        _goToTab(MetoTab.merkezler);
        return;
      case 'haklar':
        _goToTab(MetoTab.haklar);
        return;
      case 'kartlar':
        _goToTab(MetoTab.kartlar);
        return;
      case 'mchat':
        await openMchatFlow(
          context,
          isGuest: _isGuest,
          onRequireLogin: () => _requireLogin(
            'Otizm tarama için giriş yapmanız veya üye olmanız gerekiyor.',
          ),
        );
        return;
      case 'cvi':
        await openCviFlow(
          context,
          isGuest: _isGuest,
          onRequireLogin: () => _requireLogin(
            'CVI egzersizi için giriş yapmanız veya üye olmanız gerekiyor.',
          ),
        );
        return;
      case 'cvi2':
        await openCvi2Flow(
          context,
          isGuest: _isGuest,
          onRequireLogin: () => _requireLogin(
            'CVI Egzersizleri-2 için giriş yapmanız veya üye olmanız gerekiyor.',
          ),
        );
        return;
      case 'gelisim':
        await GelisimEtkinlikleriPage.open(
          context,
          adminEmail: widget.user.email,
          isGuest: _isGuest,
          onRequireLogin: () => _requireLogin(
            'Misafir süresi doldu (2 dk). Devam etmek için giriş yapın veya üye olun.',
          ),
        );
        return;
      case 'barkod':
        _goToTab(MetoTab.tarama);
        return;
      case 'taramalar':
      case 'folder':
        await _openMoreMenuGroupSheet(item);
        return;
      case 'puzzle':
        await InAppWebPage.open(
          context,
          title: item.title,
          url: AppScreenConfigStore.instance.urlOrFallback(
            'puzzle',
            puzzleGameUrl,
          ),
          isGuest: _isGuest,
          onRequireLogin: () => _requireLogin(
            'Misafir süresi doldu (2 dk). Devam etmek için giriş yapın veya üye olun.',
          ),
        );
        return;
      case 'boyama':
        final boyamaWeb = AppScreenConfigStore.instance.webUrl('boyama');
        if (boyamaWeb != null) {
          await InAppWebPage.open(
            context,
            title: item.title,
            url: boyamaWeb,
            isGuest: _isGuest,
            onRequireLogin: () => _requireLogin(
              'Misafir süresi doldu (2 dk). Devam etmek için giriş yapın veya üye olun.',
            ),
          );
          return;
        }
        await BoyamaPage.open(
          context,
          title: item.title,
          isGuest: _isGuest,
          onRequireLogin: () => _requireLogin(
            'Misafir süresi doldu (2 dk). Devam etmek için giriş yapın veya üye olun.',
          ),
        );
        return;
      default:
        final recovered = normalizeMoreMenuRoute(item.link);
        if (recovered != null && recovered != (route ?? link)) {
          await _openMoreMenuItem(
            item.copyWith(link: recovered, linkType: 'route'),
          );
          return;
        }
        if (item.link.startsWith('http') || item.link.startsWith('/')) {
          await InAppWebPage.open(
            context,
            title: item.title,
            url: item.link,
            isGuest: _isGuest,
            onRequireLogin: () => _requireLogin(
              'Misafir süresi doldu (2 dk). Devam etmek için giriş yapın veya üye olun.',
            ),
          );
        } else if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(content: Text('Bilinmeyen menü: ${item.link}')),
          );
        }
    }
  }

  /// Alt menü / kaydırma / bildirimlerden sekme değiştir.
  void _goToTab(MetoTab t, {bool animate = true}) {
    if (t != MetoTab.home) {
      _lastExitBackAt = null;
    }
    // Misafir: haklar/kartlar süreye bağlı
    if (_isGuest && (t == MetoTab.haklar || t == MetoTab.kartlar)) {
      unawaited(() async {
        final ok = await _gateTimedTab(t);
        if (!ok || !mounted) return;
        _applyGoToTab(t, animate: animate);
        _armGuestTabTimer(t);
        final key = t == MetoTab.haklar ? 'haklar' : 'kartlar';
        final left = await GuestLimitStore.remainingTimedSeconds(key);
        if (!mounted || left <= 0) return;
        final mins = (left / 60).ceil().clamp(1, 2);
        ScaffoldMessenger.of(context).hideCurrentSnackBar();
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: L10nText(
              'Misafir erişimi: yaklaşık $mins dk. Süre bitince üyelik gerekir.',
            ),
            duration: const Duration(seconds: 2),
          ),
        );
      }());
      return;
    }
    _applyGoToTab(t, animate: animate);
    _armGuestTabTimer(t);
  }

  void _applyGoToTab(MetoTab t, {bool animate = true}) {
    final changed = _activeTab != t || _showMesajlar;
    if (changed) {
      setState(() {
        _showMesajlar = false;
        _activeTab = t;
        persistWebSessionTab(t.name);
        if (t == MetoTab.ilanlar) {
          _ilanlarUnread = 0;
          _newIlanlarCount = 0;
        }
        if (t == MetoTab.forum) {
          _newForumCount = 0;
        }
      });
      if (t == MetoTab.ilanlar) {
        unawaited(FeedSeenStore.markIlanlarSeen());
      }
      if (t == MetoTab.forum) {
        unawaited(FeedSeenStore.markForumSeen());
      }
      if (t != MetoTab.ilanlar && t != MetoTab.forum) {
        unawaited(_refreshFeedDots());
      }
    }
    final page = _swipePageOf(t);
    if (page >= 0 && _tabPageController.hasClients) {
      final current = _tabPageController.page?.round() ?? page;
      if (current != page) {
        _programmaticNavTarget = t;
        // Misafirde animasyon ara sekmelerden geçirip yanlış uyarı verir.
        final useJump = _isGuest || !animate;
        if (useJump) {
          _tabPageController.jumpToPage(page);
          _programmaticNavTarget = null;
        } else {
          unawaited(
            _tabPageController
                .animateToPage(
                  page,
                  duration: const Duration(milliseconds: 280),
                  curve: Curves.easeOutCubic,
                )
                .whenComplete(() {
              if (_programmaticNavTarget == t) {
                _programmaticNavTarget = null;
              }
            }),
          );
        }
      }
    }
    if (t == MetoTab.ilanlar && !_isGuest) {
      unawaited(loadAllIlanlar(
        preferEmail: widget.user.email,
        skipIfFresh: true,
      ).then((_) {
        if (mounted) setState(() {});
      }).catchError((_) {}));
    }
    if (t == MetoTab.forum && !_isGuest) {
      // forum kendi yükler
    }
    if (t != MetoTab.ilanlar && t != MetoTab.forum && !_isGuest) {
      unawaited(_refreshFeedDots());
    }
  }

  void _onTabPageChanged(int index) {
    final t = _tabFromSwipePage(index);
    if (t == null) return;
    if (_activeTab == t) return;

    // Programatik geçişte ara sayfalar (home→haklar iken mesajlar) yok sayılır.
    final target = _programmaticNavTarget;
    if (target != null && t != target) {
      return;
    }
    if (target != null && t == target) {
      _programmaticNavTarget = null;
    }

    if (_isGuest && (t == MetoTab.haklar || t == MetoTab.kartlar)) {
      unawaited(() async {
        final ok = await _gateTimedTab(t);
        if (!ok || !mounted) {
          if (_tabPageController.hasClients) {
            final back = _swipePageOf(_activeTab);
            if (back >= 0) {
              _tabPageController.jumpToPage(back);
            }
          }
          return;
        }
        _finishTabPageChange(t);
        _armGuestTabTimer(t);
      }());
      return;
    }
    _finishTabPageChange(t);
    _armGuestTabTimer(t);
  }

  void _finishTabPageChange(MetoTab t) {
    setState(() {
      _showMesajlar = false;
      _activeTab = t;
      persistWebSessionTab(t.name);
      if (t == MetoTab.ilanlar) {
        _ilanlarUnread = 0;
        _newIlanlarCount = 0;
      }
      if (t == MetoTab.forum) {
        _newForumCount = 0;
      }
    });
    if (t == MetoTab.ilanlar) {
      unawaited(FeedSeenStore.markIlanlarSeen());
      if (!_isGuest) {
        unawaited(loadAllIlanlar(
          preferEmail: widget.user.email,
          skipIfFresh: true,
        ).then((_) {
          if (mounted) setState(() {});
        }).catchError((_) {}));
      }
    }
    if (t == MetoTab.forum) {
      unawaited(FeedSeenStore.markForumSeen());
    }
    if (t != MetoTab.ilanlar && t != MetoTab.forum) {
      unawaited(_refreshFeedDots());
    }
  }

  Future<void> _loadSohbetOzetleri() async {
    unawaited(touchMyPresence());
    final results = await Future.wait([
      loadSohbetOzetleri(widget.user.email),
      loadBildirimler(),
      loadBlockedEmails(forceRefresh: true),
    ]);
    if (!mounted) return;
    final ozetler = results[0] as List<SohbetOzet>;
    final bildirimler = results[1] as List<AppBildirim>;
    final blocked = results[2] as Set<String>;
    final filtered = [
      for (final o in ozetler)
        if (!blocked.contains(o.peerEmail.trim().toLowerCase())) o,
    ];
    final merged = _mergeUnreadFromBildirim(filtered, bildirimler);
    final peers = merged.map((o) => o.peerEmail);
    final onlineAndNames = await Future.wait([
      loadPresenceOnlineMap(peers),
      loadUserDisplayNamesByEmail(peers),
    ]);
    if (!mounted) return;
    setState(() {
      _sohbetOzetleri = merged;
      _bildirimlerInbox = bildirimler;
      _peerOnline = onlineAndNames[0] as Map<String, bool>;
      _peerNames = onlineAndNames[1] as Map<String, String>;
    });
  }

  /// Okunmamış teklif/mesaj bildirimleri de sohbeti okunmadı sayar.
  List<SohbetOzet> _mergeUnreadFromBildirim(
    List<SohbetOzet> ozetler,
    List<AppBildirim> bildirimler,
  ) {
    final byKey = <String, int>{};
    for (final b in bildirimler) {
      if (b.read) continue;
      final key = b.sohbetKey;
      if (key == null || key.isEmpty) continue;
      byKey[key] = (byKey[key] ?? 0) + 1;
    }
    if (byKey.isEmpty) return ozetler;
    return [
      for (final o in ozetler)
        if ((byKey[o.sohbetKey] ?? 0) > o.unreadCount)
          SohbetOzet(
            sohbetKey: o.sohbetKey,
            peerEmail: o.peerEmail,
            lastMsg: o.lastMsg,
            lastTime: o.lastTime,
            unreadCount: byKey[o.sohbetKey]!,
            lastFromPeer: true,
          )
        else
          o,
    ];
  }

  Future<void> _markSohbetThreadOkundu(SohbetOzet o) async {
    await markSohbetMesajlariOkundu(o.sohbetKey);
    // Aynı sohbete ait mesaj bildirimlerini de okundu yap
    final related = _bildirimlerInbox
        .where((b) => !b.read && b.sohbetKey == o.sohbetKey)
        .toList();
    for (final b in related) {
      await markBildirimOkundu(b.id);
    }
    if (!mounted || related.isEmpty) return;
    final ids = related.map((b) => b.id).toSet();
    setState(() {
      _bildirimlerInbox = [
        for (final x in _bildirimlerInbox)
          if (ids.contains(x.id))
            AppBildirim(
              id: x.id,
              ownerEmail: x.ownerEmail,
              actorEmail: x.actorEmail,
              actorName: x.actorName,
              type: x.type,
              title: x.title,
              body: x.body,
              ilanId: x.ilanId,
              sohbetKey: x.sohbetKey,
              read: true,
              createdAt: x.createdAt,
            )
          else
            x,
      ];
    });
  }

  String _notificationNameFor(String peerEmail) {
    final key = peerEmail.trim().toLowerCase();
    for (final b in _bildirimlerInbox) {
      if (b.actorEmail.trim().toLowerCase() == key &&
          b.actorName.trim().isNotEmpty) {
        return b.actorName.trim();
      }
    }
    return '';
  }

  String _peerDisplayName(String peerEmail) {
    final key = peerEmail.trim().toLowerCase();
    return chatPeerDisplayName(
      key,
      profileName: _peerNames[key],
      listingName: posterFullNameForOwner(key),
      notificationName: _notificationNameFor(key),
    );
  }

  void _openSohbet(SohbetOzet o) {
    final display = _peerDisplayName(o.peerEmail);
    final peerKey = o.peerEmail.trim().toLowerCase();
    final kisi = SohbetKisi(
      ad: display,
      avatar: contactAvatarLetter(display),
      avatarColor: MetoColors.primary,
      isOnline: _peerOnline[peerKey] == true,
      peerEmail: o.peerEmail,
    );
    // Sohbet açılır açılmaz okundu — badge anında düşsün
    if (o.hasUnread) {
      setState(() {
        _sohbetOzetleri = [
          for (final x in _sohbetOzetleri)
            if (x.sohbetKey == o.sohbetKey)
              SohbetOzet(
                sohbetKey: x.sohbetKey,
                peerEmail: x.peerEmail,
                lastMsg: x.lastMsg,
                lastTime: x.lastTime,
                unreadCount: 0,
                lastFromPeer: x.lastFromPeer,
              )
            else
              x,
        ];
      });
      _markSohbetThreadOkundu(o);
    }
    Navigator.of(context)
        .push(
      MaterialPageRoute<void>(
        builder: (_) => SohbetPage(
          kisi: kisi,
          myEmail: widget.user.email,
          myDisplayName: _publicDisplayName,
          sohbetKey: o.sohbetKey,
        ),
      ),
    )
        .then((_) {
      _loadSohbetOzetleri();
    });
  }

  Future<bool> _confirmDeleteBildirim(AppBildirim b) async {
    final onay = await showDialog<bool>(
      context: context,
      builder: (dCtx) => AlertDialog(
        title: const L10nText('Bildirimi sil'),
        content: Text(
          b.body.isNotEmpty
              ? '"${scrubEmailsInText(b.body)}" bildirimini silmek istiyor musunuz?'
              : 'Bu bildirimi silmek istiyor musunuz?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dCtx, false),
            child: const L10nText('Vazgeç'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dCtx, true),
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFFEF4444),
            ),
            child: const L10nText('Sil'),
          ),
        ],
      ),
    );
    if (onay != true) return false;
    try {
      await deleteBildirim(b.id);
      if (!mounted) return true;
      setState(() {
        _bildirimlerInbox =
            _bildirimlerInbox.where((x) => x.id != b.id).toList();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: L10nText('Bildirim silindi')),
      );
      return true;
    } catch (e) {
      if (!mounted) return false;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            e.toString().contains('policy') || e.toString().contains('42501')
                ? 'Silme yetkisi yok. bildirimler_delete.sql çalıştırın.'
                : 'Silinemedi: $e',
          ),
        ),
      );
      return false;
    }
  }

  Future<bool> _confirmDeleteAllBildirimler() async {
    final visible =
        _bildirimlerInbox.where((b) => !b.isMesaj).toList(growable: false);
    if (visible.isEmpty) return false;
    final onay = await showDialog<bool>(
      context: context,
      builder: (dCtx) => AlertDialog(
        title: const L10nText('Tüm bildirimleri sil'),
        content: L10nText(
          '${visible.length} bildirim kalıcı olarak silinecek. Emin misiniz?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dCtx, false),
            child: const L10nText('Vazgeç'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dCtx, true),
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFFEF4444),
            ),
            child: const L10nText('Tümünü sil'),
          ),
        ],
      ),
    );
    if (onay != true) return false;
    try {
      await deleteAllBildirimler();
      if (!mounted) return true;
      setState(() {
        _bildirimlerInbox = const [];
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: L10nText('Tüm bildirimler silindi')),
      );
      return true;
    } catch (e) {
      if (!mounted) return false;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            e.toString().contains('policy') || e.toString().contains('42501')
                ? 'Silme yetkisi yok. bildirimler_delete.sql çalıştırın.'
                : 'Silinemedi: $e',
          ),
        ),
      );
      return false;
    }
  }

  Widget _bildirimSwipeDeleteBg({required bool alignStart}) {
    return Container(
      alignment: alignStart ? Alignment.centerLeft : Alignment.centerRight,
      padding: EdgeInsets.only(
        left: alignStart ? 20 : 0,
        right: alignStart ? 0 : 20,
      ),
      decoration: BoxDecoration(
        color: const Color(0xFFEF4444),
        borderRadius: BorderRadius.circular(14),
      ),
      child: const Icon(Icons.delete_outline, color: Colors.white),
    );
  }

  Future<bool> _confirmDeleteSohbet(SohbetOzet o) async {
    final onay = await showDialog<bool>(
      context: context,
      builder: (dCtx) => AlertDialog(
        title: const L10nText('Sohbeti sil'),
        content: L10nText(
          '${_peerDisplayName(o.peerEmail)} ile olan tüm mesajlar silinecek.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dCtx, false),
            child: const L10nText('Vazgeç'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dCtx, true),
            style: FilledButton.styleFrom(
                backgroundColor: const Color(0xFFEF4444)),
            child: const L10nText('Sil'),
          ),
        ],
      ),
    );
    if (onay != true) return false;
    try {
      await deleteSohbet(o.sohbetKey);
      if (!mounted) return true;
      setState(() {
        _sohbetOzetleri =
            _sohbetOzetleri.where((x) => x.sohbetKey != o.sohbetKey).toList();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: L10nText('Sohbet silindi')),
      );
      return true;
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              e.toString().contains('policy') || e.toString().contains('42501')
                  ? 'Silme yetkisi yok. sohbet_mesajlari_delete.sql çalıştırın.'
                  : 'Silinemedi: $e',
            ),
          ),
        );
      }
      return false;
    }
  }

  Future<void> _openBildirimInbox() async {
    if (_isGuest) {
      _requireLogin(kGuestMemberRequiredMessage);
      return;
    }
    await _loadSohbetOzetleri();
    if (!mounted) return;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (context, setModalState) {
            final list =
                _bildirimlerInbox.where((b) => !b.isMesaj).toList();
            final unread = list.where((b) => !b.read).length;
            return DraggableScrollableSheet(
              initialChildSize: 0.72,
              minChildSize: 0.45,
              maxChildSize: 0.94,
              builder: (context, scrollController) {
                return Container(
                  decoration: BoxDecoration(
                    color: MetoColors.card,
                    borderRadius:
                        BorderRadius.vertical(top: Radius.circular(20)),
                  ),
                  child: Column(
                    children: [
                      const SizedBox(height: 10),
                      Container(
                        width: 40,
                        height: 4,
                        decoration: BoxDecoration(
                          color: MetoColors.border,
                          borderRadius: BorderRadius.circular(99),
                        ),
                      ),
                      Padding(
                        padding: const EdgeInsets.fromLTRB(16, 14, 8, 8),
                        child: Row(
                          children: [
                            const Expanded(
                              child: L10nText(
                                'Bildirimler',
                                style: TextStyle(
                                  fontSize: 18,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                            ),
                            if (unread > 0)
                              TextButton(
                                onPressed: () async {
                                  await markAllBildirimlerOkundu();
                                  await _loadSohbetOzetleri();
                                  if (mounted) setState(() {});
                                  setModalState(() {});
                                },
                                child: const L10nText('Tümünü okundu'),
                              ),
                            IconButton(
                              onPressed: () => Navigator.pop(ctx),
                              icon: const Icon(Icons.close),
                            ),
                          ],
                        ),
                      ),
                      Expanded(
                        child: list.isEmpty
                            ? Center(
                                child: Padding(
                                  padding: EdgeInsets.all(24),
                                  child: L10nText(
                                    'Henüz bildiriminiz yok.',
                                    style:
                                        TextStyle(color: MetoColors.mutedFg),
                                  ),
                                ),
                              )
                            : ListView.separated(
                                controller: scrollController,
                                padding:
                                    const EdgeInsets.fromLTRB(12, 0, 12, 12),
                                itemCount: list.length,
                                separatorBuilder: (_, __) =>
                                    const SizedBox(height: 8),
                                itemBuilder: (context, i) {
                                  final b = list[i];
                                  return Dismissible(
                                    key: ValueKey('bell_bildirim_${b.id}'),
                                    direction: DismissDirection.endToStart,
                                    background: _bildirimSwipeDeleteBg(
                                      alignStart: false,
                                    ),
                                    confirmDismiss: (_) async {
                                      final ok =
                                          await _confirmDeleteBildirim(b);
                                      if (ok) setModalState(() {});
                                      return ok;
                                    },
                                    child: Material(
                                      color: b.read
                                          ? MetoColors.background
                                          : (MetoColors.geceModu
                                              ? const Color(0xFF3A2A1A)
                                              : const Color(0xFFFFF7ED)),
                                      borderRadius: BorderRadius.circular(14),
                                      child: ListTile(
                                        onTap: () async {
                                          Navigator.pop(ctx);
                                          await _openBildirim(b);
                                        },
                                        shape: RoundedRectangleBorder(
                                          borderRadius:
                                              BorderRadius.circular(14),
                                          side: BorderSide(
                                            color: b.read
                                                ? MetoColors.border
                                                : (MetoColors.geceModu
                                                    ? const Color(0xFF7F4A2A)
                                                    : const Color(0xFFFDBA74)),
                                          ),
                                        ),
                                        leading: CircleAvatar(
                                          backgroundColor: b.read
                                              ? MetoColors.muted
                                              : (b.isForumLike
                                                  ? const Color(0xFFEC4899)
                                                  : b.isForumFollow
                                                      ? const Color(
                                                          0xFF2563EB)
                                                      : b.isForum
                                                          ? const Color(
                                                              0xFF7C3AED)
                                                          : b.isEtkinlikOneri
                                                              ? const Color(
                                                                  0xFFEA580C)
                                                              : b.isKredi
                                                              ? const Color(
                                                                  0xFF16A34A)
                                                              : b.isGorus
                                                                  ? const Color(
                                                                      0xFF0EA5E9)
                                                                  : const Color(
                                                                      0xFFEF4444)),
                                          child: Icon(
                                            b.isForumLike
                                                ? Icons.favorite
                                                : b.isForumFollow
                                                    ? Icons
                                                        .notifications_active
                                                    : b.isForumReply
                                                        ? Icons.reply
                                                        : b.isForum
                                                            ? Icons
                                                                .forum_outlined
                                                            : b.isEtkinlikOneri
                                                                ? Icons
                                                                    .event_available_outlined
                                                                : b.isKredi
                                                                ? Icons
                                                                    .payments_outlined
                                                                : b.isGorus
                                                                    ? Icons
                                                                        .feedback_outlined
                                                                    : Icons
                                                                        .campaign_outlined,
                                            color: b.read
                                                ? MetoColors.mutedFg
                                                : Colors.white,
                                            size: 18,
                                          ),
                                        ),
                                        title: L10nText(
                                          b.title,
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(
                                            fontSize: 14,
                                            fontWeight: FontWeight.w800,
                                          ),
                                        ),
                                        subtitle: L10nText(
                                          b.body,
                                          maxLines: 2,
                                          overflow: TextOverflow.ellipsis,
                                          style: const TextStyle(fontSize: 12),
                                        ),
                                        trailing: b.read
                                            ? null
                                            : Container(
                                                width: 8,
                                                height: 8,
                                                decoration:
                                                    const BoxDecoration(
                                                  color: Color(0xFFEF4444),
                                                  shape: BoxShape.circle,
                                                ),
                                              ),
                                      ),
                                    ),
                                  );
                                },
                              ),
                      ),
                      if (list.isNotEmpty)
                        SafeArea(
                          top: false,
                          child: Padding(
                            padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
                            child: SizedBox(
                              width: double.infinity,
                              child: OutlinedButton.icon(
                                onPressed: () async {
                                  final ok =
                                      await _confirmDeleteAllBildirimler();
                                  if (ok) setModalState(() {});
                                },
                                style: OutlinedButton.styleFrom(
                                  foregroundColor: const Color(0xFFEF4444),
                                  side: const BorderSide(
                                    color: Color(0xFFEF4444),
                                  ),
                                  padding: const EdgeInsets.symmetric(
                                    vertical: 12,
                                  ),
                                ),
                                icon: const Icon(Icons.delete_outline),
                                label: const L10nText(
                                  'Tüm bildirimleri sil',
                                  style: TextStyle(
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                );
              },
            );
          },
        );
      },
    );
    if (mounted) setState(() {});
  }

  void _listenPushOpens() {
    if (_isGuest) return;
    // Background / foreground tap → aynı merkezi open
    _pushOpenSub = PushNotificationService.instance.onOpenedData.listen((data) {
      if (!mounted || data.isEmpty) return;
      _openPushData(data);
    });
    // Terminated: Navigator hazır (post-frame) sonra getInitialMessage
    WidgetsBinding.instance.addPostFrameCallback((_) {
      unawaited(_consumeColdStartPush());
    });
  }

  Future<void> _consumeColdStartPush() async {
    if (!mounted || _isGuest) return;
    // Shell öncesi yerel tap (pending) veya terminated FCM/local launch.
    final pending = PushNotificationService.instance.takePendingOpenData();
    final initial =
        await PushNotificationService.instance.consumeInitialMessage();
    final data =
        (pending != null && pending.isNotEmpty) ? pending : initial;
    if (data == null || data.isEmpty) return;
    if (!mounted) {
      PushNotificationService.instance.restorePendingOpenData(data);
      return;
    }
    _openPushData(data);
  }

  void _openPushData(Map<String, String> data) {
    if (_isGuest || !mounted || data.isEmpty) return;
    try {
      final type = PushOpenRouter.typeOf(data);
      final id = PushOpenRouter.parseId(data);
      if (PushOpenRouter.requiresPositiveId(type) && id == null) {
        // Geçersiz/eksik id → ana sayfada kal, çökme yok
        return;
      }
      // Uygulama arka plandayken üstte açık bir sayfa/diyalog kalmış olabilir
      // (sohbet, ilan detayı, alt sayfa…). Forum/ilan yönlendirmesi sekme
      // değiştirdiği için o sayfanın altında kalıp görünmüyordu; önce kapat.
      final nav = Navigator.of(context);
      if (nav.canPop()) {
        nav.popUntil((route) => route.isFirst);
      }
      final sohbetKey = (data['sohbet_key'] ?? '').trim();
      var actorEmail = (data['actor_email'] ?? '').trim().toLowerCase();

      if (type == 'etkinlik_oneri') {
        unawaited(
          EtkinliklerPage.open(
            context,
            userEmail: widget.user.email,
            openPending: true,
          ),
        );
        return;
      }

      if (type == 'uzman_onay') {
        unawaited(
          AdminUzmanCvPage.open(
            context,
            adminEmail: widget.user.email,
          ),
        );
        return;
      }

      if (type == 'uzman_kosesi') {
        final ownerId = (data['owner_id'] ?? '').trim();
        final ownerEmail = (data['owner_email'] ?? '').trim();
        unawaited(
          UzmanKosesCvDetailPage.open(
            context,
            ownerId: ownerId.isEmpty ? null : ownerId,
            ownerEmail: ownerEmail.isEmpty ? null : ownerEmail,
          ),
        );
        return;
      }

      if (type == 'kampanya') {
        unawaited(
          KampanyalarPage.open(context, userEmail: widget.user.email),
        );
        return;
      }
      if (type == 'etkinlik') {
        unawaited(
          EtkinliklerPage.open(context, userEmail: widget.user.email),
        );
        return;
      }
      if (type == 'gezi') {
        unawaited(
          GeziRehberiPage.open(context, userEmail: widget.user.email),
        );
        return;
      }
      if (type == 'kariyer') {
        unawaited(
          EngelsizKariyerPage.open(context, userEmail: widget.user.email),
        );
        return;
      }
      if (type == 'uzman') {
        unawaited(
          UzmanKosesPage.open(
            context,
            userEmail: widget.user.email,
            viewMode: UzmanKosesViewMode.uzmanOnly,
          ),
        );
        return;
      }
      if (type == 'kurum_ilan') {
        unawaited(
          UzmanKosesPage.open(
            context,
            userEmail: widget.user.email,
            viewMode: UzmanKosesViewMode.kurumOnly,
          ),
        );
        return;
      }

      if (type == 'duyuru' || type == 'haber') {
        unawaited(
          openDuyuruFromPush(context, userEmail: widget.user.email, id: id),
        );
        return;
      }
      if (type == 'gelisim') {
        unawaited(
          GelisimEtkinlikleriPage.open(
            context,
            adminEmail: widget.user.email,
            isGuest: _isGuest,
          ),
        );
        return;
      }

      if (type == kDidYouKnowType || type == 'did_you_know') {
        final text = (data['text'] ?? data['body'] ?? '').trim();
        if (text.isEmpty) return;
        unawaited(_showDidYouKnow(text));
        return;
      }

      if (type.startsWith('forum')) {
        setState(() {
          _showMesajlar = false;
          _showBildirimler = false;
          _showProfilPanel = false;
          _openForumPostId = id;
          _openForumCommentId = parseForumCommentRef(sohbetKey);
          _openForumToken++;
        });
        _goToTab(MetoTab.forum);
        return;
      }

      if (type == 'mesaj' || type == 'teklif') {
        if (actorEmail.isEmpty && sohbetKey.contains('|')) {
          final me = widget.user.email.trim().toLowerCase();
          for (final part in sohbetKey.split('|')) {
            final e = part.trim().toLowerCase();
            if (e.isNotEmpty && e != me) {
              actorEmail = e;
              break;
            }
          }
        }
        if (actorEmail.isEmpty) {
          _openMesajlar();
          return;
        }
        final name = _peerDisplayName(actorEmail);
        final kisi = SohbetKisi(
          ad: name,
          avatar: contactAvatarLetter(name),
          avatarColor: MetoColors.primary,
          isOnline: _peerOnline[actorEmail] == true,
          peerEmail: actorEmail,
          ilanId: id,
        );
        Navigator.of(context)
            .push(
          MaterialPageRoute<void>(
            builder: (_) => SohbetPage(
              kisi: kisi,
              myEmail: widget.user.email,
              myDisplayName: _publicDisplayName,
              sohbetKey: sohbetKey.isEmpty ? null : sohbetKey,
            ),
          ),
        )
            .then((_) {
          if (sohbetKey.isNotEmpty) {
            markSohbetMesajlariOkundu(sohbetKey);
          }
          _loadSohbetOzetleri();
        });
        return;
      }

      if (type == 'ilan' || type == 'ilan_destek') {
        var kind = (data['kind'] ?? '').trim();
        if (kind.isEmpty && sohbetKey.contains(':')) {
          kind = sohbetKey.split(':').first.trim();
        }
        _openIlanDetay(kind: kind.isEmpty ? 'uzman' : kind, id: id!);
      }
    } catch (e, st) {
      debugPrint('Push open hata: $e\n$st');
    }
  }

  Future<void> _showDidYouKnow(String text) async {
    if (!mounted) return;
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const L10nText(kDidYouKnowTitle),
        content: SingleChildScrollView(
          child: Text(text),
        ),
        actions: [
          FilledButton(
            onPressed: () => Navigator.pop(ctx),
            child: const L10nText('Tamam'),
          ),
        ],
      ),
    );
  }

  Future<void> _openBildirim(AppBildirim b) async {
    if (!b.read) {
      await markBildirimOkundu(b.id);
      if (mounted) {
        setState(() {
          _bildirimlerInbox = [
            for (final x in _bildirimlerInbox)
              if (x.id == b.id)
                AppBildirim(
                  id: x.id,
                  ownerEmail: x.ownerEmail,
                  actorEmail: x.actorEmail,
                  actorName: x.actorName,
                  type: x.type,
                  title: x.title,
                  body: x.body,
                  ilanId: x.ilanId,
                  sohbetKey: x.sohbetKey,
                  read: true,
                  createdAt: x.createdAt,
                )
              else
                x,
          ];
        });
      }
    }

    if (b.type == 'ilan_destek' && (b.ilanId ?? 0) > 0) {
      if (!mounted) return;
      final key = (b.sohbetKey ?? '').trim();
      final kind = key.contains(':') ? key.split(':').first.trim() : '';
      _openIlanDetay(kind: kind.isEmpty ? 'uzman' : kind, id: b.ilanId!);
      return;
    }

    if (b.isEtkinlikOneri) {
      if (!mounted) return;
      await EtkinliklerPage.open(
        context,
        userEmail: widget.user.email,
        openPending: true,
      );
      return;
    }

    if (b.isUzmanOnay) {
      if (!mounted) return;
      await AdminUzmanCvPage.open(
        context,
        adminEmail: widget.user.email,
      );
      return;
    }

    if (b.type == 'uzman_kosesi') {
      if (!mounted) return;
      final key = (b.sohbetKey ?? '').trim();
      final byEmail = key.contains('@');
      await UzmanKosesCvDetailPage.open(
        context,
        ownerId: byEmail || key.isEmpty ? null : key,
        ownerEmail: byEmail ? key : null,
      );
      return;
    }

    if (b.type == 'kampanya') {
      if (!mounted) return;
      await KampanyalarPage.open(context, userEmail: widget.user.email);
      return;
    }
    if (b.type == 'etkinlik') {
      if (!mounted) return;
      await EtkinliklerPage.open(context, userEmail: widget.user.email);
      return;
    }
    if (b.type == 'gezi') {
      if (!mounted) return;
      await GeziRehberiPage.open(context, userEmail: widget.user.email);
      return;
    }
    if (b.type == 'kariyer') {
      if (!mounted) return;
      await EngelsizKariyerPage.open(context, userEmail: widget.user.email);
      return;
    }
    if (b.type == 'uzman') {
      if (!mounted) return;
      await UzmanKosesPage.open(
        context,
        userEmail: widget.user.email,
        viewMode: UzmanKosesViewMode.uzmanOnly,
      );
      return;
    }
    if (b.type == 'kurum_ilan') {
      if (!mounted) return;
      await UzmanKosesPage.open(
        context,
        userEmail: widget.user.email,
        viewMode: UzmanKosesViewMode.kurumOnly,
      );
      return;
    }

    if (b.isGorus || b.isKredi) {
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: L10nText(b.title),
          content: SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  _peerDisplayName(b.actorEmail),
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: MetoColors.mutedFg,
                  ),
                ),
                const SizedBox(height: 12),
                Text(
                  scrubEmailsInText(b.body),
                  style: const TextStyle(fontSize: 14, height: 1.4),
                ),
              ],
            ),
          ),
          actions: [
            if (b.actorEmail.isNotEmpty)
              TextButton(
                onPressed: () {
                  Navigator.pop(ctx);
                  final name = _peerDisplayName(b.actorEmail);
                  final kisi = SohbetKisi(
                    ad: name,
                    avatar: contactAvatarLetter(name),
                    avatarColor: MetoColors.primary,
                    isOnline:
                        _peerOnline[b.actorEmail.trim().toLowerCase()] == true,
                    peerEmail: b.actorEmail,
                  );
                  Navigator.of(context).push(
                    MaterialPageRoute<void>(
                      builder: (_) => SohbetPage(
                        kisi: kisi,
                        myEmail: widget.user.email,
                        myDisplayName: _publicDisplayName,
                      ),
                    ),
                  );
                },
                child: const L10nText('Yanıtla'),
              ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx),
              child: const L10nText('Tamam'),
            ),
          ],
        ),
      );
      return;
    }

    if (b.isForum) {
      if (!mounted) return;
      final postId = b.forumPostId;
      final commentId = b.forumCommentId;
      if (postId != null && postId > 0) {
        setState(() {
          _openForumPostId = postId;
          _openForumCommentId = commentId;
          _openForumToken++;
        });
      }
      _goToTab(MetoTab.forum);
      return;
    }

    final name = _peerDisplayName(b.actorEmail);
    final kisi = SohbetKisi(
      ad: name,
      avatar: contactAvatarLetter(name),
      avatarColor: MetoColors.primary,
      isOnline:
          _peerOnline[b.actorEmail.trim().toLowerCase()] == true,
      peerEmail: b.actorEmail,
      ilanId: b.ilanId,
    );
    if (!mounted) return;
    Navigator.of(context)
        .push(
      MaterialPageRoute<void>(
        builder: (_) => SohbetPage(
          kisi: kisi,
          myEmail: widget.user.email,
          myDisplayName: _publicDisplayName,
          sohbetKey: (b.sohbetKey != null && b.sohbetKey!.isNotEmpty)
              ? b.sohbetKey
              : null,
        ),
      ),
    )
        .then((_) {
      if (b.sohbetKey != null && b.sohbetKey!.isNotEmpty) {
        markSohbetMesajlariOkundu(b.sohbetKey!);
      }
      _loadSohbetOzetleri();
    });
  }

  Widget _buildMesajlarPage() {
    final list = _sohbetOzetleri;
    final empty = list.isEmpty;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(8, 12, 16, 8),
          child: Row(
            children: [
              IconButton(
                tooltip: S.auto('Geri'),
                onPressed: _closeMesajlar,
                style: IconButton.styleFrom(backgroundColor: MetoColors.muted),
                icon: const Icon(Icons.arrow_back, size: 18),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: L10nText(
                  'Mesajlarım',
                  style: TextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.w800,
                    color: MetoColors.foreground,
                  ),
                ),
              ),
              if (isAppAdmin(widget.user.email))
                Container(
                  margin: const EdgeInsets.only(right: 8),
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: MetoColors.primary,
                    borderRadius: BorderRadius.circular(99),
                  ),
                  child: const L10nText(
                    'Admin',
                    style: TextStyle(
                      color: Colors.white,
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
              IconButton(
                tooltip: S.auto('Yenile'),
                onPressed: _loadSohbetOzetleri,
                icon: Icon(Icons.refresh, color: MetoColors.primary),
              ),
            ],
          ),
        ),
        Expanded(
          child: empty
              ? Center(
                  child: Padding(
                    padding: EdgeInsets.all(32),
                    child: L10nText(
                      'Henüz mesajınız yok.\nBir ilana teklif vererek sohbet başlatabilirsiniz.',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: 14,
                        color: MetoColors.mutedFg,
                        height: 1.4,
                      ),
                    ),
                  ),
                )
              : RefreshIndicator(
                  color: MetoColors.primary,
                  onRefresh: _loadSohbetOzetleri,
                  child: ListView.separated(
                    padding: const EdgeInsets.fromLTRB(12, 0, 12, 24),
                    itemCount: list.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 8),
                    itemBuilder: (context, i) {
                      final o = list[i];
                      return Dismissible(
                        key: ValueKey(o.sohbetKey),
                        direction: DismissDirection.endToStart,
                        background: Container(
                          alignment: Alignment.centerRight,
                          padding: const EdgeInsets.only(right: 20),
                          decoration: BoxDecoration(
                            color: const Color(0xFFEF4444),
                            borderRadius: BorderRadius.circular(14),
                          ),
                          child: const Icon(Icons.delete_outline,
                              color: Colors.white),
                        ),
                        confirmDismiss: (_) => _confirmDeleteSohbet(o),
                        child: Material(
                          color: o.hasUnread
                              ? MetoColors.selectedBg
                              : MetoColors.card,
                          borderRadius: BorderRadius.circular(14),
                          child: InkWell(
                            onTap: () => _openSohbet(o),
                            onLongPress: () {
                              final peer = o.peerEmail.trim().toLowerCase();
                              if (!peer.contains('@')) return;
                              showUserSafetySheet(
                                context,
                                targetEmail: peer,
                                targetDisplayName: _peerDisplayName(peer),
                                contextLabel: 'mesajlar',
                                onBlocked: () => _loadSohbetOzetleri(),
                              );
                            },
                            borderRadius: BorderRadius.circular(14),
                            child: Container(
                              padding:
                                  const EdgeInsets.fromLTRB(12, 12, 12, 12),
                              decoration: BoxDecoration(
                                borderRadius: BorderRadius.circular(14),
                                border: Border.all(
                                  color: o.hasUnread
                                      ? MetoColors.primary
                                      : MetoColors.border,
                                  width: o.hasUnread ? 2 : 1,
                                ),
                              ),
                              child: Row(
                                children: [
                                  Stack(
                                    clipBehavior: Clip.none,
                                    children: [
                                      CircleAvatar(
                                        backgroundColor: o.hasUnread
                                            ? MetoColors.primary
                                            : MetoColors.primary
                                                .withValues(alpha: 0.75),
                                        child: Text(
                                          contactAvatarLetter(
                                            _peerDisplayName(o.peerEmail),
                                          ),
                                          style: const TextStyle(
                                            color: Colors.white,
                                            fontWeight: FontWeight.w800,
                                          ),
                                        ),
                                      ),
                                      Positioned(
                                        right: -1,
                                        bottom: -1,
                                        child: Container(
                                          width: 12,
                                          height: 12,
                                          decoration: BoxDecoration(
                                            color: (_peerOnline[o.peerEmail
                                                        .trim()
                                                        .toLowerCase()] ==
                                                    true)
                                                ? const Color(0xFF22C55E)
                                                : const Color(0xFFEF4444),
                                            shape: BoxShape.circle,
                                            border: Border.all(
                                              color: Colors.white,
                                              width: 2,
                                            ),
                                          ),
                                        ),
                                      ),
                                    ],
                                  ),
                                  const SizedBox(width: 12),
                                  Expanded(
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          _peerDisplayName(o.peerEmail),
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(
                                            fontSize: 14,
                                            fontWeight: o.hasUnread
                                                ? FontWeight.w900
                                                : FontWeight.w500,
                                            color: o.hasUnread
                                                ? const Color(0xFF111827)
                                                : MetoColors.mutedFg,
                                          ),
                                        ),
                                        const SizedBox(height: 3),
                                        Text(
                                          scrubEmailsInText(o.lastMsg),
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: TextStyle(
                                            fontSize: 13,
                                            fontWeight: o.hasUnread
                                                ? FontWeight.w800
                                                : FontWeight.w400,
                                            color: o.hasUnread
                                                ? const Color(0xFF111827)
                                                : MetoColors.mutedFg,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Column(
                                    mainAxisAlignment:
                                        MainAxisAlignment.center,
                                    crossAxisAlignment:
                                        CrossAxisAlignment.end,
                                    children: [
                                      L10nText(
                                        '${o.lastTime.toLocal().hour.toString().padLeft(2, '0')}:${o.lastTime.toLocal().minute.toString().padLeft(2, '0')}',
                                        style: TextStyle(
                                          fontSize: 11,
                                          fontWeight: o.hasUnread
                                              ? FontWeight.w800
                                              : FontWeight.w400,
                                          color: o.hasUnread
                                              ? MetoColors.primary
                                              : MetoColors.mutedFg,
                                        ),
                                      ),
                                      if (o.hasUnread) ...[
                                        const SizedBox(height: 6),
                                        Container(
                                          constraints: const BoxConstraints(
                                            minWidth: 20,
                                            minHeight: 20,
                                          ),
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 6,
                                            vertical: 2,
                                          ),
                                          decoration: BoxDecoration(
                                            color: MetoColors.primary,
                                            borderRadius:
                                                BorderRadius.circular(99),
                                          ),
                                          alignment: Alignment.center,
                                          child: Text(
                                            o.unreadCount > 99
                                                ? '99+'
                                                : '${o.unreadCount.clamp(1, 99)}',
                                            style: const TextStyle(
                                              color: Colors.white,
                                              fontSize: 11,
                                              fontWeight: FontWeight.w900,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ],
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      );
                    },
                  ),
                ),
        ),
      ],
    );
  }

  Future<void> _loadUserCloud() async {
    final cloud = await loadUserCloudProfile(widget.user.email);
    if (!mounted) return;
    setState(() {
      _kullaniciProfil = cloud.profil;
      _cocukProfil = cloud.cocuk;
      _profilFoto = sanitizeProfilFotoUrl(cloud.photoData);
      cacheOwnUserPhoto(widget.user.email, _profilFoto);
      _favoriler = cloud.favorites;
      _bildirimler = cloud.notifications;
    });
    unawaited(
      PushNotificationService.instance.syncTopics(cloud.notifications),
    );
    unawaited(PushNotificationService.instance.registerTokenWithServer());
  }

  Future<void> _loadIlanlarVeFoto() async {
    try {
      await loadAllIlanlar(preferEmail: widget.user.email);
    } catch (_) {}
    // Foto _loadUserCloud ile gelir; burada sadece ilanları yenile.
    if (!mounted) return;
    setState(() {});
  }

  Future<void> _persistIlanlar() async {
    try {
      await loadAllIlanlar(preferEmail: widget.user.email);
    } catch (_) {}
    if (mounted) setState(() {});
  }

  Uint8List? get _profilFotoBytes {
    final raw = _profilFoto;
    if (raw == null || raw.isEmpty) return null;
    if (isProfilFotoUrl(raw)) return null;
    try {
      var data = raw;
      if (data.contains(',')) data = data.split(',').last;
      return Uint8List.fromList(base64Decode(data));
    } catch (_) {
      return null;
    }
  }

  ImageProvider? get _profilFotoProvider {
    if (isProfilFotoUrl(_profilFoto)) {
      return NetworkImage(_profilFoto!.trim());
    }
    final bytes = _profilFotoBytes;
    if (bytes != null && bytes.isNotEmpty) return MemoryImage(bytes);
    return null;
  }

  Future<void> _pickProfilFoto() async {
    if (_isGuest) {
      _requireLogin('Profil fotoğrafı eklemek için giriş yapın.');
      return;
    }
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      backgroundColor: Colors.transparent,
      builder: (ctx) => SafeArea(
        child: Container(
          margin: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: MetoColors.card,
            borderRadius: BorderRadius.circular(16),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Padding(
                padding: EdgeInsets.fromLTRB(16, 16, 16, 8),
                child: L10nText(
                  'Profil fotoğrafı (1 adet)',
                  style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15),
                ),
              ),
              ListTile(
                leading: Icon(
                  Icons.photo_library_outlined,
                  color: MetoColors.primary,
                ),
                title: const L10nText('Galeriden seç'),
                onTap: () => Navigator.pop(ctx, ImageSource.gallery),
              ),
              ListTile(
                leading: Icon(
                  Icons.photo_camera_outlined,
                  color: MetoColors.primary,
                ),
                title: const L10nText('Kamerayla çek'),
                onTap: () => Navigator.pop(ctx, ImageSource.camera),
              ),
              TextButton(
                onPressed: () => Navigator.pop(ctx),
                child: const L10nText('Vazgeç'),
              ),
              const SizedBox(height: 8),
            ],
          ),
        ),
      ),
    );
    if (source == null || !mounted) return;
    try {
      final file = await ImagePicker().pickImage(
        source: source,
        maxWidth: 1400,
        maxHeight: 1400,
        imageQuality: 85,
      );
      if (file == null) return;
      final raw = await file.readAsBytes();
      if (raw.isEmpty) throw StateError('Boş görsel seçildi.');
      // İlanlarla aynı sıkıştırma; DB’ye dosya değil R2 URL yazılır.
      final optimized = await ImageOptimizeService.forListing(raw);
      final url = await R2StorageService.uploadBytes(
        bytes: optimized.bytes,
        fileName: optimized.fileName,
        contentType: optimized.contentType,
      );
      final safe = sanitizeProfilFotoUrl(url);
      if (safe == null) {
        throw StateError('Fotoğraf adresi alınamadı. Tekrar deneyin.');
      }
      await upsertUserCloudProfile(
        email: widget.user.email,
        photoData: safe,
      );
      await saveProfilFoto(widget.user.email, safe);
      cacheOwnUserPhoto(widget.user.email, safe);
      if (!mounted) return;
      setState(() => _profilFoto = safe);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: L10nText('Profil fotoğrafı kaydedildi ✅')),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: L10nText(
            e.toString().replaceFirst('Bad state: ', ''),
          ),
        ),
      );
    }
  }

  /// Admin: kurum iş ilanı görselinden OCR ile form taslağı açar.
  Future<void> _openIlanGorselOlustur() async {
    if (!isAppAdmin(widget.user.email)) return;
    var dialogShown = false;
    try {
      final taslak = await pickUploadAndOkuKurumIlanGorseli(
        context,
        onBeforeOcr: () {
          if (!mounted) return;
          dialogShown = true;
          showDialog<void>(
            context: context,
            barrierDismissible: false,
            builder: (ctx) => const PopScope(
              canPop: false,
              child: AlertDialog(
                content: Row(
                  children: [
                    SizedBox(
                      width: 28,
                      height: 28,
                      child: CircularProgressIndicator(strokeWidth: 2.5),
                    ),
                    SizedBox(width: 16),
                    Expanded(child: L10nText('Görsel okunuyor…')),
                  ],
                ),
              ),
            ),
          );
        },
      );
      if (!mounted) return;
      if (dialogShown) {
        Navigator.of(context, rootNavigator: true).pop();
        dialogShown = false;
      }
      if (taslak == null) return;

      await UzmanKosesKurumIlanFormPage.open(
        context,
        userEmail: widget.user.email,
        taslak: taslak,
      );
    } catch (e) {
      if (mounted && dialogShown) {
        Navigator.of(context, rootNavigator: true).pop();
      }
      if (!mounted) return;
      final msg = e.toString().replaceFirst('Bad state: ', '').replaceFirst(
            'StateError: ',
            '',
          );
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
    }
  }

  Future<void> _removeProfilFoto() async {
    await upsertUserCloudProfile(
      email: widget.user.email,
      clearPhoto: true,
    );
    await clearProfilFoto(widget.user.email);
    if (!mounted) return;
    setState(() => _profilFoto = null);
  }

  Future<void> _loadKredi() async {
    final prefs = await SharedPreferences.getInstance();
    final snap = await loadUserKredi(
      email: widget.user.email,
      userType: widget.user.userType,
    );
    if (mounted) {
      final market = await loadIyilikMarketPuan(email: widget.user.email);
      if (!mounted) return;
      setState(() {
        _userKredi = snap.balance;
        _iyilikMarketPuan = market;
        _krediHosBonusGosterildi = _isProf
            ? (prefs.getBool(_welcomeDismissKey) ?? false)
            : true;
      });
    }

  }

  bool _roleSwitching = false;

  Future<void> _switchRole(String role) async {
    final next = role.trim().toLowerCase();
    if (next != 'aile' && next != 'uzman' && next != 'bakici') return;
    if (next == _role || _roleSwitching) return;
    // Destek Veren: uzman ve bakıcı aynı görünür rol; birbirine çevirme.
    if (next == 'uzman' && (_role == 'uzman' || _role == 'bakici')) return;

    setState(() => _roleSwitching = true);
    try {
      final user = Supabase.instance.client.auth.currentUser;
      final meta = <String, dynamic>{
        ...?user?.userMetadata,
        'user_type': next,
      };
      if (next == 'bakici') {
        meta['uzmanlik'] = meta['uzmanlik'] ?? 'Bakıcı';
      }
      await Supabase.instance.client.auth.updateUser(
        UserAttributes(data: meta),
      );
      try {
        await Supabase.instance.client.auth.refreshSession();
      } catch (_) {}

      final updated = widget.user.copyWith(userType: next);
      widget.onUserChanged?.call(updated);

      // Aynı e-posta = aynı kredi havuzu (uzman ↔ bakıcı bağlı)
      await _loadKredi();

      if (!mounted) return;
      final label = next == 'aile' ? 'Destek Arayan' : 'Destek Veren';
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            next == 'aile'
                ? 'Rol: $label. İlan paylaşabilirsiniz; yalnızca 2. el ilanlarına ücretsiz iletişim kurabilirsiniz.'
                : 'Rol: $label. İlan paylaşmak için Destek Arayan rolüne geçmeniz gerekir · uzman/bakıcı ilanlarına teklifte 1 puan düşer',
          ),
        ),
      );
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: L10nText('Rol değiştirilemedi: $e')),
      );
    } finally {
      if (mounted) setState(() => _roleSwitching = false);
    }
  }

  Widget _buildRoleSwitcher() {
    const roles = <(String, String, String)>[
      ('aile', '🙋', 'Destek Arayan'),
      ('uzman', '🤝', 'Destek Veren'),
    ];
    bool selectedFor(String roleKey) => roleKey == 'aile'
        ? _role == 'aile'
        : _role == 'uzman' || _role == 'bakici';
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: MetoColors.muted,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: MetoColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          L10nText(
            'Hesap rolü',
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w800,
              color: MetoColors.mutedFg,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            _role == 'aile'
                ? 'İlan paylaşabilirsiniz. Yalnızca 2. el ilanlarına ücretsiz iletişim kurabilirsiniz; uzman/bakıcı ilanlarına teklif için Destek Veren rolüne geçin.'
                : 'İlan paylaşmak için Destek Arayan rolüne geçin. Uzman ve bakıcı ilanlarına teklifte 1 puan düşer.',
            style: TextStyle(
              fontSize: 11,
              color: MetoColors.mutedFg.withValues(alpha: 0.95),
              height: 1.35,
            ),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              for (final r in roles) ...[
                if (r.$1 != roles.first.$1) const SizedBox(width: 8),
                Expanded(
                  child: Material(
                    color: selectedFor(r.$1)
                        ? MetoColors.primary
                        : MetoColors.card,
                    borderRadius: BorderRadius.circular(12),
                    child: InkWell(
                      onTap: _roleSwitching ? null : () => _switchRole(r.$1),
                      borderRadius: BorderRadius.circular(12),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          vertical: 10,
                          horizontal: 4,
                        ),
                        child: Column(
                          children: [
                            Text(r.$2, style: const TextStyle(fontSize: 18)),
                            const SizedBox(height: 4),
                            Text(
                              r.$3,
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w800,
                                color: selectedFor(r.$1)
                                    ? Colors.white
                                    : MetoColors.foreground,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ],
          ),
          if (_roleSwitching) ...[
            const SizedBox(height: 10),
            const LinearProgressIndicator(minHeight: 2),
          ],
        ],
      ),
    );
  }

  Future<void> _saveKredi() async {
    await saveUserKredi(
      email: widget.user.email,
      balance: _userKredi,
      welcomeGiftGiven: true,
    );
  }

  /// Teklif için 1 kredi düş (buluta yazar).
  Future<bool> _harcaBirKredi() async {
    final next = await spendOneKredi(email: widget.user.email);
    if (next == null) return false;
    if (mounted) setState(() => _userKredi = next);
    return true;
  }

  void _resetKredi() {
    _krediSatin = false;
    _krediStep = _KrediStep.paket;
    _seciliPaket = null;
    _odemeYukleniyor = false;
  }

  bool get _isTabletLayout =>
      MediaQuery.sizeOf(context).shortestSide >= 600;

  void _openKrediYukle() {
    _resetKredi();
    unawaited(_initStoreBilling());
    setState(() {
      _krediStep = _KrediStep.paket;
      _krediSatin = true;
      _showProfilPanel = true;
    });
  }

  String get _publicDisplayName {
    final ad = _kullaniciProfil.adSoyad.trim();
    if (ad.isNotEmpty && !ad.contains('@')) return ad;
    final n = widget.user.name.trim();
    if (n.isNotEmpty && !n.contains('@')) return n;
    return 'Üye';
  }

  String get _initials {
    final parts = _publicDisplayName.split(RegExp(r'\s+'));
    final letters = parts.map((w) => w.isEmpty ? '' : w[0]).join();
    return letters.toUpperCase().substring(0, letters.length.clamp(0, 2));
  }

  Widget get _body {
    // Kaydırma: Ana · İlanlar · Keşfet · Forum.
    // Tarama / Harita / Haklar / Kartlar PageView dışında; overlay.
    final swipe = PageView(
      controller: _tabPageController,
      physics: const BouncingScrollPhysics(
        parent: AlwaysScrollableScrollPhysics(),
      ),
      onPageChanged: _onTabPageChanged,
      children: [
        _KeepAliveTab(
          child: HomePage(
            key: ValueKey('home_$_homeRefreshToken'),
            userEmail: widget.user.email,
            isGuest: _isGuest,
            onRequireLogin: () => _requireLogin(),
            onOpenTarama: () => _goToTab(MetoTab.tarama),
            onOpenDestek: () {
              unawaited(
                InAppWebPage.open(
                  context,
                  title: 'Destek Sorgulama',
                  url: kDestekSorguHtmlUrl,
                  isGuest: _isGuest,
                  onRequireLogin: () => _requireLogin(),
                ),
              );
            },
            onOpenHaklar: () => _goToTab(MetoTab.haklar),
            onOpenHarita: () => _goToTab(MetoTab.merkezler),
            onOpenKartlar: () => _goToTab(MetoTab.kartlar),
            onOpenBesinKarnesi: () {
              unawaited(_openMoreMenuItem(defaultBesinKarnesiMenuItem));
            },
            onOpenFarkUcreti: () {
              unawaited(
                InAppWebPage.open(
                  context,
                  title: 'Fark Ücreti Sorgula',
                  url: '$kEngelsizClubOrigin/fark-ucreti.html',
                  isGuest: _isGuest,
                  onRequireLogin: () => _requireLogin(),
                ),
              );
            },
          ),
        ),
        _KeepAliveTab(
          child: IlanlarPage(
          key: _ilanlarPageKey,
          userKredi: _userKredi,
          userEmail: widget.user.email,
          userName: _publicDisplayName,
          userType: _role,
          profilFoto: _profilFoto,
          isGuest: _isGuest,
          isTabActive: _activeTab == MetoTab.ilanlar && !_showMesajlar,
          onRequireLogin: () => _requireLogin(),
          onKrediHarca: _harcaBirKredi,
          onUnreadChange: (n) {
            if (_ilanlarUnread == n) return;
            setState(() => _ilanlarUnread = n);
          },
          onOpenKrediYukle: _openKrediYukle,
          onIlanlarChanged: _persistIlanlar,
          onMarketPuanChanged: (n) => setState(() => _iyilikMarketPuan = n),
          openIlanKind: _openIlanKind,
          openIlanId: _openIlanId,
          openIlanToken: _openIlanToken,
          openEditIlanKind: _openEditIlanKind,
          openEditIlanId: _openEditIlanId,
          openEditIlanToken: _openEditIlanToken,
          ),
        ),
        _KeepAliveTab(
          child: KesfetPage(
            userEmail: widget.user.email,
            userName: _publicDisplayName,
            isGuest: _isGuest,
            isTabActive: _activeTab == MetoTab.kesfet && !_showMesajlar,
            onRequireLogin: () => _requireLogin(
              'Misafir olarak Keşfet 5 dakika ile sınırlıdır. Devam etmek için giriş yapın veya üye olun.',
            ),
            onOpenAdmin: isAppAdmin(widget.user.email)
                ? _openKesfetAdmin
                : null,
          ),
        ),
        _KeepAliveTab(
          child: ForumPage(
          key: _forumPageKey,
          userName: widget.user.name,
          userEmail: widget.user.email,
          userType: _role,
          profilFoto: _profilFoto,
          isGuest: _isGuest,
          isTabActive: _activeTab == MetoTab.forum && !_showMesajlar,
          onRequireLogin: () => _requireLogin(),
          openPostId: _openForumPostId,
          openCommentId: _openForumCommentId,
          openPostToken: _openForumToken,
          onMarketPuanChanged: (n) => setState(() => _iyilikMarketPuan = n),
          ),
        ),
      ],
    );

    Widget? overlay;
    if (_activeTab == MetoTab.tarama) {
      overlay = _KeepAliveTab(
        child: BarcodeScannerScreen(
          isGuest: _isGuest,
          embedded: true,
          isTabActive: _activeTab == MetoTab.tarama && !_showMesajlar,
        ),
      );
    } else if (_activeTab == MetoTab.merkezler) {
      overlay = _KeepAliveTab(
        child: MerkezlerPage(
          userEmail: widget.user.email,
          userType: _role,
          isGuest: _isGuest,
          onRequireLogin: () => _requireLogin(
            'Yer bildirmek için giriş yapmanız veya üye olmanız gerekiyor.',
          ),
          onKrediChanged: (n) {
            if (mounted) setState(() => _userKredi = n);
          },
        ),
      );
    } else if (_activeTab == MetoTab.haklar) {
      overlay = HaklarPage(adminEmail: widget.user.email);
    } else if (_activeTab == MetoTab.kartlar) {
      overlay = const KartlarPage();
    }

    if (overlay == null) return swipe;
    return Stack(
      fit: StackFit.expand,
      children: [
        swipe,
        ColoredBox(color: MetoColors.background, child: overlay),
      ],
    );
  }

  /// Logo / uygulama adı → ana sayfaya dön ve içeriği yenile.
  void _goHomeAndRefresh() {
    // Açık detay sayfaları varsa kapat
    Navigator.of(context).popUntil((r) => r.isFirst);
    setState(() {
      _activeTab = MetoTab.home;
      persistWebSessionTab(MetoTab.home.name);
      _homeRefreshToken++;
      _showMesajlar = false;
      _showProfilPanel = false;
      _showCocukProfil = false;
      _showIlanlarim = false;
      _showKullaniciProfil = false;
      _showKaydedilenler = false;
      _showBildirimler = false;
      _showHakkinda = false;
      _showEngellenenler = false;
      _showIyilikLiderleri = false;
      _showMarketLiderleri = false;
      _showAdminUsers = false;
      _showKesfetAdmin = false;
      _showSectionEditors = false;
      _showAccountDeletionAdmin = false;
      _showDilSecimi = false;
      _profilDragY = 0;
      _resetKredi();
    });
    if (_tabPageController.hasClients) {
      _tabPageController.jumpToPage(_swipePageOf(MetoTab.home));
    }
    _loadUserCloud();
    _loadIlanlarVeFoto();
    _loadSohbetOzetleri();
  }

  void _openProfilPanel() {
    if (_isGuest) {
      _requireLogin(kGuestMemberRequiredMessage);
      return;
    }
    _loadUserCloud();
    _loadSohbetOzetleri();
    setState(() {
      _profilDragY = 0;
      _resetKredi();
      _showProfilPanel = true;
    });
  }

  void _openKesfetAdmin() {
    if (!isAppAdmin(widget.user.email)) return;
    setState(() {
      _profilDragY = 0;
      _resetKredi();
      _showMesajlar = false;
      _showCocukProfil = false;
      _showIlanlarim = false;
      _showKullaniciProfil = false;
      _showKaydedilenler = false;
      _showBildirimler = false;
      _showHakkinda = false;
      _showEngellenenler = false;
      _showIyilikLiderleri = false;
      _showMarketLiderleri = false;
      _showAdminUsers = false;
      _showDilSecimi = false;
      _showKesfetAdmin = true;
      _showSectionEditors = false;
      _showAccountDeletionAdmin = false;
      _showProfilPanel = true;
    });
  }

  Future<void> _openExternalUrl(String url) async {
    final uri = Uri.parse(url);
    final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!ok && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: L10nText('Bağlantı açılamadı')),
      );
    }
  }

  void _closeProfilPanel() {
    setState(() {
      _showProfilPanel = false;
      _showCocukProfil = false;
      _showIlanlarim = false;
      _showKullaniciProfil = false;
      _showKaydedilenler = false;
      _showBildirimler = false;
      _showHakkinda = false;
      _showEngellenenler = false;
      _showIyilikLiderleri = false;
      _showMarketLiderleri = false;
      _showAdminUsers = false;
      _showKesfetAdmin = false;
      _showSectionEditors = false;
      _showAccountDeletionAdmin = false;
      _showDilSecimi = false;
      _profilDragY = 0;
      _resetKredi();
    });
  }

  /// Android sistem geri tuşu:
  /// 1) profil paneli açıksa kapat
  /// 2) ana sayfada değilse ana sayfaya dön (bu 1. basış sayılır)
  /// 3) kısa süre içinde 2. basışta uygulamadan çık
  void _handleSystemBack() {
    if (_showProfilPanel) {
      _lastExitBackAt = null;
      _closeProfilPanel();
      return;
    }

    if (_showMesajlar) {
      _lastExitBackAt = null;
      _closeMesajlar();
      return;
    }

    // Alt sekme içi detay (ilan / forum) önce kapansın
    if (_activeTab == MetoTab.ilanlar &&
        (_ilanlarPageKey.currentState?.consumeBack() ?? false)) {
      _lastExitBackAt = null;
      return;
    }
    if (_activeTab == MetoTab.forum &&
        (_forumPageKey.currentState?.consumeBack() ?? false)) {
      _lastExitBackAt = null;
      return;
    }

    if (_activeTab != MetoTab.home) {
      _goToTab(MetoTab.home);
      _lastExitBackAt = DateTime.now();
      ScaffoldMessenger.of(context).hideCurrentSnackBar();
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: L10nText('Çıkmak için tekrar geri tuşuna basın'),
          duration: Duration(seconds: 2),
        ),
      );
      return;
    }

    final now = DateTime.now();
    final last = _lastExitBackAt;
    if (last != null && now.difference(last) <= const Duration(seconds: 2)) {
      SystemNavigator.pop();
      return;
    }

    _lastExitBackAt = now;
    ScaffoldMessenger.of(context).hideCurrentSnackBar();
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: L10nText('Çıkmak için tekrar geri tuşuna basın'),
        duration: Duration(seconds: 2),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        _handleSystemBack();
      },
      child: ShowCaseWidget(
        onFinish: () {
          unawaited(_finishNavTour());
        },
        onDismiss: (_) {
          unawaited(_finishNavTour());
        },
        globalTooltipActionConfig: const TooltipActionConfig(
          alignment: MainAxisAlignment.end,
        ),
        globalTooltipActions: [
          TooltipActionButton(
            type: TooltipDefaultActionType.skip,
            name: S.t('nav_skip'),
            backgroundColor: MetoColors.muted,
            textStyle: GoogleFonts.nunito(
              fontSize: 13,
              fontWeight: FontWeight.w800,
              color: MetoColors.primary,
            ),
            onTap: () {
              ShowcaseView.get().dismiss();
              unawaited(_finishNavTour());
            },
          ),
        ],
        builder: (context) {
          final keyboardOpen = MediaQuery.viewInsetsOf(context).bottom > 0;
          return Scaffold(
          resizeToAvoidBottomInset: true,
          backgroundColor: MetoColors.background,
          body: Stack(
            children: [
              Column(
                children: [
                  if (kIsWeb && _isGuest && !_guestSessionExpired)
                    GuestSessionBanner(
                      remainingMs: _guestRemainingMs,
                      onSignup: () => (widget.onSignupFromGuestBanner ??
                              widget.onRequireSignup ??
                              widget.onRequireLogin)
                          ?.call(),
                      onExpired: () => _requireSignup(),
                    ),
                  _BrandBar(
                    initials: _initials,
                    avatarColor: widget.user.avatarColor,
                    photoBytes: _profilFotoBytes,
                    photoUrl: isProfilFotoUrl(_profilFoto) ? _profilFoto : null,
                    notificationBadge: _bellUnreadCount,
                    messageBadge: _sohbetUnreadCount,
                    messagesTourKey: _messagesTourKey,
                    messagesSelected: _showMesajlar,
                    onBellTap: _openBildirimInbox,
                    onMessagesTap: _openMesajlar,
                    onAvatarTap: _openProfilPanel,
                    onMenuTap: _openProfilPanel,
                    onHomeTap: _goHomeAndRefresh,
                  ),
                  Expanded(child: _showMesajlar ? _buildMesajlarPage() : _body),
                  // Klavye açıkken alt menüyü gizle — yazı alanı yukarı kaçmasın
                  if (!keyboardOpen)
                    _BottomNav(
                      active: _activeTab,
                      tourKeys: _navTourKeys,
                      moreTourKey: _moreNavTourKey,
                      moreActive: !_showMesajlar && _isMoreOverlayTab(_activeTab),
                      ilanlarNewCount: _newIlanlarCount,
                      forumNewCount: _newForumCount,
                      onSelect: (t) => _goToTab(t),
                      onMoreTap: _openMoreSheet,
                    ),
                ],
              ),
              if (_showProfilPanel)
                (_krediSatin && _isTabletLayout)
                    ? _buildKrediCenteredOverlay()
                    : _buildProfilOverlay(),
            ],
          ),
        );
        },
      ),
    );
  }

  Widget _buildKrediCenteredOverlay() {
    final size = MediaQuery.sizeOf(context);
    final pad = MediaQuery.paddingOf(context);
    return Positioned.fill(
      child: Material(
        color: Colors.transparent,
        child: Stack(
          children: [
            GestureDetector(
              onTap: _closeProfilPanel,
              child: Container(color: Colors.black.withValues(alpha: 0.45)),
            ),
            Center(
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxWidth: 520,
                  maxHeight: (size.height - pad.top - pad.bottom) * 0.88,
                ),
                child: Material(
                  color: MetoColors.card,
                  elevation: 12,
                  borderRadius: BorderRadius.circular(28),
                  clipBehavior: Clip.antiAlias,
                  child: Padding(
                    padding: EdgeInsets.fromLTRB(20, 8, 20, 16 + pad.bottom),
                    child: SingleChildScrollView(
                      child: _buildKrediSatin(),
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

  Widget _buildProfilOverlay() {
    final screenH = MediaQuery.sizeOf(context).height;
    final isTablet = _isTabletLayout;
    final dragProgress = (_profilDragY / 280).clamp(0.0, 1.0);
    final scrimAlpha = 0.4 * (1 - dragProgress);

    void onDragUpdate(DragUpdateDetails d) {
      final next = (_profilDragY + d.delta.dy).clamp(0.0, screenH * 0.85);
      if (next == _profilDragY) return;
      setState(() => _profilDragY = next);
    }

    void onDragEnd(DragEndDetails d) {
      final fling = d.primaryVelocity ?? 0;
      if (_profilDragY > 110 || fling > 700) {
        _closeProfilPanel();
      } else {
        setState(() => _profilDragY = 0);
      }
    }

    return Positioned.fill(
      child: Material(
        color: Colors.transparent,
        child: Stack(
          children: [
            GestureDetector(
              onTap: _closeProfilPanel,
              child: Container(color: Colors.black.withValues(alpha: scrimAlpha)),
            ),
            Align(
              alignment: Alignment.bottomCenter,
              child: Transform.translate(
                offset: Offset(0, _profilDragY),
                child: Container(
                  width: isTablet ? 560 : null,
                  constraints: BoxConstraints(
                    maxHeight: screenH * 0.9,
                    maxWidth: isTablet ? 560 : double.infinity,
                  ),
                  decoration: BoxDecoration(
                    color: MetoColors.card,
                    borderRadius:
                        BorderRadius.vertical(top: Radius.circular(28)),
                    boxShadow: [
                      BoxShadow(
                        color: Color(0x33000000),
                        blurRadius: 24,
                        offset: Offset(0, -4),
                      ),
                    ],
                  ),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      GestureDetector(
                        behavior: HitTestBehavior.opaque,
                        onVerticalDragUpdate: onDragUpdate,
                        onVerticalDragEnd: onDragEnd,
                        child: Padding(
                          padding: const EdgeInsets.fromLTRB(0, 10, 0, 6),
                          child: Column(
                            children: [
                              Container(
                                width: 44,
                                height: 5,
                                decoration: BoxDecoration(
                                  color: MetoColors.mutedFg
                                      .withValues(alpha: 0.35),
                                  borderRadius: BorderRadius.circular(99),
                                ),
                              ),
                              const SizedBox(height: 6),
                              Text(
                                S.t('profile_swipe_close'),
                                style: TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w600,
                                  color: MetoColors.mutedFg
                                      .withValues(alpha: 0.7),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      Flexible(
                        child: (_showIyilikLiderleri ||
                                _showMarketLiderleri ||
                                _showAdminUsers ||
                                _showKesfetAdmin ||
                                _showSectionEditors ||
                                _showAccountDeletionAdmin)
                            ? Padding(
                                padding: const EdgeInsets.fromLTRB(
                                    12, 0, 12, 16),
                                child: _showMarketLiderleri
                                    ? AdminIyilikLiderleriPanel(
                                        onBack: () => setState(() =>
                                            _showMarketLiderleri = false),
                                        kind: IyilikScoreKind.market,
                                        title: 'İyilik Market Puanı Liderleri',
                                        heading:
                                            '🛒 İyilik Market Puanı Liderleri',
                                        sqlFile: 'admin_top_market_puani.sql',
                                        emptyLabel:
                                            'Henüz iyilik market puanı olan kullanıcı yok.',
                                      )
                                    : _showIyilikLiderleri
                                    ? AdminIyilikLiderleriPanel(
                                        onBack: () => setState(() =>
                                            _showIyilikLiderleri = false),
                                      )
                                    : _showAccountDeletionAdmin
                                        ? AdminAccountDeletionPanel(
                                            onBack: () => setState(() =>
                                                _showAccountDeletionAdmin =
                                                    false),
                                          )
                                    : _showAdminUsers
                                        ? AdminUsersPanel(
                                            onBack: () => setState(
                                                () => _showAdminUsers = false),
                                          )
                                        : _showKesfetAdmin
                                            ? AdminKesfetPanel(
                                                onBack: () => setState(() =>
                                                    _showKesfetAdmin = false),
                                              )
                                            : SectionEditorsPanel(
                                                onBack: () => setState(() =>
                                                    _showSectionEditors =
                                                        false),
                                              ),
                              )
                            : NotificationListener<ScrollNotification>(
                          onNotification: (n) {
                            if (n is OverscrollNotification &&
                                n.overscroll < 0 &&
                                n.metrics.pixels <= 0) {
                              setState(() {
                                _profilDragY = (_profilDragY - n.overscroll)
                                    .clamp(0.0, screenH * 0.85);
                              });
                              return false;
                            }
                            if (n is ScrollEndNotification &&
                                _profilDragY > 0) {
                              onDragEnd(DragEndDetails(
                                primaryVelocity:
                                    n.dragDetails?.primaryVelocity,
                              ));
                            }
                            return false;
                          },
                          child: SingleChildScrollView(
                            padding:
                                const EdgeInsets.fromLTRB(20, 8, 20, 28),
                            child: _krediSatin
                                ? _buildKrediSatin()
                                : _showCocukProfil
                                    ? _CocukProfilForm(
                                        initial: _cocukProfil,
                                        onBack: () => setState(
                                            () => _showCocukProfil = false),
                                        onSaved: (p) async {
                                          await upsertUserCloudProfile(
                                            email: widget.user.email,
                                            cocuk: p,
                                          );
                                          if (!mounted) return;
                                          setState(() {
                                            _cocukProfil = p;
                                            _showCocukProfil = false;
                                          });
                                          ScaffoldMessenger.of(context)
                                              .showSnackBar(
                                            const SnackBar(
                                              content: L10nText(
                                                  'Çocuk profili kaydedildi ✅'),
                                            ),
                                          );
                                        },
                                      )
                                    : _showIlanlarim
                                        ? _buildIlanlarim()
                                        : _showKullaniciProfil
                                            ? _KullaniciProfilForm(
                                                initial: _kullaniciProfil,
                                                role: _role,
                                                email: widget.user.email,
                                                onBack: () => setState(() =>
                                                    _showKullaniciProfil =
                                                        false),
                                                onSaved: (profil) async {
                                                  await upsertUserCloudProfile(
                                                    email: widget.user.email,
                                                    profil: profil,
                                                  );
                                                  if (!mounted) return;
                                                  setState(() {
                                                    _kullaniciProfil = profil;
                                                    _showKullaniciProfil =
                                                        false;
                                                  });
                                                  ScaffoldMessenger.of(
                                                          context)
                                                      .showSnackBar(
                                                    const SnackBar(
                                                      content: L10nText(
                                                        'Profiliniz kaydedildi ✅',
                                                      ),
                                                    ),
                                                  );
                                                },
                                              )
                                            : _showKaydedilenler
                                                ? _buildKaydedilenler()
                                                : _showBildirimler
                                                    ? _buildBildirimler()
                                                    : _showDilSecimi
                                                        ? _buildDilSecimi()
                                                        : _showEngellenenler
                                                        ? _buildEngellenenler()
                                                        : _showHakkinda
                                                            ? _buildHakkinda()
                                                            : _buildProfilMenu(),
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
  int get _ilanlarimCount => myIlanCount(widget.user.email);

  void _openIlanDetay({required String kind, required int id}) {
    setState(() {
      _showIlanlarim = false;
      _showKaydedilenler = false;
      _showProfilPanel = false;
      _activeTab = MetoTab.ilanlar;
      _openIlanKind = kind;
      _openIlanId = id;
      _openIlanToken++;
    });
    if (_tabPageController.hasClients) {
      _tabPageController.jumpToPage(_swipePageOf(MetoTab.ilanlar));
    }
  }

  void _openEditIlanFromProfil(String kind, int id) {
    setState(() {
      _showIlanlarim = false;
      _showKaydedilenler = false;
      _showProfilPanel = false;
      _activeTab = MetoTab.ilanlar;
      _openEditIlanKind = kind;
      _openEditIlanId = id;
      _openEditIlanToken++;
    });
    if (_tabPageController.hasClients) {
      _tabPageController.jumpToPage(_swipePageOf(MetoTab.ilanlar));
    }
  }

  Widget _buildIlanlarim() {
    final email = widget.user.email;
    // Sadece bu kullanıcının ilanları.
    final entries = <({
      String kind,
      int id,
      String kategori,
      String emoji,
      String title,
      String konum,
      String fiyat,
      int views,
    })>[
      ...myUzmanIlanlar(email).map((i) => (
            kind: 'uzman',
            id: i.id,
            kategori: 'Uzman Arıyorum',
            emoji: '🏃',
            title: i.title,
            konum: '${i.district.isEmpty ? '' : '${i.district}, '}${i.city}',
            fiyat: i.budget,
            views: i.views,
          )),
      ...myBakiciIlanlar(email).map((i) => (
            kind: 'bakici',
            id: i.id,
            kategori: 'Bakıcı/Temizlik Görevlisi Arıyorum',
            emoji: '🤝',
            title: i.title,
            konum: '${i.district.isEmpty ? '' : '${i.district}, '}${i.city}',
            fiyat: i.budget,
            views: i.views,
          )),
      ...myIkincielIlanlar(email).map((i) => (
            kind: 'ikinciel',
            id: i.id,
            kategori: '2. El',
            emoji: '♻️',
            title: i.title,
            konum: '${i.district.isEmpty ? '' : '${i.district}, '}${i.city}',
            fiyat: i.price,
            views: i.views,
          )),
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 16, bottom: 16),
          child: Row(
            children: [
              IconButton(
                onPressed: () => setState(() => _showIlanlarim = false),
                style: IconButton.styleFrom(backgroundColor: MetoColors.muted),
                icon: const Icon(Icons.arrow_back, size: 18),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: L10nText(
                  'İlanlarım (${entries.length})',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: MetoColors.foreground,
                  ),
                ),
              ),
              if (_teklifBildirimUnread > 0)
                Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: const Color(0xFFEF4444),
                    borderRadius: BorderRadius.circular(99),
                  ),
                  child: L10nText(
                    '$_teklifBildirimUnread teklif',
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
            ],
          ),
        ),
        if (_bildirimlerInbox.any((b) => b.isTeklif)) ...[
          L10nText(
            'TEKLİF BİLDİRİMLERİ',
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w800,
              letterSpacing: 0.6,
              color: MetoColors.mutedFg,
            ),
          ),
          const SizedBox(height: 8),
          for (final b in _bildirimlerInbox.where((x) => x.isTeklif)) ...[
            Dismissible(
              key: ValueKey('ilan_bildirim_${b.id}'),
              direction: DismissDirection.horizontal,
              background: _bildirimSwipeDeleteBg(alignStart: true),
              secondaryBackground: _bildirimSwipeDeleteBg(alignStart: false),
              confirmDismiss: (_) => _confirmDeleteBildirim(b),
              child: Material(
                color: b.read
                    ? MetoColors.background
                    : (MetoColors.geceModu
                        ? const Color(0xFF3A2A1A)
                        : const Color(0xFFFFF7ED)),
                borderRadius: BorderRadius.circular(14),
                child: ListTile(
                  dense: true,
                  onTap: () {
                    setState(() {
                      _showIlanlarim = false;
                      _showProfilPanel = false;
                    });
                    _openMesajlar();
                    _openBildirim(b);
                  },
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                    side: BorderSide(
                      color: b.read
                          ? MetoColors.border
                          : (MetoColors.geceModu
                              ? const Color(0xFF7F4A2A)
                              : const Color(0xFFFDBA74)),
                    ),
                  ),
                  leading: CircleAvatar(
                    radius: 16,
                    backgroundColor:
                        b.read ? MetoColors.muted : const Color(0xFFEF4444),
                    child: Text(
                      contactAvatarLetter(
                        _peerDisplayName(b.actorEmail),
                      ),
                      style: TextStyle(
                        color: b.read ? MetoColors.mutedFg : Colors.white,
                        fontWeight: FontWeight.w800,
                        fontSize: 12,
                      ),
                    ),
                  ),
                  title: Text(
                    scrubEmailsInText(b.body),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: b.read ? FontWeight.w500 : FontWeight.w800,
                      color: MetoColors.foreground,
                    ),
                  ),
                  trailing: IconButton(
                    tooltip: S.auto('Sil'),
                    onPressed: () => _confirmDeleteBildirim(b),
                    icon: Icon(
                      Icons.delete_outline,
                      size: 18,
                      color: b.read
                          ? MetoColors.mutedFg
                          : const Color(0xFFEF4444),
                    ),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 6),
          ],
          const SizedBox(height: 12),
          L10nText(
            'İLANLARIM',
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w800,
              letterSpacing: 0.6,
              color: MetoColors.mutedFg,
            ),
          ),
          const SizedBox(height: 8),
        ],
        if (entries.isEmpty)
          Container(
            padding: const EdgeInsets.symmetric(vertical: 32, horizontal: 16),
            decoration: BoxDecoration(
              color: MetoColors.muted,
              borderRadius: BorderRadius.circular(16),
            ),
            child: Column(
              children: [
                const L10nText('📋', style: TextStyle(fontSize: 32)),
                const SizedBox(height: 12),
                L10nText(
                  'Henüz ilanınız yok',
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                    color: MetoColors.foreground,
                  ),
                ),
                const SizedBox(height: 4),
                L10nText(
                  'İlanlar sekmesinden "İlan Ver" ile ücretsiz ilan yayınlayabilirsiniz.',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 12,
                    color: MetoColors.mutedFg,
                    height: 1.4,
                  ),
                ),
                const SizedBox(height: 16),
                FilledButton.icon(
                  onPressed: () {
                    setState(() {
                      _showIlanlarim = false;
                      _showProfilPanel = false;
                      _activeTab = MetoTab.ilanlar;
                    });
                    if (_tabPageController.hasClients) {
                      _tabPageController.jumpToPage(_swipePageOf(MetoTab.ilanlar));
                    }
                  },
                  style: FilledButton.styleFrom(
                    backgroundColor: MetoColors.primary,
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                  icon: const Icon(Icons.add, size: 16),
                  label: const L10nText(
                    'İlan Ver',
                    style: TextStyle(fontWeight: FontWeight.w800),
                  ),
                ),
              ],
            ),
          )
        else
          ...entries.map((e) {
            final teklifler = _tekliflerForIlan(e.id);
            final yeniTeklif = teklifler.where((t) => !t.read).length;
            return Material(
              color: Colors.transparent,
              child: InkWell(
                borderRadius: BorderRadius.circular(16),
                onTap: () => _openIlanDetay(kind: e.kind, id: e.id),
                child: Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: yeniTeklif > 0
                    ? (MetoColors.geceModu
                        ? const Color(0xFF3A2A1A)
                        : const Color(0xFFFFF7ED))
                    : MetoColors.background,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(
                  color: yeniTeklif > 0
                      ? (MetoColors.geceModu
                          ? const Color(0xFF7F4A2A)
                          : const Color(0xFFFDBA74))
                      : MetoColors.border,
                ),
              ),
              child: Row(
                children: [
                  Stack(
                    clipBehavior: Clip.none,
                    children: [
                      Text(e.emoji, style: const TextStyle(fontSize: 20)),
                      if (yeniTeklif > 0)
                        Positioned(
                          right: -8,
                          top: -6,
                          child: Container(
                            constraints: const BoxConstraints(minWidth: 16),
                            height: 16,
                            padding: const EdgeInsets.symmetric(horizontal: 4),
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: const Color(0xFFEF4444),
                              borderRadius: BorderRadius.circular(99),
                            ),
                            child: L10nText(
                              '$yeniTeklif',
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 9,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            _chip(
                              e.kategori,
                              MetoColors.selectedBg,
                              MetoColors.primary,
                            ),
                            const SizedBox(width: 6),
                            _chip(
                              'Aktif',
                              MetoColors.selectedBg,
                              const Color(0xFF15803D),
                            ),
                            if (yeniTeklif > 0) ...[
                              const SizedBox(width: 6),
                              _chip(
                                '$yeniTeklif yeni teklif',
                                const Color(0xFFFEE2E2),
                                const Color(0xFFDC2626),
                              ),
                            ],
                          ],
                        ),
                        const SizedBox(height: 4),
                        L10nText(
                          e.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w800,
                            color: MetoColors.foreground,
                          ),
                        ),
                        const SizedBox(height: 2),
                        L10nText(
                          '${e.konum} · ${formatPriceTl(e.fiyat)}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 11,
                            color: MetoColors.mutedFg,
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '👁 ${ilanViewLabel(e.views)}',
                          style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                            color: Color(0xFF047857),
                          ),
                        ),
                        if (teklifler.isNotEmpty) ...[
                          const SizedBox(height: 6),
                          L10nText(
                            teklifler.first.body,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: yeniTeklif > 0
                                  ? FontWeight.w700
                                  : FontWeight.w400,
                              color: yeniTeklif > 0
                                  ? const Color(0xFFC2410C)
                                  : MetoColors.mutedFg,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                  if (teklifler.isNotEmpty)
                    IconButton(
                      tooltip: S.auto('Teklifleri gör'),
                      onPressed: () {
                        final b = teklifler.first;
                        setState(() {
                          _showIlanlarim = false;
                          _showProfilPanel = false;
                        });
                        _openMesajlar();
                        _openBildirim(b);
                      },
                      icon: Icon(
                        Icons.chat_bubble_outline,
                        color: MetoColors.primary,
                        size: 18,
                      ),
                      visualDensity: VisualDensity.compact,
                    ),
                  IconButton(
                    tooltip: S.auto('Satıldı olarak işaretle'),
                    onPressed: () async {
                      final ok = await showDialog<bool>(
                        context: context,
                        builder: (ctx) => AlertDialog(
                          title: const L10nText('Satıldığını onaylıyor musunuz?'),
                          content: L10nText(
                            '"${e.title}" ilanı satıldı olarak işaretlenecek ve yayından kalkacak.',
                          ),
                          actions: [
                            TextButton(
                              onPressed: () => Navigator.pop(ctx, false),
                              child: const L10nText('Vazgeç'),
                            ),
                            FilledButton(
                              onPressed: () => Navigator.pop(ctx, true),
                              style: FilledButton.styleFrom(
                                backgroundColor: const Color(0xFFCA8A04),
                              ),
                              child: const L10nText('Evet, satıldı'),
                            ),
                          ],
                        ),
                      );
                      if (ok != true || !mounted) return;
                      await markIlanSold(
                        email: widget.user.email,
                        kind: e.kind,
                        id: e.id,
                      );
                      if (!mounted) return;
                      setState(() {});
                      _persistIlanlar();
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(
                          content: L10nText(
                            'İlan satıldı olarak işaretlendi ve yayından kaldırıldı',
                          ),
                        ),
                      );
                    },
                    icon: const Icon(
                      Icons.sell_outlined,
                      color: Color(0xFFCA8A04),
                      size: 18,
                    ),
                    visualDensity: VisualDensity.compact,
                  ),
                  IconButton(
                    tooltip: S.auto('İlanı düzenle'),
                    onPressed: () => _openEditIlanFromProfil(e.kind, e.id),
                    icon: Icon(
                      Icons.edit_outlined,
                      color: MetoColors.primary,
                      size: 18,
                    ),
                    visualDensity: VisualDensity.compact,
                  ),
                  IconButton(
                    tooltip: S.auto('İlanı sil'),
                    onPressed: () async {
                      final ok = await showDialog<bool>(
                        context: context,
                        builder: (ctx) => AlertDialog(
                          title: const L10nText('İlanı sil'),
                          content: L10nText(
                            '"${e.title}" ilanını silmek istediğinize emin misiniz?',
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
                      await deleteUserIlan(
                        email: widget.user.email,
                        kind: e.kind,
                        id: e.id,
                      );
                      if (!mounted) return;
                      setState(() {});
                      _persistIlanlar();
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(content: L10nText('İlan silindi')),
                      );
                    },
                    icon: const Icon(
                      Icons.delete_outline,
                      color: Color(0xFFDC2626),
                      size: 18,
                    ),
                    visualDensity: VisualDensity.compact,
                  ),
                ],
              ),
                ),
              ),
            );
          }),
      ],
    );
  }

  Widget _buildKaydedilenler() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 16, bottom: 16),
          child: Row(
            children: [
              IconButton(
                onPressed: () => setState(() => _showKaydedilenler = false),
                style: IconButton.styleFrom(backgroundColor: MetoColors.muted),
                icon: const Icon(Icons.arrow_back, size: 18),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: L10nText(
                  'Kaydedilenler (${_favoriler.length})',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: MetoColors.foreground,
                  ),
                ),
              ),
            ],
          ),
        ),
        if (_favoriler.isEmpty)
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: MetoColors.muted,
              borderRadius: BorderRadius.circular(16),
            ),
            child: Column(
              children: [
                L10nText('❤️', style: TextStyle(fontSize: 28)),
                SizedBox(height: 8),
                L10nText(
                  'Henüz favori ilan yok',
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                    color: MetoColors.foreground,
                  ),
                ),
                SizedBox(height: 4),
                L10nText(
                  'İlanlar sekmesinde beğendiğiniz ilanı kalp ile kaydedin.',
                  textAlign: TextAlign.center,
                  style: TextStyle(fontSize: 12, color: MetoColors.mutedFg),
                ),
              ],
            ),
          )
        else
          ..._favoriler.map((f) {
            final emoji = switch (f.kind) {
              'bakici' => '🤝',
              'ikinciel' => '♻️',
              _ => '🏃',
            };
            return Material(
              color: Colors.transparent,
              child: InkWell(
                borderRadius: BorderRadius.circular(16),
                onTap: () => _openIlanDetay(kind: f.kind, id: f.id),
                child: Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: MetoColors.card,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: MetoColors.border),
              ),
              child: Row(
                children: [
                  Text(emoji, style: const TextStyle(fontSize: 22)),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        L10nText(
                          f.title,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w800,
                            color: MetoColors.foreground,
                          ),
                        ),
                        if (f.konum.isNotEmpty || f.fiyat.isNotEmpty)
                          Text(
                            [
                              if (f.konum.isNotEmpty) f.konum,
                              if (f.fiyat.isNotEmpty) formatPriceTl(f.fiyat),
                            ].join(' · '),
                            style: TextStyle(
                              fontSize: 11,
                              color: MetoColors.mutedFg,
                            ),
                          ),
                      ],
                    ),
                  ),
                  IconButton(
                    tooltip: S.auto('Favoriden çıkar'),
                    onPressed: () async {
                      final next =
                          _favoriler.where((e) => e.key != f.key).toList();
                      await upsertUserCloudProfile(
                        email: widget.user.email,
                        favorites: next,
                      );
                      if (!mounted) return;
                      setState(() => _favoriler = next);
                    },
                    icon: const Icon(
                      Icons.favorite,
                      size: 18,
                      color: Color(0xFFDC2626),
                    ),
                  ),
                ],
              ),
                ),
              ),
            );
          }),
      ],
    );
  }

  Widget _buildBildirimler() {
    Widget toggleRow({
      required String emoji,
      required String title,
      required String sub,
      required bool value,
      required ValueChanged<bool> onChanged,
    }) {
      return Container(
        margin: const EdgeInsets.only(bottom: 8),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
        decoration: BoxDecoration(
          color: MetoColors.card,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: MetoColors.border),
        ),
        child: Row(
          children: [
            Text(emoji, style: const TextStyle(fontSize: 20)),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                      color: MetoColors.foreground,
                    ),
                  ),
                  Text(
                    sub,
                    style: TextStyle(
                      fontSize: 11,
                      color: MetoColors.mutedFg,
                    ),
                  ),
                ],
              ),
            ),
            Switch.adaptive(
              value: value,
              activeThumbColor: MetoColors.primary,
              onChanged: onChanged,
            ),
          ],
        ),
      );
    }

    Future<void> save(BildirimAyarlari next) async {
      await upsertUserCloudProfile(
        email: widget.user.email,
        notifications: next,
      );
      if (!mounted) return;
      setState(() => _bildirimler = next);
      unawaited(PushNotificationService.instance.syncTopics(next));
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 16, bottom: 16),
          child: Row(
            children: [
              IconButton(
                onPressed: () => setState(() => _showBildirimler = false),
                style: IconButton.styleFrom(backgroundColor: MetoColors.muted),
                icon: const Icon(Icons.arrow_back, size: 18),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: L10nText(
                  'Bildirimler',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: MetoColors.foreground,
                  ),
                ),
              ),
            ],
          ),
        ),
        Container(
          margin: const EdgeInsets.only(bottom: 12),
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: MetoColors.selectedBg,
            borderRadius: BorderRadius.circular(14),
          ),
          child: Text(
            _bildirimler.acikSayisi == 0
                ? 'Tüm bildirimler kapalı. İsterseniz aşağıdan açabilirsiniz.'
                : 'Tercihleriniz hesabınıza kaydedilir; çıkış yapınca da korunur. Push bildirimleri (telefon) bu anahtarlara bağlıdır.',
            style: TextStyle(fontSize: 12, color: MetoColors.foreground),
          ),
        ),
        toggleRow(
          emoji: '📋',
          title: 'Yeni ilanlar',
          sub: 'Yeni ilan paylaşıldığında bildirim',
          value: _bildirimler.ilanlar,
          onChanged: (v) => save(_bildirimler.copyWith(ilanlar: v)),
        ),
        toggleRow(
          emoji: '💬',
          title: 'Forum paylaşımları',
          sub: 'Yeni forum gönderisi bildirimi',
          value: _bildirimler.forum,
          onChanged: (v) => save(_bildirimler.copyWith(forum: v)),
        ),
        toggleRow(
          emoji: '✉️',
          title: 'Mesajlar',
          sub: 'Teklif ve sohbet bildirimleri',
          value: _bildirimler.mesajlar,
          onChanged: (v) => save(_bildirimler.copyWith(mesajlar: v)),
        ),
        toggleRow(
          emoji: '📣',
          title: 'Duyurular / Haberler',
          sub: 'Görselli haber ve duyuru bildirimleri',
          value: _bildirimler.duyurular,
          onChanged: (v) => save(_bildirimler.copyWith(duyurular: v)),
        ),
      ],
    );
  }

  Widget _buildProfilMenu() {
    final tip = (_role == 'uzman' || _role == 'bakici')
        ? S.t('profile_role_expert')
        : S.t('profile_role_family');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 16, bottom: 20),
          child: Row(
            children: [
              GestureDetector(
                onTap: _pickProfilFoto,
                onLongPress: _profilFoto != null ? _removeProfilFoto : null,
                child: Stack(
                  children: [
                    Container(
                      width: 64,
                      height: 64,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: widget.user.avatarColor,
                        borderRadius: BorderRadius.circular(16),
                        boxShadow: const [
                          BoxShadow(
                            color: Color(0x22000000),
                            blurRadius: 8,
                            offset: Offset(0, 2),
                          ),
                        ],
                        image: _profilFotoProvider != null
                            ? DecorationImage(
                                image: _profilFotoProvider!,
                                fit: BoxFit.cover,
                              )
                            : null,
                      ),
                      child: _profilFotoProvider == null
                          ? Text(
                              _initials,
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 22,
                                fontWeight: FontWeight.w800,
                              ),
                            )
                          : null,
                    ),
                    Positioned(
                      right: 0,
                      bottom: 0,
                      child: Container(
                        width: 22,
                        height: 22,
                        decoration: BoxDecoration(
                          color: MetoColors.primary,
                          shape: BoxShape.circle,
                          border: Border.all(color: Colors.white, width: 2),
                        ),
                        child: const Icon(
                          Icons.camera_alt,
                          size: 12,
                          color: Colors.white,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      _kullaniciProfil.adSoyad.trim().isEmpty
                          ? S.t('profile_complete')
                          : _kullaniciProfil.adSoyad.trim(),
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: MetoColors.foreground,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      widget.user.email,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 12,
                        color: MetoColors.mutedFg,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      _profilFoto == null
                          ? S.t('profile_photo_add')
                          : S.t('profile_photo_hint'),
                      style: TextStyle(
                        fontSize: 11,
                        color: MetoColors.mutedFg,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Row(
                      children: [
                        _chip(tip, MetoColors.selectedBg, MetoColors.primary),
                        const SizedBox(width: 6),
                        _chip(
                          S.t('profile_verified'),
                          MetoColors.selectedBg,
                          const Color(0xFF15803D),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        _buildRoleSwitcher(),
        const SizedBox(height: 12),
        if (isAppAdmin(widget.user.email)) ...[
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '📡',
              label: 'Canlı kullanıcılar',
              sub: 'Anlık aktif · üye listesi',
              highlight: true,
              onTap: () => setState(() {
                _showAccountDeletionAdmin = false;
                _showAdminUsers = true;
              }),
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '🗑️',
              label: 'Hesap Silme Talepleri',
              sub: 'Bekleyen talepler · onayla ve sil',
              highlight: true,
              badge: _pendingDeletionCount,
              onTap: () {
                unawaited(_refreshDeletionBadge());
                setState(() {
                  _showAdminUsers = false;
                  _showIyilikLiderleri = false;
                  _showMarketLiderleri = false;
                  _showKesfetAdmin = false;
                  _showSectionEditors = false;
                  _showAccountDeletionAdmin = true;
                });
              },
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '💡',
              label: kDidYouKnowTitle,
              sub: 'Serbest mesaj · tüm üyelere bildirim',
              highlight: true,
              onTap: () => AdminDidYouKnowSheet.open(
                context,
                adminEmail: widget.user.email,
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '🎁',
              label: 'Fırsatlar ve Destekler',
              sub: 'Onay kuyruğu · onaylanınca ana sayfa story',
              highlight: true,
              onTap: () {
                unawaited(
                  OpportunitiesScreen.open(
                    context,
                    adminEmail: widget.user.email,
                    reviewQueue: true,
                  ),
                );
              },
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '🩺',
              label: 'Uzman Onayları',
              sub: 'CV kuyruğu · şablon alanları',
              highlight: true,
              onTap: () {
                unawaited(
                  AdminUzmanCvPage.open(
                    context,
                    adminEmail: widget.user.email,
                  ),
                );
              },
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '🖼️',
              label: 'Görsel oluştur',
              sub: 'Kurum iş ilanını görselden doldur',
              highlight: true,
              onTap: () => unawaited(_openIlanGorselOlustur()),
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '🗺️',
              label: 'Harita kontrol',
              sub: 'Google sorgu sayacı · aç / kapa',
              highlight: true,
              onTap: () {
                unawaited(
                  HaritaKontrolScreen.open(
                    context,
                    adminEmail: widget.user.email,
                  ),
                );
              },
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '📰',
              label: 'Yeni Haberler',
              sub: 'Gazete taraması · onay kuyruğu',
              highlight: true,
              onTap: () {
                unawaited(
                  AdminDailyNewsScreen.open(
                    context,
                    adminEmail: widget.user.email,
                  ),
                );
              },
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '🔬',
              label: 'Bilimsel Araştırmalar',
              sub: 'Onay kuyruğu · onaylanınca ana sayfa story',
              highlight: true,
              onTap: () {
                unawaited(
                  AdminScienceReviewScreen.open(
                    context,
                    adminEmail: widget.user.email,
                  ),
                );
              },
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '🖼',
              label: S.t('city_poster_admin_title'),
              sub: S.t('city_poster_admin_sub'),
              highlight: true,
              onTap: () {
                unawaited(
                  AdminCityPostersScreen.open(
                    context,
                    adminEmail: widget.user.email,
                  ),
                );
              },
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '💚',
              label: 'İyilik Puanı Liderleri',
              sub: 'En yüksek 10 kişinin iyilik puanı',
              highlight: true,
              onTap: () => setState(() {
                _showMarketLiderleri = false;
                _showAccountDeletionAdmin = false;
                _showIyilikLiderleri = true;
              }),
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '🛒',
              label: 'İyilik Market Puanı Liderleri',
              sub: 'En yüksek 10 kişi · yalnızca admin',
              highlight: true,
              onTap: () => setState(() {
                _showIyilikLiderleri = false;
                _showAccountDeletionAdmin = false;
                _showMarketLiderleri = true;
              }),
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '▶',
              label: 'Keşfet İçerikleri',
              sub: 'Bekleyen / onayla / YouTube ekle',
              highlight: true,
              onTap: () => setState(() {
                _showAccountDeletionAdmin = false;
                _showKesfetAdmin = true;
              }),
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '👤',
              label: 'Bölüm yöneticileri',
              sub: 'Duyuru / gezi / kampanya / etkinlik yetkisi',
              highlight: true,
              onTap: () => setState(() {
                _showAccountDeletionAdmin = false;
                _showSectionEditors = true;
              }),
            ),
          ),
        ],
        // Bölüm yöneticileri: admin değilse ama yetkisi varsa onay kuyrukları.
        if (!isAppAdmin(widget.user.email) &&
            canEditSection(widget.user.email, SectionKey.firsatlar))
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '🎁',
              label: 'Fırsatlar ve Destekler',
              sub: 'Onay kuyruğu · onaylanınca ana sayfa story',
              highlight: true,
              onTap: () {
                unawaited(
                  OpportunitiesScreen.open(
                    context,
                    adminEmail: widget.user.email,
                    reviewQueue: true,
                  ),
                );
              },
            ),
          ),
        if (!isAppAdmin(widget.user.email) &&
            canEditSection(widget.user.email, SectionKey.haberler))
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '📰',
              label: 'Yeni Haberler',
              sub: 'Gazete taraması · onay kuyruğu',
              highlight: true,
              onTap: () {
                unawaited(
                  AdminDailyNewsScreen.open(
                    context,
                    adminEmail: widget.user.email,
                  ),
                );
              },
            ),
          ),
        if (canEditSection(widget.user.email, SectionKey.gezi))
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '🗺',
              label: 'Gezi Rehberi',
              sub: 'Tüm yerler · il filtresi · ekle / sil',
              highlight: true,
              onTap: () => GeziRehberiPage.open(
                context,
                userEmail: widget.user.email,
              ),
            ),
          ),
        if (canEditSection(widget.user.email, SectionKey.kampanya))
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '🏷',
              label: 'Kampanyalar',
              sub: 'Kampanya ekle / sil',
              highlight: true,
              onTap: () => KampanyalarPage.open(
                context,
                userEmail: widget.user.email,
              ),
            ),
          ),
        if (canEditSection(widget.user.email, SectionKey.etkinlik))
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '📅',
              label: 'Etkinlikler',
              sub: 'Etkinlik ekle / sil',
              highlight: true,
              onTap: () => EtkinliklerPage.open(
                context,
                userEmail: widget.user.email,
                onRequireLogin: widget.onRequireLogin,
              ),
            ),
          ),
        if (_isProf && !_krediHosBonusGosterildi) ...[
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              gradient: const LinearGradient(
                colors: [Color(0xFFF4A832), Color(0xFFE8932A)],
              ),
              borderRadius: BorderRadius.circular(16),
              boxShadow: const [
                BoxShadow(
                  color: Color(0x22000000),
                  blurRadius: 8,
                  offset: Offset(0, 2),
                ),
              ],
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const L10nText('🎁', style: TextStyle(fontSize: 24)),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const L10nText(
                        'Hoş Geldin Hediyesi!',
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w800,
                          color: Colors.white,
                        ),
                      ),
                      const SizedBox(height: 2),
                      L10nText(
                        'Sisteme kayıt olduğunuz için hesabınıza $kWelcomeKredi ücretsiz puan tanımlandı.',
                        style: TextStyle(
                          fontSize: 12,
                          color: Colors.white.withValues(alpha: 0.85),
                          height: 1.35,
                        ),
                      ),
                      const SizedBox(height: 4),
                      L10nText(
                        '1 teklif = 1 puan = $_birPuanFiyat',
                        style: TextStyle(
                          fontSize: 10,
                          color: Colors.white.withValues(alpha: 0.7),
                        ),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  onPressed: () async {
                    setState(() => _krediHosBonusGosterildi = true);
                    final prefs = await SharedPreferences.getInstance();
                    await prefs.setBool(_welcomeDismissKey, true);
                  },
                  visualDensity: VisualDensity.compact,
                  style: IconButton.styleFrom(
                    backgroundColor: Colors.white.withValues(alpha: 0.2),
                    foregroundColor: Colors.white,
                    minimumSize: const Size(24, 24),
                    padding: EdgeInsets.zero,
                  ),
                  icon: const Icon(Icons.close, size: 14),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
        ],
        if (_canBuyKredi) ...[
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              gradient: LinearGradient(
                colors: [MetoColors.primary, MetoColors.primaryDark],
              ),
              borderRadius: BorderRadius.circular(16),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        _isAileRole ? 'İyilik Puanım' : 'Mevcut Puanım',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                          color: Colors.white.withValues(alpha: 0.7),
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text.rich(
                        TextSpan(
                          children: [
                            TextSpan(
                              text: '$_userKredi ',
                              style: const TextStyle(
                                fontSize: 28,
                                fontWeight: FontWeight.w800,
                                color: Colors.white,
                              ),
                            ),
                            TextSpan(
                              text: _krediBirimLabel,
                              style: const TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w700,
                                color: Colors.white,
                              ),
                            ),
                          ],
                        ),
                      ),
                      if (_isAileRole)
                        L10nText(
                          '1 iyilik puanı = $_birPuanFiyat · paket fiyatları Destek Veren puanı ile aynı',
                          style: TextStyle(
                            fontSize: 11,
                            color: Colors.white.withValues(alpha: 0.6),
                          ),
                        )
                      else
                        L10nText(
                          '1 teklif = 1 puan = $_birPuanFiyat · paket fiyatları iyilik puanı ile aynı',
                          style: TextStyle(
                            fontSize: 11,
                            color: Colors.white.withValues(alpha: 0.6),
                          ),
                        ),
                    ],
                  ),
                ),
                Text(_isAileRole ? '💚' : '🪙',
                    style: const TextStyle(fontSize: 36)),
              ],
            ),
          ),
          if (_isAileRole) ...[
            const SizedBox(height: 10),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: const Color(0xFF0F766E),
                borderRadius: BorderRadius.circular(16),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'İyilik Market Puanı',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                            color: Colors.white.withValues(alpha: 0.7),
                          ),
                        ),
                        const SizedBox(height: 2),
                        Text(
                          '$_iyilikMarketPuan',
                          style: const TextStyle(
                            fontSize: 28,
                            fontWeight: FontWeight.w800,
                            color: Colors.white,
                          ),
                        ),
                        Text(
                          'Yer bildirimi, ilan ve forum paylaşımında +1',
                          style: TextStyle(
                            fontSize: 11,
                            color: Colors.white.withValues(alpha: 0.7),
                          ),
                        ),
                      ],
                    ),
                  ),
                  const Text('🛒', style: TextStyle(fontSize: 36)),
                ],
              ),
            ),
          ],
          const SizedBox(height: 12),
          FilledButton.icon(
            onPressed: _openKrediYukle,
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFFF59E0B),
              foregroundColor: Colors.white,
              minimumSize: const Size.fromHeight(52),
              padding: const EdgeInsets.symmetric(vertical: 16),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(16),
              ),
            ),
            icon: const Icon(Icons.monetization_on_outlined, size: 18),
            label: Text(
              _krediYukleLabel,
              style: const TextStyle(fontWeight: FontWeight.w800),
            ),
          ),
          const SizedBox(height: 16),
        ],
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _menuTile(
            emoji: '👤',
            label: S.t('menu_my_profile'),
            sub: _kullaniciProfil.menuSub,
            onTap: () => setState(() => _showKullaniciProfil = true),
          ),
        ),
        if (_role == 'aile')
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _menuTile(
              emoji: '👶',
              label: S.t('menu_child_profile'),
              sub: _cocukProfil.menuSub,
              onTap: () => setState(() => _showCocukProfil = true),
            ),
          ),
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _menuTile(
            emoji: '📋',
            label: S.t('menu_my_listings'),
            sub: _teklifBildirimUnread > 0
                ? S.t('menu_new_offers').replaceAll('{n}', '$_teklifBildirimUnread')
                : (_ilanlarimCount == 0
                    ? S.t('menu_my_listings_empty')
                    : S.t('menu_my_listings_active').replaceAll('{n}', '$_ilanlarimCount')),
            badge: _teklifBildirimUnread,
            highlight: _teklifBildirimUnread > 0,
            onTap: () {
              _loadSohbetOzetleri();
              setState(() => _showIlanlarim = true);
            },
          ),
        ),
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _menuTile(
            emoji: '❤️',
            label: S.t('menu_saved'),
            sub: _favoriler.isEmpty
                ? S.t('menu_saved_empty')
                : S.t('menu_saved_count').replaceAll('{n}', '${_favoriler.length}'),
            onTap: () => setState(() => _showKaydedilenler = true),
          ),
        ),
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _menuTile(
            emoji: '🔔',
            label: S.t('menu_notifications'),
            sub: _bildirimler.menuSub,
            onTap: () => setState(() => _showBildirimler = true),
          ),
        ),
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _menuTile(
            emoji: '🗣️',
            label: S.t('menu_language'),
            sub:
                '${LocaleController.instance.lang.flagEmoji} ${LocaleController.instance.lang.nativeLabel}',
            onTap: () => setState(() => _showDilSecimi = true),
          ),
        ),
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _menuTile(
            emoji: '🎨',
            label: 'Uygulama rengi',
            sub: MetoColors.geceModu
                ? '${MetoColors.aktif.name} · Gece'
                : MetoColors.aktif.name,
            onTap: _openRenkTemasiSheet,
          ),
        ),
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _menuTile(
            emoji: '🚫',
            label: S.t('menu_blocked'),
            sub: S.t('menu_blocked_sub'),
            onTap: () => setState(() => _showEngellenenler = true),
          ),
        ),
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _menuTile(
            emoji: 'ℹ️',
            label: S.t('menu_about'),
            sub: S.t('menu_about_sub'),
            onTap: () => setState(() => _showHakkinda = true),
          ),
        ),
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _menuTile(
            emoji: '⚖️',
            label: S.t('menu_terms'),
            sub: S.t('menu_terms_sub'),
            onTap: () {
              _closeProfilPanel();
              Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) =>
                      const LegalDocumentPage(kind: LegalDocKind.terms),
                ),
              );
            },
          ),
        ),
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _menuTile(
            emoji: '⚕️',
            label: S.t('menu_info_note'),
            sub: S.t('menu_info_note_sub'),
            onTap: () {
              _closeProfilPanel();
              Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => const TibbiSorumlulukReddiPage(),
                ),
              );
            },
          ),
        ),
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _menuTile(
            emoji: '🔒',
            label: S.t('menu_privacy'),
            sub: S.t('menu_privacy_sub'),
            onTap: () {
              _closeProfilPanel();
              Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) =>
                      const LegalDocumentPage(kind: LegalDocKind.privacy),
                ),
              );
            },
          ),
        ),
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _menuTile(
            emoji: '💬',
            label: S.t('menu_feedback'),
            sub: S.t('menu_feedback_sub'),
            highlight: true,
            onTap: () => _showIletisimModal(),
          ),
        ),
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: _menuTile(
            emoji: '🗑️',
            label: S.t('menu_delete'),
            sub: S.t('menu_delete_sub'),
            danger: true,
            onTap: _showHesapSilDialog,
          ),
        ),
        _menuTile(
          emoji: '🚪',
          label: S.t('logout'),
          sub: null,
          danger: true,
          onTap: () {
            setState(() {
              _showProfilPanel = false;
              _showCocukProfil = false;
              _showIlanlarim = false;
              _showKullaniciProfil = false;
              _showKaydedilenler = false;
              _showBildirimler = false;
              _showHakkinda = false;
              _showEngellenenler = false;
              _showIyilikLiderleri = false;
              _showMarketLiderleri = false;
              _showAdminUsers = false;
              _showKesfetAdmin = false;
              _showSectionEditors = false;
              _showAccountDeletionAdmin = false;
              _showDilSecimi = false;
            });
            clearRuntimeIlanlar();
            widget.onLogout();
          },
        ),
      ],
    );
  }

  Future<void> _openRenkTemasiSheet() async {
    await showModalBottomSheet<void>(
      context: context,
      backgroundColor: MetoColors.card,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (ctx) {
        final aktifId = MetoColors.aktif.id;
        return SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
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
                  'Uygulama rengi',
                  style: GoogleFonts.nunito(
                    fontSize: 18,
                    fontWeight: FontWeight.w800,
                    color: MetoColors.foreground,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  'Çocuğunuzun tanısının farkındalık rengini seçebilirsiniz.',
                  style: GoogleFonts.nunito(
                    fontSize: 13,
                    height: 1.35,
                    color: MetoColors.mutedFg,
                  ),
                ),
                const SizedBox(height: 12),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  secondary: Icon(
                    Icons.dark_mode_outlined,
                    color: MetoColors.primary,
                  ),
                  title: Text(
                    'Gece modu',
                    style: GoogleFonts.nunito(
                      fontSize: 15,
                      fontWeight: FontWeight.w800,
                      color: MetoColors.foreground,
                    ),
                  ),
                  subtitle: Text(
                    'Koyu arka plan, göz yormaz',
                    style: GoogleFonts.nunito(
                      fontSize: 12,
                      color: MetoColors.mutedFg,
                    ),
                  ),
                  value: MetoColors.geceModu,
                  activeThumbColor: MetoColors.primary,
                  onChanged: (v) async {
                    // Önce sheet kapanmalı; aksi halde renkTemasiSurumu /
                    // MaterialApp ValueKey rebuild açık route üzerinde
                    // MainShell'i dispose eder → gri ekran.
                    Navigator.pop(ctx);
                    await Future<void>.delayed(
                      const Duration(milliseconds: 350),
                    );
                    await saveAndApplyGeceModu(v);
                  },
                ),
                const SizedBox(height: 8),
                for (final p in kMetoPalettes) ...[
                  Material(
                    color: p.id == aktifId
                        ? MetoColors.primary.withValues(alpha: 0.10)
                        : MetoColors.background,
                    borderRadius: BorderRadius.circular(14),
                    child: ListTile(
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(14),
                        side: BorderSide(
                          color: p.id == aktifId
                              ? MetoColors.primary
                              : MetoColors.border,
                        ),
                      ),
                      leading: Container(
                        width: 28,
                        height: 28,
                        decoration: BoxDecoration(
                          color: p.primary,
                          shape: BoxShape.circle,
                        ),
                      ),
                      title: Text(
                        p.name,
                        style: GoogleFonts.nunito(
                          fontSize: 15,
                          fontWeight: FontWeight.w800,
                          color: MetoColors.foreground,
                        ),
                      ),
                      subtitle: Text(
                        p.aciklama,
                        style: GoogleFonts.nunito(
                          fontSize: 12,
                          color: MetoColors.mutedFg,
                        ),
                      ),
                      trailing: p.id == aktifId
                          ? Icon(
                              Icons.check_circle,
                              color: MetoColors.primary,
                            )
                          : null,
                      onTap: () async {
                        // Önce sheet kapanmalı; aksi halde renkTemasiSurumu /
                        // MaterialApp ValueKey rebuild açık route üzerinde
                        // MainShell'i dispose eder → gri ekran.
                        Navigator.pop(ctx);
                        await Future<void>.delayed(
                          const Duration(milliseconds: 350),
                        );
                        await saveAndApplyRenkTemasi(p);
                      },
                    ),
                  ),
                  const SizedBox(height: 8),
                ],
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildDilSecimi() {
    final current = LocaleController.instance.lang;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 8, bottom: 12),
          child: Row(
            children: [
              IconButton(
                onPressed: () => setState(() => _showDilSecimi = false),
                icon: const Icon(Icons.arrow_back),
                tooltip: S.t('back'),
              ),
              Expanded(
                child: Text(
                  S.t('lang_title'),
                  style: TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w800,
                    color: MetoColors.foreground,
                  ),
                ),
              ),
            ],
          ),
        ),
        Text(
          S.t('lang_hint'),
          style: TextStyle(
            fontSize: 13,
            color: MetoColors.mutedFg,
            height: 1.35,
          ),
        ),
        const SizedBox(height: 16),
        for (final lang in AppLang.values) ...[
          Material(
            color: lang == current
                ? MetoColors.primary.withValues(alpha: 0.10)
                : MetoColors.background,
            borderRadius: BorderRadius.circular(14),
            child: ListTile(
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(14),
                side: BorderSide(
                  color: lang == current
                      ? MetoColors.primary
                      : MetoColors.border,
                ),
              ),
              leading: Text(lang.flagEmoji, style: const TextStyle(fontSize: 22)),
              title: Text(
                lang.nativeLabel,
                style: const TextStyle(fontWeight: FontWeight.w800),
              ),
              trailing: lang == current
                  ? Icon(Icons.check_circle, color: MetoColors.primary)
                  : null,
              onTap: () async {
                await LocaleController.instance.setLang(lang);
                if (!mounted) return;
                setState(() => _showDilSecimi = false);
                ScaffoldMessenger.of(context).hideCurrentSnackBar();
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(content: Text(S.t('lang_applied'))),
                );
              },
            ),
          ),
          const SizedBox(height: 8),
        ],
      ],
    );
  }

  Widget _buildEngellenenler() {
    return FutureBuilder<List<BlockedUser>>(
      future: loadBlockedUsers(forceRefresh: true),
      builder: (context, snap) {
        final list = snap.data ?? const <BlockedUser>[];
        final loading = snap.connectionState == ConnectionState.waiting;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.only(top: 16, bottom: 16),
              child: Row(
                children: [
                  IconButton(
                    onPressed: () =>
                        setState(() => _showEngellenenler = false),
                    style:
                        IconButton.styleFrom(backgroundColor: MetoColors.muted),
                    icon: const Icon(Icons.arrow_back, size: 18),
                  ),
                  const SizedBox(width: 8),
                  const Expanded(
                    child: L10nText(
                      'Engellenenler',
                      style: TextStyle(
                        fontSize: 18,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  IconButton(
                    tooltip: S.auto('Yenile'),
                    onPressed: () => setState(() {}),
                    icon: const Icon(Icons.refresh, size: 20),
                  ),
                ],
              ),
            ),
            L10nText(
              'Engellediğiniz kullanıcılar size mesaj gönderemez; sohbetleri listede görünmez.',
              style: TextStyle(
                fontSize: 12,
                color: MetoColors.mutedFg,
                height: 1.35,
              ),
            ),
            const SizedBox(height: 16),
            if (loading)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 32),
                child: Center(child: CircularProgressIndicator()),
              )
            else if (list.isEmpty)
              Padding(
                padding: EdgeInsets.symmetric(vertical: 32),
                child: L10nText(
                  'Engellenen kullanıcı yok.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: MetoColors.mutedFg),
                ),
              )
            else
              ...list.map((b) {
                final name = _peerDisplayName(b.email);
                return Container(
                  margin: const EdgeInsets.only(bottom: 8),
                  padding:
                      const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  decoration: BoxDecoration(
                    color: MetoColors.card,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: MetoColors.border),
                  ),
                  child: Row(
                    children: [
                      CircleAvatar(
                        backgroundColor:
                            MetoColors.primary.withValues(alpha: 0.85),
                        child: Text(
                          contactAvatarLetter(name),
                          style: const TextStyle(
                            color: Colors.white,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          name,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontWeight: FontWeight.w700,
                            fontSize: 14,
                          ),
                        ),
                      ),
                      TextButton(
                        onPressed: () async {
                          try {
                            await unblockUser(b.email);
                            if (!mounted) return;
                            setState(() {});
                            unawaited(_loadSohbetOzetleri());
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(
                                content: L10nText('$name engeli kaldırıldı.'),
                              ),
                            );
                          } catch (e) {
                            if (!mounted) return;
                            ScaffoldMessenger.of(context).showSnackBar(
                              SnackBar(content: L10nText('Kaldırılamadı: $e')),
                            );
                          }
                        },
                        child: L10nText(
                          'Engeli kaldır',
                          style: TextStyle(
                            color: MetoColors.primary,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ],
                  ),
                );
              }),
          ],
        );
      },
    );
  }

  Widget _buildHakkinda() {
    Widget sectionTitle(String text) => Padding(
          padding: const EdgeInsets.only(top: 4, bottom: 8),
          child: Text(
            text,
            style: TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w800,
              color: MetoColors.foreground,
            ),
          ),
        );

    Widget body(String text) => Text(
          text,
          style: TextStyle(
            fontSize: 13,
            height: 1.5,
            color: MetoColors.mutedFg,
            fontWeight: FontWeight.w500,
          ),
        );

    Widget feature({
      required String title,
      required String desc,
    }) =>
        Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                title,
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w800,
                  color: MetoColors.foreground,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                desc,
                style: TextStyle(
                  fontSize: 13,
                  height: 1.45,
                  color: MetoColors.mutedFg,
                ),
              ),
            ],
          ),
        );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 8, bottom: 12),
          child: Row(
            children: [
              IconButton(
                onPressed: () => setState(() => _showHakkinda = false),
                style: IconButton.styleFrom(backgroundColor: MetoColors.muted),
                icon: const Icon(Icons.arrow_back, size: 18),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: L10nText(
                  'Hakkında',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: MetoColors.foreground,
                  ),
                ),
              ),
            ],
          ),
        ),
        Container(
          padding: const EdgeInsets.all(16),
          decoration: BoxDecoration(
            color: MetoColors.card,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: MetoColors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              sectionTitle('Engelsiz Club'),
              body(
                'Engelsiz Club, özel gereksinimli bireylerin ve ailelerinin '
                'yaşamını kolaylaştırmak, ihtiyaç duydukları bilgiye, haklara '
                've toplumsal destek ağlarına en hızlı şekilde ulaşmalarını '
                'sağlamak amacıyla geliştirilmiş kapsamlı bir dayanışma ve '
                'rehberlik platformudur.',
              ),
              const SizedBox(height: 12),
              body(
                'Yola çıkış amacımız; engelli bireylerin toplumsal hayata tam '
                've etkin katılımını desteklemek, ailelerin hayatını '
                'zorlaştıran süreçlerde rehberlik etmek ve yardımlaşma '
                'köprüleri kurmaktır.',
              ),
              const SizedBox(height: 20),
              sectionTitle('Uygulamamızda Neler Bulabilirsiniz?'),
              feature(
                title: 'Bilgi Kütüphanesi',
                desc:
                    'Özel gereksinimli bireyler ve aileler için bilgilendirme '
                    'amaçlı içerikler sunar. Bu bölüm klinik hizmet değildir; '
                    'kaynaklara ve topluluk bilgisine erişimi kolaylaştırır.',
              ),
              feature(
                title: 'Harita ve Lokasyonlar',
                desc:
                    'Yakındaki destek merkezlerini ve kamuya açık konumları '
                    'bulmanıza yardımcı olur.',
              ),
              feature(
                title: 'İlanlar Platformu',
                desc:
                    'Yardımcı ekipman satıcılarını bulmak, bakıcı ilanları yayınlamak '
                    've ikinci el ekipman paylaşımı için dayanışma alanı sunar.',
              ),
              feature(
                title: 'Topluluk & Forum',
                desc:
                    'Ailelerin birbirleriyle iletişim kurmasını ve bilgi '
                    'paylaşımını destekleyen topluluk alanıdır.',
              ),
              feature(
                title: 'Haklar ve Mevzuat',
                desc:
                    'Engelli hakları, sosyal yardımlar ve yasal düzenlemeler '
                    'hakkında bilgilendirme amaçlı rehberlik sunar.',
              ),
              const SizedBox(height: 8),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: MetoColors.card,
                  borderRadius: BorderRadius.circular(12),
                  border: Border.all(
                    color: MetoColors.primary.withValues(alpha: 0.25),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Icon(
                          Icons.info_outline,
                          color: MetoColors.primary,
                          size: 22,
                        ),
                        const SizedBox(width: 8),
                        L10nText(
                          'Platform Hakkında',
                          style: TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w800,
                            color: MetoColors.foreground,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    body(
                      'Engelsiz Club sosyal destek ve topluluk platformudur; '
                      'klinik hizmet sunmaz.\n\n'
                      'Uygulamanın amacı;\n'
                      '• ailelerin birbirleriyle iletişim kurmasını sağlamak\n'
                      '• bilgi paylaşımını desteklemek\n'
                      '• destek merkezlerini bulmak\n'
                      '• yardımcı ekipman satıcılarını bulmak\n'
                      '• bakıcı ilanları yayınlamak\n'
                      '• ikinci el ekipman paylaşımını sağlamak\n'
                      '• açık bilimsel kaynaklarda arama kolaylığı sunmaktır.\n\n'
                      'Uygulama hiçbir şekilde kişisel tavsiye üretmez.',
                    ),
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      child: OutlinedButton(
                        onPressed: () {
                          Navigator.of(context).push(
                            MaterialPageRoute<void>(
                              builder: (_) => const TibbiSorumlulukReddiPage(),
                            ),
                          );
                        },
                        style: OutlinedButton.styleFrom(
                          foregroundColor: MetoColors.primary,
                          side: BorderSide(color: MetoColors.primary),
                        ),
                        child: const L10nText('Bilgilendirme Notu'),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: MetoColors.primary.withValues(alpha: 0.08),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: L10nText(
                  'Engelsiz Club ile kimse yalnız değil; engelleri birlikte aşıyoruz.',
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    height: 1.4,
                    color: MetoColors.primary,
                  ),
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Future<void> _refreshDeletionBadge() async {
    try {
      final n = await fetchAdminPendingDeletionCount();
      if (!mounted) return;
      setState(() => _pendingDeletionCount = n);
    } catch (_) {}
  }

  Future<void> _showHesapSilDialog() async {
    await showAccountDeletionRequestFlow(
      context,
      userEmail: widget.user.email,
      displayName: widget.user.name,
    );
  }

  void _showIletisimModal() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) => _IletisimSheet(
        userName: widget.user.name,
        userEmail: widget.user.email,
      ),
    );
  }

  Widget _buildKrediSatin() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 16, bottom: 16),
          child: Row(
            children: [
              IconButton(
                onPressed: () => setState(() {
                  if (_krediStep == _KrediStep.odeme) {
                    _krediStep = _KrediStep.paket;
                  } else {
                    _resetKredi();
                  }
                }),
                style: IconButton.styleFrom(backgroundColor: MetoColors.muted),
                icon: const Icon(Icons.arrow_back, size: 18),
              ),
              const SizedBox(width: 8),
              Text(
                switch (_krediStep) {
                  _KrediStep.paket => _krediYukleLabel,
                  _KrediStep.odeme => 'Mağaza Ödemesi',
                },
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w800,
                  color: MetoColors.foreground,
                ),
              ),
              const Spacer(),
              Text(
                _krediStep == _KrediStep.paket ? '1/2' : '2/2',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: MetoColors.mutedFg,
                ),
              ),
            ],
          ),
        ),
        if (_krediStep == _KrediStep.paket) _buildKrediPaketStep(),
        if (_krediStep == _KrediStep.odeme) _buildKrediOdemeStep(),
      ],
    );
  }

  Widget _buildKrediPaketStep() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          decoration: BoxDecoration(
            color: MetoColors.muted,
            borderRadius: BorderRadius.circular(16),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                _isAileRole ? 'Mevcut iyilik puanınız' : 'Mevcut puanınız',
                style: TextStyle(fontSize: 14, color: MetoColors.mutedFg),
              ),
              L10nText(
                '${_isAileRole ? '💚' : '🪙'} $_userKredi $_krediBirimLabel',
                style: TextStyle(
                  fontSize: 16,
                  fontWeight: FontWeight.w800,
                  color: MetoColors.primary,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 20),
        L10nText(
          'PAKET SEÇ',
          style: TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w700,
            letterSpacing: 0.8,
            color: MetoColors.mutedFg,
          ),
        ),
        const SizedBox(height: 12),
        if (StoreBillingService.instance.isSupported &&
            StoreBillingService.instance.isReady &&
            !StoreBillingService.instance.hasAnyProduct)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: const Color(0xFFFEF3C7),
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: const Color(0xFFF59E0B)),
              ),
              child: L10nText(
                StoreBillingService.instance.isIos
                    ? 'App Store bu paketleri henüz listelemedi. Sandbox’ta Paid Apps Agreement aktif olmalı; App Store Connect’te ${StoreProductIds.configuredIdsHint} Consumable ürünleri bu sürümle incelemeye eklenmeli. Sahte ödeme yapılmaz.'
                    : 'Mağaza ürünleri yüklenemedi. Play Console’da ${StoreProductIds.configuredIdsHint} tanımlı ve etkin olmalı.',
                style: const TextStyle(
                  fontSize: 13,
                  height: 1.35,
                  fontWeight: FontWeight.w600,
                  color: Color(0xFF92400E),
                ),
              ),
            ),
          ),
        ..._krediPaketleri.map((p) {
          return Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Material(
              color: p.popular ? MetoColors.selectedBg : MetoColors.card,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(16),
                side: BorderSide(
                  color: p.popular ? MetoColors.primary : MetoColors.border,
                  width: 2,
                ),
              ),
              child: InkWell(
                borderRadius: BorderRadius.circular(16),
                onTap: () => setState(() {
                  _seciliPaket = p;
                  _krediStep = _KrediStep.odeme;
                }),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(minHeight: 72),
                  child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 16,
                  ),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                L10nText(
                                  '${p.adet} $_krediBirimLabelCap',
                                  style: TextStyle(
                                    fontSize: 16,
                                    fontWeight: FontWeight.w800,
                                    color: MetoColors.foreground,
                                  ),
                                ),
                                if (p.popular) ...[
                                  const SizedBox(width: 8),
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 8,
                                      vertical: 2,
                                    ),
                                    decoration: BoxDecoration(
                                      color: MetoColors.primary,
                                      borderRadius: BorderRadius.circular(99),
                                    ),
                                    child: const L10nText(
                                      'Popüler',
                                      style: TextStyle(
                                        fontSize: 11,
                                        fontWeight: FontWeight.w700,
                                        color: Colors.white,
                                      ),
                                    ),
                                  ),
                                ],
                              ],
                            ),
                            const SizedBox(height: 2),
                            L10nText(
                              _paketDescLabel(p),
                              style: TextStyle(
                                fontSize: 12,
                                color: MetoColors.mutedFg,
                              ),
                            ),
                            Text(
                              _paketBirimLabel(p).replaceAll(
                                '/puan',
                                _isAileRole ? '/iyilik puanı' : '/puan',
                              ),
                              style: TextStyle(
                                fontSize: 10,
                                fontWeight: FontWeight.w600,
                                color:
                                    MetoColors.primary.withValues(alpha: 0.7),
                              ),
                            ),
                          ],
                        ),
                      ),
                      Text(
                        _paketFiyatLabel(p),
                        style: TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w800,
                          color: MetoColors.primary,
                        ),
                      ),
                    ],
                  ),
                ),
                ),
              ),
            ),
          );
        }),
        L10nText(
          'Ödeme ${StoreBillingService.instance.storeName} üzerinden alınır',
          textAlign: TextAlign.center,
          style: TextStyle(fontSize: 12, color: MetoColors.mutedFg),
        ),
      ],
    );
  }

  Widget _buildKrediOdemeStep() {
    final paket = _seciliPaket;
    if (paket == null) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          decoration: BoxDecoration(
            gradient: LinearGradient(
              colors: [
                MetoColors.primary,
                Color.alphaBlend(const Color(0x40000000), MetoColors.primary),
              ],
            ),
            borderRadius: BorderRadius.circular(16),
          ),
          child: Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    L10nText(
                      'Ödenecek Tutar',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: Colors.white.withValues(alpha: 0.7),
                      ),
                    ),
                    const SizedBox(height: 2),
                    L10nText(
                      '${paket.adet} $_krediBirimLabelCap',
                      style: const TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: Colors.white,
                      ),
                    ),
                  ],
                ),
              ),
              Text(
                _paketFiyatLabel(paket),
                style: const TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.w800,
                  color: Colors.white,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),
        _buildStoreOdemeForm(),
      ],
    );
  }

  Future<void> _handleStoreOdeme() async {
    final paket = _seciliPaket;
    if (paket == null) return;
    final store = StoreBillingService.instance;
    if (!store.isSupported) {
      if (!mounted) return;
      await showDialog<void>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const L10nText('Mağaza ödemesi'),
          content: L10nText(
            'Ödeme yalnızca iPhone/iPad uygulamasında App Store üzerinden yapılır.\n\n'
            'Web tarayıcıda mağaza ödemesi desteklenmez.',
          ),
          actions: [
            FilledButton(
              onPressed: () => Navigator.pop(ctx),
              child: const L10nText('Tamam'),
            ),
          ],
        ),
      );
      return;
    }
    setState(() => _odemeYukleniyor = true);
    try {
      if (store.isAndroid) {
        final playOk = await isGooglePlayAvailable();
        if (!playOk) {
          if (mounted) {
            _showCenteredNotice(
              'Google Play şu an kullanılamıyor. Play Store ve Google Play '
              'Hizmetleri’nin güncel ve açık olduğundan emin olun, ardından '
              'uygulamayı yeniden başlatın.',
            );
          }
          return;
        }
      }
      await _initStoreBilling();
      final result = await store.buyKrediPaket(paket.adet);
      if (!mounted) return;
      switch (result) {
        case StoreBuyResult.started:
          break;
        case StoreBuyResult.productNotFound:
          _showCenteredNotice(
            store.isIos
                ? 'Satın alma ürünü App Store’da bulunamadı (${StoreProductIds.configuredIdsHint}). App Store Connect’te Consumable oluşturup bu sürümle incelemeye ekleyin; Paid Apps Agreement Active olmalı. Uygulama sahte ödeme yapmaz.'
                : 'Ürün bulunamadı. ${store.storeName}’da ${StoreProductIds.configuredIdsHint} ürünleri tanımlı ve etkin mi kontrol edin.',
          );
        case StoreBuyResult.storeUnavailable:
          _showCenteredNotice(
            store.lastError ??
                '${store.storeName} şu an kullanılamıyor. Sandbox hesabı ve mağaza bağlantısını kontrol edin.',
          );
        case StoreBuyResult.failed:
          _showCenteredNotice(
            store.lastError ??
                '${store.storeName} satın alma penceresi açılamadı. İptal ettiyseniz tekrar deneyin.',
          );
      }
    } catch (e) {
      if (mounted) {
        _showCenteredNotice('${store.storeName} ödeme başlatılamadı: $e');
      }
    } finally {
      if (mounted) setState(() => _odemeYukleniyor = false);
    }
  }

  Widget _buildStoreOdemeForm() {
    final store = StoreBillingService.instance;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        FilledButton.icon(
          onPressed: _odemeYukleniyor ? null : _handleStoreOdeme,
          style: FilledButton.styleFrom(
            backgroundColor: MetoColors.primary,
            foregroundColor: Colors.white,
            minimumSize: const Size.fromHeight(56),
            padding: const EdgeInsets.symmetric(vertical: 16, horizontal: 16),
            tapTargetSize: MaterialTapTargetSize.padded,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
            ),
          ),
          icon: _odemeYukleniyor
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: Colors.white,
                  ),
                )
              : Icon(store.isIos ? Icons.phone_iphone : Icons.shop),
          label: Text(
            _odemeYukleniyor
                ? '${store.storeName} açılıyor…'
                : '${store.storeName} ile ${_seciliPaket == null ? '' : _paketFiyatLabel(_seciliPaket!)} Öde',
            style: const TextStyle(fontWeight: FontWeight.w800),
          ),
        ),
      ],
    );
  }

  Widget _chip(String text, Color bg, Color fg) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(99),
      ),
      child: Text(
        text,
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w700,
          color: fg,
        ),
      ),
    );
  }

  Widget _menuTile({
    required String emoji,
    required String label,
    required String? sub,
    required VoidCallback onTap,
    bool danger = false,
    bool highlight = false,
    int badge = 0,
  }) {
    return Material(
      color: danger
          ? (MetoColors.geceModu
              ? const Color(0xFF3A1F1F)
              : const Color(0xFFFEF2F2))
          : highlight
              ? MetoColors.selectedBg
              : MetoColors.background,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(
          color: danger
              ? (MetoColors.geceModu
                  ? const Color(0xFF7F2A2A)
                  : const Color(0xFFFEE2E2))
              : highlight
                  ? MetoColors.primary.withAlpha(0x55)
                  : MetoColors.border,
          width: highlight ? 2 : 1,
        ),
      ),
      child: InkWell(
        borderRadius: BorderRadius.circular(16),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
          child: Row(
            children: [
              Stack(
                clipBehavior: Clip.none,
                children: [
                  Text(emoji, style: const TextStyle(fontSize: 20)),
                  if (badge > 0)
                    Positioned(
                      right: -8,
                      top: -6,
                      child: Container(
                        constraints: const BoxConstraints(minWidth: 16),
                        height: 16,
                        padding: const EdgeInsets.symmetric(horizontal: 4),
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: const Color(0xFFEF4444),
                          borderRadius: BorderRadius.circular(99),
                        ),
                        child: Text(
                          badge > 9 ? '9+' : '$badge',
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 9,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      ),
                    ),
                ],
              ),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      label,
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w800,
                        color: danger
                            ? const Color(0xFFDC2626)
                            : MetoColors.foreground,
                      ),
                    ),
                    if (sub != null)
                      Text(
                        sub,
                        style: TextStyle(
                          fontSize: 12,
                          color: MetoColors.mutedFg,
                        ),
                      ),
                  ],
                ),
              ),
              if (!danger)
                Icon(
                  Icons.chevron_right,
                  size: 18,
                  color: highlight ? MetoColors.primary : MetoColors.mutedFg,
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _KullaniciProfilForm extends StatefulWidget {
  const _KullaniciProfilForm({
    required this.initial,
    required this.role,
    required this.email,
    required this.onBack,
    required this.onSaved,
  });

  final KullaniciProfil initial;
  final String role;
  final String email;
  final VoidCallback onBack;
  final ValueChanged<KullaniciProfil> onSaved;

  @override
  State<_KullaniciProfilForm> createState() => _KullaniciProfilFormState();
}

class _KullaniciProfilFormState extends State<_KullaniciProfilForm> {
  late final TextEditingController _adSoyad;
  late final TextEditingController _telefon;
  late final TextEditingController _meslek;
  late final TextEditingController _egitim;
  late final TextEditingController _deneyim;
  late final TextEditingController _uzmanliklar;
  late final TextEditingController _sertifikalar;
  late final TextEditingController _calismaSekli;
  late final TextEditingController _hakkimda;
  late LocationData _loc;
  bool _saving = false;

  bool get _isUzman => widget.role == 'uzman';
  bool get _isBakici => widget.role == 'bakici';
  bool get _isAile => !_isUzman && !_isBakici;

  String get _roleLabel =>
      (_isUzman || _isBakici) ? 'Destek Veren' : 'Destek Arayan';

  @override
  void initState() {
    super.initState();
    final p = widget.initial;
    _adSoyad = TextEditingController(text: p.adSoyad);
    _telefon = TextEditingController(text: p.telefon);
    _meslek = TextEditingController(text: p.meslek);
    _egitim = TextEditingController(text: p.egitim);
    _deneyim = TextEditingController(text: p.deneyimYili);
    _uzmanliklar = TextEditingController(text: p.uzmanliklar);
    _sertifikalar = TextEditingController(text: p.sertifikalar);
    _calismaSekli = TextEditingController(text: p.calismaSekli);
    _hakkimda = TextEditingController(text: p.hakkimda);
    _loc = p.location.countryCode.isEmpty && p.sehir.isEmpty
        ? LocationData(
            countryCode: countryCodeForLang(LocaleController.instance.lang),
          )
        : p.location;
  }

  @override
  void dispose() {
    _adSoyad.dispose();
    _telefon.dispose();
    _meslek.dispose();
    _egitim.dispose();
    _deneyim.dispose();
    _uzmanliklar.dispose();
    _sertifikalar.dispose();
    _calismaSekli.dispose();
    _hakkimda.dispose();
    super.dispose();
  }

  InputDecoration _dec(String hint) => InputDecoration(
        hintText: hint,
        hintStyle: TextStyle(color: MetoColors.mutedFg, fontSize: 14),
        filled: true,
        fillColor: MetoColors.background,
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: MetoColors.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: MetoColors.border),
        ),
      );

  Widget _label(String text) => Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Text(
          text.toUpperCase(),
          style: TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w800,
            color: MetoColors.mutedFg,
            letterSpacing: 0.4,
          ),
        ),
      );

  Widget _phoneField() {
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _label('Cep telefonu (opsiyonel)'),
          TextField(
            controller: _telefon,
            keyboardType: TextInputType.phone,
            inputFormatters: [
              FilteringTextInputFormatter.allow(RegExp(r'[0-9+\s\-()]')),
            ],
            decoration: _dec('Örn. 05xx xxx xx xx'),
          ),
        ],
      ),
    );
  }

  Widget _field(
    String label,
    TextEditingController controller,
    String hint, {
    int maxLines = 1,
    TextInputType? keyboardType,
  }) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          _label(label),
          TextField(
            controller: controller,
            maxLines: maxLines,
            keyboardType: keyboardType,
            textCapitalization: TextCapitalization.sentences,
            decoration: _dec(hint),
          ),
        ],
      ),
    );
  }

  Future<void> _save() async {
    if (_adSoyad.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: L10nText('Lütfen ad ve soyadınızı girin')),
      );
      return;
    }
    setState(() => _saving = true);
    widget.onSaved(KullaniciProfil(
      adSoyad: _adSoyad.text.trim(),
      telefon: _telefon.text.trim(),
      countryCode: _loc.countryCode,
      sehir: _loc.legacyCity,
      ilce: _loc.legacyDistrict,
      meslek: _meslek.text.trim(),
      egitim: _egitim.text.trim(),
      deneyimYili: _deneyim.text.trim(),
      uzmanliklar: _uzmanliklar.text.trim(),
      sertifikalar: _sertifikalar.text.trim(),
      calismaSekli: _calismaSekli.text.trim(),
      hakkimda: _hakkimda.text.trim(),
    ));
    if (mounted) setState(() => _saving = false);
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 16, bottom: 16),
          child: Row(
            children: [
              IconButton(
                onPressed: widget.onBack,
                style: IconButton.styleFrom(backgroundColor: MetoColors.muted),
                icon: const Icon(Icons.arrow_back, size: 18),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: L10nText(
                  '$_roleLabel Profili & Özgeçmiş',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: MetoColors.foreground,
                  ),
                ),
              ),
            ],
          ),
        ),
        Container(
          padding: const EdgeInsets.all(12),
          margin: const EdgeInsets.only(bottom: 16),
          decoration: BoxDecoration(
            color: MetoColors.selectedBg,
            borderRadius: BorderRadius.circular(12),
          ),
          child: L10nText(
            'Profiliniz başlangıçta boştur. Bilgileri siz doldurur ve istediğiniz zaman güncellersiniz.',
            style: TextStyle(
              fontSize: 12,
              color: MetoColors.primary,
              height: 1.4,
            ),
          ),
        ),
        _field('Ad Soyad', _adSoyad, 'Adınız ve soyadınız'),
        _label('E-posta'),
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
          margin: const EdgeInsets.only(bottom: 14),
          decoration: BoxDecoration(
            color: MetoColors.muted,
            borderRadius: BorderRadius.circular(12),
          ),
          child: Text(
            widget.email,
            style: TextStyle(fontSize: 14, color: MetoColors.mutedFg),
          ),
        ),
        if (_isAile) _phoneField(),
        LocationCascadePicker(
          value: _loc,
          requireFullSelection: false,
          showAnywhereOption: false,
          onChanged: (loc) => setState(() => _loc = loc),
        ),
        const SizedBox(height: 14),
        if (_isUzman) ...[
          _phoneField(),
          _field('Meslek / Uzmanlık Unvanı', _meslek,
              'Örn. Fizyoterapist, Dil Terapisti'),
          _field('Eğitim', _egitim, 'Okul, bölüm ve mezuniyet yılı'),
          _field('Deneyim', _deneyim, 'Örn. 8 yıl'),
          _field('Çalışma Alanları', _uzmanliklar,
              'Durumlar, destek ve uzmanlık alanları',
              maxLines: 3),
          _field('Sertifikalar', _sertifikalar, 'Sertifika ve eğitimleri yazın',
              maxLines: 3),
          _field('Çalışma Şekli', _calismaSekli,
              'Evde, merkezde, online; uygun gün ve saatler'),
        ] else if (_isBakici) ...[
          _phoneField(),
          _field('Mesleki Tanım', _meslek,
              'Örn. Özel gereksinimli çocuk bakıcısı'),
          _field('Eğitim', _egitim, 'Okul ve alınan eğitimler'),
          _field('Deneyim', _deneyim, 'Örn. 5 yıl'),
          _field('Deneyim Alanları', _uzmanliklar,
              'Çalıştığınız yaş grupları ve tanılar',
              maxLines: 3),
          _field('Sertifikalar', _sertifikalar,
              'İlk yardım ve bakım sertifikaları',
              maxLines: 3),
          _field('Çalışma Tercihi', _calismaSekli,
              'Tam/yarı zamanlı, yatılı, uygun günler'),
        ] else ...[
          _field('Aile / Veli Bilgisi', _meslek,
              'Örn. Anne, baba veya yasal vasi'),
          _field('Aradığınız Destek', _uzmanliklar,
              'Uzman, bakım veya eğitim ihtiyaçlarınız',
              maxLines: 3),
          _field(
              'Tercihler', _calismaSekli, 'Uygun gün, saat ve çalışma şekli'),
        ],
        _field(
          'Hakkımda',
          _hakkimda,
          _isAile
              ? 'Ailenizi ve beklentilerinizi kısaca tanıtın'
              : 'Kendinizi ve mesleki yaklaşımınızı tanıtın',
          maxLines: 5,
        ),
        const SizedBox(height: 6),
        FilledButton(
          onPressed: _saving ? null : _save,
          style: FilledButton.styleFrom(
            backgroundColor: MetoColors.primary,
            foregroundColor: Colors.white,
            padding: const EdgeInsets.symmetric(vertical: 14),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
            ),
          ),
          child: Text(
            _saving ? 'Kaydediliyor...' : 'Profili Kaydet',
            style: const TextStyle(fontWeight: FontWeight.w800),
          ),
        ),
      ],
    );
  }
}

class _CocukProfilForm extends StatefulWidget {
  const _CocukProfilForm({
    required this.initial,
    required this.onBack,
    required this.onSaved,
  });

  final CocukProfil initial;
  final VoidCallback onBack;
  final ValueChanged<CocukProfil> onSaved;

  @override
  State<_CocukProfilForm> createState() => _CocukProfilFormState();
}

class _CocukProfilFormState extends State<_CocukProfilForm> {
  late final TextEditingController _ad;
  late final TextEditingController _dogum;
  late final TextEditingController _not;
  late final TextEditingController _terapi;
  late String _cinsiyet;
  late List<String> _tanilar;
  bool _saving = false;

  @override
  void initState() {
    super.initState();
    final p = widget.initial;
    _ad = TextEditingController(text: p.ad);
    _dogum = TextEditingController(text: p.dogumTarihi);
    _not = TextEditingController(text: p.gelisimNotu);
    _terapi = TextEditingController(text: p.terapiler);
    _cinsiyet = p.cinsiyet;
    _tanilar = List<String>.from(p.tanilar);
  }

  @override
  void dispose() {
    _ad.dispose();
    _dogum.dispose();
    _not.dispose();
    _terapi.dispose();
    super.dispose();
  }

  Future<void> _pickDate() async {
    final now = DateTime.now();
    final initial = DateTime.tryParse(_dogum.text) ??
        DateTime(now.year - 5, now.month, now.day);
    final picked = await showDatePicker(
      context: context,
      locale: const Locale('tr'),
      initialDate: initial.isAfter(now) ? now : initial,
      firstDate: DateTime(now.year - 25),
      lastDate: now,
      helpText: 'Doğum tarihi',
      cancelText: 'İptal',
      confirmText: 'Seç',
    );
    if (picked == null) return;
    setState(() {
      _dogum.text =
          '${picked.year}-${picked.month.toString().padLeft(2, '0')}-${picked.day.toString().padLeft(2, '0')}';
    });
  }

  Future<void> _save() async {
    final ad = _ad.text.trim();
    if (ad.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: L10nText('Lütfen çocuğun adını girin')),
      );
      return;
    }
    setState(() => _saving = true);
    final profil = CocukProfil(
      ad: ad,
      dogumTarihi: _dogum.text.trim(),
      cinsiyet: _cinsiyet,
      tanilar: List<String>.from(_tanilar),
      gelisimNotu: _not.text.trim(),
      terapiler: _terapi.text.trim(),
    );
    widget.onSaved(profil);
    if (mounted) setState(() => _saving = false);
  }

  InputDecoration _dec(String hint) => InputDecoration(
        hintText: hint,
        hintStyle: TextStyle(color: MetoColors.mutedFg, fontSize: 14),
        filled: true,
        fillColor: MetoColors.background,
        contentPadding:
            const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: MetoColors.border),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: BorderSide(color: MetoColors.border),
        ),
      );

  Widget _label(String text) => Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Text(
          text.toUpperCase(),
          style: TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w800,
            color: MetoColors.mutedFg,
            letterSpacing: 0.4,
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 16, bottom: 16),
          child: Row(
            children: [
              IconButton(
                onPressed: widget.onBack,
                style: IconButton.styleFrom(backgroundColor: MetoColors.muted),
                icon: const Icon(Icons.arrow_back, size: 18),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: L10nText(
                  'Çocuk Profilim',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: MetoColors.foreground,
                  ),
                ),
              ),
            ],
          ),
        ),
        Container(
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(
            color: MetoColors.selectedBg,
            borderRadius: BorderRadius.circular(12),
            border:
                Border.all(color: MetoColors.primary.withValues(alpha: 0.2)),
          ),
          child: L10nText(
            'Durum ve gelişim bilgileri yalnızca sizin hesabınızda saklanır; ilan ve tekliflerde otomatik paylaşılmaz.',
            style: TextStyle(
              fontSize: 12,
              color: MetoColors.primary,
              height: 1.4,
            ),
          ),
        ),
        const SizedBox(height: 16),
        _label('Çocuk adı'),
        TextField(
          controller: _ad,
          textCapitalization: TextCapitalization.words,
          decoration: _dec('Örn. Elif'),
        ),
        const SizedBox(height: 14),
        _label('Doğum tarihi'),
        TextField(
          controller: _dogum,
          readOnly: true,
          onTap: _pickDate,
          decoration: _dec('Tarih seçin').copyWith(
            suffixIcon: const Icon(Icons.calendar_today_outlined, size: 18),
          ),
        ),
        const SizedBox(height: 14),
        _label('Cinsiyet'),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: kCocukCinsiyetSecenekleri.map((c) {
            final active = _cinsiyet == c;
            return ChoiceChip(
              label: Text(c),
              selected: active,
              onSelected: (_) => setState(() => _cinsiyet = c),
              selectedColor: MetoColors.primary,
              labelStyle: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w700,
                color: active ? Colors.white : MetoColors.foreground,
              ),
              backgroundColor: MetoColors.muted,
              side: BorderSide.none,
              showCheckmark: false,
            );
          }).toList(),
        ),
        const SizedBox(height: 14),
        _label('Durum(lar)'),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: kCocukTaniSecenekleri.map((t) {
            final active = _tanilar.contains(t);
            return FilterChip(
              label: Text(t),
              selected: active,
              onSelected: (v) => setState(() {
                if (v) {
                  _tanilar.add(t);
                } else {
                  _tanilar.remove(t);
                }
              }),
              selectedColor: MetoColors.primary,
              checkmarkColor: Colors.white,
              labelStyle: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color: active ? Colors.white : MetoColors.foreground,
              ),
              backgroundColor: MetoColors.muted,
              side: BorderSide.none,
            );
          }).toList(),
        ),
        const SizedBox(height: 14),
        _label('Devam eden terapiler'),
        TextField(
          controller: _terapi,
          decoration: _dec('Örn. Fizyoterapi, ABA, dil terapisi'),
        ),
        const SizedBox(height: 14),
        _label('Gelişim notları'),
        TextField(
          controller: _not,
          maxLines: 4,
          decoration: _dec('Gözlemleriniz, hedefler, önemli notlar...'),
        ),
        const SizedBox(height: 20),
        FilledButton(
          onPressed: _saving ? null : _save,
          style: FilledButton.styleFrom(
            backgroundColor: MetoColors.primary,
            foregroundColor: Colors.white,
            padding: const EdgeInsets.symmetric(vertical: 14),
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(16),
            ),
          ),
          child: Text(
            _saving ? 'Kaydediliyor...' : 'Kaydet',
            style: const TextStyle(fontWeight: FontWeight.w800),
          ),
        ),
      ],
    );
  }
}

class _IletisimSheet extends StatefulWidget {
  const _IletisimSheet({
    required this.userName,
    required this.userEmail,
  });

  final String userName;
  final String userEmail;

  @override
  State<_IletisimSheet> createState() => _IletisimSheetState();
}

class _IletisimSheetState extends State<_IletisimSheet> {
  String _type = 'dilek';
  final _subject = TextEditingController();
  final _message = TextEditingController();
  bool _sent = false;
  bool _sending = false;

  static const _types = [
    ('dilek', 'Dilek', '🌟'),
    ('sikayet', 'Şikayet', '⚠️'),
    ('oneri', 'Öneri', '💡'),
    ('diger', 'Diğer', '📝'),
  ];

  @override
  void dispose() {
    _subject.dispose();
    _message.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_sending) return;
    setState(() => _sending = true);
    try {
      await submitGorusToAdmin(
        type: _type,
        subject: _subject.text,
        message: _message.text,
        actorName: widget.userName,
      );
      if (!mounted) return;
      setState(() {
        _sending = false;
        _sent = true;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _sending = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: L10nText('Gönderilemedi: $e')),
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
          borderRadius: BorderRadius.vertical(top: Radius.circular(28)),
        ),
        child: SafeArea(
          top: false,
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const SizedBox(height: 12),
              Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: MetoColors.border,
                  borderRadius: BorderRadius.circular(99),
                ),
              ),
              Padding(
                padding: const EdgeInsets.fromLTRB(20, 12, 12, 12),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          L10nText(
                            'İletişim',
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w800,
                              color: MetoColors.foreground,
                            ),
                          ),
                          L10nText(
                            'Dilek, şikayet ve önerilerinizi iletin',
                            style: TextStyle(
                              fontSize: 12,
                              color: MetoColors.mutedFg,
                            ),
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      onPressed: () => Navigator.pop(context),
                      style: IconButton.styleFrom(
                        backgroundColor: MetoColors.muted,
                      ),
                      icon: const Icon(Icons.close, size: 16),
                    ),
                  ],
                ),
              ),
              Divider(height: 1, color: MetoColors.border),
              if (_sent)
                Padding(
                  padding: const EdgeInsets.fromLTRB(24, 40, 24, 40),
                  child: Column(
                    children: [
                      Container(
                        width: 64,
                        height: 64,
                        alignment: Alignment.center,
                        decoration: BoxDecoration(
                          color: MetoColors.selectedBg,
                          shape: BoxShape.circle,
                        ),
                        child: const Text('✅', style: TextStyle(fontSize: 28)),
                      ),
                      const SizedBox(height: 12),
                      L10nText(
                        'İletildi!',
                        style: TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                          color: MetoColors.foreground,
                        ),
                      ),
                      const SizedBox(height: 6),
                      L10nText(
                        'Mesajınız ekibimize ulaştı. En kısa sürede dönüş yapacağız.',
                        textAlign: TextAlign.center,
                        style: TextStyle(
                          fontSize: 14,
                          color: MetoColors.mutedFg,
                        ),
                      ),
                      const SizedBox(height: 16),
                      FilledButton(
                        onPressed: () => Navigator.pop(context),
                        style: FilledButton.styleFrom(
                          backgroundColor: MetoColors.primary,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(
                            horizontal: 28,
                            vertical: 12,
                          ),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(16),
                          ),
                        ),
                        child: const L10nText(
                          'Kapat',
                          style: TextStyle(fontWeight: FontWeight.w800),
                        ),
                      ),
                    ],
                  ),
                )
              else
                Padding(
                  padding: const EdgeInsets.fromLTRB(20, 16, 20, 24),
                  child: SingleChildScrollView(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        L10nText(
                          'Mesaj Türü',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: MetoColors.mutedFg,
                          ),
                        ),
                        const SizedBox(height: 8),
                        Row(
                          children: [
                            for (final t in _types)
                              Expanded(
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 3,
                                  ),
                                  child: Material(
                                    color: _type == t.$1
                                        ? MetoColors.selectedBg
                                        : MetoColors.muted,
                                    shape: RoundedRectangleBorder(
                                      borderRadius: BorderRadius.circular(16),
                                      side: BorderSide(
                                        color: _type == t.$1
                                            ? MetoColors.primary
                                            : Colors.transparent,
                                        width: 2,
                                      ),
                                    ),
                                    child: InkWell(
                                      borderRadius: BorderRadius.circular(16),
                                      onTap: () => setState(() => _type = t.$1),
                                      child: Padding(
                                        padding: const EdgeInsets.symmetric(
                                          vertical: 10,
                                        ),
                                        child: Column(
                                          children: [
                                            Text(
                                              t.$3,
                                              style: const TextStyle(
                                                fontSize: 18,
                                              ),
                                            ),
                                            Text(
                                              t.$2,
                                              style: TextStyle(
                                                fontSize: 11,
                                                fontWeight: FontWeight.w700,
                                                color: _type == t.$1
                                                    ? MetoColors.primary
                                                    : MetoColors.mutedFg,
                                              ),
                                            ),
                                          ],
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                          ],
                        ),
                        const SizedBox(height: 16),
                        Text.rich(
                          TextSpan(
                            children: [
                              TextSpan(
                                text: 'Konu ',
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: MetoColors.mutedFg,
                                ),
                              ),
                              TextSpan(
                                text: '*',
                                style: TextStyle(
                                  fontSize: 12,
                                  color: Color(0xFFF87171),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 6),
                        TextField(
                          controller: _subject,
                          maxLength: 80,
                          onChanged: (_) => setState(() {}),
                          decoration: InputDecoration(
                            counterText: '',
                            hintText: S.auto('Kısaca konuyu yazın...'),
                            filled: true,
                            fillColor: MetoColors.muted,
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(12),
                              borderSide: BorderSide(
                                color: MetoColors.border,
                              ),
                            ),
                            enabledBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(12),
                              borderSide: BorderSide(
                                color: MetoColors.border,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(height: 12),
                        Text.rich(
                          TextSpan(
                            children: [
                              TextSpan(
                                text: 'Mesajınız ',
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: MetoColors.mutedFg,
                                ),
                              ),
                              TextSpan(
                                text: '*',
                                style: TextStyle(
                                  fontSize: 12,
                                  color: Color(0xFFF87171),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 6),
                        TextField(
                          controller: _message,
                          maxLength: 1000,
                          maxLines: 5,
                          onChanged: (_) => setState(() {}),
                          decoration: InputDecoration(
                            hintText: S.auto('Detaylı olarak açıklayın...'),
                            filled: true,
                            fillColor: MetoColors.muted,
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(12),
                              borderSide: BorderSide(
                                color: MetoColors.border,
                              ),
                            ),
                            enabledBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(12),
                              borderSide: BorderSide(
                                color: MetoColors.border,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(height: 12),
                        Container(
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(
                            color: MetoColors.selectedBg,
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              L10nText('📧', style: TextStyle(fontSize: 14)),
                              SizedBox(width: 8),
                              Expanded(
                                child: L10nText(
                                  'Yanıt için hesabınızdaki e-posta adresiniz kullanılacaktır. Lütfen güncel tutun.',
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: MetoColors.primary,
                                    height: 1.4,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 16),
                        FilledButton(
                          onPressed: _sending ||
                                  _subject.text.trim().isEmpty ||
                                  _message.text.trim().isEmpty
                              ? null
                              : _submit,
                          style: FilledButton.styleFrom(
                            backgroundColor: MetoColors.primary,
                            foregroundColor: Colors.white,
                            disabledBackgroundColor:
                                MetoColors.primary.withValues(alpha: 0.4),
                            padding: const EdgeInsets.symmetric(vertical: 14),
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(16),
                            ),
                          ),
                          child: Text(
                            _sending ? 'Gönderiliyor…' : 'Gönder',
                            style: const TextStyle(fontWeight: FontWeight.w800),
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

class _BrandBar extends StatelessWidget {
  const _BrandBar({
    required this.initials,
    required this.avatarColor,
    required this.onAvatarTap,
    required this.onMenuTap,
    required this.onHomeTap,
    this.onBellTap,
    this.onMessagesTap,
    this.photoBytes,
    this.photoUrl,
    this.notificationBadge = 0,
    this.messageBadge = 0,
    this.messagesTourKey,
    this.messagesSelected = false,
  });

  final String initials;
  final Color avatarColor;
  final VoidCallback onAvatarTap;
  final VoidCallback onMenuTap;
  final VoidCallback onHomeTap;
  final VoidCallback? onBellTap;
  final VoidCallback? onMessagesTap;
  final Uint8List? photoBytes;
  final String? photoUrl;
  final int notificationBadge;
  final int messageBadge;
  final GlobalKey? messagesTourKey;
  final bool messagesSelected;

  ImageProvider? get _brandPhotoProvider {
    final url = photoUrl?.trim() ?? '';
    if (url.startsWith('http://') || url.startsWith('https://')) {
      return NetworkImage(url);
    }
    if (photoBytes != null && photoBytes!.isNotEmpty) {
      return MemoryImage(photoBytes!);
    }
    return null;
  }

  Widget _badgeIcon({
    required IconData icon,
    required String tooltip,
    required VoidCallback? onPressed,
    required int badge,
    bool selected = false,
  }) {
    return IconButton(
      onPressed: onPressed,
      tooltip: tooltip,
      visualDensity: VisualDensity.compact,
      padding: EdgeInsets.zero,
      constraints: const BoxConstraints(minWidth: 40, minHeight: 40),
      style: IconButton.styleFrom(
        foregroundColor: Colors.white,
        backgroundColor: selected
            ? Colors.white.withValues(alpha: 0.18)
            : Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
      icon: Stack(
        clipBehavior: Clip.none,
        children: [
          Icon(icon, color: Colors.white, size: 26),
          if (badge > 0)
            Positioned(
              right: -6,
              top: -4,
              child: Container(
                constraints: const BoxConstraints(minWidth: 16),
                height: 16,
                padding: const EdgeInsets.symmetric(horizontal: 4),
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: const Color(0xFFEF4444),
                  borderRadius: BorderRadius.circular(99),
                  border: Border.all(color: MetoColors.primary, width: 1.5),
                ),
                child: Text(
                  badge > 9 ? '9+' : '$badge',
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 9,
                    fontWeight: FontWeight.w800,
                    height: 1,
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final topInset = MediaQuery.paddingOf(context).top;
    final messagesButton = _badgeIcon(
      icon: messagesSelected ? Icons.chat_bubble : Icons.chat_bubble_outline,
      tooltip: S.auto('Mesajlar'),
      onPressed: onMessagesTap,
      badge: messageBadge,
      selected: messagesSelected,
    );

    return Container(
      width: double.infinity,
      padding: EdgeInsets.fromLTRB(16, topInset + 10, 12, 12),
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            Color.alphaBlend(const Color(0x99000000), MetoColors.primary),
            MetoColors.primary,
          ],
        ),
      ),
      child: Row(
        children: [
          Expanded(
            child: InkWell(
              onTap: onHomeTap,
              borderRadius: BorderRadius.circular(12),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 2, horizontal: 2),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(12),
                        boxShadow: const [
                          BoxShadow(
                            color: Color(0x33000000),
                            blurRadius: 8,
                            offset: Offset(0, 2),
                          ),
                        ],
                      ),
                      clipBehavior: Clip.antiAlias,
                      child: Transform.translate(
                        offset: const Offset(0, 3),
                        child: Transform.scale(
                          scale: 1.5,
                          child: Image.asset(
                            'src/imports/119686.png',
                            fit: BoxFit.cover,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Flexible(
                      child: L10nText(
                        'Engelsiz Club',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: GoogleFonts.nunito(
                          fontSize: 20,
                          fontWeight: FontWeight.w800,
                          color: Colors.white,
                          height: 1.25,
                          letterSpacing: -0.4,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          _badgeIcon(
            icon: Icons.notifications_outlined,
            tooltip: S.auto('Bildirimler'),
            onPressed: onBellTap,
            badge: notificationBadge,
          ),
          if (messagesTourKey != null)
            _navCoachMark(
              key: messagesTourKey!,
              title: S.t('nav_messages'),
              description: S.t('tour_messages'),
              tooltipPosition: TooltipPosition.bottom,
              child: messagesButton,
            )
          else
            messagesButton,
          const SizedBox(width: 4),
          GestureDetector(
            onTap: onAvatarTap,
            child: Container(
              width: 36,
              height: 36,
              alignment: Alignment.center,
              decoration: BoxDecoration(
                color: avatarColor,
                shape: BoxShape.circle,
                border: Border.all(color: Colors.white70, width: 2),
                image: _brandPhotoProvider != null
                    ? DecorationImage(
                        image: _brandPhotoProvider!,
                        fit: BoxFit.cover,
                      )
                    : null,
              ),
              child: _brandPhotoProvider == null
                  ? Text(
                      initials,
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 12,
                        fontWeight: FontWeight.w800,
                      ),
                    )
                  : null,
            ),
          ),
          const SizedBox(width: 4),
          IconButton(
            onPressed: onMenuTap,
            tooltip: S.auto('Menü'),
            icon: const Icon(Icons.person, color: Colors.white, size: 30),
            visualDensity: VisualDensity.compact,
          ),
        ],
      ),
    );
  }
}

class _KeepAliveTab extends StatefulWidget {
  const _KeepAliveTab({required this.child});

  final Widget child;

  @override
  State<_KeepAliveTab> createState() => _KeepAliveTabState();
}

class _KeepAliveTabState extends State<_KeepAliveTab>
    with AutomaticKeepAliveClientMixin {
  @override
  bool get wantKeepAlive => true;

  @override
  Widget build(BuildContext context) {
    super.build(context);
    return widget.child;
  }
}

class _BottomNav extends StatelessWidget {
  const _BottomNav({
    required this.active,
    required this.onSelect,
    required this.onMoreTap,
    required this.tourKeys,
    required this.moreTourKey,
    this.moreActive = false,
    this.ilanlarNewCount = 0,
    this.forumNewCount = 0,
  });

  final MetoTab active;
  final ValueChanged<MetoTab> onSelect;
  final VoidCallback onMoreTap;
  final Map<MetoTab, GlobalKey> tourKeys;
  final GlobalKey moreTourKey;
  final bool moreActive;
  final int ilanlarNewCount;
  final int forumNewCount;

  /// Görünen sıra = kaydırma sırası: Ana · İlanlar · Keşfet · Forum.
  static List<(MetoTab, String, String)> get _primaryItems => [
    (MetoTab.home, S.t('nav_home'), S.t('tour_home')),
    (MetoTab.ilanlar, S.t('nav_listings'), S.t('tour_listings')),
    (MetoTab.kesfet, S.t('nav_kesfet'), S.t('tour_kesfet')),
    (MetoTab.forum, S.t('nav_forum'), S.t('tour_forum')),
  ];

  /// Live IconData constants so the web icon-font tree-shaker keeps these
  /// glyphs. Also build with `--no-tree-shake-icons`.
  @pragma('vm:entry-point')
  static const keptIcons = <IconData>[
    Icons.home_outlined,
    Icons.home,
    Icons.work_outline,
    Icons.work,
    Icons.qr_code_scanner,
    Icons.explore_outlined,
    Icons.explore,
    Icons.forum_outlined,
    Icons.forum,
    Icons.more_horiz,
    Icons.map_outlined,
    Icons.map,
  ];

  static IconData _outlinedIcon(MetoTab tab) {
    switch (tab) {
      case MetoTab.home:
        return Icons.home_outlined;
      case MetoTab.ilanlar:
        return Icons.work_outline;
      case MetoTab.tarama:
        return Icons.qr_code_scanner;
      case MetoTab.kesfet:
        return Icons.explore_outlined;
      case MetoTab.forum:
        return Icons.forum_outlined;
      case MetoTab.merkezler:
        return Icons.map_outlined;
      case MetoTab.haklar:
      case MetoTab.kartlar:
        return Icons.more_horiz;
    }
  }

  static IconData _filledIcon(MetoTab tab) {
    switch (tab) {
      case MetoTab.home:
        return Icons.home;
      case MetoTab.ilanlar:
        return Icons.work;
      case MetoTab.tarama:
        return Icons.qr_code_scanner;
      case MetoTab.kesfet:
        return Icons.explore;
      case MetoTab.forum:
        return Icons.forum;
      case MetoTab.merkezler:
        return Icons.map;
      case MetoTab.haklar:
      case MetoTab.kartlar:
        return Icons.more_horiz;
    }
  }

  @override
  Widget build(BuildContext context) {
    // Touch keptIcons on a live path so Dart DCE cannot drop the const list
    // before Flutter subsets the Material icon font.
    if (keptIcons.length < 2) {
      return const SizedBox.shrink();
    }
    final primaryItems = _primaryItems;
    final primaryActive = _swipePageOf(active) >= 0;

    return Container(
      decoration: BoxDecoration(
        color: MetoColors.card,
        border: Border(top: BorderSide(color: MetoColors.border)),
        boxShadow: [
          BoxShadow(
            color: Color(0x14000000),
            blurRadius: 24,
            offset: Offset(0, -6),
          ),
        ],
      ),
      padding: EdgeInsets.fromLTRB(
        0,
        6,
        0,
        8 + MediaQuery.paddingOf(context).bottom,
      ),
      child: Row(
        children: [
          for (final item in primaryItems)
            Expanded(
              child: _navCoachMark(
                key: tourKeys[item.$1]!,
                title: item.$2,
                description: item.$3,
                child: _NavItem(
                  label: item.$2,
                  icon: (primaryActive && active == item.$1)
                      ? _filledIcon(item.$1)
                      : _outlinedIcon(item.$1),
                  active: primaryActive && active == item.$1,
                  badge: item.$1 == MetoTab.ilanlar
                      ? ilanlarNewCount
                      : item.$1 == MetoTab.forum
                          ? forumNewCount
                          : 0,
                  onTap: () => onSelect(item.$1),
                ),
              ),
            ),
          Expanded(
            child: _navCoachMark(
              key: moreTourKey,
              title: S.t('nav_more'),
              description: S.t('tour_more'),
              child: _NavItem(
                label: S.t('nav_more'),
                icon: Icons.menu,
                iconSize: 30,
                active: moreActive,
                onTap: onMoreTap,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({
    required this.label,
    required this.icon,
    required this.active,
    required this.onTap,
    this.badge = 0,
    this.iconSize,
  });

  final String label;
  final IconData icon;
  final bool active;
  final VoidCallback onTap;
  final int badge;
  final double? iconSize;

  @override
  Widget build(BuildContext context) {
    final resolvedSize = iconSize ?? (active ? 26.0 : 24.0);
    final graphic = Icon(
      icon,
      size: resolvedSize,
      color: active ? Colors.white : MetoColors.mutedFg,
    );
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: SizedBox(
        width: double.infinity,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Stack(
              clipBehavior: Clip.none,
              children: [
                AnimatedContainer(
                  duration: const Duration(milliseconds: 180),
                  width: 44,
                  height: 36,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: active ? MetoColors.primary : Colors.transparent,
                    borderRadius: BorderRadius.circular(18),
                    boxShadow: active
                        ? const [
                            BoxShadow(
                              color: Color(0x551A6B4A),
                              blurRadius: 12,
                              offset: Offset(0, 2),
                            ),
                          ]
                        : null,
                  ),
                  child: graphic,
                ),
                if (badge > 0 && !active)
                  Positioned(
                    top: -4,
                    right: -2,
                    child: Container(
                      constraints: const BoxConstraints(minWidth: 16),
                      height: 16,
                      padding: const EdgeInsets.symmetric(horizontal: 3),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: const Color(0xFFEF4444),
                        borderRadius: BorderRadius.circular(99),
                        border: Border.all(color: MetoColors.card, width: 1.5),
                      ),
                      child: Text(
                        badge > 99 ? '99+' : '$badge',
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 9,
                          fontWeight: FontWeight.w800,
                          height: 1,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 4),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 1),
              child: SizedBox(
                width: double.infinity,
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(
                    label,
                    maxLines: 1,
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: active ? 11.5 : 11,
                      fontWeight: FontWeight.w700,
                      height: 1,
                      color: active ? MetoColors.primary : MetoColors.mutedFg,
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
