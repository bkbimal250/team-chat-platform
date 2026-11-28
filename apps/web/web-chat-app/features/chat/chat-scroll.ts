export const NEAR_BOTTOM_PX = 100;
export const NEAR_TOP_PX = 64;

export type ScrollMetrics = {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
};

export function isNearBottom(
  metrics: ScrollMetrics,
  threshold = NEAR_BOTTOM_PX,
): boolean {
  return metrics.scrollHeight - metrics.scrollTop - metrics.clientHeight < threshold;
}

export function isNearTop(
  metrics: ScrollMetrics,
  threshold = NEAR_TOP_PX,
): boolean {
  return metrics.scrollTop <= threshold;
}

export function shouldLoadOlderHistory(
  metrics: ScrollMetrics,
  loading: boolean,
  historyComplete: boolean,
): boolean {
  return !loading && !historyComplete && isNearTop(metrics);
}

export function restoreScrollAfterPrepend(
  previousHeight: number,
  previousTop: number,
  nextHeight: number,
): number {
  return Math.max(0, nextHeight - previousHeight + previousTop);
}

export function lastReadSequenceFromUnread(
  lastMessageSequence: number | null | undefined,
  unreadCount: number | null | undefined,
): number | null {
  const unread = unreadCount ?? 0;
  if (unread <= 0) return null;
  return Math.max(0, (lastMessageSequence ?? 0) - unread);
}

export function firstMessageAfterSequence<T extends { sequence: number }>(
  messages: T[],
  lastReadSequence: number | null,
): T | undefined {
  if (lastReadSequence == null) return undefined;
  return messages.find((row) => row.sequence > lastReadSequence);
}

export function countIncomingAfter<T extends { sequence: number; sender_member_id: string }>(
  messages: T[],
  previousLatest: number,
  localMemberId: string | null,
): T[] {
  return messages.filter(
    (row) =>
      row.sequence > previousLatest &&
      (!localMemberId || row.sender_member_id !== localMemberId),
  );
}

export function shouldShowScrollTop(metrics: ScrollMetrics): boolean {
  return !isNearTop(metrics) && metrics.scrollHeight > metrics.clientHeight;
}

export function shouldShowScrollBottom(metrics: ScrollMetrics): boolean {
  return !isNearBottom(metrics) && metrics.scrollHeight > metrics.clientHeight;
}

export function resolveIncomingScroll(
  nearBottom: boolean,
  incomingCount: number,
): { autoScroll: boolean; showBadge: boolean } {
  if (nearBottom) return { autoScroll: true, showBadge: false };
  if (incomingCount > 0) return { autoScroll: false, showBadge: true };
  return { autoScroll: false, showBadge: false };
}
