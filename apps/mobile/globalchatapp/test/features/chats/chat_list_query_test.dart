import 'package:flutter_test/flutter_test.dart';
import 'package:globalchatapp/features/chats/application/chat_list_query.dart';
import 'package:globalchatapp/features/chats/application/chats_filter.dart';
import 'package:globalchatapp/services/api/models/conversation_models.dart';

ConversationDto row({
  required String id,
  String type = 'DIRECT',
  String scope = 'PERSONAL',
  int unread = 0,
  bool pinned = false,
  bool archived = false,
  String? preview,
  DateTime? lastAt,
}) =>
    ConversationDto(
      id: id,
      scope: scope,
      type: type,
      title: id,
      unreadCount: unread,
      lastMessagePreview: preview,
      lastMessageAt: lastAt,
      memberState: ConversationMemberStateDto(
        isPinned: pinned,
        isArchived: archived,
      ),
    );

void main() {
  test('pins first and hides archived from All', () {
    final visible = applyConversationView(
      [
        row(id: 'old', lastAt: DateTime(2026, 1, 1, 12)),
        row(
          id: 'pin',
          pinned: true,
          lastAt: DateTime(2026, 1, 1, 8),
        ),
        row(id: 'archived', archived: true),
      ],
      ChatListFilter.all,
    );
    expect(visible.map((c) => c.id).toList(), ['pin', 'old']);
  });

  test('unread groups and archived filters', () {
    final rows = [
      row(id: 'u', unread: 2),
      row(id: 'g', type: 'GROUP'),
      row(id: 'a', archived: true, type: 'GROUP'),
    ];
    expect(
      applyConversationView(rows, ChatListFilter.unread).single.id,
      'u',
    );
    expect(
      applyConversationView(rows, ChatListFilter.groups).single.id,
      'g',
    );
    expect(
      applyConversationView(rows, ChatListFilter.archived).single.id,
      'a',
    );
  });

  test('search matches preview and group type', () {
    final rows = [
      row(id: 'alpha', preview: 'invoice sent'),
      row(id: 'design', type: 'GROUP'),
    ];
    expect(
      applyConversationView(rows, ChatListFilter.all, 'invoice').single.id,
      'alpha',
    );
    expect(
      applyConversationView(rows, ChatListFilter.all, 'group').single.id,
      'design',
    );
  });
}
