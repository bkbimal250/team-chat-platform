import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../components/ui/gc_empty_state.dart';
import '../../../components/ui/gc_loading.dart';
import '../../../services/api/notifications/notifications_api.dart';
import '../../../services/api/providers/api_providers.dart';
import '../../../theme/tokens/gc_spacing.dart';

class UpdatesTabScreen extends ConsumerStatefulWidget {
  const UpdatesTabScreen({super.key});

  @override
  ConsumerState<UpdatesTabScreen> createState() => _UpdatesTabScreenState();
}

class _UpdatesTabScreenState extends ConsumerState<UpdatesTabScreen> {
  var _loading = true;
  String? _error;
  List<NotificationItemDto> _rows = const [];

  @override
  void initState() {
    super.initState();
    Future.microtask(_load);
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final rows = await ref.read(notificationsApiProvider).list();
      if (!mounted) return;
      setState(() {
        _rows = rows;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Could not load updates.';
      });
    }
  }

  Future<void> _open(NotificationItemDto row) async {
    if (row.isUnread) {
      try {
        await ref.read(notificationsApiProvider).markRead(row.id);
        if (mounted) {
          setState(() {
            _rows = [
              for (final item in _rows)
                if (item.id == row.id)
                  NotificationItemDto(
                    id: item.id,
                    conversationId: item.conversationId,
                    messageId: item.messageId,
                    notificationType: item.notificationType,
                    title: item.title,
                    body: item.body,
                    previewMode: item.previewMode,
                    readAt: DateTime.now(),
                    createdAt: item.createdAt,
                  )
                else
                  item,
            ];
          });
        }
      } catch (_) {}
    }
    final conversationId = row.conversationId;
    if (conversationId != null && mounted) {
      context.push('/chat/$conversationId');
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Updates'),
        actions: [
          if (_rows.any((row) => row.isUnread))
            TextButton(
              onPressed: () async {
                await ref.read(notificationsApiProvider).markAllRead();
                await _load();
              },
              child: const Text('Mark all read'),
            ),
        ],
      ),
      body: _loading
          ? const GcLoading()
          : _error != null
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(_error!),
                      TextButton(onPressed: _load, child: const Text('Retry')),
                    ],
                  ),
                )
              : _rows.isEmpty
                  ? const GcEmptyState(
                      icon: Icons.notifications_none_rounded,
                      title: 'No updates yet',
                      message:
                          'Workspace and chat alerts appear here. Push settings are under Settings → Notifications.',
                    )
                  : RefreshIndicator(
                      onRefresh: _load,
                      child: ListView.separated(
                        padding: const EdgeInsets.all(GcSpacing.sm),
                        itemCount: _rows.length,
                        separatorBuilder: (_, _) => const Divider(height: 1),
                        itemBuilder: (context, index) {
                          final row = _rows[index];
                          return ListTile(
                            leading: Icon(
                              row.isUnread
                                  ? Icons.notifications_active_outlined
                                  : Icons.notifications_none_rounded,
                            ),
                            title: Text(row.title ?? 'Update'),
                            subtitle: Text(row.body ?? ''),
                            trailing: row.isUnread
                                ? const Icon(Icons.circle, size: 8)
                                : null,
                            onTap: () => _open(row),
                          );
                        },
                      ),
                    ),
    );
  }
}
