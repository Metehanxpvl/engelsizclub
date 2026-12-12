import 'dart:convert';

import 'package:engelsizclub/admin_config.dart';
import 'package:engelsizclub/ilan_gorsel_okuma/ilan_gorsel_okuma_flag.dart';
import 'package:engelsizclub/ilan_gorsel_okuma/ilan_gorsel_okuma_match.dart';
import 'package:engelsizclub/ilan_gorsel_okuma/ilan_gorsel_okuma_models.dart';
import 'package:engelsizclub/ilan_gorsel_okuma/ilan_gorsel_taslak_models.dart';
import 'package:engelsizclub/pages/admin_ilan_gorsel_olustur_page.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('flag is a bool', () {
    expect(kIlanGorselOkumaAktif, isA<bool>());
  });

  test('json fence is stripped', () {
    const raw = '```json\n{"baslik":"Fizyo aranıyor"}\n```';
    expect(ilanGorselJsonFenceTemizle(raw), '{"baslik":"Fizyo aranıyor"}');
  });

  test('meslek matches catalog', () {
    expect(ilanGorselMeslekEsle('fizyoterapist'), 'Fizyoterapist');
    expect(ilanGorselMeslekEsle('Ergo Terapist'), 'Ergoterapist');
  });

  test('il matches city list', () {
    expect(ilanGorselIlEsle('istanbul'), 'İstanbul');
    expect(ilanGorselIlEsle('Ankara'), 'Ankara');
  });

  test('gemini candidate json is parsed', () {
    final fields = ilanGorselGeminiAlanlari({
      'candidates': [
        {
          'content': {
            'parts': [
              {'text': '```json\n{"baslik":"Fizyo","kurum":"Klinik"}\n```'},
            ],
          },
        },
      ],
    });
    expect(fields?['baslik'], 'Fizyo');
    expect(fields?['kurum'], 'Klinik');
  });

  test('fromJson leaves unknown as empty', () {
    final s = IlanGorselOkumaSonuc.fromJson({
      'baslik': 'Klinik fizyo',
      'meslek': null,
      'il': 'İzmir',
    });
    expect(s.baslik, 'Klinik fizyo');
    expect(s.meslek, isEmpty);
    expect(s.il, 'İzmir');
    expect(s.telefon, isEmpty);
  });

  test('fromJson maps kurum_adi calisma_tipi iletisim and okunamayan', () {
    final s = IlanGorselOkumaSonuc.fromJson({
      'baslik': 'Fizyoterapist',
      'kurum_adi': 'Yeşilova Klinik',
      'calisma_tipi': 'tam zamanlı',
      'iletisim_telefon': '0532 000 00 00',
      'iletisim_eposta': 'is@klinik.com',
      'okunamayan_alanlar': ['ilce'],
    });
    expect(s.kurum, 'Yeşilova Klinik');
    expect(s.calismaSekli, 'tam zamanlı');
    expect(s.telefon, '0532 000 00 00');
    expect(s.eposta, 'is@klinik.com');
    expect(s.okunamayanAlanlar, ['ilce']);
  });

  test('calisma tipi normalizes and unknown il stays empty', () {
    expect(ilanGorselCalismaTipiNormalize('Tam Zamanli'), 'Tam zamanlı');
    expect(ilanGorselCalismaTipiNormalize('yarı-zamanlı'), 'Yarı zamanlı');
    expect(ilanGorselCalismaTipiNormalize(''), 'belirtilmemiş');
    expect(ilanGorselIlEsleSiki('Atlantis'), isNull);
    expect(ilanGorselIlEsleSiki('istanbul'), 'İstanbul');
    expect(ilanGorselIlceEsleSiki('Çankaya', 'Ankara'), 'Çankaya');
    expect(ilanGorselIlceEsleSiki('Yokilce', 'Ankara'), isNull);
    final esle = ilanGorselEsleListeler(
      const IlanGorselOkumaSonuc(il: 'Mars', ilce: 'X', calismaSekli: 'full time'),
    );
    expect(esle.il, isEmpty);
    expect(esle.ilce, isEmpty);
    expect(esle.calismaSekli, 'belirtilmemiş');
  });

  test('fields wrapper is parsed', () {
    final fields = ilanGorselGeminiAlanlari({
      'fields': {'baslik': 'Ergoterapist', 'kurum_adi': 'Merkez'},
      'model': 'gemini-flash-latest',
    });
    expect(fields?['baslik'], 'Ergoterapist');
    expect(fields?['kurum_adi'], 'Merkez');
  });

  test('same image hash and mukerrer kurum+pozisyon+il', () {
    final a = utf8.encode('ilan-gorsel');
    final b = utf8.encode('ilan-gorsel');
    final c = utf8.encode('baska');
    expect(ilanGorselHashBytes(a), ilanGorselHashBytes(b));
    expect(ilanGorselHashBytes(a), isNot(ilanGorselHashBytes(c)));
    expect(
      ilanGorselMukerrerAyni(
        kurum: 'Yeşilova',
        pozisyon: 'Fizyoterapist',
        il: 'Ankara',
        otherKurum: 'yeşilova',
        otherPozisyon: 'fizyoterapist',
        otherIl: 'ANKARA',
      ),
      isTrue,
    );
    expect(
      ilanGorselMukerrerAyni(
        kurum: 'Yeşilova',
        pozisyon: 'Fizyoterapist',
        il: 'Ankara',
        otherKurum: 'Yeşilova',
        otherPozisyon: 'Fizyoterapist',
        otherIl: 'İzmir',
      ),
      isFalse,
    );
  });

  testWidgets('admin gorsel olustur page title', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: AdminIlanGorselOlusturPage(adminEmail: kAppAdminEmails.first),
      ),
    );
    await tester.pump();
    expect(find.text('Görsel oluştur'), findsOneWidget);
    expect(find.textContaining('Görselleri seç'), findsOneWidget);
  });
}
