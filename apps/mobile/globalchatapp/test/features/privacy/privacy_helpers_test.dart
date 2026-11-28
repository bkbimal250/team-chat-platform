import 'package:flutter_test/flutter_test.dart';
import 'package:globalchatapp/features/chat/application/message_merge.dart';
import 'package:globalchatapp/features/messages/domain/message.dart';
import 'package:globalchatapp/features/privacy/chat_lock.dart';
import 'package:globalchatapp/features/privacy/disappear.dart';
import 'package:globalchatapp/services/api/messaging/messaging_models.dart';
import 'package:globalchatapp/services/api/models/contact_models.dart';

void main() {
  test('accepts 4–8 digit chat lock PINs only', () {
    expect(isValidChatLockPin('1234'), isTrue);
    expect(isValidChatLockPin('12345678'), isTrue);
    expect(isValidChatLockPin('12'), isFalse);
    expect(isValidChatLockPin('abcd'), isFalse);
  });

  test('labels disappearing timers', () {
    expect(disappearLabel(null), 'Not set');
    expect(disappearLabel(86400), '24 hours');
    expect(disappearLabel(604800), '7 days');
    expect(disappearLabel(2592000), '30 days');
    expect(disappearLabel(7776000), '90 days');
    expect(disappearLabel(15768000), '5 months');
  });

  test('parses matched user ids for privacy exceptions and blocks', () {
    final contact = ContactDto.fromJson({
      'id': 'c1',
      'local_label': 'Ada',
      'matched_user': {
        'user_id': '11111111-1111-1111-1111-111111111111',
        'identity_id': '22222222-2222-2222-2222-222222222222',
        'display_name': 'Ada',
      },
    });
    expect(contact.userId, '11111111-1111-1111-1111-111111111111');
  });

  test('parses disappearing tombstones without ciphertext fields', () {
    final dto = MessageDto.fromJson({
      'id': 'm1',
      'conversation_id': 'c1',
      'sender_member_id': 's1',
      'sequence': 9,
      'status': 'DELETED',
      'deleted_at': '2026-10-17T00:00:00Z',
    });
    expect(dto.isDeleted, isTrue);
    expect(dto.text, isNull);
    expect(dto.e2ee, isNull);
  });

  test('merge keeps deleted messages from reappearing', () {
    final deleted = ChatMessage(
      id: 'm1',
      conversationId: 'c1',
      senderMemberId: 's1',
      type: MessageType.deleted,
      createdAt: DateTime.utc(2026, 1, 1),
      isMine: false,
      sequence: 1,
    );
    final stale = ChatMessage(
      id: 'm1',
      conversationId: 'c1',
      senderMemberId: 's1',
      type: MessageType.text,
      createdAt: DateTime.utc(2026, 1, 1),
      isMine: false,
      text: 'secret',
      sequence: 1,
    );
    final merged = mergeChatMessages([deleted], [stale]);
    expect(merged, hasLength(1));
    expect(merged.single.type, MessageType.deleted);
  });
}
