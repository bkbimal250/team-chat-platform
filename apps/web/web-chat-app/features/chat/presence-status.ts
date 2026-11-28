export type PresenceSnapshot = {
  identity_id: string;
  online: boolean;
  last_seen_at?: string | null;
};

export type HeaderPresenceInput = {
  typingLabel: string | null;
  isGroup: boolean;
  memberCount: number;
  connection: string;
  presence: Pick<PresenceSnapshot, "online" | "last_seen_at"> | null;
  presenceReady: boolean;
};

export function typingLabel(
  typerIds: string[],
  namesByMemberId: Record<string, string>,
  isGroup: boolean,
): string | null {
  if (!typerIds.length) return null;
  if (!isGroup) return "typing…";
  const names = typerIds.map(
    (id) => namesByMemberId[id] || "Someone",
  );
  if (names.length === 1) return `${names[0]} is typing…`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;
  return "Several people are typing…";
}

export function formatLastSeen(
  iso?: string | null,
  now: Date = new Date(),
): string {
  if (!iso) return "";
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return "";
  const time = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(then);
  const startToday = new Date(now);
  startToday.setHours(0, 0, 0, 0);
  const startThen = new Date(then);
  startThen.setHours(0, 0, 0, 0);
  const diffDays = Math.round(
    (startToday.getTime() - startThen.getTime()) / 86_400_000,
  );
  if (diffDays === 0) return `last seen today at ${time}`;
  if (diffDays === 1) return `last seen yesterday at ${time}`;
  const date = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
  }).format(then);
  return `last seen ${date}`;
}

export function headerStatusLine(input: HeaderPresenceInput): {
  text: string;
  tone: "typing" | "online" | "muted";
} {
  if (input.typingLabel) {
    return { text: input.typingLabel, tone: "typing" };
  }
  if (
    input.connection === "Offline" ||
    input.connection === "Reconnecting…"
  ) {
    return { text: "Waiting for network", tone: "muted" };
  }
  if (input.connection === "Authentication failed") {
    return { text: "Realtime authentication failed", tone: "muted" };
  }
  if (input.connection === "Sign in again") {
    return { text: "Sign in again", tone: "muted" };
  }
  if (input.isGroup) {
    const n = input.memberCount;
    return {
      text: n === 1 ? "1 member" : `${n} members`,
      tone: "muted",
    };
  }
  if (!input.presenceReady || input.connection === "Connecting…") {
    return { text: "", tone: "muted" };
  }
  if (input.presence?.online) {
    return { text: "online", tone: "online" };
  }
  const lastSeen = formatLastSeen(input.presence?.last_seen_at);
  if (lastSeen) return { text: lastSeen, tone: "muted" };
  return { text: "", tone: "muted" };
}
