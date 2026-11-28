import 'package:flutter/material.dart';

enum WallpaperKind { dots, plain, dim, doodle, solid }

class ChatPalette {
  const ChatPalette({
    required this.accent,
    required this.bubbleOut,
    required this.bubbleIn,
    required this.wallpaper,
  });

  final Color accent;
  final Color bubbleOut;
  final Color bubbleIn;
  final String wallpaper;

  Color get bubbleOutText => contrastText(bubbleOut);
  Color get bubbleInText => contrastText(bubbleIn);

  @override
  bool operator ==(Object other) =>
      other is ChatPalette &&
      other.accent == accent &&
      other.bubbleOut == bubbleOut &&
      other.bubbleIn == bubbleIn &&
      other.wallpaper == wallpaper;

  @override
  int get hashCode => Object.hash(accent, bubbleOut, bubbleIn, wallpaper);
}

class CustomChatTheme {
  const CustomChatTheme({
    required this.id,
    required this.name,
    required this.accent,
    required this.bubbleOut,
    required this.bubbleIn,
    required this.wallpaper,
  });

  final String id;
  final String name;
  final Color accent;
  final Color bubbleOut;
  final Color bubbleIn;
  final String wallpaper;

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'accent': hexColor(accent),
        'bubble_out': hexColor(bubbleOut),
        'bubble_in': hexColor(bubbleIn),
        'wallpaper': wallpaper,
      };

  static CustomChatTheme? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id'] as String?;
    final name = (raw['name'] as String?)?.trim();
    final accent = parseHexColor(raw['accent'] as String?);
    final bubbleOut = parseHexColor(raw['bubble_out'] as String?);
    final bubbleIn = parseHexColor(raw['bubble_in'] as String?);
    final wallpaper = raw['wallpaper'] as String? ?? 'dots';
    if (id == null ||
        name == null ||
        name.isEmpty ||
        accent == null ||
        bubbleOut == null ||
        bubbleIn == null ||
        !isWallpaper(wallpaper) ||
        presetThemes.any((row) => row.id == id)) {
      return null;
    }
    return CustomChatTheme(
      id: id,
      name: name.length > 40 ? name.substring(0, 40) : name,
      accent: accent,
      bubbleOut: bubbleOut,
      bubbleIn: bubbleIn,
      wallpaper: wallpaper,
    );
  }
}

class ChatOverride {
  const ChatOverride({this.themeId, this.wallpaper});

  final String? themeId;
  final String? wallpaper;

  bool get isEmpty => themeId == null && wallpaper == null;

  Map<String, dynamic> toJson() => {
        if (themeId != null) 'theme_id': themeId,
        if (wallpaper != null) 'wallpaper': wallpaper,
      };
}

class PresetTheme {
  const PresetTheme({
    required this.id,
    required this.name,
    required this.light,
    required this.dark,
  });

  final String id;
  final String name;
  final ChatPalette light;
  final ChatPalette dark;
}

