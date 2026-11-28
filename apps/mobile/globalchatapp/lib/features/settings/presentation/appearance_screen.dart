import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../appearance/appearance_controller.dart';
import '../../appearance/appearance_model.dart';
import '../../../theme/tokens/gc_spacing.dart';

class AppearanceScreen extends ConsumerWidget {
  const AppearanceScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final prefs = ref.watch(appearanceProvider);
    final brightness = Theme.of(context).brightness;
    final preview = prefs.paletteFor(brightness);
    return Scaffold(
      appBar: AppBar(title: const Text('Appearance')),
      body: ListView(
        padding: const EdgeInsets.all(GcSpacing.md),
        children: [
          Text('Theme', style: Theme.of(context).textTheme.titleSmall),
          const SizedBox(height: GcSpacing.sm),
          SegmentedButton<ThemeMode>(
            segments: const [
              ButtonSegment(value: ThemeMode.light, label: Text('Light')),
              ButtonSegment(value: ThemeMode.dark, label: Text('Dark')),
              ButtonSegment(value: ThemeMode.system, label: Text('System')),
            ],
            selected: {prefs.themeMode},
            onSelectionChanged: (value) =>
                ref.read(appearanceProvider.notifier).setThemeMode(value.first),
          ),
          const SizedBox(height: GcSpacing.lg),
          Text('Chat theme', style: Theme.of(context).textTheme.titleSmall),
          const SizedBox(height: GcSpacing.sm),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final preset in presetThemes)
                _ThemeChip(
                  name: preset.name,
                  palette: brightness == Brightness.dark
                      ? preset.dark
                      : preset.light,
                  selected: prefs.activeThemeId == preset.id,
                  onTap: () => ref
                      .read(appearanceProvider.notifier)
                      .setActiveTheme(preset.id),
                ),
              for (final theme in prefs.themes)
                _ThemeChip(
                  name: theme.name,
                  palette: ChatPalette(
                    accent: theme.accent,
                    bubbleOut: theme.bubbleOut,
                    bubbleIn: theme.bubbleIn,
                    wallpaper: theme.wallpaper,
                  ),
                  selected: prefs.activeThemeId == theme.id,
                  onTap: () => ref
                      .read(appearanceProvider.notifier)
                      .setActiveTheme(theme.id),
                  onEdit: () => _editTheme(context, ref, theme),
                  onDelete: () => ref
                      .read(appearanceProvider.notifier)
                      .deleteCustomTheme(theme.id),
                ),
            ],
          ),
          const SizedBox(height: GcSpacing.md),
          Row(
            children: [
              FilledButton(
                onPressed: prefs.themes.length >= 12
                    ? null
                    : () => _editTheme(context, ref, null, preview),
                child: const Text('Create theme'),
              ),
              const SizedBox(width: 8),
              OutlinedButton(
                onPressed: () =>
                    ref.read(appearanceProvider.notifier).resetDefaults(),
                child: const Text('Reset to default'),
              ),
            ],
          ),
          const SizedBox(height: GcSpacing.lg),
          Text('Preview', style: Theme.of(context).textTheme.titleSmall),
          const SizedBox(height: GcSpacing.sm),
          _PreviewCard(palette: preview, brightness: brightness),
        ],
      ),
    );
  }

  Future<void> _editTheme(
    BuildContext context,
    WidgetRef ref,
    CustomChatTheme? existing, [
    ChatPalette? seed,
  ]) async {
    final name = TextEditingController(text: existing?.name ?? 'Custom theme');
    var accent = existing?.accent ?? seed?.accent ?? const Color(0xFF00A884);
    var bubbleOut =
        existing?.bubbleOut ?? seed?.bubbleOut ?? const Color(0xFFD9FDD3);
    var bubbleIn =
        existing?.bubbleIn ?? seed?.bubbleIn ?? const Color(0xFFFFFFFF);
    var wallpaper = existing?.wallpaper ?? seed?.wallpaper ?? 'dots';
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => StatefulBuilder(
        builder: (context, setSheet) => Padding(
          padding: EdgeInsets.only(
            left: 16,
            right: 16,
            bottom: MediaQuery.viewInsetsOf(context).bottom + 16,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: name,
                decoration: const InputDecoration(labelText: 'Name'),
              ),
              _ColorRow(
                label: 'Accent',
                color: accent,
                onChanged: (value) => setSheet(() => accent = value),
              ),
              _ColorRow(
                label: 'Outgoing bubble',
                color: bubbleOut,
                onChanged: (value) => setSheet(() => bubbleOut = value),
              ),
              _ColorRow(
                label: 'Incoming bubble',
                color: bubbleIn,
                onChanged: (value) => setSheet(() => bubbleIn = value),
              ),
              DropdownButtonFormField<String>(
                initialValue: const {'dots', 'plain', 'dim', 'doodle'}
                        .contains(wallpaper)
                    ? wallpaper
                    : 'dots',
                decoration: const InputDecoration(labelText: 'Wallpaper'),
                items: const [
                  DropdownMenuItem(value: 'dots', child: Text('Dotted')),
                  DropdownMenuItem(value: 'plain', child: Text('Plain')),
                  DropdownMenuItem(value: 'dim', child: Text('Dim')),
                  DropdownMenuItem(value: 'doodle', child: Text('Doodle')),
                ],
                onChanged: (value) {
                  if (value != null) setSheet(() => wallpaper = value);
                },
              ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: () {
                  Navigator.pop(context, true);
                },
                child: const Text('Save theme'),
              ),
            ],
          ),
        ),
      ),
    );
    if (saved == true) {
      await ref.read(appearanceProvider.notifier).saveCustomTheme(
            id: existing?.id,
            name: name.text,
            accent: accent,
            bubbleOut: bubbleOut,
            bubbleIn: bubbleIn,
            wallpaper: wallpaper,
          );
    }
    name.dispose();
  }
}

