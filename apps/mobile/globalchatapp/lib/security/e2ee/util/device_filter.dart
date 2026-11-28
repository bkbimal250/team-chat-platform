import '../../../services/api/models/e2ee_models.dart';

/// Only ACTIVE devices receive new E2EE ciphertext.
bool isActiveE2eeDevice(String? status) =>
    (status ?? '').toUpperCase() == 'ACTIVE';

bool hasPublishedE2eeKeys({
  int? registrationId,
  int? keyVersion,
  String? identityKeyFingerprint,
  bool? keysPublished,
}) {
  if (keysPublished == true) return true;
  if (registrationId != null) return true;
  if (keyVersion != null) return true;
  return identityKeyFingerprint != null && identityKeyFingerprint.isNotEmpty;
}

bool isEncryptableE2eeDevice(PublicDeviceE2eeDto device) =>
    isActiveE2eeDevice(device.status) &&
    hasPublishedE2eeKeys(
      registrationId: device.registrationId,
      keyVersion: device.keyVersion,
      identityKeyFingerprint: device.identityKeyFingerprint,
      keysPublished: device.keysPublished,
    );

const kE2eeRecipientKeysMissing =
    'No recipient has published encryption keys yet. Ask them to open GlobalChat, then try again.';

List<({String identityId, String deviceId})> encryptableTargetsForIdentity({
  required String identityId,
  required List<PublicDeviceE2eeDto> devices,
}) => [
  for (final device in devices)
    if (isEncryptableE2eeDevice(device))
      (identityId: identityId, deviceId: device.deviceId),
];

bool hasOtherPartyTargets(
  List<({String identityId, String deviceId})> targets,
  String localIdentityId,
) => targets.any((target) => target.identityId != localIdentityId);
