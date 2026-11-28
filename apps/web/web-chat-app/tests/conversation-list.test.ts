import { describe, expect, it } from "vitest";
import type { Conversation } from "@/features/chat/api";
import {
  applyConversationView,
  applyMessageCreatedToList,
  partitionByScope,
  sortConversations,
} from "@/features/chat/conversation-list";
import { formatChatListTime } from "@/features/chat/message-utils";

function row(
  id: string,
  extra: Partial<Conversation> = {},
): Conversation {
  return {
    id,
    type: "DIRECT",
    title: id,
    description: null,
    avatar_media_id: null,
    status: "ACTIVE",
    member_count: 2,
    unread_count: 0,
    last_message_preview: `${id} preview`,
    last_message_at: "2026-01-01T12:00:00Z",
    ...extra,
  };
}

describe("conversation list view", () => {
  it("puts pinned chats first and hides archived from All", () => {
    const rows = [
      row("old", { last_message_at: "2026-01-01T10:00:00Z" }),
      row("pinned", {
        last_message_at: "2026-01-01T09:00:00Z",
        state: {
          is_archived: false,
          is_pinned: true,
          muted_until: null,
          is_muted_forever: false,
          notification_level: "ALL",
        },
      }),
      row("archived", {
        state: {
          is_archived: true,
          is_pinned: false,
          muted_until: null,
          is_muted_forever: false,
          notification_level: "ALL",
        },
      }),
    ];
    const visible = applyConversationView(rows, "all", "");
    expect(visible.map((c) => c.id)).toEqual(["pinned", "old"]);
  });

  it("filters unread, groups and archived", () => {
    const rows = [
      row("unread-direct", { unread_count: 3 }),
      row("group", { type: "GROUP", title: "Ops" }),
      row("hidden", {
        type: "GROUP",
        state: {
          is_archived: true,
          is_pinned: false,
          muted_until: null,
          is_muted_forever: false,
          notification_level: "ALL",
        },
      }),
    ];
    expect(applyConversationView(rows, "unread", "").map((c) => c.id)).toEqual([
      "unread-direct",
    ]);
    expect(applyConversationView(rows, "groups", "").map((c) => c.id)).toEqual([
      "group",
    ]);
    expect(applyConversationView(rows, "archived", "").map((c) => c.id)).toEqual(
      ["hidden"],
    );
  });

  it("searches title, preview and group type", () => {
    const rows = [
      row("alpha", { last_message_preview: "invoice attached" }),
      row("beta", { type: "GROUP", title: "Design" }),
    ];
    expect(
      applyConversationView(rows, "all", "invoice").map((c) => c.id),
    ).toEqual(["alpha"]);
    expect(
      applyConversationView(rows, "all", "group").map((c) => c.id),
    ).toEqual(["beta"]);
  });

  it("keeps personal and workspace chats in separate buckets", () => {
    const { personal, workspace } = partitionByScope([
      row("p", { scope: "PERSONAL" }),
      row("w", { scope: "WORKSPACE" }),
    ]);
    expect(personal.map((c) => c.id)).toEqual(["p"]);
    expect(workspace.map((c) => c.id)).toEqual(["w"]);
  });

  it("sorts pinned chats above recency", () => {
    const sorted = sortConversations([
      row("recent", { last_message_at: "2026-02-01T00:00:00Z" }),
      row("pin", {
        last_message_at: "2026-01-01T00:00:00Z",
        state: {
          is_archived: false,
          is_pinned: true,
          muted_until: null,
          is_muted_forever: false,
          notification_level: "ALL",
        },
      }),
    ]);
    expect(sorted[0].id).toBe("pin");
  });

  it("patches unread locally instead of refetching the conversation list", () => {
    const rows = [row("a"), row("b")];
    const next = applyMessageCreatedToList(
      rows,
      {
        conversation_id: "b",
        sequence: 9,
        created_at: "2026-03-01T00:00:00Z",
        type: "E2EE",
        sender_member_id: "peer",
      },
      "a",
      "self",
    );
    expect(next[1].unread_count).toBe(1);
    expect(next[1].last_message_sequence).toBe(9);
    expect(next[1].last_message_preview).toBe("Message unavailable");
    expect(next[1].last_message_at).toBe("2026-03-01T00:00:00Z");
    expect(next[0].unread_count).toBe(0);
  });

  it("does not count duplicate or stale message events twice", () => {
    const initial = [row("direct", { last_message_sequence: 9, unread_count: 1 })];
    const duplicate = applyMessageCreatedToList(initial, {
      conversation_id: "direct", sequence: 9, type: "TEXT", text: "repeat",
      sender_member_id: "peer",
    }, null, "self");
    const stale = applyMessageCreatedToList(duplicate, {
      conversation_id: "direct", sequence: 8, type: "TEXT", text: "old",
      sender_member_id: "peer",
    }, null, "self");
    expect(stale).toEqual(initial);
  });

  it("formats list timestamps by recency", () => {
    const now = new Date("2026-10-18T16:00:00Z");
    expect(formatChatListTime("2026-10-18T12:04:00Z", now)).toMatch(/\d/);
    expect(formatChatListTime("2026-10-17T12:04:00Z", now)).toBe("Yesterday");
    expect(formatChatListTime("2026-10-01T12:04:00Z", now)).toMatch(/Oct/);
  });

  it("shows decrypted own-message previews without a list refetch", () => {
    const next = applyMessageCreatedToList(
      [row("a")],
      {
        conversation_id: "a",
        sequence: 4,
        created_at: "2026-03-02T00:00:00Z",
        type: "TEXT",
        text: "Sent locally",
        status: "SENT",
        sender_member_id: "self",
      },
      "a",
      "self",
    );
    expect(next[0].unread_count).toBe(0);
    expect(next[0].last_message_preview).toBe("You: Sent locally");
    expect(next[0].last_message_outgoing).toBe(true);
    expect(next[0].last_message_status).toBe("SENT");
  });
});
