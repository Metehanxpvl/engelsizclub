/// Instagram / Facebook / Messenger user-agent tespiti (test edilebilir).
bool socialInAppBrowserUserAgent(String userAgent) {
  final ua = userAgent;
  if (ua.contains('Instagram')) return true;
  if (ua.contains('FBAN') || ua.contains('FBAV') || ua.contains('FB_IAB')) {
    return true;
  }
  if (ua.contains('Messenger')) return true;
  return false;
}
