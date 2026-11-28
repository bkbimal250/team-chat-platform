import {
  hasPublishedE2eeKeys,
  isActiveE2eeDevice,
  type E2eeDeviceRow,
} from "./device-filter";
import { sameDeviceId } from "./signal-device-id";

export type DeviceTarget = { identityId: string; deviceId: string };

export const E2EE_RECIPIENT_KEYS_MISSING =
  "No recipient has published encryption keys yet. Ask them to open GlobalChat, then try again.";

export function isEncryptableE2eeDevice(device: E2eeDeviceRow): boolean {
  return isActiveE2eeDevice(device.status) && hasPublishedE2eeKeys(device);
}

export function encryptableTargetsForIdentity(
  identityId: string,
  devices: E2eeDeviceRow[],
): DeviceTarget[] {
  return devices
    .filter(isEncryptableE2eeDevice)
    .map((device) => ({ identityId, deviceId: device.device_id }));
}

export function hasOtherPartyTargets(
  targets: DeviceTarget[],
  localIdentityId: string,
): boolean {
  return targets.some((target) => target.identityId !== localIdentityId);
}

export function assertRemoteEncryptableTargets(
  targets: DeviceTarget[],
  localIdentityId: string,
): void {
  if (!hasOtherPartyTargets(targets, localIdentityId)) {
    throw new Error(E2EE_RECIPIENT_KEYS_MISSING);
  }
}

export function uniqueDeviceTargets(targets: DeviceTarget[]): DeviceTarget[] {
  const seen = new Set<string>();
  const unique: DeviceTarget[] = [];
  for (const target of targets) {
    const key = `${target.identityId}:${target.deviceId.replace(/-/g, "").toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(target);
  }
  return unique;
}

export function isLocalSendingDevice(
  target: DeviceTarget,
  identityId: string,
  backendDeviceId: string,
): boolean {
  return (
    target.identityId === identityId &&
    sameDeviceId(target.deviceId, backendDeviceId)
  );
}
