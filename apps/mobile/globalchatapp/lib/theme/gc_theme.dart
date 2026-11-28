import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../features/appearance/appearance_model.dart';
import 'gc_chat_style.dart';
import 'tokens/gc_colors.dart';
import 'tokens/gc_radii.dart';
import 'tokens/gc_typography.dart';

abstract final class GcTheme {
  static ThemeData light([ChatPalette? palette]) =>
      _build(Brightness.light, palette);
  static ThemeData dark([ChatPalette? palette]) =>
      _build(Brightness.dark, palette);

  static ThemeData _build(Brightness brightness, ChatPalette? palette) {
    final isLight = brightness == Brightness.light;
    final accent = palette?.accent ?? GcColors.chatAccent;
    final scheme = ColorScheme(
      brightness: brightness,
      primary: GcColors.primary,
      onPrimary: Colors.white,
      secondary: isLight ? GcColors.workspaceAccent : GcColors.primaryDark,
      onSecondary: Colors.white,
      error: GcColors.error,
      onError: Colors.white,
      surface: isLight ? GcColors.lightSurface : GcColors.darkSurface,
      onSurface: isLight ? GcColors.lightText : GcColors.darkText,
    );

    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      colorScheme: scheme,
      scaffoldBackgroundColor:
          isLight ? GcColors.lightBackground : GcColors.darkBackground,
      dividerColor: isLight ? GcColors.lightDivider : GcColors.darkDivider,
      textTheme: GcTypography.textTheme(brightness),
      extensions: [
        palette == null
            ? GcChatStyle.defaults(brightness)
            : GcChatStyle.fromPalette(palette),
      ],
      appBarTheme: AppBarTheme(
        elevation: 0,
        scrolledUnderElevation: 0,
        centerTitle: false,
        backgroundColor:
            isLight ? GcColors.lightSurface : GcColors.darkSurface,
        foregroundColor: isLight ? GcColors.lightText : GcColors.darkText,
        systemOverlayStyle: isLight
            ? SystemUiOverlayStyle.dark
            : SystemUiOverlayStyle.light,
      ),
      navigationBarTheme: NavigationBarThemeData(
        height: 64,
        backgroundColor:
            isLight ? GcColors.lightSurface : GcColors.darkSurface,
        indicatorColor: accent.withValues(alpha: 0.14),
        labelTextStyle: WidgetStateProperty.resolveWith((states) {
          final selected = states.contains(WidgetState.selected);
          return TextStyle(
            fontSize: 12,
            fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
            color: selected
                ? accent
                : (isLight
                    ? GcColors.lightTextSecondary
                    : GcColors.darkTextSecondary),
          );
        }),
      ),
      floatingActionButtonTheme: FloatingActionButtonThemeData(
        backgroundColor: accent,
        foregroundColor: Colors.white,
        elevation: 2,
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: isLight
            ? GcColors.lightBackground
            : GcColors.darkBackground,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(GcRadii.md),
          borderSide: BorderSide.none,
        ),
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      ),
      cardTheme: CardThemeData(
        elevation: 0,
        color: isLight ? GcColors.lightSurface : GcColors.darkSurface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(GcRadii.lg),
        ),
      ),
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(GcRadii.sm),
        ),
      ),
    );
  }
}