const presetThemes = [
  PresetTheme(
    id: 'default',
    name: 'Default',
    light: ChatPalette(
      accent: Color(0xFF00A884),
      bubbleOut: Color(0xFFD9FDD3),
      bubbleIn: Color(0xFFFFFFFF),
      wallpaper: 'dots',
    ),
    dark: ChatPalette(
      accent: Color(0xFF00A884),
      bubbleOut: Color(0xFF005C4B),
      bubbleIn: Color(0xFF202C33),
      wallpaper: 'dots',
    ),
  ),
  PresetTheme(
    id: 'ocean',
    name: 'Ocean',
    light: ChatPalette(
      accent: Color(0xFF0284C7),
      bubbleOut: Color(0xFFDBEAFE),
      bubbleIn: Color(0xFFFFFFFF),
      wallpaper: 'plain',
    ),
    dark: ChatPalette(
      accent: Color(0xFF38BDF8),
      bubbleOut: Color(0xFF0C4A6E),
      bubbleIn: Color(0xFF1E293B),
      wallpaper: 'dim',
    ),
  ),
  PresetTheme(
    id: 'forest',
    name: 'Forest',
    light: ChatPalette(
      accent: Color(0xFF15803D),
      bubbleOut: Color(0xFFDCFCE7),
      bubbleIn: Color(0xFFFFFFFF),
      wallpaper: 'doodle',
    ),
    dark: ChatPalette(
      accent: Color(0xFF4ADE80),
      bubbleOut: Color(0xFF14532D),
      bubbleIn: Color(0xFF1C1917),
      wallpaper: 'dim',
    ),
  ),
  PresetTheme(
    id: 'sunset',
    name: 'Sunset',
    light: ChatPalette(
      accent: Color(0xFFEA580C),
      bubbleOut: Color(0xFFFFEDD5),
      bubbleIn: Color(0xFFFFFFFF),
      wallpaper: 'plain',
    ),
    dark: ChatPalette(
      accent: Color(0xFFFB923C),
      bubbleOut: Color(0xFF7C2D12),
      bubbleIn: Color(0xFF292524),
      wallpaper: 'dim',
    ),
  ),
  PresetTheme(
    id: 'midnight',
    name: 'Midnight',
    light: ChatPalette(
      accent: Color(0xFF6D28D9),
      bubbleOut: Color(0xFFEDE9FE),
      bubbleIn: Color(0xFFFFFFFF),
      wallpaper: 'doodle',
    ),
    dark: ChatPalette(
      accent: Color(0xFFA78BFA),
      bubbleOut: Color(0xFF4C1D95),
      bubbleIn: Color(0xFF1E1B4B),
      wallpaper: 'dim',
    ),
  ),
];

class AppearancePrefs {
  const AppearancePrefs({
    required this.themeMode,
    required this.activeThemeId,
    required this.themes,
    required this.chatOverrides,
  });

  final ThemeMode themeMode;
  final String activeThemeId;
  final List<CustomChatTheme> themes;
  final Map<String, ChatOverride> chatOverrides;

  static const defaults = AppearancePrefs(
    themeMode: ThemeMode.system,
    activeThemeId: 'default',
    themes: [],
    chatOverrides: {},
  );

  AppearancePrefs copyWith({
    ThemeMode? themeMode,
    String? activeThemeId,
    List<CustomChatTheme>? themes,
    Map<String, ChatOverride>? chatOverrides,
  }) =>
      AppearancePrefs(
        themeMode: themeMode ?? this.themeMode,
        activeThemeId: activeThemeId ?? this.activeThemeId,
        themes: themes ?? this.themes,
        chatOverrides: chatOverrides ?? this.chatOverrides,
      );

  ChatPalette paletteFor(Brightness brightness, [String? conversationId]) {
    final override = conversationId == null
        ? null
        : chatOverrides[conversationId.toLowerCase()];
    final themeId = override?.themeId ?? activeThemeId;
    CustomChatTheme? custom;
    for (final row in themes) {
      if (row.id == themeId) {
        custom = row;
        break;
      }
    }
    PresetTheme preset = presetThemes.first;
    for (final row in presetThemes) {
      if (row.id == themeId) {
        preset = row;
        break;
      }
    }
    final base = custom == null
        ? (brightness == Brightness.dark ? preset.dark : preset.light)
        : ChatPalette(
            accent: custom.accent,
            bubbleOut: custom.bubbleOut,
            bubbleIn: custom.bubbleIn,
            wallpaper: custom.wallpaper,
          );
    final wallpaper = override?.wallpaper ?? base.wallpaper;
    return ChatPalette(
      accent: base.accent,
      bubbleOut: base.bubbleOut,
      bubbleIn: base.bubbleIn,
      wallpaper: wallpaper,
    );
  }

  Map<String, dynamic> toJson() => {
        'theme_mode': themeModeName(themeMode),
        'active_theme_id': activeThemeId,
        'themes': themes.map((row) => row.toJson()).toList(),
        'chat_overrides': {
          for (final entry in chatOverrides.entries)
            if (!entry.value.isEmpty) entry.key: entry.value.toJson(),
        },
      };

