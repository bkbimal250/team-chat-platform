import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../components/ui/gc_loading.dart';
import '../../../services/api/providers/api_providers.dart';
import '../../../theme/tokens/gc_colors.dart';
import '../../../theme/tokens/gc_spacing.dart';
import '../../appearance/chat_theme_sheet.dart';
import '../../privacy/chat_lock.dart';
import '../../privacy/disappear.dart';
import '../application/group_providers.dart';
import '../domain/group.dart';
import 'group_info_controller.dart';

class GroupInfoScreen extends ConsumerStatefulWidget {
  const GroupInfoScreen({super.key, required this.conversationId});

  final String conversationId;

  @override
  ConsumerState<GroupInfoScreen> createState() => _GroupInfoScreenState();
}

class _GroupInfoScreenState extends ConsumerState<GroupInfoScreen> {
  @override
  void initState() {
    super.initState();
    Future.microtask(
      () => ref.read(groupInfoProvider.notifier).mount(widget.conversationId),
    );
  }

  @override
  Widget build(BuildContext context) {
    final brightness = Theme.of(context).brightness;
    final state = ref.watch(groupInfoProvider);
    final controller = ref.read(groupInfoProvider.notifier);
    if (state.loading && state.group == null && state.direct == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Chat info')),
        body: const GcLoading(),
      );
    }
    final direct = state.direct;
    if (direct != null) {
      return Scaffold(
        backgroundColor: Theme.of(context).scaffoldBackgroundColor,
        appBar: AppBar(
          backgroundColor: GcColors.chatListHeader(brightness),
          title: const Text('Contact info'),
        ),
        body: SafeArea(
          child: ListView(
            padding: const EdgeInsets.all(GcSpacing.md),
            children: [
              ColoredBox(
                color: GcColors.chatListHeader(brightness),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: GcSpacing.lg),
                  child: Column(
                    children: [
                      CircleAvatar(
                        radius: 48,
                        backgroundColor:
                            GcColors.chatAccent.withValues(alpha: 0.15),
                        child: Text(
                          direct.title.isNotEmpty
                              ? direct.title[0].toUpperCase()
                              : '?',
                          style: const TextStyle(
                            fontSize: 32,
                            color: GcColors.chatAccent,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      const SizedBox(height: GcSpacing.sm),
                      Text(
                        direct.title,
                        style: Theme.of(context).textTheme.titleLarge?.copyWith(
                              fontWeight: FontWeight.w600,
                            ),
                        textAlign: TextAlign.center,
                      ),
                      if (direct.subtitle != null) ...[
                        const SizedBox(height: 4),
                        Text(
                          direct.subtitle!,
                          style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                                color: Theme.of(context)
                                    .colorScheme
                                    .onSurfaceVariant,
                              ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
              const SizedBox(height: GcSpacing.md),
              _SharedMediaSection(conversationId: widget.conversationId),
              ListTile(
                leading: const Icon(Icons.palette_outlined),
                title: const Text('Chat theme'),
                subtitle: const Text('Wallpaper and colors for this chat'),
                onTap: () =>
                    showChatThemeSheet(context, widget.conversationId),
              ),
              _ChatPrivacySection(
                conversationId: widget.conversationId,
                blockUserId: direct.userId,
              ),
            ],
          ),
        ),
      );
    }
    final group = state.group;
    if (group == null) {
      return Scaffold(
        appBar: AppBar(title: const Text('Group Info')),
        body: Center(child: Text(state.error ?? 'Group unavailable')),
      );
    }
    return Scaffold(
      backgroundColor: Theme.of(context).scaffoldBackgroundColor,
      appBar: AppBar(
        backgroundColor: GcColors.chatListHeader(brightness),
        title: const Text('Group info'),
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(GcSpacing.md),
          children: [
            ColoredBox(
              color: GcColors.chatListHeader(brightness),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: GcSpacing.lg),
                child: Column(
                  children: [
                    CircleAvatar(
                      radius: 48,
                      backgroundColor: GcColors.chatAccent.withValues(alpha: 0.15),
                      child: const Icon(
                        Icons.group_rounded,
                        size: 48,
                        color: GcColors.chatAccent,
                      ),
                    ),
                    const SizedBox(height: GcSpacing.sm),
                    Text(
                      group.name,
                      style: Theme.of(context).textTheme.titleLarge?.copyWith(
                            fontWeight: FontWeight.w600,
                          ),
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${group.members.length} members',
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                            color: Theme.of(context).colorScheme.onSurfaceVariant,
                          ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: GcSpacing.md),
            _SharedMediaSection(conversationId: widget.conversationId),
            ListTile(
              leading: const Icon(Icons.palette_outlined),
              title: const Text('Chat theme'),
              subtitle: const Text('Wallpaper and colors for this chat'),
              onTap: () =>
                  showChatThemeSheet(context, widget.conversationId),
            ),
            _ChatPrivacySection(conversationId: widget.conversationId),
            const SizedBox(height: GcSpacing.md),
            if (state.error != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  state.error!,
                  style: TextStyle(color: Theme.of(context).colorScheme.error),
                ),
              ),
            Text(
              'Members',
              style: Theme.of(context).textTheme.titleSmall?.copyWith(
                    color: GcColors.chatAccent,
                    fontWeight: FontWeight.w600,
                  ),
            ),
            const SizedBox(height: GcSpacing.xs),
            ...group.members.map(
              (member) => ListTile(
                title: Text(member.name, overflow: TextOverflow.ellipsis),
                subtitle: Text(member.role.name),
                onLongPress: group.myRole == GroupRole.owner &&
                        member.role == GroupRole.member
                    ? () => controller.promote(member)
                    : null,
                trailing: state.canRemove(member)
                    ? IconButton(
                        tooltip: 'Remove member',
                        icon: const Icon(Icons.person_remove),
                        onPressed: () => _remove(context, controller, member),
                      )
                    : null,
              ),
            ),
            if (state.canAdd)
              ListTile(
                leading: const Icon(Icons.person_add),
                title: const Text('Add members'),
                onTap: () => _addMembers(context),
              ),
            if (group.myRole == GroupRole.owner)
              OutlinedButton(
                onPressed: state.isMutating
                    ? null
                    : () => _deleteGroup(context),
                child: const Text('Delete group'),
              ),
            OutlinedButton(
              key: const Key('group_info_leave_group'),
              onPressed: state.isMutating ? null : () => _leave(context),
              child: const Text('Leave group'),
            ),
          ],
        ),
      ),
    );
  }

  void _remove(
    BuildContext context,
    GroupInfoController controller,
    dynamic member,
  ) {
    showDialog<void>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: Text('Remove ${member.name}?'),
        content: const Text('This member will no longer be in this group.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () {
              controller.remove(member);
              Navigator.pop(dialog);
            },
            child: const Text('Remove'),
          ),
        ],
      ),
    );
  }

  Future<void> _addMembers(BuildContext context) async {
    final repo = ref.read(groupRepositoryProvider);
    final candidates = await repo.searchMembers('');
    final existing =
        ref.read(groupInfoProvider).group?.members.map((m) => m.id).toSet() ??
            {};
    final picked = <GroupMember>[];
    if (!context.mounted) return;
    await showDialog<void>(
      context: context,
      builder: (dialog) => StatefulBuilder(
        builder: (context, setState) => AlertDialog(
          title: const Text('Add members'),
          content: SizedBox(
            width: double.maxFinite,
            child: ListView(
              shrinkWrap: true,
              children: candidates
                  .where((c) => !existing.contains(c.id))
                  .map(
                    (c) => CheckboxListTile(
                      value: picked.any((p) => p.id == c.id),
                      onChanged: (v) {
                        setState(() {
                          if (v == true) {
                            picked.add(c);
                          } else {
                            picked.removeWhere((p) => p.id == c.id);
                          }
                        });
                      },
                      title: Text(c.name),
                    ),
                  )
                  .toList(),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(dialog),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: picked.isEmpty
                  ? null
                  : () async {
                      await ref
                          .read(groupInfoProvider.notifier)
                          .addMembers(picked);
                      if (dialog.mounted) Navigator.pop(dialog);
                    },
              child: const Text('Add'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _deleteGroup(BuildContext context) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('Delete group?'),
        content: const Text('This cannot be undone.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialog, true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (ok != true || !context.mounted) return;
    final deleted =
        await ref.read(groupInfoProvider.notifier).deleteGroup();
    if (deleted && context.mounted) context.go('/home/chats');
  }

  void _leave(BuildContext context) {
    showDialog<void>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('Leave group?'),
        content: const Text(
          'You will stop receiving messages from this group.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog),
            child: const Text('Cancel'),
          ),
          FilledButton(
            key: const Key('group_info_confirm_leave'),
            onPressed: () async {
              final ok =
                  await ref.read(groupInfoProvider.notifier).leaveGroup();
              if (dialog.mounted) Navigator.pop(dialog);
              if (!context.mounted) return;
              if (ok) {
                context.go('/home/chats');
              }
            },
            child: const Text('Leave'),
          ),
        ],
      ),
    );
  }
}

class _ChatPrivacySection extends ConsumerStatefulWidget {
  const _ChatPrivacySection({
    required this.conversationId,
    this.blockUserId,
  });

  final String conversationId;
  final String? blockUserId;

  @override
  ConsumerState<_ChatPrivacySection> createState() =>
      _ChatPrivacySectionState();
}

class _ChatPrivacySectionState extends ConsumerState<_ChatPrivacySection> {
  int? _seconds;
  bool _muted = false;
  bool _loaded = false;
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    try {
      final conversation = await ref
          .read(conversationsApiProvider)
          .getConversation(widget.conversationId);
      if (mounted) {
        final state = conversation.memberState;
        final until = state?.mutedUntil;
        setState(() {
          _seconds = conversation.disappearAfterSeconds;
          _muted = state?.isMutedForever == true ||
              (until != null && until.isAfter(DateTime.now().toUtc()));
          _loaded = true;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loaded = true);
    }
  }

  Future<void> _setTimer(int? seconds) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final updated = await ref
          .read(conversationsApiProvider)
          .setDisappearing(widget.conversationId, seconds);
      if (mounted) setState(() => _seconds = updated.disappearAfterSeconds);
    } catch (_) {
      if (mounted) {
        setState(() => _error = 'Could not update disappearing messages.');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _block() async {
    final userId = widget.blockUserId;
    if (userId == null || _busy) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('Block contact?'),
        content: const Text(
          'They will not be able to message you in personal chat.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialog, true),
            child: const Text('Block'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await ref.read(userApiProvider).block(userId);
    } catch (_) {
      if (mounted) setState(() => _error = 'Could not block this contact.');
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final lock = ref.watch(chatLockProvider);
    final locked = lock.isLocked(widget.conversationId);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const SizedBox(height: GcSpacing.md),
        Text(
          'Disappearing messages',
          style: Theme.of(context).textTheme.titleSmall?.copyWith(
                color: GcColors.chatAccent,
                fontWeight: FontWeight.w600,
              ),
        ),
        const Text(
          'New messages expire on the server after this timer (maximum 5 calendar months). Ciphertext is wiped. Groups require admin permission.',
        ),
        if (_loaded)
          DropdownButtonFormField<int?>(
            initialValue: disappearTimers.contains(_seconds) ? _seconds : null,
            decoration: InputDecoration(
              labelText: 'Timer',
              helperText: 'Current: ${disappearLabel(_seconds)}',
            ),
            items: [
              if (_seconds == null)
                const DropdownMenuItem(
                  value: null,
                  child: Text('Not set — choose a timer'),
                ),
              for (final seconds in disappearTimers)
                DropdownMenuItem(
                  value: seconds,
                  child: Text(disappearLabel(seconds)),
                ),
            ],
            onChanged: _busy
                ? null
                : (value) {
                    if (value != null) _setTimer(value);
                  },
          ),
        SwitchListTile(
          title: const Text('Mute notifications'),
          subtitle: const Text('Hide alerts for this chat on this account.'),
          value: _muted,
          onChanged: !_loaded || _busy
              ? null
              : (value) async {
                  setState(() {
                    _busy = true;
                    _error = null;
                  });
                  try {
                    await ref.read(conversationsApiProvider).patchState(
                          widget.conversationId,
                          isMutedForever: value,
                        );
                    if (mounted) setState(() => _muted = value);
                  } catch (_) {
                    if (mounted) {
                      setState(() => _error = 'Could not update mute.');
                    }
                  } finally {
                    if (mounted) setState(() => _busy = false);
                  }
                },
        ),
        if (lock.hasPin)
          SwitchListTile(
            title: const Text('Lock this chat'),
            subtitle: const Text(
              'Requires the device chat lock PIN. Not synced to the server.',
            ),
            value: locked,
            onChanged: _busy
                ? null
                : (value) async {
                    final notifier = ref.read(chatLockProvider.notifier);
                    if (value) {
                      await notifier.lockChat(widget.conversationId);
                    } else {
                      await notifier.unlockChat(widget.conversationId);
                    }
                  },
          )
        else
          const ListTile(
            title: Text('Lock this chat'),
            subtitle: Text('Set a chat lock PIN in Privacy settings first.'),
          ),
        if (widget.blockUserId != null)
          ListTile(
            leading: const Icon(Icons.block),
            title: const Text('Block contact'),
            onTap: _busy ? null : _block,
          ),
        if (_error != null)
          Text(
            _error!,
            style: TextStyle(color: Theme.of(context).colorScheme.error),
          ),
      ],
    );
  }
}

class _SharedMediaSection extends ConsumerStatefulWidget {
  const _SharedMediaSection({required this.conversationId});
  final String conversationId;

  @override
  ConsumerState<_SharedMediaSection> createState() =>
      _SharedMediaSectionState();
}

class _SharedMediaSectionState extends ConsumerState<_SharedMediaSection> {
  bool _loading = true;
  int _imageCount = 0;

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final history = await ref.read(messagingApiProvider).history(
            conversationId: widget.conversationId,
          );
      var images = 0;
      for (final dto in history) {
        if (dto.isDeleted) continue;
        if (dto.type == 'IMAGE' || dto.type == 'VIDEO') images++;
      }
      if (mounted) setState(() => _imageCount = images);
    } catch (_) {
      if (mounted) setState(() => _imageCount = 0);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Media, links and docs',
          style: Theme.of(context).textTheme.titleSmall?.copyWith(
                color: GcColors.chatAccent,
                fontWeight: FontWeight.w600,
              ),
        ),
        const SizedBox(height: GcSpacing.xs),
        if (_loading)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 8),
            child: Text('Loading shared media…'),
          )
        else if (_imageCount == 0)
          Text(
            'No photos in the latest message history.',
            style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                  color: Theme.of(context).colorScheme.onSurfaceVariant,
                ),
          )
        else
          Text(
            '$_imageCount photos in recent messages. Open the chat and scroll up to load older media.',
            style: Theme.of(context).textTheme.bodyMedium,
          ),
      ],
    );
  }
}
