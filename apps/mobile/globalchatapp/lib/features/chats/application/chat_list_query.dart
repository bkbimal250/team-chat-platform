import '../../../services/api/models/conversation_models.dart';
import 'chats_filter.dart';

bool isConversationArchived(ConversationDto conversation) =>
    conversation.memberState?.isArchived ?? false;

bool isConversationPinned(ConversationDto conversation) =>
    conversation.memberState?.isPinned ?? false;

bool conversationMatchesQuery(ConversationDto conversation, String query) {
  final q = query.trim().toLowerCase();
  if (q.isEmpty) return true;
  final hay = [
    conversation.listTitle,
    conversation.type,
    conversation.scope,
    conversation.lastMessagePreview ?? '',
  ].join(' ').toLowerCase();
  return hay.contains(q);
}

int compareConversations(ConversationDto a, ConversationDto b) {
  final pin = (isConversationPinned(b) ? 1 : 0) - (isConversationPinned(a) ? 1 : 0);
  if (pin != 0) return pin;
  final aTime = a.lastMessageAt ?? DateTime.fromMillisecondsSinceEpoch(0);
  final bTime = b.lastMessageAt ?? DateTime.fromMillisecondsSinceEpoch(0);
  return bTime.compareTo(aTime);
}

List<ConversationDto> applyConversationView(
  List<ConversationDto> rows,
  ChatListFilter filter, [
  String search = '',
]) {
  final visible = rows.where((conversation) {
    final archived = isConversationArchived(conversation);
    switch (filter) {
      case ChatListFilter.archived:
        return archived;
      case ChatListFilter.unread:
        return !archived && conversation.unreadCount > 0;
      case ChatListFilter.groups:
        return !archived && conversation.isGroup;
      case ChatListFilter.all:
        return !archived;
    }
  }).where((conversation) => conversationMatchesQuery(conversation, search));
  final list = visible.toList()..sort(compareConversations);
  return list;
}
