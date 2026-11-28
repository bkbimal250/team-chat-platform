class ConversationMemberStateDto {
  const ConversationMemberStateDto({
    this.isArchived = false,
    this.isPinned = false,
    this.mutedUntil,
    this.isMutedForever = false,
    this.notificationLevel,
  });

  final bool isArchived;
  final bool isPinned;
  final DateTime? mutedUntil;
  final bool isMutedForever;
  final String? notificationLevel;

  factory ConversationMemberStateDto.fromJson(Map<String, dynamic> json) =>
      ConversationMemberStateDto(
        isArchived: json['is_archived'] as bool? ?? false,
        isPinned: json['is_pinned'] as bool? ?? false,
        mutedUntil: json['muted_until'] != null
            ? DateTime.parse(json['muted_until'] as String)
            : null,
        isMutedForever: json['is_muted_forever'] as bool? ?? false,
        notificationLevel: json['notification_level'] as String?,
      );
}

class ConversationDto {
  const ConversationDto({
    required this.id,
    required this.scope,
    required this.type,
    this.title,
    this.description,
    this.status,
    this.role,
    this.memberCount,
    this.lastMessagePreview,
    this.lastMessageAt,
    this.unreadCount = 0,
    this.lastMessageSequence,
    this.avatarMediaId,
    this.displayTitle,
    this.memberState,
    this.disappearAfterSeconds,
  });

  final String id;
  final String scope;
  final String type;
  final String? title;
  final String? description;
  final String? status;
  final String? role;
  final int? memberCount;
  final String? lastMessagePreview;
  final DateTime? lastMessageAt;
  final int unreadCount;
  final int? lastMessageSequence;
  final String? avatarMediaId;
  final String? displayTitle;
  final ConversationMemberStateDto? memberState;
  final int? disappearAfterSeconds;

  bool get isGroup => type == 'GROUP';
  bool get isPersonal => scope == 'PERSONAL';
  bool get isWorkspace => scope == 'WORKSPACE';

  String get listTitle => displayTitle ?? title ?? 'Conversation';

  factory ConversationDto.fromJson(Map<String, dynamic> json) => ConversationDto(
        id: json['id'] as String,
        scope: json['scope'] as String,
        type: json['type'] as String,
        title: json['title'] as String?,
        description: json['description'] as String?,
        status: json['status'] as String?,
        role: json['role'] as String?,
        memberCount: (json['member_count'] as num?)?.toInt(),
        lastMessagePreview: json['last_message_preview'] as String?,
        lastMessageAt: json['last_message_at'] != null
            ? DateTime.parse(json['last_message_at'] as String)
            : null,
        unreadCount: (json['unread_count'] as num?)?.toInt() ?? 0,
        lastMessageSequence: (json['last_message_sequence'] as num?)?.toInt(),
        avatarMediaId: json['avatar_media_id'] as String?,
        displayTitle: (json['title'] as String?)?.isNotEmpty == true
            ? json['title'] as String
            : null,
        memberState: json['state'] is Map<String, dynamic>
            ? ConversationMemberStateDto.fromJson(
                json['state'] as Map<String, dynamic>,
              )
            : null,
        disappearAfterSeconds:
            (json['disappear_after_seconds'] as num?)?.toInt(),
      );

  ConversationDto copyWith({
    int? unreadCount,
    ConversationMemberStateDto? memberState,
    String? lastMessagePreview,
    DateTime? lastMessageAt,
    int? lastMessageSequence,
  }) =>
      ConversationDto(
        id: id,
        scope: scope,
        type: type,
        title: title,
        description: description,
        status: status,
        role: role,
        memberCount: memberCount,
        lastMessagePreview: lastMessagePreview ?? this.lastMessagePreview,
        lastMessageAt: lastMessageAt ?? this.lastMessageAt,
        unreadCount: unreadCount ?? this.unreadCount,
        lastMessageSequence: lastMessageSequence ?? this.lastMessageSequence,
        avatarMediaId: avatarMediaId,
        displayTitle: displayTitle,
        memberState: memberState ?? this.memberState,
        disappearAfterSeconds: disappearAfterSeconds,
      );
}

extension ConversationMemberStateCopy on ConversationMemberStateDto {
  ConversationMemberStateDto copyWith({
    bool? isArchived,
    bool? isPinned,
    bool? isMutedForever,
    DateTime? mutedUntil,
    bool clearMutedUntil = false,
  }) =>
      ConversationMemberStateDto(
        isArchived: isArchived ?? this.isArchived,
        isPinned: isPinned ?? this.isPinned,
        mutedUntil: clearMutedUntil ? null : (mutedUntil ?? this.mutedUntil),
        isMutedForever: isMutedForever ?? this.isMutedForever,
        notificationLevel: notificationLevel,
      );
}
