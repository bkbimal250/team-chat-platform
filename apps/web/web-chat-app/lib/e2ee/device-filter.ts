/** Public device row from GET /users/{id}/devices. */
export type E2eeDeviceRow = {
  device_id: string;
  status: string;
  registration_id?: number | null;
  key_version?: number | null;
  keys_published?: boolean | null;
  identity_key_fingerprint?: string | null;
};

/** Only ACTIVE devices receive new E2EE ciphertext (server should enforce; client filters too). */
export function isActiveE2eeDevice(status: string | null | undefined): boolean {
  return (status ?? "").toUpperCase() === "ACTIVE";
}

export function hasPublishedE2eeKeys(
  device: Pick<
    E2eeDeviceRow,
    | "registration_id"
    | "key_version"
    | "keys_published"
    | "identity_key_fingerprint"
  >,
): boolean {
  if (device.keys_published === true) return true;
  if (device.registration_id != null) return true;
  if (device.key_version != null) return true;
  return Boolean(device.identity_key_fingerprint);
}
