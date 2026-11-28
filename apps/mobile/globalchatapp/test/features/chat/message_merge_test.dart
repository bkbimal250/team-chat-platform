import 'package:flutter_test/flutter_test.dart';
import 'package:globalchatapp/features/chat/application/message_merge.dart';
import 'package:globalchatapp/features/messages/domain/message.dart';
import 'package:globalchatapp/services/realtime/realtime_client.dart';

ChatMessage row({
  required String id,
  String? clientMessageId,
  int sequence = 1,
  MessageType type = MessageType.text,
  String? text,
}) =>
    ChatMessage(
      id: id,
      conversationId: 'c1',
      senderMemberId: 's1',
      type: type,
      createdAt: DateTime.utc(2026, 1, 1),
      isMine: true,
      text: text,
      sequence: sequence,
      clientMessageId: clientMessageId,
    );

void main() {
  test('collapses optimistic client id with the server message', () {
    final optimistic = row(id: 'client', clientMessageId: 'client', sequence: 0);
    final confirmed = row(id: 'server', clientMessageId: 'client', sequence: 4);
    final merged = mergeChatMessages([optimistic], [confirmed]);
    expect(merged, hasLength(1));
    expect(merged.single.id, 'server');
    expect(merged.single.sequence, 4);
  });

  test('merge of 200 pages stays ordered and unique', () {
    final first = [for (var i = 1; i <= 100; i++) row(id: 'm$i', sequence: i)];
    final second = [
      for (var i = 50; i <= 200; i++) row(id: 'm$i', sequence: i),
    ];
    final merged = mergeChatMessages(first, second);
    expect(merged, hasLength(200));
    expect(merged.first.sequence, 1);
    expect(merged.last.sequence, 200);
  });

  test('reconnect delay backs off without exceeding 30s', () {
    expect(reconnectDelay(0), const Duration(seconds: 1));
    expect(reconnectDelay(1), const Duration(seconds: 2));
    expect(reconnectDelay(5).inMilliseconds, 30 * 1000);
    expect(reconnectDelay(9).inMilliseconds, 30 * 1000);
  });
}
