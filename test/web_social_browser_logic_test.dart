import 'package:engelsizclub/utils/web_social_browser_logic.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('Instagram UA → sosyal iç tarayıcı', () {
    const ua =
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) '
        'AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 '
        'Instagram 302.0.0.0.0';
    expect(socialInAppBrowserUserAgent(ua), isTrue);
  });

  test('Facebook UA → sosyal iç tarayıcı', () {
    const ua =
        'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 '
        '(KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36 '
        '[FB_IAB/FB4A;FBAV/450.0.0.0.0;]';
    expect(socialInAppBrowserUserAgent(ua), isTrue);
  });

  test('Safari UA → sosyal iç tarayıcı değil', () {
    const ua =
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) '
        'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 '
        'Mobile/15E148 Safari/604.1';
    expect(socialInAppBrowserUserAgent(ua), isFalse);
  });
}
