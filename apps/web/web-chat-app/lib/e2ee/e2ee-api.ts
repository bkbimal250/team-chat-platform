import { apiRequest } from "@/lib/api/client";

export type PreKeyBundleResponse = {
  registration_id: number;
  device_id: string;
  identity_id: string;
  key_version: number;
  identity_key: string;
  signed_pre_key: { key_id: number; public_key: string; signature: string };
  kyber_pre_key: { key_id: number; public_key: string; signature: string };
  one_time_pre_key?: { pre_key_id: number; public_key: string } | null;
};

export type PublicDeviceE2ee = {
  device_id: string;
  platform: string;
  device_name: string;
  status: string;
  registration_id?: number | null;
  key_version?: number | null;
  keys_published?: boolean | null;
  identity_key_fingerprint?: string | null;
};

export const e2eeApi = {
  uploadDeviceKeys: (
    deviceId: string,
    body: Record<string, unknown>,
    token: string,
  ) =>
    apiRequest<void>(
      `/api/v1/devices/${deviceId}/keys`,
      { method: "PUT", body: JSON.stringify(body) },
      token,
    ),
  listUserDevices: (identityId: string, token: string) =>
    apiRequest<PublicDeviceE2ee[]>(
      `/api/v1/users/${identityId}/devices`,
      {},
      token,
    ),
  fetchPreKeyBundle: (
    identityId: string,
    deviceId: string,
    token: string,
  ) =>
    apiRequest<PreKeyBundleResponse>(
      `/api/v1/e2ee/prekey-bundle/${identityId}/${deviceId}`,
      {},
      token,
    ),
};