class _ThemeChip extends StatelessWidget {
  const _ThemeChip({
    required this.name,
    required this.palette,
    required this.selected,
    required this.onTap,
    this.onEdit,
    this.onDelete,
  });

  final String name;
  final ChatPalette palette;
  final bool selected;
  final VoidCallback onTap;
  final VoidCallback? onEdit;
  final VoidCallback? onDelete;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Theme.of(context).colorScheme.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(
          color: selected
              ? palette.accent
              : Theme.of(context).dividerColor,
        ),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: Padding(
          padding: const EdgeInsets.all(8),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  _swatch(palette.bubbleIn),
                  const SizedBox(width: 4),
                  _swatch(palette.bubbleOut),
                  const SizedBox(width: 4),
                  _swatch(palette.accent),
                ],
              ),
              const SizedBox(height: 6),
              Text(name, style: Theme.of(context).textTheme.labelLarge),
              if (onEdit != null || onDelete != null)
                Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    if (onEdit != null)
                      TextButton(onPressed: onEdit, child: const Text('Edit')),
                    if (onDelete != null)
                      TextButton(
                        onPressed: onDelete,
                        child: const Text('Delete'),
                      ),
                  ],
                ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _swatch(Color color) => Container(
        width: 18,
        height: 18,
        decoration: BoxDecoration(
          color: color,
          borderRadius: BorderRadius.circular(4),
          border: Border.all(color: Colors.black12),
        ),
      );
}

class _PreviewCard extends StatelessWidget {
  const _PreviewCard({required this.palette, required this.brightness});

  final ChatPalette palette;
  final Brightness brightness;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: wallpaperFill(palette.wallpaper, brightness),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Align(
            alignment: Alignment.centerLeft,
            child: _bubble(palette.bubbleIn, palette.bubbleInText, 'Incoming'),
          ),
          const SizedBox(height: 8),
          Align(
            alignment: Alignment.centerRight,
            child: _bubble(palette.bubbleOut, palette.bubbleOutText, 'Outgoing'),
          ),
        ],
      ),
    );
  }

  Widget _bubble(Color bg, Color fg, String text) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(12),
        ),
        child: Text(text, style: TextStyle(color: fg)),
      );
}

class _ColorRow extends StatelessWidget {
  const _ColorRow({
    required this.label,
    required this.color,
    required this.onChanged,
  });

  final String label;
  final Color color;
  final ValueChanged<Color> onChanged;

  static const choices = [
    Color(0xFF00A884),
    Color(0xFF0284C7),
    Color(0xFF15803D),
    Color(0xFFEA580C),
    Color(0xFF6D28D9),
    Color(0xFF111B21),
    Color(0xFFD9FDD3),
    Color(0xFFFFFFFF),
    Color(0xFF005C4B),
    Color(0xFF202C33),
  ];

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label),
          const SizedBox(height: 6),
          Wrap(
            spacing: 8,
            children: [
              for (final choice in choices)
                GestureDetector(
                  onTap: () => onChanged(choice),
                  child: CircleAvatar(
                    radius: 14,
                    backgroundColor: choice,
                    child: color.toARGB32() == choice.toARGB32()
                        ? const Icon(Icons.check, size: 16, color: Colors.white)
                        : null,
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}
