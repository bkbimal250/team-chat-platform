class DeviceListEntryDto {
  const DeviceListEntryDto({
    required this.id,
    required this.platform,
    required this.deviceName,
    required this.status,
    required this.isCurrent,
    this.deviceModel,
    this.firstSeenAt,
    this.lastSeenAt,
  });

  final String id;
  final String platform;
  final String deviceName;
  final String? deviceModel;
  final String status;
  final bool isCurrent;
  final DateTime? firstSeenAt;
  final DateTime? lastSeenAt;

  factory DeviceListEntryDto.fromJson(Map<String, dynamic> json) =>
      DeviceListEntryDto(
        id: json['id'] as String,
        platform: json['platform'] as String,
        deviceName: json['device_name'] as String,
        deviceModel: json['device_model'] as String?,
        status: json['status'] as String,
        isCurrent: json['is_current'] as bool? ?? false,
        firstSeenAt: json['first_seen_at'] != null
            ? DateTime.parse(json['first_seen_at'] as String)
            : null,
        lastSeenAt: json['last_seen_at'] != null
            ? DateTime.parse(json['last_seen_at'] as String)
            : null,
      );
}
