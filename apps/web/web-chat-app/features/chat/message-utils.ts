import { ChatMessage, RealtimeFrame } from "./api";

export const messageKey = (message: ChatMessage) =>
  message.id ||
  message.client_message_id ||
  `${message.conversation_id}:${message.sequence}`;

export function messageIdentityKeys(message: ChatMessage): string[] {
  const keys = [messageKey(message)];
  if (message.client_message_id && message.client_message_id !== message.id) {
    keys.push(message.client_message_id);
  }
  return keys;
}

function isDeleted(message: ChatMessage) {
  return Boolean(message.deleted_at) || message.status === "DELETED";
}

function validTimestamp(value?: string | null) {
  if (!value) return false;
  const time = new Date(value).getTime();
  return Number.isFinite(time);
}

function tombstone(message: ChatMessage): ChatMessage {
  const when =
    (validTimestamp(message.created_at) && message.created_at) ||
    (validTimestamp(message.deleted_at) && message.deleted_at) ||
    new Date().toISOString();
  return {
    ...message,
    status: "DELETED",
    created_at: when,
    deleted_at: message.deleted_at || when,
    text: null,
    e2ee: null,
    attachment: undefined,
  };
}

export function preferMessage(previous: ChatMessage | undefined, next: ChatMessage): ChatMessage {
  if (previous?.hidden_for_me) return previous;
  if (next.hidden_for_me) return next;
  if (previous?.hidden_for_me) return previous;
  if (next.hidden_for_me) return next;
  if (!previous) return isDeleted(next) ? tombstone(next) : next;
  if (isDeleted(previous) && !isDeleted(next)) return previous;
  if (isDeleted(next)) return tombstone(next);
  return next.sequence >= previous.sequence ? next : previous;
}

export function mergeMessageLists(
  current: ChatMessage[],
  incoming: ChatMessage[],
): ChatMessage[] {
  const byKey = new Map<string, ChatMessage>();
  for (const row of [...current, ...incoming]) {
    let previous: ChatMessage | undefined;
    for (const key of messageIdentityKeys(row)) {
      previous = byKey.get(key);
      if (previous) break;
    }
    const next = preferMessage(previous, row);
    if (previous) {
      for (const key of messageIdentityKeys(previous)) byKey.delete(key);
    }
    for (const key of messageIdentityKeys(next)) byKey.set(key, next);
  }
  return [...new Set(byKey.values())].sort((a, b) => a.sequence - b.sequence);
}

export const realtimeMessage = (
  payload: NonNullable<RealtimeFrame["payload"]>,
): ChatMessage => {
  const row = { ...payload, id: payload.message_id ?? payload.id };
  const deleted = Boolean(row.deleted_at) || row.status === "DELETED";
  if (deleted) return tombstone(row);
  return {
    ...row,
    status: row.status,
    text: row.text,
    e2ee: row.e2ee,
    attachment: row.attachment,
  };
};

export const formatMessageTime = (value?: string) => {
  if (!validTimestamp(value)) return "";
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value!));
};

export const formatChatListTime = (
  value?: string,
  now: Date = new Date(),
) => {
  if (!validTimestamp(value)) return "";
  const date = new Date(value!);
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const startOfMessage = new Date(date);
  startOfMessage.setHours(0, 0, 0, 0);
  const dayDiff = Math.round(
    (startOfToday.getTime() - startOfMessage.getTime()) / 86_400_000,
  );
  if (dayDiff === 0) return formatMessageTime(value);
  if (dayDiff === 1) return "Yesterday";
  if (dayDiff < 7) {
    return new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(
      date,
    );
  }
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
  }).format(date);
};

export const formatDateSeparator = (value?: string) => {
  if (!validTimestamp(value)) return "";
  const date = new Date(value!);
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const startOfMessage = new Date(date);
  startOfMessage.setHours(0, 0, 0, 0);
  const dayDiff = Math.round(
    (startOfToday.getTime() - startOfMessage.getTime()) / 86_400_000,
  );
  if (dayDiff === 0) return "Today";
  if (dayDiff === 1) return "Yesterday";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
    date,
  );
};

export const messagesGrouped = (
  prev: ChatMessage | undefined,
  current: ChatMessage,
) => {
  if (!prev || !current || prev.deleted_at || current.deleted_at) return false;
  if (prev.sender_member_id !== current.sender_member_id) return false;
  if (!validTimestamp(prev.created_at) || !validTimestamp(current.created_at)) {
    return false;
  }
  const gap =
    new Date(current.created_at).getTime() -
    new Date(prev.created_at).getTime();
  return gap >= 0 && gap < 120_000;
};
