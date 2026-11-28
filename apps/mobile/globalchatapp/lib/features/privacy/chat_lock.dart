import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/security/app_secure_storage.dart';

const _idsKey = 'gc.chatlock.ids';
const _pinKey = 'gc.chatlock.pin';

bool isValidChatLockPin(String pin) => RegExp(r'^\d{4,8}$').hasMatch(pin);

final chatLockProvider =
    NotifierProvider<ChatLockController, ChatLockState>(ChatLockController.new);

class ChatLockState {
  const ChatLockState({
    this.ids = const {},
    this.hasPin = false,
    this.sessionOpen = false,
    this.ready = false,
  });

  final Set<String> ids;
  final bool hasPin;
  final bool sessionOpen;
  final bool ready;

  bool isLocked(String conversationId) => ids.contains(conversationId);

  ChatLockState copyWith({
    Set<String>? ids,
    bool? hasPin,
    bool? sessionOpen,
    bool? ready,
  }) =>
      ChatLockState(
        ids: ids ?? this.ids,
        hasPin: hasPin ?? this.hasPin,
        sessionOpen: sessionOpen ?? this.sessionOpen,
        ready: ready ?? this.ready,
      );
}

class ChatLockController extends Notifier<ChatLockState> {
  @override
  ChatLockState build() {
    Future.microtask(_hydrate);
    return const ChatLockState();
  }

  Future<void> _hydrate() async {
    try {
      final storage = createAppSecureStorage();
      final raw = await storage.read(key: _idsKey);
      final pin = await storage.read(key: _pinKey);
      final ids = <String>{};
      if (raw != null) {
        final decoded = jsonDecode(raw);
        if (decoded is List) {
          ids.addAll(decoded.whereType<String>());
        }
      }
      state = ChatLockState(
        ids: ids,
        hasPin: pin != null && pin.isNotEmpty,
        ready: true,
      );
    } catch (_) {
      state = const ChatLockState(ready: true);
    }
  }

  Future<void> setPin(String pin) async {
    if (!isValidChatLockPin(pin)) {
      throw ArgumentError('Use a 4–8 digit PIN.');
    }
    await createAppSecureStorage().write(key: _pinKey, value: pin);
    state = state.copyWith(hasPin: true, sessionOpen: true, ready: true);
  }

  Future<bool> unlockWithPin(String pin) async {
    final stored = await createAppSecureStorage().read(key: _pinKey);
    final ok = stored != null && stored == pin;
    if (ok) state = state.copyWith(sessionOpen: true);
    return ok;
  }

  Future<void> lockChat(String conversationId) async {
    final ids = {...state.ids, conversationId};
    await createAppSecureStorage()
        .write(key: _idsKey, value: jsonEncode(ids.toList()));
    state = state.copyWith(ids: ids);
  }

  Future<void> unlockChat(String conversationId) async {
    final ids = {...state.ids}..remove(conversationId);
    await createAppSecureStorage()
        .write(key: _idsKey, value: jsonEncode(ids.toList()));
    state = state.copyWith(ids: ids);
  }

  Future<void> clear() async {
    final storage = createAppSecureStorage();
    await storage.delete(key: _idsKey);
    await storage.delete(key: _pinKey);
    state = const ChatLockState(ready: true);
  }
}
