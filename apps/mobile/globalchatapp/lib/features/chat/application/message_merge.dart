import '../../messages/domain/message.dart';

Iterable<String> messageIdentityKeys(ChatMessage message) sync* {
  yield message.id;
  final clientId = message.clientMessageId;
  if (clientId != null && clientId.isNotEmpty && clientId != message.id) {
    yield clientId;
  }
}

List<ChatMessage> mergeChatMessages(
  List<ChatMessage> current,
  List<ChatMessage> incoming,
) {
  final byKey = <String, ChatMessage>{};

  void put(ChatMessage message) {
    ChatMessage? previous;
    for (final key in messageIdentityKeys(message)) {
      previous = byKey[key];
      if (previous != null) break;
    }
    if (previous?.type == MessageType.deleted &&
        message.type != MessageType.deleted) {
      return;
    }
    if (previous != null) {
      for (final key in messageIdentityKeys(previous)) {
        byKey.remove(key);
      }
    }
    for (final key in messageIdentityKeys(message)) {
      byKey[key] = message;
    }
  }

  for (final message in current) {
    put(message);
  }
  for (final message in incoming) {
    put(message);
  }

  final merged = byKey.values.toSet().toList()
    ..sort((a, b) => a.sequence.compareTo(b.sequence));
  return merged;
}
