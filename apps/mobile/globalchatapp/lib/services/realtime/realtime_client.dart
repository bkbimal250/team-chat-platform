import 'dart:async';
import 'dart:convert';
import 'dart:math';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

import '../../config/app_config.dart';
import '../api/providers/api_providers.dart';
import '../auth/session_storage.dart';

typedef RealtimeEventHandler = void Function(Map<String, dynamic> frame);

Duration reconnectDelay(int attempt) {
  final shift = min(max(attempt, 0), 5);
  return Duration(milliseconds: min(30_000, 1000 * (1 << shift)));
}

class RealtimeClient {
  RealtimeClient({required SessionStorage sessionStorage})
      : _sessionStorage = sessionStorage;

  final SessionStorage _sessionStorage;
  WebSocketChannel? _channel;
  StreamSubscription? _subscription;
  final _handlers = <RealtimeEventHandler>[];
  final _subscriptions = <String>{};
  Timer? _pingTimer;
  Timer? _reconnectTimer;
  bool _connecting = false;
  bool _wantConnected = false;
  bool _everReady = false;
  int _retries = 0;
  int _generation = 0;

  void addListener(RealtimeEventHandler handler) => _handlers.add(handler);

  void removeListener(RealtimeEventHandler handler) => _handlers.remove(handler);

  Future<void> connect() async {
    if (!_wantConnected) _wantConnected = true;
    if (_channel != null || _connecting) return;
    _connecting = true;
    final token = await _sessionStorage.readAccessToken();
    if (token == null || !_wantConnected) {
      _connecting = false;
      return;
    }
    final generation = ++_generation;
    final uri = Uri.parse(AppConfig.realtimeWssUrl);
    final channel = WebSocketChannel.connect(uri);
    _channel = channel;
    try {
      await channel.ready;
      if (!_wantConnected || generation != _generation) {
        await channel.sink.close();
        _connecting = false;
        return;
      }
      channel.sink.add(jsonEncode({
        'version': 1,
        'type': 'connection.authenticate.v1',
        'access_token': token,
      }));
    } catch (_) {
      _teardownChannel();
      _connecting = false;
      _scheduleReconnect(generation);
      return;
    }
    _subscription = channel.stream.listen(
      _onData,
      onDone: () => _scheduleReconnect(generation),
      onError: (_) => _scheduleReconnect(generation),
      cancelOnError: true,
    );
    _pingTimer?.cancel();
    _pingTimer = Timer.periodic(const Duration(seconds: 25), (_) {
      _send({'version': 1, 'type': 'ping'});
    });
    _connecting = false;
  }

  void _scheduleReconnect(int generation) {
    _teardownChannel();
    if (!_wantConnected || generation != _generation) return;
    _reconnectTimer?.cancel();
    final delay = reconnectDelay(_retries++);
    _reconnectTimer = Timer(delay, () {
      if (!_wantConnected || generation != _generation) return;
      connect();
    });
  }

  void _teardownChannel() {
    _subscription?.cancel();
    _subscription = null;
    _channel?.sink.close();
    _channel = null;
  }

  void _onData(dynamic data) {
    try {
      final frame = jsonDecode(data as String) as Map<String, dynamic>;
      final type = frame['type'] as String?;
      if (type == 'connection.ready.v1') {
        _retries = 0;
        for (final id in _subscriptions) {
          subscribe(id);
        }
        if (_everReady) {
          for (final handler in List.of(_handlers)) {
            handler({'type': 'resync_required'});
          }
        }
        _everReady = true;
      } else if (type == 'connection.resync_required.v1') {
        for (final handler in List.of(_handlers)) {
          handler({'type': 'resync_required'});
        }
      } else {
        for (final handler in List.of(_handlers)) {
          handler(frame);
        }
      }
    } catch (_) {
      // Ignore malformed frames — never log payload contents.
    }
  }

  void _send(Map<String, dynamic> frame) {
    final channel = _channel;
    if (channel == null) return;
    try {
      channel.sink.add(jsonEncode(frame));
    } catch (_) {}
  }

  void subscribe(String conversationId) {
    _subscriptions.add(conversationId);
    _send({
      'version': 1,
      'type': 'subscribe',
      'conversation_id': conversationId,
    });
  }

  void unsubscribe(String conversationId) {
    _subscriptions.remove(conversationId);
    _send({
      'version': 1,
      'type': 'unsubscribe',
      'conversation_id': conversationId,
    });
  }

  void sendSenderKeyDistribution({
    required String conversationId,
    required String distributionId,
    required int messageType,
    required String ciphertextB64,
    String? targetDeviceId,
  }) {
    _send({
      'version': 1,
      'type': 'e2ee.sender_key_distribution',
      'conversation_id': conversationId,
      'distribution_id': distributionId,
      'message_type': messageType,
      'ciphertext': ciphertextB64,
      'target_device_id': ?targetDeviceId,
    });
  }

  void typing(String conversationId, bool active) {
    _send({
      'version': 1,
      'type': active ? 'typing.start' : 'typing.stop',
      'conversation_id': conversationId,
    });
  }

  Future<void> disconnect() async {
    _wantConnected = false;
    _everReady = false;
    _retries = 0;
    _generation++;
    _reconnectTimer?.cancel();
    _reconnectTimer = null;
    _pingTimer?.cancel();
    _pingTimer = null;
    _subscriptions.clear();
    _teardownChannel();
  }
}

final realtimeClientProvider = Provider<RealtimeClient>((ref) {
  final client = RealtimeClient(sessionStorage: ref.watch(sessionStorageProvider));
  ref.onDispose(() => client.disconnect());
  return client;
});
