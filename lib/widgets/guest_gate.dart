import 'package:flutter/material.dart';

import '../guest_limit_store.dart';
import '../l10n/app_strings.dart';
import '../l10n/l10n_text.dart';
import '../meto_theme.dart';

const kGuestMemberRequiredMessage = 'Bu işlem için ücretsiz üye ol';

const kGuestExpiredDialogBody =
    'Misafir süren doldu 💚 Engelsiz Club\'ın tüm özelliklerini kullanmak '
    'için ücretsiz üye ol. Sadece 1 dakika sürer.';

/// Misafir üyelik zorunluluğu diyaloğu. Barrier dismiss yok.
Future<void> showGuestMemberRequiredDialog(
  BuildContext context, {
  required VoidCallback onSignup,
  VoidCallback? onSignIn,
  String message = kGuestMemberRequiredMessage,
}) async {
  if (!context.mounted) {
    onSignup();
    return;
  }
  await showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (ctx) {
      return PopScope(
        canPop: false,
        child: AlertDialog(
          backgroundColor: MetoColors.card,
          title: L10nText(
            message,
            style: TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w800,
              color: MetoColors.foreground,
            ),
          ),
          actions: [
            if (onSignIn != null)
              TextButton(
                onPressed: () {
                  Navigator.of(ctx).pop();
                  onSignIn();
                },
                child: const L10nText('Giriş Yap'),
              ),
            FilledButton(
              onPressed: () {
                Navigator.of(ctx).pop();
                onSignup();
              },
              style: FilledButton.styleFrom(
                backgroundColor: MetoColors.primary,
                foregroundColor: Colors.white,
              ),
              child: const L10nText('Üye Ol'),
            ),
          ],
        ),
      );
    },
  );
}

/// Misafir süresi doldu diyaloğu (web UX). Barrier dismiss yok.
Future<void> showGuestExpiredDialog(
  BuildContext context, {
  required VoidCallback onSignup,
  required VoidCallback onSignIn,
  String message = kGuestExpiredDialogBody,
}) async {
  if (!context.mounted) {
    onSignup();
    return;
  }
  await showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (ctx) {
      return PopScope(
        canPop: false,
        child: AlertDialog(
          backgroundColor: MetoColors.card,
          content: L10nText(
            message,
            style: TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w700,
              color: MetoColors.foreground,
              height: 1.4,
            ),
          ),
          actions: [
            TextButton(
              onPressed: () {
                Navigator.of(ctx).pop();
                onSignIn();
              },
              child: const L10nText('Giriş Yap'),
            ),
            FilledButton(
              onPressed: () {
                Navigator.of(ctx).pop();
                onSignup();
              },
              style: FilledButton.styleFrom(
                backgroundColor: MetoColors.primary,
                foregroundColor: Colors.white,
              ),
              child: const L10nText('Üye Ol'),
            ),
          ],
        ),
      );
    },
  );
}

/// Misafirse üyelik diyaloğu gösterir. Üyeyse true döner.
///
/// [message] yok sayılır — bloke işlemler sabit “ücretsiz üye ol” metnini kullanır.
/// Kota özel metinleri için [showGuestMemberRequiredDialog] doğrudan çağrılır.
Future<bool> ensureMemberAccess(
  BuildContext context, {
  required bool isGuest,
  required VoidCallback onRequireLogin,
  VoidCallback? onRequireSignup,
  String? message,
}) async {
  if (!isGuest) return true;
  // Legacy [message] kept for call-site compatibility; dialog copy is fixed.
  assert(() {
    message;
    return true;
  }());
  if (!context.mounted) {
    (onRequireSignup ?? onRequireLogin)();
    return false;
  }
  await showGuestMemberRequiredDialog(
    context,
    message: S.auto(kGuestMemberRequiredMessage),
    onSignup: onRequireSignup ?? onRequireLogin,
    onSignIn: onRequireLogin,
  );
  return false;
}

/// Misafir arama kotası: izin yoksa auth’a yönlendirir.
Future<bool> ensureGuestSearchAllowed(
  BuildContext context, {
  required bool isGuest,
  required VoidCallback onRequireLogin,
  VoidCallback? onRequireSignup,
}) async {
  if (!isGuest) return true;
  final ok = await GuestLimitStore.canSearch();
  if (ok) {
    await GuestLimitStore.recordSearch();
    return true;
  }
  if (!context.mounted) {
    (onRequireSignup ?? onRequireLogin)();
    return false;
  }
  await showGuestMemberRequiredDialog(
    context,
    message: S.auto(
      'Misafir olarak en fazla ${GuestLimitStore.maxSearches} arama yapabilirsiniz. Devam için üye olun.',
    ),
    onSignup: onRequireSignup ?? onRequireLogin,
    onSignIn: onRequireLogin,
  );
  return false;
}

/// Haklar / Kartlar 2 dk kontrolü.
Future<bool> ensureGuestTimedTab(
  BuildContext context, {
  required bool isGuest,
  required String tab,
  required VoidCallback onRequireLogin,
  VoidCallback? onRequireSignup,
}) async {
  if (!isGuest) return true;
  final ok = await GuestLimitStore.allowTimedTab(tab);
  if (ok) return true;
  if (!context.mounted) {
    (onRequireSignup ?? onRequireLogin)();
    return false;
  }
  await showGuestMemberRequiredDialog(
    context,
    message: S.auto(
      'Misafir erişimi 2 dakika ile sınırlıdır. Devam etmek için giriş yapın veya üye olun.',
    ),
    onSignup: onRequireSignup ?? onRequireLogin,
    onSignIn: onRequireLogin,
  );
  return false;
}
