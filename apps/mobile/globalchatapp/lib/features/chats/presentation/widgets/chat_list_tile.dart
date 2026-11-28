import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../../../components/ui/gc_avatar.dart';
import '../../../../components/ui/gc_profile_avatar.dart';
import '../../../../components/ui/gc_badge.dart';
import '../../../../components/ui/gc_scope_chip.dart'
    show GcConversationScope, GcScopeChip;
import '../../../../services/api/models/conversation_models.dart';
import '../../../../theme/tokens/gc_colors.dart';
import '../../../../theme/tokens/gc_spacing.dart';
import '../../../notifications/conversation_muted.dart';
import '../../application/chat_list_query.dart';
import '../../../privacy/chat_lock.dart';

class ChatListTile extends ConsumerWidget {
  const ChatListTile({
    super.key,
    required this.conversation,
    required this.onTap,
    this.typing = false,
    this.onPin,
    this.onArchive,
    this.onMarkRead,
    this.onMute,
  });

  final ConversationDto conversation;
  final bool typing;
  final VoidCallback onTap;
  final VoidCallback? onPin;
  final VoidCallback? onArchive;
  final VoidCallback? onMarkRead;
  final VoidCallback? onMute;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final archived = isConversationArchived(conversation);
    return Dismissible(
      key: ValueKey('chat-${conversation.id}'),
      direction: DismissDirection.endToStart,
      confirmDismiss: (_) async {
        onArchive?.call();
        return false;
      },
      background: Container(
        alignment: Alignment.centerRight,
        padding: const EdgeInsets.only(right: GcSpacing.lg),
        color: GcColors.chatAccent,
        child: Icon(
          archived ? Icons.unarchive_outlined : Icons.archive_outlined,
          color: Colors.white,
        ),
      ),
      child: _tile(context, ref),
    );
  }

  Widget _tile(BuildContext context, WidgetRef ref) {
    final theme = Theme.of(context);
    final unread = conversation.unreadCount;
    final muted = isConversationMuted(conversation);
    final pinned = isConversationPinned(conversation);
    final archived = isConversationArchived(conversation);
    final time = conversation.lastMessageAt != null
        ? DateFormat.jm().format(conversation.lastMessageAt!.toLocal())
        : '';

    return Material(
      color: Theme.of(context).scaffoldBackgroundColor,
      child: InkWell(
        onTap: onTap,
        onLongPress: () => _showActions(context, pinned, archived, muted),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: GcSpacing.md,
            vertical: GcSpacing.sm,
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              conversation.isPersonal && !conversation.isGroup
                  ? GcProfileAvatar(
                      label: conversation.listTitle,
                      mediaId: conversation.avatarMediaId,
                    )
                  : GcAvatar(label: conversation.listTitle, size: 56),
              const SizedBox(width: GcSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Row(
                            children: [
                              Flexible(
                                child: Text(
                                  conversation.listTitle,
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: theme.textTheme.titleMedium?.copyWith(
                                    fontWeight: unread > 0
                                        ? FontWeight.w600
                                        : FontWeight.w500,
                                  ),
                                ),
                              ),
                              if (pinned) ...[
                                const SizedBox(width: 4),
                                Icon(
                                  Icons.push_pin_outlined,
                                  size: 16,
                                  color: theme.colorScheme.onSurfaceVariant,
                                ),
                              ],
                              if (muted) ...[
                                const SizedBox(width: 4),
                                Icon(
                                  Icons.notifications_off_outlined,
                                  size: 16,
                                  color: theme.colorScheme.onSurfaceVariant,
                                ),
                              ],
                            ],
                          ),
                        ),
                        if (time.isNotEmpty)
                          Text(
                            time,
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: unread > 0
                                  ? GcColors.chatAccent
                                  : theme.colorScheme.onSurfaceVariant,
                              fontWeight: unread > 0
                                  ? FontWeight.w600
                                  : FontWeight.normal,
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: 2),
                    Row(
                      children: [
                        if (!conversation.isPersonal || conversation.isGroup)
                          Padding(
                            padding: const EdgeInsets.only(right: 6),
                            child: GcScopeChip(
                              scope: conversation.isPersonal
                                  ? GcConversationScope.personal
                                  : GcConversationScope.workspace,
                            ),
                          ),
                        Expanded(
                          child: Text(
                            () {
                              final lock = ref.watch(chatLockProvider);
                              if (lock.isLocked(conversation.id) &&
                                  !lock.sessionOpen) {
                                return 'Locked chat';
                              }
                              if (typing) return 'typing…';
                              return conversation.lastMessagePreview ??
                                  'No messages yet';
                            }(),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: theme.textTheme.bodyMedium?.copyWith(
                              color: typing
                                  ? GcColors.chatAccent
                                  : theme.colorScheme.onSurfaceVariant,
                              fontWeight: unread > 0
                                  ? FontWeight.w500
                                  : FontWeight.normal,
                            ),
                          ),
                        ),
                        if (unread > 0) GcBadge(count: unread),
                      ],
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _showActions(
    BuildContext context,
    bool pinned,
    bool archived,
    bool muted,
  ) async {
    await showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.push_pin_outlined),
              title: Text(pinned ? 'Unpin' : 'Pin'),
              onTap: () {
                Navigator.pop(context);
                onPin?.call();
              },
            ),
            ListTile(
              leading: Icon(
                archived ? Icons.unarchive_outlined : Icons.archive_outlined,
              ),
              title: Text(archived ? 'Unarchive' : 'Archive'),
              onTap: () {
                Navigator.pop(context);
                onArchive?.call();
              },
            ),
            ListTile(
              leading: const Icon(Icons.mark_chat_read_outlined),
              title: const Text('Mark as read'),
              onTap: () {
                Navigator.pop(context);
                onMarkRead?.call();
              },
            ),
            ListTile(
              leading: Icon(
                muted
                    ? Icons.notifications_active_outlined
                    : Icons.notifications_off_outlined,
              ),
              title: Text(muted ? 'Unmute' : 'Mute'),
              onTap: () {
                Navigator.pop(context);
                onMute?.call();
              },
            ),
            const ListTile(
              leading: Icon(Icons.call_outlined),
              title: Text('Voice call'),
              subtitle: Text('Coming soon'),
              enabled: false,
            ),
          ],
        ),
      ),
    );
  }
}
