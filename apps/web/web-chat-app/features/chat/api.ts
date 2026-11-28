import type { Attachment } from "@/features/media/api";
import { apiRequest } from "@/lib/api/client";
import { parseE2eeEnvelope } from "@/lib/e2ee/envelope";
import type { E2eeEnvelope } from "@/lib/e2ee/types";

export type ConversationMemberState = {
  is_archived: boolean;
  is_pinned: boolean;
  muted_until: string | null;
  is_muted_forever: boolean;
  notification_level: string;
};

export type MessageReactionRow = {
  member_id: string;
  user_id: string | null;
  reaction: string;
  created_at?: string | null;
};

export type Conversation = {
  id: string;
  scope?: "PERSONAL" | "WORKSPACE" | string;
  type: "DIRECT" | "GROUP" | string;
  title: string | null;
  description: string | null;
  avatar_media_id: string | null;
  status: string;
  member_count: number;
  last_message_preview?: string | null;
  last_message_at?: string | null;
  last_message_sequence?: number | null;
  last_message_outgoing?: boolean;
  last_message_status?: string;
  unread_count?: number;
  state?: ConversationMemberState | null;
  role?: string | null;
  disappear_after_seconds?: number | null;
  e2ee_required?: boolean;
};

export type ConversationMemberRow = {
  member_id: string;
  user_id: string | null;
  role: string;
  status: string;
};
export type ChatMessage = {
  attachment?: Attachment | null;
  id: string;
  conversation_id: string;
  sender_member_id: string;
  sender_user_id?: string;
  sender_device_id?: string;
  text: string | null;
  type: string;
  sequence: number;
  status: string;
  created_at: string;
  edited_at?: string | null;
  hidden_for_me?: boolean;
  deleted_at?: string | null;
  forward_from_message_id?: string | null;
  forward_from_conversation_id?: string | null;
  reply_to_message_id?: string | null;
  reactions?: MessageReactionRow[];
  e2ee?: E2eeEnvelope | null;
  client_message_id?: string;
  member_id?: string;
  active?: boolean;
  expires_at?: string;
};

function normalizeChatMessage(row: ChatMessage): ChatMessage {
  const deleted = Boolean(row.deleted_at) || row.status === "DELETED";
  const created =
    row.created_at && !Number.isNaN(new Date(row.created_at).getTime())
      ? row.created_at
      : row.deleted_at && !Number.isNaN(new Date(row.deleted_at).getTime())
        ? row.deleted_at
        : row.created_at;
  const e2ee = deleted
    ? null
    : parseE2eeEnvelope((row as { e2ee?: unknown }).e2ee);
  return {
    ...row,
    created_at: created || new Date().toISOString(),
    status: deleted ? "DELETED" : row.status,
    deleted_at: deleted
      ? row.deleted_at || created || new Date().toISOString()
      : row.deleted_at,
    text: deleted ? null : row.text,
    e2ee: deleted ? null : e2ee,
    attachment: deleted ? undefined : row.attachment,
  };
}
export type PresenceIdentity = {
  identity_id: string;
  online: boolean;
  last_seen_at?: string | null;
};

export type RealtimeFrame = {
  version: 1;
  type: string;
  payload?: ChatMessage & {
    conversation_id: string;
    message_id?: string;
    member_id?: string;
    active?: boolean;
    expires_at?: string;
    identity_id?: string;
    online?: boolean;
    last_seen_at?: string | null;
  };
  identities?: PresenceIdentity[];
};

