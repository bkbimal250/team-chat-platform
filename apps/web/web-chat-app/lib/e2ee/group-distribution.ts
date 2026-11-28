import type { E2eeEnvelope } from "./types";

/** Client → realtime service (see `services/realtime-service/app/main.py`). */
export type SenderKeyDistributionClientFrame = {
  version: 1;
  type: "e2ee.sender_key_distribution";
  conversation_id: string;
  distribution_id: string;
  message_type: number;
  ciphertext: string;
  target_device_id?: string;
};

/**
 * Mirrors Flutter `EncryptedMessagingService.publishGroupSenderKeyDistribution`.
 * Server rebroadcasts as `e2ee.sender_key_distribution.v1` with sender ids in payload.
 */
export function fanOutGroupSenderKeyDistribution(
  conversationId: string,
  envelope: E2eeEnvelope,
  send: (frame: SenderKeyDistributionClientFrame) => void,
): void {
  if (envelope.mode !== "group") return;
  const distributionId = envelope.distribution_id ?? conversationId;
  for (const payload of envelope.device_payloads) {
    send({
      version: 1,
      type: "e2ee.sender_key_distribution",
      conversation_id: conversationId,
      distribution_id: distributionId,
      message_type: payload.message_type,
      ciphertext: payload.ciphertext,
      target_device_id: payload.device_id,
    });
  }
}
