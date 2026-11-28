import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../services/api/models/conversation_models.dart';
import '../../../services/api/providers/api_providers.dart';
import '../../../services/realtime/realtime_client.dart';
import '../../auth/application/auth_controller.dart';
import '../../notifications/conversation_muted.dart';
import '../data/conversations_repository.dart';
import 'chat_list_query.dart';
import 'chats_filter.dart';

final conversationsRepositoryProvider = Provider(
  (ref) => ConversationsRepository(ref.watch(conversationsApiProvider)),
);

final chatsControllerProvider =
    AsyncNotifierProvider<ChatsController, List<ConversationDto>>(
      ChatsController.new,
    );

class ChatsController extends AsyncNotifier<List<ConversationDto>> {
  ChatListFilter _filter = ChatListFilter.all;
  List<ConversationDto> _all = const [];
  RealtimeEventHandler? _handler;
  final Map<String, Timer> _typingTimers = {};
  final Map<String, Set<String>> _typingMembers = {};

  List<ConversationDto> get allConversations => _all;
  bool isTyping(String conversationId) =>
      _typingMembers[conversationId]?.isNotEmpty ?? false;

  void setFilter(ChatListFilter filter) {
    _filter = filter;
    final current = _all;
    if (current.isEmpty && !state.hasValue) {
      ref.invalidateSelf();
      return;
    }
    state = AsyncData(applyConversationView(current, _filter));
  }

  @override
  Future<List<ConversationDto>> build() async {
    final realtime = ref.read(realtimeClientProvider);
    _handler = _onRealtime;
    realtime.addListener(_handler!);
    ref.onDispose(() {
      final handler = _handler;
      if (handler != null) realtime.removeListener(handler);
      _handler = null;
      for (final timer in _typingTimers.values) {
        timer.cancel();
      }
      _typingTimers.clear();
      _typingMembers.clear();
    });
    await realtime.connect();
    return _reload();
  }

  Future<List<ConversationDto>> _reload() async {
    final repo = ref.read(conversationsRepositoryProvider);
    _all = await repo.listConversations();
    final realtime = ref.read(realtimeClientProvider);
    for (final row in _all) {
      realtime.subscribe(row.id);
    }
    return applyConversationView(_all, _filter);
  }

  Future<void> refresh({bool silent = false}) async {
    if (!silent) state = const AsyncLoading();
    try {
      state = AsyncData(await _reload());
    } catch (error, stack) {
      if (!silent) {
        state = AsyncError(error, stack);
      }
    }
  }

  void _onRealtime(Map<String, dynamic> frame) {
    final type = frame['type'] as String?;
    if (type == 'resync_required' || type == 'connection.resync_required.v1') {
      _typingMembers.clear();
      for (final timer in _typingTimers.values) {
        timer.cancel();
      }
      _typingTimers.clear();
      refresh(silent: true);
      return;
    }
    if (type == 'typing.updated.v1') {
      final payload = frame['payload'];
      if (payload is! Map<String, dynamic>) return;
      final conversationId = payload['conversation_id'] as String?;
      final memberId = payload['member_id'] as String?;
      if (conversationId == null || memberId == null) return;
      final key = '$conversationId:$memberId';
      _typingTimers.remove(key)?.cancel();
      final members = _typingMembers.putIfAbsent(conversationId, () => {});
      final expiry = DateTime.tryParse(payload['expires_at'] as String? ?? '');
      final remaining = expiry?.difference(DateTime.now()) ?? Duration.zero;
      if (payload['active'] == true && remaining > Duration.zero) {
        members.add(memberId);
        _typingTimers[key] = Timer(remaining, () {
          _typingTimers.remove(key);
          _typingMembers[conversationId]?.remove(memberId);
          if (state.hasValue) state = AsyncData([...state.requireValue]);
        });
      } else {
        members.remove(memberId);
      }
      if (state.hasValue) state = AsyncData([...state.requireValue]);
      return;
    }
    if (type == 'message.edited.v1' || type == 'message.deleted.v1') {
      refresh(silent: true);
      return;
    }
    if (type != 'message.created.v1') return;
    final map = frame['payload'];
    if (map is! Map<String, dynamic>) return;
    final conversationId = map['conversation_id'] as String?;
    if (conversationId == null) return;
    ConversationDto? current;
    for (final row in _all) {
      if (row.id == conversationId) {
        current = row;
        break;
      }
    }
    if (current == null) {
      refresh(silent: true);
      return;
    }
    final user = ref.read(authControllerProvider).user;
    final senderMember = map['sender_member_id'] as String?;
    final senderUser = map['sender_user_id'] as String?;
    final mine =
        user != null &&
        (senderMember == user.memberId || senderUser == user.identityId);
    final seq = (map['sequence'] as num?)?.toInt();
    if (seq != null && current.lastMessageSequence != null) {
      if (seq <= current.lastMessageSequence!) return;
      if (seq > current.lastMessageSequence! + 1) {
        refresh(silent: true);
      }
    }
    final createdAt = map['created_at'] as String?;
    final typeName = map['type'] as String?;
    final preview = typeName == 'E2EE'
        ? 'Encrypted message'
        : map['text'] as String?;
    _replace(
      current.copyWith(
        unreadCount: mine ? current.unreadCount : current.unreadCount + 1,
        lastMessageSequence: seq ?? current.lastMessageSequence,
        lastMessageAt: createdAt != null
            ? DateTime.tryParse(createdAt) ?? current.lastMessageAt
            : current.lastMessageAt,
        lastMessagePreview: preview ?? current.lastMessagePreview,
      ),
    );
  }

  Future<void> togglePinned(ConversationDto conversation) async {
    final next = !isConversationPinned(conversation);
    await ref
        .read(conversationsApiProvider)
        .patchState(conversation.id, isPinned: next);
    _replace(
      conversation.copyWith(
        memberState:
            (conversation.memberState ?? const ConversationMemberStateDto())
                .copyWith(isPinned: next),
      ),
    );
  }

  Future<void> toggleArchived(ConversationDto conversation) async {
    final next = !isConversationArchived(conversation);
    await ref
        .read(conversationsApiProvider)
        .patchState(
          conversation.id,
          isArchived: next,
          isPinned: next ? false : null,
        );
    _replace(
      conversation.copyWith(
        memberState:
            (conversation.memberState ?? const ConversationMemberStateDto())
                .copyWith(isArchived: next, isPinned: next ? false : null),
      ),
    );
  }

  Future<void> toggleMuted(ConversationDto conversation) async {
    final next = !isConversationMuted(conversation);
    await ref
        .read(conversationsApiProvider)
        .patchState(conversation.id, isMutedForever: next);
    _replace(
      conversation.copyWith(
        memberState:
            (conversation.memberState ?? const ConversationMemberStateDto())
                .copyWith(isMutedForever: next, clearMutedUntil: true),
      ),
    );
  }

  Future<void> markRead(ConversationDto conversation) async {
    final sequence = conversation.lastMessageSequence;
    if (sequence != null && sequence > 0) {
      await ref
          .read(messagingApiProvider)
          .markRead(conversationId: conversation.id, sequence: sequence);
    }
    _replace(conversation.copyWith(unreadCount: 0));
  }

  void _replace(ConversationDto next) {
    _all = [
      for (final row in _all)
        if (row.id == next.id) next else row,
    ];
    state = AsyncData(applyConversationView(_all, _filter));
  }
}
