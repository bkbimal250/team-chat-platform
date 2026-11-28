import 'package:intl/intl.dart';

String formatLinkedDevicePlatform(String platform, {String? model}) {
  final key = platform.toUpperCase();
  final trimmed = model?.trim();
  switch (key) {
    case 'WEB':
      return trimmed != null && trimmed.isNotEmpty
          ? 'Web · $trimmed'
          : 'Web browser';
    case 'ANDROID':
      return trimmed != null && trimmed.isNotEmpty
          ? 'Android · $trimmed'
          : 'Android';
    case 'IOS':
      return trimmed != null && trimmed.isNotEmpty
          ? 'iPhone · $trimmed'
          : 'iOS';
    default:
      return trimmed != null && trimmed.isNotEmpty
          ? '$platform · $trimmed'
          : platform;
  }
}

String formatLastActive(DateTime? at, {DateTime? now}) {
  if (at == null) return 'Last active unknown';
  final clock = now ?? DateTime.now();
  final diff = clock.difference(at);
  if (diff.inSeconds < 90) return 'Active now';
  if (diff.inMinutes < 60) return 'Last active ${diff.inMinutes} min ago';
  if (diff.inHours < 24) return 'Last active ${diff.inHours} h ago';
  if (diff.inDays < 7) return 'Last active ${diff.inDays} d ago';
  return 'Last active ${DateFormat.yMMMd().format(at.toLocal())}';
}

String e2eeDeviceLabel(String deviceStatus, bool hasPublishedKeys) {
  if (deviceStatus.toUpperCase() == 'REVOKED') {
    return 'Encryption disabled (device logged out)';
  }
  return hasPublishedKeys
      ? 'End-to-end encryption active'
      : 'Encryption keys not set up on this device';
}
