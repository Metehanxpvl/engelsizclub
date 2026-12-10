import 'package:engelsizclub/guest_limit_store.dart';
import 'package:engelsizclub/widgets/guest_session_banner.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  test('sessionTimedAccess is 5 minutes', () {
    expect(GuestLimitStore.sessionTimedAccess, const Duration(minutes: 5));
  });

  test('fresh browser can start guest session', () async {
    expect(await GuestLimitStore.sessionStarted(), isFalse);
    expect(await GuestLimitStore.sessionAllowed(), isTrue);
    expect(
      await GuestLimitStore.sessionRemainingMs(),
      GuestLimitStore.sessionTimedAccess.inMilliseconds,
    );
  });

  test('markSessionStarted freezes wall-clock start across reads', () async {
    await GuestLimitStore.markSessionStarted();
    expect(await GuestLimitStore.sessionStarted(), isTrue);

    final first = await GuestLimitStore.sessionStartMs();
    await Future<void>.delayed(const Duration(milliseconds: 20));
    await GuestLimitStore.markSessionStarted();
    final second = await GuestLimitStore.sessionStartMs();

    expect(first, isNotNull);
    expect(second, first);
    expect(await GuestLimitStore.sessionAllowed(), isTrue);
    expect(
      await GuestLimitStore.sessionRemainingMs(),
      lessThanOrEqualTo(GuestLimitStore.sessionTimedAccess.inMilliseconds),
    );
  });

  test('expired start blocks guest restart in same browser', () async {
    final prefs = await SharedPreferences.getInstance();
    final expiredStart = DateTime.now()
            .subtract(GuestLimitStore.sessionTimedAccess +
                const Duration(seconds: 5))
            .millisecondsSinceEpoch;
    await prefs.setInt('guest_app_session_start_ms_v1', expiredStart);

    expect(await GuestLimitStore.sessionStarted(), isTrue);
    expect(await GuestLimitStore.sessionRemainingMs(), 0);
    expect(await GuestLimitStore.sessionAllowed(), isFalse);
  });

  test('legacy accumulated ms migrates to wall-clock start', () async {
    SharedPreferences.setMockInitialValues({
      'guest_app_used_ms_v1': 60 * 1000, // 1 dk kullanılmış
    });
    final left = await GuestLimitStore.sessionRemainingMs();
    expect(left, closeTo(4 * 60 * 1000, 2000));
    expect(await GuestLimitStore.sessionStarted(), isTrue);
    final prefs = await SharedPreferences.getInstance();
    expect(prefs.getInt('guest_app_used_ms_v1'), isNull);
    expect(prefs.getInt('guest_app_session_start_ms_v1'), isNotNull);
  });

  test('clearAll resets guest session so a new window can start', () async {
    await GuestLimitStore.markSessionStarted();
    await GuestLimitStore.clearAll();
    expect(await GuestLimitStore.sessionStarted(), isFalse);
    expect(await GuestLimitStore.sessionAllowed(), isTrue);
  });

  test('formatGuestRemainingClock pads seconds', () {
    expect(formatGuestRemainingClock(5 * 60 * 1000), '5:00');
    expect(formatGuestRemainingClock(65 * 1000), '1:05');
    expect(formatGuestRemainingClock(0), '0:00');
  });
}
