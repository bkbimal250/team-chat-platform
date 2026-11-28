import 'package:flutter_test/flutter_test.dart';
import 'package:globalchatapp/core/permissions/app_permissions.dart';
import 'package:globalchatapp/core/permissions/device_contacts.dart';
import 'package:globalchatapp/core/permissions/permission_policy.dart';
import 'package:globalchatapp/core/permissions/sms_otp_autofill.dart';
import 'package:permission_handler/permission_handler.dart';

void main() {
  test('never requests permissions at startup', () {
    expect(PermissionPolicy.startupRequests, isEmpty);
  });

  test('keeps calling and location deferred', () {
    expect(
      PermissionPolicy.deferredUntilShipped,
      containsAll(<String>['calling', 'location']),
    );
    expect(
      PermissionPolicy.contextual.intersection(
        PermissionPolicy.deferredUntilShipped,
      ),
      isEmpty,
    );
  });

  test('uses system photo picker on Android 13+ and storage below', () {
    expect(PermissionPolicy.usesSystemPhotoPicker(32), isFalse);
    expect(PermissionPolicy.usesSystemPhotoPicker(33), isTrue);
    expect(PermissionPolicy.requestLegacyStorage(32), isTrue);
    expect(PermissionPolicy.requestLegacyStorage(33), isFalse);
    expect(
      AppPermissions.permissionOf(AppPermissionKind.photos, sdkInt: 32),
      Permission.storage,
    );
    expect(
      AppPermissions.permissionOf(AppPermissionKind.photos, sdkInt: 33),
      Permission.photos,
    );
  });

  test('requests notification runtime permission from Android 13', () {
    expect(PermissionPolicy.requestNotificationsRuntime(32), isFalse);
    expect(PermissionPolicy.requestNotificationsRuntime(33), isTrue);
    expect(
      AppPermissions.permissionOf(AppPermissionKind.notifications),
      Permission.notification,
    );
  });

  test('maps camera, microphone and optional contacts', () {
    expect(
      AppPermissions.permissionOf(AppPermissionKind.camera),
      Permission.camera,
    );
    expect(
      AppPermissions.permissionOf(AppPermissionKind.microphone),
      Permission.microphone,
    );
    expect(
      AppPermissions.permissionOf(AppPermissionKind.contacts),
      Permission.contacts,
    );
  });

  test('explains each contextual permission', () {
    for (final permission in PermissionPolicy.contextual) {
      expect(PermissionPolicy.title(permission), isNotEmpty);
      expect(PermissionPolicy.rationale(permission), isNotEmpty);
      expect(PermissionPolicy.denied(permission), isNotEmpty);
      expect(PermissionPolicy.settings(permission), contains('Open Settings'));
    }
  });

  test('extracts a 6-digit OTP without requiring SMS permissions', () {
    expect(extractSmsOtp('<#> Your GlobalChat code is 482193\n'), '482193');
    expect(extractSmsOtp('Code 12-3456 is invalid'), isNull);
    expect(extractSmsOtp(null), isNull);
    expect(extractSmsOtp(''), isNull);
  });

  test('parses device contact maps', () {
    final contact = DeviceContact.fromMap({
      'name': 'Ada',
      'phone': '+15551212',
    });
    expect(contact.name, 'Ada');
    expect(contact.phone, '+15551212');
  });
}
