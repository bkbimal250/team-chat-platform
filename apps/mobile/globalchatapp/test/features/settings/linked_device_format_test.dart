import 'package:flutter_test/flutter_test.dart';
import 'package:globalchatapp/features/settings/presentation/linked_device_format.dart';

void main() {
  test('formatLinkedDevicePlatform labels web and android', () {
    expect(formatLinkedDevicePlatform('WEB', model: 'Chrome'), 'Web · Chrome');
    expect(formatLinkedDevicePlatform('ANDROID'), 'Android');
  });

  test('formatLastActive uses relative windows', () {
    final now = DateTime.utc(2026, 1, 15, 12);
    expect(
      formatLastActive(now.subtract(const Duration(seconds: 30)), now: now),
      'Active now',
    );
    expect(
      formatLastActive(now.subtract(const Duration(hours: 2)), now: now),
      'Last active 2 h ago',
    );
  });

  test('e2eeDeviceLabel reflects key publication', () {
    expect(e2eeDeviceLabel('ACTIVE', true), contains('active'));
    expect(e2eeDeviceLabel('REVOKED', true), contains('disabled'));
  });
}
