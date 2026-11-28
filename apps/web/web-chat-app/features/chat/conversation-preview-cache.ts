import type { ChatMessage } from "./api";
import { isEncryptedAttachmentMeta } from "@/lib/e2ee/attachment-crypto";
import { decryptChatMessage } from "@/lib/e2ee/runtime";
import { formatListPreview } from "./message-preview";

export type CachedListPreview = {
  conversationId: string;
  sequence: number;
  preview: string;
  outgoing: boolean;
  status?: string;
};

const cache = new Map<string, CachedListPreview>();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function rememberListPreview(row: CachedListPreview) {
  const previous = cache.get(row.conversationId);
  if (previous && previous.sequence > row.sequence) return;
  cache.set(row.conversationId, row);
  emit();
}

export function getListPreview(conversationId: string) {
  return cache.get(conversationId);
}

export function subscribeListPreviews(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getListPreviewSnapshot() {
  return cache;
}

export async function hydrateListPreviewFromMessage(
  message: ChatMessage,
  opts: {
    token: string;
    identityId: string;
    deviceId: string;
    actorMemberId: string | null;
    actorUserId?: string | null;
    isGroup: boolean;
    senderLabel?: string | null;
    disappearing?: boolean;
  },
) {
  const mine =
    (Boolean(opts.actorMemberId) &&
      message.sender_member_id === opts.actorMemberId) ||
    (Boolean(opts.actorUserId) && message.sender_user_id === opts.actorUserId);
  const deleted = Boolean(message.deleted_at) || message.status === "DELETED";
  let localBody: string | null = message.type === "E2EE" ? null : message.text;
  let localFailed = false;
  let encryptedMedia = false;
  let mediaType: string | null = message.attachment?.media_type ?? null;

  if (!deleted && (message.type === "E2EE" || message.e2ee)) {
    try {
      const outcome = await decryptChatMessage(
        message,
        opts.token,
        opts.identityId,
        opts.deviceId,
      );
      if (outcome.ok) {
        localBody = outcome.body || null;
        encryptedMedia = Boolean(outcome.encryptedMedia);
        if (isEncryptedAttachmentMeta(outcome.media)) {
          mediaType = outcome.media.media_type;
        }
        localFailed = false;
      } else {
        localFailed = true;
      }
    } catch {
      localFailed = true;
    }
  }

  rememberListPreview({
    conversationId: message.conversation_id,
    sequence: message.sequence,
    preview: formatListPreview({
      type: message.type,
      text: message.text,
      deleted,
      localBody,
      localFailed,
      encryptedMedia,
      mediaType,
      fromSelf: mine,
      group: opts.isGroup,
      senderLabel: opts.senderLabel,
      disappearing: opts.disappearing,
    }),
    outgoing: mine,
    status: message.status,
  });
}
