import 'package:flutter_test/flutter_test.dart';
import 'package:globalchatapp/security/e2ee/util/device_filter.dart';
import 'package:globalchatapp/services/api/models/e2ee_models.dart';

PublicDeviceE2eeDto device({
  required String id,
  String status = 'ACTIVE',
  int? registrationId,
  int? keyVersion,
  bool? keysPublished,
  String? fingerprint,
}) => PublicDeviceE2eeDto(
  deviceId: id,
  platform: 'ANDROID',
  deviceName: 'Phone',
  status: status,
  registrationId: registrationId,
  keyVersion: keyVersion,
  keysPublished: keysPublished,
  identityKeyFingerprint: fingerprint,
);

void main() {
  test('only ACTIVE devices receive new ciphertext', () {
    expect(isActiveE2eeDevice('ACTIVE'), isTrue);
    expect(isActiveE2eeDevice('active'), isTrue);
    expect(isActiveE2eeDevice('REVOKED'), isFalse);
    expect(isActiveE2eeDevice(''), isFalse);
    expect(isActiveE2eeDevice(null), isFalse);
  });

  test('skips ACTIVE devices that have not published keys', () {
    final ready = device(id: 'ready', registrationId: 4, keysPublished: true);
    final missing = device(id: 'empty', keysPublished: false);
    final revoked = device(
      id: 'revoked',
      status: 'REVOKED',
      registrationId: 4,
      keysPublished: true,
    );
    expect(isEncryptableE2eeDevice(ready), isTrue);
    expect(isEncryptableE2eeDevice(missing), isFalse);
    expect(isEncryptableE2eeDevice(revoked), isFalse);
    expect(
      encryptableTargetsForIdentity(
        identityId: 'user-a',
        devices: [ready, missing, revoked],
      ),
      [(identityId: 'user-a', deviceId: 'ready')],
    );
  });

  test('first login without a bundle is not encryptable', () {
    expect(
      encryptableTargetsForIdentity(
        identityId: 'user-a',
        devices: [device(id: 'new')],
      ),
      isEmpty,
    );
  });

  test('returning login with published keys is encryptable', () {
    expect(hasPublishedE2eeKeys(registrationId: 1, keyVersion: 1), isTrue);
    expect(
      hasOtherPartyTargets(
        encryptableTargetsForIdentity(
          identityId: 'them',
          devices: [device(id: 'phone', registrationId: 8)],
        ),
        'me',
      ),
      isTrue,
    );
  });

  test('self-only targets mean the recipient is not ready', () {
    final self = encryptableTargetsForIdentity(
      identityId: 'me',
      devices: [device(id: 'mine', registrationId: 1)],
    );
    expect(hasOtherPartyTargets(self, 'me'), isFalse);
  });
}
