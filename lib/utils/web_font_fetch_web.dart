// ignore_for_file: depend_on_referenced_packages
// package:web is already a transitive dependency; pubspec must stay unchanged.

import 'package:web/web.dart' as web;

/// Safari ITP fonts.gstatic.com'u kesince ilk kare boş kalabiliyor.
/// Chrome'da indirmeyi kapatmak yakalanmamış hataya ve gri tuvale dönüyor.
bool webBlocksRuntimeFonts() {
  final ua = web.window.navigator.userAgent;
  final vendor = web.window.navigator.vendor;
  if (ua.contains('CriOS') || ua.contains('FxiOS') || ua.contains('EdgiOS')) {
    return true;
  }
  if (vendor == 'Apple Computer, Inc.') return true;
  return ua.contains('Safari') &&
      !ua.contains('Chrome') &&
      !ua.contains('Chromium') &&
      !ua.contains('Android');
}
