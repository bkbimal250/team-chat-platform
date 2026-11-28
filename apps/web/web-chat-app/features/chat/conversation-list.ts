import type { Conversation } from "./api";
import { formatListPreview } from "./message-preview";

export type ChatFilter = "all" | "unread" | "groups" | "archived";

export const CHAT_FILTERS: ChatFilter[] = [
  "all",
  "unread",
  "groups",
  "archived",
];

export function isConversationArchived(conversation: Conversation): boolean {
  return Boolean(conversation.state?.is_archived);
}

export function isConversationPinned(conversation: Conversation): boolean {
  return Boolean(conversation.state?.is_pinned);
}

export function conversationMatchesQuery(
  conversation: Conversation,
  query: string,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [
    conversation.title || "",
    conversation.type,
    conversation.scope || "",
    conversation.last_message_preview || "",
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(q);
}

function lastActivity(conversation: Conversation): number {
  const stamp = conversation.last_message_at;
  return stamp ? Date.parse(stamp) : 0;
}

export function sortConversations(rows: Conversation[]): Conversation[] {
  return [...rows].sort((a, b) => {
    const pin = Number(isConversationPinned(b)) - Number(isConversationPinned(a));
    if (pin !== 0) return pin;
    return lastActivity(b) - lastActivity(a);
  });
}

export function applyConversationView(
  rows: Conversation[],
  filter: ChatFilter,
  search: string,
): Conversation[] {
  const visible = rows.filter((conversation) => {
    const archived = isConversationArchived(conversation);
    if (filter === "archived") return archived;
    if (archived) return false;
    if (filter === "unread") return (conversation.unread_count ?? 0) > 0;
    if (filter === "groups") return conversation.type === "GROUP";
    return true;
  });
  return sortConversations(
    visible.filter((conversation) =>
      conversationMatchesQuery(conversation, search),
    ),
  );
}

export function partitionByScope(rows: Conversation[]): {
  personal: Conversation[];
  workspace: Conversation[];
} {
  const personal: Conversation[] = [];
  const workspace: Conversation[] = [];
  for (const row of rows) {
    if (row.scope === "PERSONAL") personal.push(row);
    else workspace.push(row);
  }
  return { personal, workspace };
}

export function applyMessageCreatedToList(
  rows: Conversation[],
  payload: {
    conversation_id?: string;
    sequence?: number;
    created_at?: string;
    type?: string;
    text?: string | null;
    status?: string;
    deleted_at?: string | null;
    sender_member_id?: string;
    sender_user_id?: string;
    sender_label?: string | null;
  },
  selectedId: string | null,
  actorMemberId: string | null,
  actorUserId?: string | null,
): Conversation[] {
  const conversationId = payload.conversation_id;
  if (!conversationId) return rows;
  return rows.map((row) => {
    if (row.id !== conversationId) return row;
    if (payload.sequence !== undefined && row.last_message_sequence !== undefined && row.last_message_sequence !== null && payload.sequence <= row.last_message_sequence)
      return row;
    const mine =
      (Boolean(actorMemberId) && payload.sender_member_id === actorMemberId) ||
      (Boolean(actorUserId) && payload.sender_user_id === actorUserId);
    const unread =
      row.id === selectedId || mine
        ? row.unread_count || 0
        : (row.unread_count || 0) + 1;
    const deleted =
      Boolean(payload.deleted_at) || payload.status === "DELETED";
    return {
      ...row,
      last_message_sequence: payload.sequence ?? row.last_message_sequence,
      last_message_at: payload.created_at ?? row.last_message_at,
      last_message_preview: formatListPreview({
        type: payload.type,
        text: payload.text,
        deleted,
        fromSelf: mine,
        group: row.type === "GROUP",
        senderLabel: payload.sender_label,
        disappearing: Boolean(row.disappear_after_seconds),
      }),
      last_message_outgoing: mine,
      last_message_status: mine ? payload.status ?? row.last_message_status : undefined,
      unread_count: unread,
    };
  });
}

export function withMemberState(
  conversation: Conversation,
  patch: Partial<NonNullable<Conversation["state"]>>,
): Conversation {
  return {
    ...conversation,
    state: {
      is_archived: false,
      is_pinned: false,
      muted_until: null,
      is_muted_forever: false,
      notification_level: "ALL",
      ...conversation.state,
      ...patch,
    },
  };
}
