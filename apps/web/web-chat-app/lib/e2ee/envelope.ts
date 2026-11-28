import { sameDeviceId } from "./signal-device-id";
import type { E2eeDeviceCiphertext, E2eeEnvelope } from "./types";

export function payloadForLocalDevice(
  envelope: E2eeEnvelope,
  backendDeviceId: string,
): E2eeDeviceCiphertext | undefined {
  return envelope.device_payloads.find((row) =>
    sameDeviceId(row.device_id, backendDeviceId),
  );
}

/** Ciphertext addressed to this device. Does not fall back to another device's copy. */
export function ciphertextForLocalDevice(
  envelope: E2eeEnvelope,
  backendDeviceId: string,
): { ciphertext: string; message_type: number } | null {
  const payload = payloadForLocalDevice(envelope, backendDeviceId);
  if (payload) {
    return {
      ciphertext: payload.ciphertext,
      message_type: payload.message_type,
    };
  }
  if (envelope.device_payloads.length === 0 && envelope.ciphertext) {
    return {
      ciphertext: envelope.ciphertext,
      message_type: envelope.message_type,
    };
  }
  return null;
}

export function parseE2eeEnvelope(raw: unknown): E2eeEnvelope | null {
  if (!raw || typeof raw !== "object") return null;
  const json = raw as Record<string, unknown>;
  const payloads = json.device_payloads;
  if (!Array.isArray(payloads)) return null;
  return {
    version: Number(json.version ?? 1),
    mode: json.mode === "group" ? "group" : "direct",
    message_type: Number(json.message_type),
    ciphertext: String(json.ciphertext ?? ""),
    distribution_id:
      json.distribution_id != null ? String(json.distribution_id) : null,
    unavailable_reason:
      json.unavailable_reason != null ? String(json.unavailable_reason) : null,
    device_payloads: payloads.map((row) => {
      const p = row as Record<string, unknown>;
      return {
        device_id: String(p.device_id),
        message_type: Number(p.message_type),
        ciphertext: String(p.ciphertext ?? ""),
        registration_id:
          p.registration_id != null ? Number(p.registration_id) : null,
      };
    }),
  };
}

export function envelopeToApiBody(envelope: E2eeEnvelope): Record<string, unknown> {
  return {
    version: envelope.version,
    mode: envelope.mode,
    message_type: envelope.message_type,
    ciphertext: envelope.ciphertext,
    ...(envelope.distribution_id
      ? { distribution_id: envelope.distribution_id }
      : {}),
    device_payloads: envelope.device_payloads.map((p) => ({
      device_id: p.device_id,
      message_type: p.message_type,
      ciphertext: p.ciphertext,
      ...(p.registration_id != null
        ? { registration_id: p.registration_id }
        : {}),
    })),
  };
}
