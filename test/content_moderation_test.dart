import 'package:engelsizclub/content_moderation.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('masum kelimeler engellenmez', () {
    for (final t in [
      'kontrol altındaki psikiyatrik bir rahatsızlıktan kaynaklanıyorsa, '
          'psikiyatri uzmanı onayı ve periyodik kontrol şartıyla',
      'PSİKİYATRİ uzmanı',
      'eksik evrak, klasik tip',
      'normal bir durum, ihmal edilmiş',
      'SIK SIK doktora gidiyoruz',
      'sik sik hastaneye gidiyoruz',
      'mal sahibi ile görüştüm',
      '',
    ]) {
      expect(containsBlockedContent(t), isFalse, reason: t);
    }
  });

  test('açık küfürler engellenir', () {
    for (final t in [
      'amk',
      'ne diyon aq.',
      'Siktir git',
      'SİKTİR',
      'orospunun',
      'piç!',
      'Gerizekalısın',
      'GERİZEKALI',
      'what the FUCK',
      'SHIT',
      'BITCH',
    ]) {
      expect(containsBlockedContent(t), isTrue, reason: t);
    }
  });

  test('uzaktan liste koddaki listenin yerine geçer', () {
    final remote = {
      'words': ['Mal'],
      'prefixes': ['deneme'],
    };
    expect(containsBlockedContentWith('mal!', remote), isTrue);
    expect(containsBlockedContentWith('normal bir gün', remote), isFalse);
    expect(containsBlockedContentWith('denemeler', remote), isTrue);
    expect(containsBlockedContentWith('amk', remote), isFalse);
  });

  test('bozuk ya da eksik ayarda yedek liste çalışır', () {
    for (final remote in [null, 'x', <String, dynamic>{}, {'words': 5}]) {
      expect(containsBlockedContentWith('amk', remote), isTrue);
      expect(containsBlockedContentWith('siktir', remote), isTrue);
      expect(containsBlockedContentWith('psikiyatri', remote), isFalse);
    }
  });
}
