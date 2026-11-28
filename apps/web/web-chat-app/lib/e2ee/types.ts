export type E2eeDeviceCiphertext = {
  device_id: string;
  message_type: number;
  ciphertext: string;
  registration_id?: number | null;
};

export type E2eeEnvelope = {
  version: number;
  mode: "direct" | "group";
  message_type: number;
  ciphertext: string;
  distribution_id?: string | null;
  unavailable_reason?: string | null;
  device_payloads: E2eeDeviceCiphertext[];
};

export type DecryptOutcome =
  | {
      ok: true;
      body: string;
      replyPreview?: string;
      encryptedMedia?: boolean;
      media?: Record<string, unknown>;
    }
  | { ok: false; code: "not_encrypted" | "missing_keys" | "failed" };