export const chatApi = {
  listConversations: (token: string, signal?: AbortSignal) =>
    apiRequest<Conversation[]>("/api/v1/conversations", { signal }, token),
  createPersonalGroup: (
    title: string,
    memberIds: string[],
    token: string,
  ) =>
    apiRequest<Conversation>(
      "/api/v1/conversations/personal/groups",
      {
        method: "POST",
        body: JSON.stringify({ title, member_ids: memberIds }),
      },
      token,
    ),
  createWorkspaceGroup: (
    title: string,
    memberIds: string[],
    token: string,
  ) =>
    apiRequest<Conversation>(
      "/api/v1/conversations/groups",
      {
        method: "POST",
        body: JSON.stringify({ title, member_ids: memberIds }),
      },
      token,
    ),
  getConversation: (conversationId: string, token: string) =>
    apiRequest<Conversation>(
      `/api/v1/conversations/${conversationId}`,
      {},
      token,
    ),
  listMembers: (conversationId: string, token: string) =>
    apiRequest<ConversationMemberRow[]>(
      `/api/v1/conversations/${conversationId}/members`,
      {},
      token,
    ),
  updateMemberState: (
    conversationId: string,
    body: Partial<{
      is_muted_forever: boolean;
      muted_until: string | null;
      notification_level: string;
      is_pinned: boolean;
      is_archived: boolean;
    }>,
    token: string,
  ) =>
    apiRequest<unknown>(
      `/api/v1/conversations/${conversationId}/state`,
      { method: "PATCH", body: JSON.stringify(body) },
      token,
    ),
  listMessages: (
    conversationId: string,
    token: string,
    before?: number,
    after?: number,
    signal?: AbortSignal,
  ) => {
    const query = new URLSearchParams({ limit: "50" });
    if (before) query.set("before_sequence", String(before));
    if (after) query.set("after_sequence", String(after));
    return apiRequest<ChatMessage[]>(
      `/api/v1/conversations/${conversationId}/messages?${query}`,
      { signal },
      token,
    ).then((rows) => rows.map(normalizeChatMessage));
  },
  sendE2eeMessage: (
    conversationId: string,
    e2ee: Record<string, unknown>,
    clientMessageId: string,
    token: string,
    replyToMessageId?: string,
    mediaId?: string,
  ) =>
    apiRequest<ChatMessage>(
      `/api/v1/conversations/${conversationId}/messages`,
      {
        method: "POST",
        body: JSON.stringify({
          client_message_id: clientMessageId,
          type: "E2EE",
          e2ee,
          ...(mediaId ? { media_id: mediaId } : {}),
          ...(replyToMessageId
            ? { reply_to_message_id: replyToMessageId }
            : {}),
        }),
      },
      token,
    ).then(normalizeChatMessage),
  sendMessage: (
    conversationId: string,
    text: string,
    clientMessageId: string,
    token: string,
    replyToMessageId?: string,
  ) =>
    apiRequest<ChatMessage>(
      `/api/v1/conversations/${conversationId}/messages`,
      {
        method: "POST",
        body: JSON.stringify({
          client_message_id: clientMessageId,
          type: "TEXT",
          text,
          ...(replyToMessageId
            ? { reply_to_message_id: replyToMessageId }
            : {}),
        }),
      },
      token,
    ),
  getMessage: (messageId: string, token: string) =>
    apiRequest<ChatMessage>(`/api/v1/messages/${messageId}`, {}, token).then(
      normalizeChatMessage,
    ),
  editMessage: (messageId: string, text: string, token: string) =>
    apiRequest<ChatMessage>(
      `/api/v1/messages/${messageId}`,
      { method: "PATCH", body: JSON.stringify({ text }) },
      token,
    ),
  deleteMessage: (messageId: string, token: string, scope: "me" | "everyone" = "everyone") =>
    apiRequest<ChatMessage>(
      `/api/v1/messages/${messageId}?scope=${scope}`,
      { method: "DELETE" },
      token,
    ),
  addReaction: (messageId: string, reaction: string, token: string) =>
    apiRequest<unknown>(
      `/api/v1/messages/${messageId}/reactions`,
      { method: "POST", body: JSON.stringify({ reaction }) },
      token,
    ),
  removeReaction: (messageId: string, reaction: string, token: string) =>
    apiRequest<unknown>(
      `/api/v1/messages/${messageId}/reactions/${encodeURIComponent(reaction)}`,
      { method: "DELETE" },
      token,
    ),
  addMembers: (conversationId: string, memberIds: string[], token: string) =>
    apiRequest<{ added_member_ids: string[] }>(
      `/api/v1/conversations/${conversationId}/members`,
      { method: "POST", body: JSON.stringify({ member_ids: memberIds }) },
      token,
    ),
  removeMember: (conversationId: string, memberId: string, token: string) =>
    apiRequest<unknown>(
      `/api/v1/conversations/${conversationId}/members/${memberId}`,
      { method: "DELETE" },
      token,
    ),
  promoteMember: (conversationId: string, memberId: string, token: string) =>
    apiRequest<unknown>(
      `/api/v1/conversations/${conversationId}/members/${memberId}/promote`,
      { method: "POST" },
      token,
    ),
  forwardMessage: (
    conversationId: string,
    messageId: string,
    token: string,
  ) =>
    apiRequest<ChatMessage>(
      `/api/v1/conversations/${conversationId}/messages`,
      {
        method: "POST",
        body: JSON.stringify({
          client_message_id: crypto.randomUUID(),
          type: "TEXT",
          forward_from_message_id: messageId,
        }),
      },
      token,
    ),
  sendAttachment: (
    conversationId: string,
    type: string,
    media_id: string,
    client_message_id: string,
    token: string,
  ) =>
    apiRequest<ChatMessage>(
      `/api/v1/conversations/${conversationId}/messages`,
      {
        method: "POST",
        body: JSON.stringify({ type, media_id, client_message_id }),
      },
      token,
    ),
  setDisappearing: (
    conversationId: string,
    disappear_after_seconds: number | null,
    token: string,
  ) =>
    apiRequest<Conversation>(
      `/api/v1/conversations/${conversationId}/disappearing`,
      { method: "PATCH", body: JSON.stringify({ disappear_after_seconds }) },
      token,
    ),
  markDelivered: (conversationId: string, sequence: number, token: string) =>
    apiRequest<unknown>(
      `/api/v1/conversations/${conversationId}/delivered`,
      { method: "POST", body: JSON.stringify({ sequence }) },
      token,
    ),
  markRead: (conversationId: string, sequence: number, token: string) =>
    apiRequest<unknown>(
      `/api/v1/conversations/${conversationId}/read`,
      { method: "POST", body: JSON.stringify({ sequence }) },
      token,
    ),
};
