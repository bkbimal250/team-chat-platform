import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:uuid/uuid.dart';

import '../../core/security/app_secure_storage.dart';
import '../../services/api/providers/api_providers.dart';
import '../auth/application/auth_controller.dart';
import '../auth/application/auth_state.dart';
import 'appearance_model.dart';

const _localKey = 'gc.appearance';

final appearanceProvider =
    NotifierProvider<AppearanceController, AppearancePrefs>(
  AppearanceController.new,
);

final themeModeProvider = Provider<ThemeMode>(
  (ref) => ref.watch(appearanceProvider.select((state) => state.themeMode)),
);

class AppearanceController extends Notifier<AppearancePrefs> {
  Timer? _syncTimer;
  var _hydrated = false;

  @override
  AppearancePrefs build() {
    ref.onDispose(() => _syncTimer?.cancel());
    ref.listen(authControllerProvider, (previous, next) {
      if (next.status == AuthStatus.authenticated) {
        unawaited(_pullRemote());
      }
    });
    Future.microtask(_hydrate);
    return AppearancePrefs.defaults;
  }

  Future<void> _hydrate() async {
    if (_hydrated) return;
    _hydrated = true;
    try {
      final raw = await createAppSecureStorage().read(key: _localKey);
      if (raw != null) {
        state = AppearancePrefs.parse(jsonDecode(raw));
      }
    } catch (_) {}
    await _pullRemote();
  }

  Future<void> _persist(AppearancePrefs next) async {
    state = next;
    try {
      await createAppSecureStorage().write(
        key: _localKey,
        value: jsonEncode(next.toJson()),
      );
    } catch (_) {}
    _syncTimer?.cancel();
    _syncTimer = Timer(const Duration(milliseconds: 700), _pushRemote);
  }

  Future<void> _pullRemote() async {
    if (ref.read(authControllerProvider).status != AuthStatus.authenticated) {
      return;
    }
    try {
      final remote = await ref.read(userApiProvider).get('/preferences');
      final appearance = remote['appearance'];
      if (appearance is Map && appearance.isNotEmpty) {
        state = AppearancePrefs.parse(appearance);
        await createAppSecureStorage().write(
          key: _localKey,
          value: jsonEncode(state.toJson()),
        );
        return;
      }
      final mode = parseThemeMode(remote['theme_preference'] as String?);
      if (mode != state.themeMode) {
        await _persist(state.copyWith(themeMode: mode));
      }
    } catch (_) {}
  }

  Future<void> _pushRemote() async {
    if (ref.read(authControllerProvider).status != AuthStatus.authenticated) {
      return;
    }
    try {
      await ref.read(userApiProvider).update('/preferences', {
        'theme_preference': state.themeMode.name.toUpperCase(),
        'appearance': state.toJson(),
      });
    } catch (_) {}
  }

  Future<void> setThemeMode(ThemeMode mode) =>
      _persist(state.copyWith(themeMode: mode));

  Future<void> setActiveTheme(String id) =>
      _persist(state.copyWith(activeThemeId: id));

  Future<void> saveCustomTheme({
    String? id,
    required String name,
    required Color accent,
    required Color bubbleOut,
    required Color bubbleIn,
    required String wallpaper,
  }) {
    final themeId = id ?? 'custom-${const Uuid().v4()}';
    final theme = CustomChatTheme(
      id: themeId,
      name: name.trim(),
      accent: accent,
      bubbleOut: bubbleOut,
      bubbleIn: bubbleIn,
      wallpaper: wallpaper,
    );
    final themes = [
      for (final row in state.themes)
        if (row.id == themeId) theme else row,
    ];
    if (!themes.any((row) => row.id == themeId) && themes.length < 12) {
      themes.add(theme);
    }
    return _persist(state.copyWith(themes: themes, activeThemeId: themeId));
  }

  Future<void> deleteCustomTheme(String id) {
    final themes = state.themes.where((row) => row.id != id).toList();
    final overrides = {
      for (final entry in state.chatOverrides.entries)
        entry.key: entry.value.themeId == id
            ? ChatOverride(wallpaper: entry.value.wallpaper)
            : entry.value,
    };
    return _persist(
      state.copyWith(
        themes: themes,
        chatOverrides: overrides,
        activeThemeId:
            state.activeThemeId == id ? 'default' : state.activeThemeId,
      ),
    );
  }

  Future<void> setChatOverride(String conversationId, ChatOverride? override) {
    final next = Map<String, ChatOverride>.from(state.chatOverrides);
    final key = conversationId.toLowerCase();
    if (override == null || override.isEmpty) {
      next.remove(key);
    } else {
      next[key] = override;
    }
    return _persist(state.copyWith(chatOverrides: next));
  }

  Future<void> resetDefaults() => _persist(AppearancePrefs.defaults);
}
