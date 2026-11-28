import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../components/ui/gc_empty_state.dart';
import '../../../components/ui/gc_loading.dart';
import '../../../config/app_config.dart';
import '../../../theme/tokens/gc_colors.dart';
import '../../../theme/tokens/gc_spacing.dart';
import '../application/chats_controller.dart';
import '../application/chats_filter.dart';
import 'widgets/chat_list_tile.dart';

class ChatsTabScreen extends ConsumerStatefulWidget {
  const ChatsTabScreen({super.key});

  @override
  ConsumerState<ChatsTabScreen> createState() => _ChatsTabScreenState();
}

class _ChatsTabScreenState extends ConsumerState<ChatsTabScreen> {
  ChatListFilter _filter = ChatListFilter.all;

  @override
  Widget build(BuildContext context) {
    final chats = ref.watch(chatsControllerProvider);
    final brightness = Theme.of(context).brightness;

    return Scaffold(
      backgroundColor: GcColors.chatListHeader(brightness),
      appBar: AppBar(
        backgroundColor: GcColors.chatListHeader(brightness),
        elevation: 0,
        scrolledUnderElevation: 0,
        title: Text(
          AppConfig.appName,
          style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 20),
        ),
        actions: [
          IconButton(
            onPressed: () => context.push('/new-chat'),
            icon: const Icon(Icons.edit_outlined),
            tooltip: 'New chat',
          ),
          IconButton(
            onPressed: () => context.push('/search'),
            icon: const Icon(Icons.search_rounded),
            tooltip: 'Search',
          ),
        ],
      ),
      floatingActionButton: FloatingActionButton(
        onPressed: () => context.push('/new-chat'),
        tooltip: 'New chat',
        child: const Icon(Icons.chat_rounded),
      ),
      body: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(
              GcSpacing.md,
              0,
              GcSpacing.md,
              GcSpacing.sm,
            ),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: ChatListFilter.values.map((f) {
                  final selected = _filter == f;
                  return Padding(
                    padding: const EdgeInsets.only(right: GcSpacing.xs),
                    child: FilterChip(
                      label: Text(_filterLabel(f)),
                      selected: selected,
                      showCheckmark: false,
                      selectedColor: GcColors.chatAccent,
                      labelStyle: TextStyle(
                        color: selected ? Colors.white : null,
                        fontWeight: FontWeight.w500,
                      ),
                      onSelected: (_) {
                        setState(() => _filter = f);
                        ref.read(chatsControllerProvider.notifier).setFilter(f);
                      },
                    ),
                  );
                }).toList(),
              ),
            ),
          ),
          Expanded(
            child: ColoredBox(
              color: Theme.of(context).scaffoldBackgroundColor,
              child: chats.when(
                loading: () => const GcLoading(),
                error: (e, _) => GcEmptyState(
                  icon: Icons.cloud_off_outlined,
                  title: 'Could not load chats',
                  message: e.toString(),
                  actionLabel: 'Retry',
                  onAction: () =>
                      ref.read(chatsControllerProvider.notifier).refresh(),
                ),
                data: (items) {
                  if (items.isEmpty) {
                    return RefreshIndicator(
                      onRefresh: () =>
                          ref.read(chatsControllerProvider.notifier).refresh(),
                      child: ListView(
                        physics: const AlwaysScrollableScrollPhysics(),
                        children: [
                          SizedBox(
                            height: MediaQuery.sizeOf(context).height * 0.45,
                            child: GcEmptyState(
                              icon: Icons.chat_bubble_outline_rounded,
                              title: 'No conversations',
                              message: 'Start a direct chat or create a group from your contacts.',
                              actionLabel: 'New chat',
                              onAction: () => context.push('/new-chat'),
                            ),
                          ),
                        ],
                      ),
                    );
                  }
                  return RefreshIndicator(
                    onRefresh: () =>
                        ref.read(chatsControllerProvider.notifier).refresh(),
                    child: ListView.builder(
                      itemCount: items.length,
                      itemBuilder: (context, index) {
                        final c = items[index];
                        return ChatListTile(
                          conversation: c,
                          typing: ref
                              .read(chatsControllerProvider.notifier)
                              .isTyping(c.id),
                          onTap: () => context.push('/chat/${c.id}'),
                          onPin: () => ref
                              .read(chatsControllerProvider.notifier)
                              .togglePinned(c),
                          onArchive: () => ref
                              .read(chatsControllerProvider.notifier)
                              .toggleArchived(c),
                          onMarkRead: () => ref
                              .read(chatsControllerProvider.notifier)
                              .markRead(c),
                          onMute: () => ref
                              .read(chatsControllerProvider.notifier)
                              .toggleMuted(c),
                        );
                      },
                    ),
                  );
                },
              ),
            ),
          ),
        ],
      ),
    );
  }

  String _filterLabel(ChatListFilter f) {
    switch (f) {
      case ChatListFilter.all:
        return 'All';
      case ChatListFilter.unread:
        return 'Unread';
      case ChatListFilter.groups:
        return 'Groups';
      case ChatListFilter.archived:
        return 'Archived';
    }
  }
}
