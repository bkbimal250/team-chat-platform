import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:globalchatapp/features/appearance/appearance_model.dart';

void main() {
  test('parses custom themes and per-chat wallpaper overrides', () {
    const conversation = '11111111-1111-1111-1111-111111111111';
    final prefs = AppearancePrefs.parse({
      'theme_mode': 'dark',
      'active_theme_id': 'custom-a',
      'themes': [
        {
          'id': 'custom-a',
          'name': 'Forest',
          'accent': '#15803d',
          'bubble_out': '#dcfce7',
          'bubble_in': '#ffffff',
          'wallpaper': 'dim',
        },
      ],
      'chat_overrides': {
        conversation: {'wallpaper': 'plain'},
      },
    });
    expect(prefs.themeMode, ThemeMode.dark);
    expect(prefs.themes.single.name, 'Forest');
    expect(
      prefs.paletteFor(Brightness.dark, conversation).wallpaper,
      'plain',
    );
  });

  test('drops remote wallpaper URLs', () {
    final prefs = AppearancePrefs.parse({
      'theme_mode': 'light',
      'active_theme_id': 'default',
      'themes': [
        {
          'id': 'custom-bad',
          'name': 'Bad',
          'accent': '#00a884',
          'bubble_out': '#d9fdd3',
          'bubble_in': '#ffffff',
          'wallpaper': 'https://example.com/bg.png',
        },
      ],
    });
    expect(prefs.themes, isEmpty);
  });

  test('reset payload and contrast stay readable', () {
    expect(AppearancePrefs.defaults.toJson()['active_theme_id'], 'default');
    expect(contrastText(const Color(0xFFD9FDD3)), const Color(0xFF111B21));
    expect(contrastText(const Color(0xFF005C4B)), const Color(0xFFF7F8FC));
  });
}
