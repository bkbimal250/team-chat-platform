import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'appearance_controller.dart';
import 'appearance_model.dart';

Future<void> showChatThemeSheet(
  BuildContext context,
  String conversationId,
) {
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    builder: (_) => _ChatThemeSheet(conversationId: conversationId),
  );
}

class _ChatThemeSheet extends ConsumerWidget {
  const _ChatThemeSheet({required this.conversationId});

  final String conversationId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final prefs = ref.watch(appearanceProvider);
    final override = prefs.chatOverrides[conversationId.toLowerCase()];
    return SafeArea(
      child: ListView(
        shrinkWrap: true,
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
        children: [
          Text('Chat theme', style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: 4),
          Text(
            'Wallpaper and colors for this chat only.',
            style: Theme.of(context).textTheme.bodySmall,
          ),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            key: ValueKey('theme-${override?.themeId ?? ''}'),
            initialValue: override?.themeId ?? '',
            decoration: const InputDecoration(labelText: 'Theme'),
            items: [
              const DropdownMenuItem(value: '', child: Text('Account default')),
              for (final preset in presetThemes)
                DropdownMenuItem(value: preset.id, child: Text(preset.name)),
              for (final theme in prefs.themes)
                DropdownMenuItem(value: theme.id, child: Text(theme.name)),
            ],
            onChanged: (value) {
              ref.read(appearanceProvider.notifier).setChatOverride(
                    conversationId,
                    ChatOverride(
                      themeId: (value == null || value.isEmpty) ? null : value,
                      wallpaper: override?.wallpaper,
                    ),
                  );
            },
          ),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            key: ValueKey('wallpaper-${override?.wallpaper ?? ''}'),
            initialValue: override?.wallpaper ?? '',
            decoration: const InputDecoration(labelText: 'Wallpaper'),
            items: const [
              DropdownMenuItem(value: '', child: Text('Theme default')),
              DropdownMenuItem(value: 'dots', child: Text('Dotted')),
              DropdownMenuItem(value: 'plain', child: Text('Plain')),
              DropdownMenuItem(value: 'dim', child: Text('Dim')),
              DropdownMenuItem(value: 'doodle', child: Text('Doodle')),
            ],
            onChanged: (value) {
              ref.read(appearanceProvider.notifier).setChatOverride(
                    conversationId,
                    ChatOverride(
                      themeId: override?.themeId,
                      wallpaper:
                          (value == null || value.isEmpty) ? null : value,
                    ),
                  );
            },
          ),
          if (override != null)
            TextButton(
              onPressed: () => ref
                  .read(appearanceProvider.notifier)
                  .setChatOverride(conversationId, null),
              child: const Text('Reset this chat'),
            ),
        ],
      ),
    );
  }
}
