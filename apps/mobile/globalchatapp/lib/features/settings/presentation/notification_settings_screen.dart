import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../components/ui/gc_loading.dart';
import '../../../core/permissions/app_permissions.dart';
import '../../../services/api/notifications/notifications_api.dart';
import '../../../services/api/providers/api_providers.dart';

class NotificationSettingsScreen extends ConsumerStatefulWidget {
  const NotificationSettingsScreen({super.key});

  @override
  ConsumerState<NotificationSettingsScreen> createState() =>
      _NotificationSettingsScreenState();
}

class _NotificationSettingsScreenState
    extends ConsumerState<NotificationSettingsScreen> {
  var _loading = true;
  var _saving = false;
  String? _error;
  NotificationPreferencesDto? _prefs;
  NotificationPreferencesDto? _baseline;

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
      final prefs = await ref.read(notificationsApiProvider).getPreferences();
      if (!mounted) return;
      setState(() {
        _prefs = prefs;
        _baseline = prefs;
        _loading = false;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _error = 'Could not load notification preferences.';
        _loading = false;
      });
    }
  }

  bool get _dirty {
    final prefs = _prefs;
    final baseline = _baseline;
    if (prefs == null || baseline == null) return false;
    return prefs.pushEnabled != baseline.pushEnabled ||
        prefs.preview != baseline.preview ||
        prefs.messageNotifications != baseline.messageNotifications ||
        prefs.groupNotifications != baseline.groupNotifications ||
        prefs.soundEnabled != baseline.soundEnabled ||
        prefs.vibrationEnabled != baseline.vibrationEnabled;
  }

  Future<void> _save() async {
    final prefs = _prefs;
    if (prefs == null || _saving) return;
    setState(() => _saving = true);
    try {
      final saved = await ref
          .read(notificationsApiProvider)
          .patchPreferences(prefs);
      if (!mounted) return;
      setState(() {
        _prefs = saved;
        _baseline = saved;
        _saving = false;
      });
      ScaffoldMessenger.of(context)
          .showSnackBar(const SnackBar(content: Text('Settings saved')));
    } catch (_) {
      if (!mounted) return;
      setState(() => _saving = false);
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Could not save preferences')),
      );
    }
  }

  void _patch(NotificationPreferencesDto next) {
    setState(() => _prefs = next);
  }

  @override
  Widget build(BuildContext context) {
    final prefs = _prefs;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Notifications'),
        actions: [
          if (_dirty)
            TextButton(
              onPressed: _saving ? null : _save,
              child: Text(_saving ? 'Saving…' : 'Save'),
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
                  const SizedBox(height: 12),
                  FilledButton(onPressed: _load, child: const Text('Retry')),
                ],
              ),
            )
          : prefs == null
          ? const SizedBox.shrink()
          : ListView(
              children: [
                const ListTile(
                  title: Text('Message alerts'),
                  subtitle: Text(
                    'Per-chat mute is available from group or contact info.',
                  ),
                ),
                SwitchListTile(
                  secondary: const Icon(Icons.notifications_active_outlined),
                  title: const Text('Push notifications'),
                  subtitle: const Text('Master switch for alerts'),
                  value: prefs.pushEnabled,
                  onChanged: (v) async {
                    if (v) {
                      final allowed = await AppPermissions.ensure(
                        context,
                        AppPermissionKind.notifications,
                      );
                      if (!allowed || !mounted) return;
                    }
                    _patch(prefs.copyWith(pushEnabled: v));
                  },
                ),
                SwitchListTile(
                  secondary: const Icon(Icons.chat_bubble_outline),
                  title: const Text('Direct messages'),
                  value: prefs.messageNotifications,
                  onChanged: prefs.pushEnabled
                      ? (v) => _patch(prefs.copyWith(messageNotifications: v))
                      : null,
                ),
                SwitchListTile(
                  secondary: const Icon(Icons.groups_outlined),
                  title: const Text('Group messages'),
                  value: prefs.groupNotifications,
                  onChanged: prefs.pushEnabled
                      ? (v) => _patch(prefs.copyWith(groupNotifications: v))
                      : null,
                ),
                const Divider(),
                const ListTile(title: Text('Sounds')),
                SwitchListTile(
                  secondary: const Icon(Icons.volume_up_outlined),
                  title: const Text('Notification sounds'),
                  value: prefs.soundEnabled,
                  onChanged: prefs.pushEnabled
                      ? (v) => _patch(prefs.copyWith(soundEnabled: v))
                      : null,
                ),
                SwitchListTile(
                  secondary: const Icon(Icons.vibration_outlined),
                  title: const Text('Vibration'),
                  subtitle: const Text('Uses device haptics when enabled'),
                  value: prefs.vibrationEnabled,
                  onChanged: prefs.pushEnabled
                      ? (v) => _patch(prefs.copyWith(vibrationEnabled: v))
                      : null,
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                  child: Text(
                    'Custom tones per chat — coming soon.',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ),
                const Divider(),
                const ListTile(title: Text('Preview')),
                ListTile(
                  leading: const Icon(Icons.visibility_outlined),
                  title: const Text('Message preview'),
                  subtitle: Text(_previewLabel(prefs.preview)),
                  trailing: DropdownButton<String>(
                    value: prefs.preview,
                    onChanged: (v) {
                      if (v != null) _patch(prefs.copyWith(preview: v));
                    },
                    items: const [
                      DropdownMenuItem(value: 'FULL', child: Text('Show all')),
                      DropdownMenuItem(
                        value: 'SENDER_ONLY',
                        child: Text('Sender only'),
                      ),
                      DropdownMenuItem(
                        value: 'NONE',
                        child: Text('No preview'),
                      ),
                    ],
                  ),
                ),
              ],
            ),
    );
  }

  String _previewLabel(String value) {
    switch (value) {
      case 'SENDER_ONLY':
        return 'Sender name only in banners';
      case 'NONE':
        return 'Hide message content in banners';
      default:
        return 'Show sender and message text';
    }
  }
}

extension on NotificationPreferencesDto {
  NotificationPreferencesDto copyWith({
    bool? pushEnabled,
    String? preview,
    bool? messageNotifications,
    bool? groupNotifications,
    bool? soundEnabled,
    bool? vibrationEnabled,
  }) => NotificationPreferencesDto(
    pushEnabled: pushEnabled ?? this.pushEnabled,
    preview: preview ?? this.preview,
    messageNotifications: messageNotifications ?? this.messageNotifications,
    groupNotifications: groupNotifications ?? this.groupNotifications,
    soundEnabled: soundEnabled ?? this.soundEnabled,
    vibrationEnabled: vibrationEnabled ?? this.vibrationEnabled,
  );
}
