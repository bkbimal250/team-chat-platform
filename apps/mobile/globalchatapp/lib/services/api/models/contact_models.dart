class ContactDto {
  const ContactDto({
    required this.id,
    required this.title,
    this.subtitle,
    this.contactIdentityId,
    this.userId,
    this.avatarMediaId,
  });

  final String id;
  final String title;
  final String? subtitle;
  final String? contactIdentityId;
  final String? userId;
  final String? avatarMediaId;

  factory ContactDto.fromJson(Map<String, dynamic> json) {
    final matched = json['matched_user'] as Map<String, dynamic>?;
    return ContactDto(
      id: json['id'] as String,
      title:
          (json['local_label'] ?? matched?['display_name'] ?? 'Contact')
              as String,
      subtitle: matched?['display_name'] as String?,
      contactIdentityId: matched != null
          ? matched['identity_id']?.toString()
          : null,
      userId: matched?['user_id']?.toString(),
      avatarMediaId: matched?['avatar_media_id'] as String?,
    );
  }
}
