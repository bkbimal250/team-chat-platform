import { describe, expect, it } from "vitest";
import {
  countIncomingAfter,
  firstMessageAfterSequence,
  isNearBottom,
  isNearTop,
  lastReadSequenceFromUnread,
  resolveIncomingScroll,
  restoreScrollAfterPrepend,
  shouldLoadOlderHistory,
  shouldShowScrollBottom,
  shouldShowScrollTop,
} from "../features/chat/chat-scroll";

const overflowing = {
  scrollTop: 400,
  clientHeight: 400,
  scrollHeight: 2000,
};

describe("scroll navigation", () => {
  it("shows top and bottom controls from scroll position", () => {
    expect(shouldShowScrollTop({ ...overflowing, scrollTop: 0 })).toBe(false);
    expect(shouldShowScrollTop(overflowing)).toBe(true);
    expect(shouldShowScrollBottom({ ...overflowing, scrollTop: 1550 })).toBe(
      false,
    );
    expect(shouldShowScrollBottom(overflowing)).toBe(true);
  });

  it("treats the top and bottom thresholds as near those edges", () => {
    expect(isNearTop({ scrollTop: 20, clientHeight: 400, scrollHeight: 2000 })).toBe(
      true,
    );
    expect(isNearBottom({ scrollTop: 1910, clientHeight: 400, scrollHeight: 2300 })).toBe(
      true,
    );
    expect(isNearBottom(overflowing)).toBe(false);
  });

  it("loads older pages only when history is available and the viewport is near the top", () => {
    expect(shouldLoadOlderHistory({ ...overflowing, scrollTop: 20 }, false, false)).toBe(true);
    expect(shouldLoadOlderHistory(overflowing, false, false)).toBe(false);
    expect(shouldLoadOlderHistory({ ...overflowing, scrollTop: 20 }, true, false)).toBe(false);
    expect(shouldLoadOlderHistory({ ...overflowing, scrollTop: 20 }, false, true)).toBe(false);
  });
});

describe("unread badge and first unread jump", () => {
  const messages = [
    { id: "a", sequence: 10, sender_member_id: "me" },
    { id: "b", sequence: 11, sender_member_id: "them" },
    { id: "c", sequence: 12, sender_member_id: "them" },
    { id: "d", sequence: 13, sender_member_id: "me" },
  ];

  it("derives the first unread message from unread count", () => {
    expect(lastReadSequenceFromUnread(13, 2)).toBe(11);
    expect(firstMessageAfterSequence(messages, 11)?.id).toBe("c");
  });

  it("counts only incoming messages after the previous latest", () => {
    const incoming = countIncomingAfter(messages, 10, "me");
    expect(incoming.map((row) => row.id)).toEqual(["b", "c"]);
  });

  it("does not force auto-scroll while reading older messages", () => {
    expect(resolveIncomingScroll(false, 2)).toEqual({
      autoScroll: false,
      showBadge: true,
    });
  });
});

describe("auto-scroll and history pagination", () => {
  it("auto-scrolls when the user is already near the bottom", () => {
    expect(resolveIncomingScroll(true, 3)).toEqual({
      autoScroll: true,
      showBadge: false,
    });
  });

  it("restores the viewport after older pages are prepended", () => {
    expect(restoreScrollAfterPrepend(1000, 80, 1600)).toBe(680);
    expect(restoreScrollAfterPrepend(1000, 0, 1000)).toBe(0);
  });
});
