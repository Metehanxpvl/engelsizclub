// ignore_for_file: depend_on_referenced_packages
// package:web is already a transitive dependency; pubspec must stay unchanged.

import 'package:web/web.dart' as web;

import 'web_social_browser_logic.dart';

/// Instagram / Facebook / Messenger iç tarayıcısı mı?
bool webIsSocialInAppBrowser() =>
    socialInAppBrowserUserAgent(web.window.navigator.userAgent);
