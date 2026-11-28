import { bytesToBase64, base64ToBytes } from "./bytes";

export type PersistedSession = {
  name: string;
  deviceId: number;
  record: string;
};

export type PersistedSenderKey = {
  name: string;
  deviceId: number;
  distributionId: string;
  record: string;
};

export type PersistedPreKeyRecord = { id: number; record: string };

export type PersistedE2eeState = {
  identityKeyPair: string;
  registrationId: number;
  signedPreKeyId: number;
  signedPreKeyRecord?: string;
  kyberPreKeyId: number;
  kyberPreKeyRecord?: string;
  preKeyRecords: PersistedPreKeyRecord[];
  sessions: PersistedSession[];
  senderKeys: PersistedSenderKey[];
  kyberUsage?: string;
  sentCopyKey?: string;
  sentCopies?: Record<string, string>;
  uploadBundleMeta?: {
    signedPreKeyPublic: string;
    signedPreKeySignature: string;
    kyberPreKeyPublic: string;
    kyberPreKeySignature: string;
    oneTimePreKeys: { pre_key_id: number; public_key: string }[];
  };
};

const storageKey = (backendDeviceId: string) =>
  `gc_e2ee/v1/${backendDeviceId}`;

export function loadPersistedState(
  backendDeviceId: string,
): PersistedE2eeState | null {
  try {
    const raw = localStorage.getItem(storageKey(backendDeviceId));
    if (!raw) return null;
    return JSON.parse(raw) as PersistedE2eeState;
  } catch {
    return null;
  }
}

export function savePersistedState(
  backendDeviceId: string,
  state: PersistedE2eeState,
): void {
  localStorage.setItem(storageKey(backendDeviceId), JSON.stringify(state));
}

export { bytesToBase64, base64ToBytes };
