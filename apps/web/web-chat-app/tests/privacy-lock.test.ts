import { expect, it } from "vitest";
import {
  hashPin,
  isChatLocked,
  lockChat,
  unlockChat,
} from "@/lib/privacy/chat-lock";
import { disappearLabel } from "@/lib/privacy/disappear";
import {
  formatDateSeparator,
  mergeMessageLists,
  realtimeMessage,
} from "@/features/chat/message-utils";

it("locks and unlocks a conversation locally", () => {
  const id = "11111111-1111-1111-1111-111111111111";
  lockChat(id);
  expect(isChatLocked(id)).toBe(true);
  unlockChat(id);
  expect(isChatLocked(id)).toBe(false);
});

it("hashes lock PINs without storing the raw value", async () => {
  const hashed = await hashPin("1234");
  expect(hashed).toHaveLength(64);
  expect(hashed).not.toContain("1234");
});

it("labels disappearing timers", () => {
  expect(disappearLabel(null)).toBe("Not set");
  expect(disappearLabel(86400)).toBe("24 hours");
  expect(disappearLabel(15768000)).toBe("5 months");
});

it("merges optimistic client ids with the confirmed server message", () => {
  const optimistic = {
    id: "client",
    client_message_id: "client",
    conversation_id: "c",
    sender_member_id: "s",
    text: "hi",
    type: "TEXT",
    sequence: 0,
    status: "ACTIVE",
    created_at: "2026-01-01T00:00:00Z",
  };
  const confirmed = {
    id: "server",
    client_message_id: "client",
    conversation_id: "c",
    sender_member_id: "s",
    text: "hi",
    type: "TEXT",
    sequence: 4,
    status: "ACTIVE",
    created_at: "2026-01-01T00:00:01Z",
  };
  const merged = mergeMessageLists([optimistic], [confirmed]);
  expect(merged).toHaveLength(1);
  expect(merged[0].id).toBe("server");
  expect(merged[0].sequence).toBe(4);
});

it("does not resurrect deleted messages when merging pages", () => {
  const deleted = realtimeMessage({
    conversation_id: "c",
    message_id: "m",
    sequence: 1,
    status: "DELETED",
  } as never);
  const stale = {
    id: "m",
    conversation_id: "c",
    sender_member_id: "s",
    text: "secret",
    type: "TEXT",
    sequence: 1,
    status: "ACTIVE",
    created_at: "2026-01-01T00:00:00Z",
  };
  const merged = mergeMessageLists([deleted], [stale]);
  expect(merged).toHaveLength(1);
  expect(merged[0].status).toBe("DELETED");
  expect(merged[0].text).toBeNull();
});

it("date separators ignore invalid timestamps", () => {
  expect(formatDateSeparator(undefined)).toBe("");
  expect(formatDateSeparator("not-a-date")).toBe("");
  const deleted = realtimeMessage({
    conversation_id: "c",
    message_id: "m",
    sequence: 1,
    status: "DELETED",
  } as never);
  expect(deleted.created_at).toBeTruthy();
  expect(formatDateSeparator(deleted.created_at)).not.toBe("");
});

it("treats expired tombstones as deleted without ciphertext", () => {
  const row = realtimeMessage({
    conversation_id: "c",
    message_id: "m",
    status: "DELETED",
    text: null,
    e2ee: { ciphertext: "secret" },
  } as never);
  expect(row.deleted_at).toBeTruthy();
  expect(row.text).toBeNull();
  expect(row.e2ee).toBeNull();
});
