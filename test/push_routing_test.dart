import 'package:engelsizclub/services/broadcast_push_service.dart';
import 'package:engelsizclub/teklif_chat_copy.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('uzman and bakici listings go to prof topic', () {
    expect(isProfSeekIlanKind('uzman'), isTrue);
    expect(isProfSeekIlanKind('bakici'), isTrue);
    expect(isProfSeekIlanKind('ikinciel'), isFalse);
    expect(ilanPushTopicForKind('uzman'), kIlanlarProfTopic);
    expect(ilanPushTopicForKind('Bakici'), kIlanlarProfTopic);
    expect(ilanPushTopicForKind('ikinciel'), kIlanlarTopic);
    expect(ilanPushTopicForKind('otomobil'), kIlanlarTopic);
  });

  test('auto offer chat body matches old and new copy', () {
    expect(
      teklifChatBody('SERÇEV'),
      'Merhaba, SERÇEV ilanınızla ilgili görüşmek istiyorum.',
    );
    expect(
      isAutoOfferChatBody(
        'Merhaba, SERÇEV ilanınız için teklif verdim. Görüşmek isterim.',
      ),
      isTrue,
    );
    expect(
      isAutoOfferChatBody(teklifChatBody('SERÇEV')),
      isTrue,
    );
    expect(isAutoOfferChatBody('Nasılsınız?'), isFalse);
  });
}
