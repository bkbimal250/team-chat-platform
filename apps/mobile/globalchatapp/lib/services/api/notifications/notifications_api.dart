import '../client/gateway_client.dart';

class NotificationPreferencesDto {
  const NotificationPreferencesDto({
    required this.pushEnabled,
    required this.preview,
    required this.messageNotifications,
    required this.groupNotifications,
    required this.soundEnabled,
    required this.vibrationEnabled,
  });

  final bool pushEnabled;
  final String preview;
  final bool messageNotifications;
  final bool groupNotifications;
  final bool soundEnabled;
  final bool vibrationEnabled;

  factory NotificationPreferencesDto.fromJson(Map<String, dynamic> json) =>
      NotificationPreferencesDto(
        pushEnabled: json['push_enabled'] as bool? ?? true,
        preview: (json['preview'] ?? json['notification_preview'] ?? 'FULL')
            as String,
        messageNotifications: json['message_notifications'] as bool? ?? true,
        groupNotifications: json['group_notifications'] as bool? ?? true,
        soundEnabled: json['sound_enabled'] as bool? ?? true,
        vibrationEnabled: json['vibration_enabled'] as bool? ?? true,
      );

  Map<String, dynamic> toPatchJson() => {
        'push_enabled': pushEnabled,
        'notification_preview': preview,
        'message_notifications': messageNotifications,
        'group_notifications': groupNotifications,
        'sound_enabled': soundEnabled,
        'vibration_enabled': vibrationEnabled,
      };
}

class NotificationItemDto {
  const NotificationItemDto({
    required this.id,
    this.conversationId,
    this.messageId,
    this.notificationType,
    this.title,
    this.body,
    this.previewMode,
    this.readAt,
    this.createdAt,
  });

  final String id;
  final String? conversationId;
  final String? messageId;
  final String? notificationType;
  final String? title;
  final String? body;
  final String? previewMode;
  final DateTime? readAt;
  final DateTime? createdAt;

  bool get isUnread => readAt == null;

  factory NotificationItemDto.fromJson(Map<String, dynamic> json) =>
      NotificationItemDto(
        id: json['id'] as String,
        conversationId: json['conversation_id'] as String?,
        messageId: json['message_id'] as String?,
        notificationType: json['notification_type'] as String?,
        title: json['title'] as String?,
        body: json['body'] as String?,
        previewMode: json['preview_mode'] as String?,
        readAt: json['read_at'] != null
            ? DateTime.tryParse(json['read_at'] as String)
            : null,
        createdAt: json['created_at'] != null
            ? DateTime.tryParse(json['created_at'] as String)
            : null,
      );
}

class NotificationsApi {
  NotificationsApi(this._client);

  final GatewayClient _client;

  Future<NotificationPreferencesDto> getPreferences() async {
    final response = await _client.dio.get<Map<String, dynamic>>(
      '/api/v1/notifications/preferences',
    );
    return NotificationPreferencesDto.fromJson(response.data!);
  }

  Future<NotificationPreferencesDto> patchPreferences(
    NotificationPreferencesDto prefs,
  ) async {
    final response = await _client.dio.patch<Map<String, dynamic>>(
      '/api/v1/notifications/preferences',
      data: prefs.toPatchJson(),
    );
    return NotificationPreferencesDto.fromJson(response.data!);
  }

  Future<List<NotificationItemDto>> list({int limit = 20, int offset = 0}) async {
    final response = await _client.dio.get<List<dynamic>>(
      '/api/v1/notifications',
      queryParameters: {'limit': limit, 'offset': offset},
    );
    return (response.data ?? [])
        .map((row) => NotificationItemDto.fromJson(row as Map<String, dynamic>))
        .toList();
  }

  Future<void> markRead(String notificationId) async {
    await _client.dio.post<void>('/api/v1/notifications/$notificationId/read');
  }

  Future<void> markAllRead() async {
    await _client.dio.post<void>('/api/v1/notifications/read-all');
  }
}