  static AppearancePrefs parse(Object? raw) {
    if (raw is! Map) return defaults;
    final themes = <CustomChatTheme>[];
    final rawThemes = raw['themes'];
    if (rawThemes is List) {
      for (final item in rawThemes.take(12)) {
        final theme = CustomChatTheme.tryParse(item);
        if (theme != null) themes.add(theme);
      }
    }
    final active = raw['active_theme_id'] as String? ?? 'default';
    final known = {
      ...presetThemes.map((row) => row.id),
      ...themes.map((row) => row.id),
    };
    final overrides = <String, ChatOverride>{};
    final rawOverrides = raw['chat_overrides'];
    if (rawOverrides is Map) {
      for (final entry in rawOverrides.entries) {
        if (overrides.length >= 200) break;
        final key = '${entry.key}'.toLowerCase();
        if (!_conversationId.hasMatch(key) || entry.value is! Map) continue;
        final value = Map<String, dynamic>.from(entry.value as Map);
        final themeId = value['theme_id'] as String?;
        final wallpaper = value['wallpaper'] as String?;
        if (themeId != null && !known.contains(themeId)) continue;
        if (wallpaper != null && !isWallpaper(wallpaper)) continue;
        if (themeId == null && wallpaper == null) continue;
        overrides[key] = ChatOverride(themeId: themeId, wallpaper: wallpaper);
      }
    }
    return AppearancePrefs(
      themeMode: parseThemeMode(raw['theme_mode'] as String?),
      activeThemeId: known.contains(active) ? active : 'default',
      themes: themes,
      chatOverrides: overrides,
    );
  }
}

final _hex = RegExp(r'^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$');
final _conversationId = RegExp(
  r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
  caseSensitive: false,
);

bool isWallpaper(String value) =>
    value == 'dots' ||
    value == 'plain' ||
    value == 'dim' ||
    value == 'doodle' ||
    parseHexColor(value) != null;

Color? parseHexColor(String? value) {
  if (value == null || !_hex.hasMatch(value)) return null;
  var hex = value.substring(1);
  if (hex.length == 3) {
    hex = hex.split('').map((part) => '$part$part').join();
  }
  return Color(int.parse('FF$hex', radix: 16));
}

String hexColor(Color color) {
  final value = color.toARGB32().toRadixString(16).padLeft(8, '0');
  return '#${value.substring(2)}';
}

Color contrastText(Color background) =>
    background.computeLuminance() > 0.55
        ? const Color(0xFF111B21)
        : const Color(0xFFF7F8FC);

Color wallpaperFill(String wallpaper, Brightness brightness) {
  final solid = parseHexColor(wallpaper);
  if (solid != null) return solid;
  switch (wallpaper) {
    case 'dim':
      return brightness == Brightness.dark
          ? const Color(0xFF0A1014)
          : const Color(0xFFD7D3CC);
    case 'plain':
    case 'doodle':
    case 'dots':
    default:
      return brightness == Brightness.dark
          ? const Color(0xFF0B141A)
          : const Color(0xFFEFEAE2);
  }
}

ThemeMode parseThemeMode(String? value) {
  switch (value?.toLowerCase()) {
    case 'light':
      return ThemeMode.light;
    case 'dark':
      return ThemeMode.dark;
    default:
      return ThemeMode.system;
  }
}

String themeModeName(ThemeMode mode) {
  switch (mode) {
    case ThemeMode.light:
      return 'light';
    case ThemeMode.dark:
      return 'dark';
    case ThemeMode.system:
      return 'system';
  }
}

String themeModeLabel(ThemeMode mode) {
  switch (mode) {
    case ThemeMode.light:
      return 'Light';
    case ThemeMode.dark:
      return 'Dark';
    case ThemeMode.system:
      return 'System default';
  }
}
