import { describe, expect, it } from "vitest";
import {
  formatLastSeen,
  headerStatusLine,
  typingLabel,
} from "@/features/chat/presence-status";

describe("header presence status", () => {
  it("gives typing priority over online and last seen", () => {
    const line = headerStatusLine({
      typingLabel: "typing…",
      isGroup: false,
      memberCount: 2,
      connection: "Connected",
      presence: { online: true, last_seen_at: "2026-01-01T12:00:00Z" },
      presenceReady: true,
    });
    expect(line).toEqual({ text: "typing…", tone: "typing" });
  });

  it("shows online when the peer is present and not typing", () => {
    const line = headerStatusLine({
      typingLabel: null,
      isGroup: false,
      memberCount: 2,
      connection: "Connected",
      presence: { online: true, last_seen_at: "2026-01-01T12:00:00Z" },
      presenceReady: true,
    });
    expect(line).toEqual({ text: "online", tone: "online" });
  });

  it("shows last seen only when the snapshot includes it", () => {
    const now = new Date("2026-10-18T16:00:00Z");
    const seen = formatLastSeen("2026-10-18T12:30:00Z", now);
    expect(seen).toMatch(/^last seen today at /);
    const line = headerStatusLine({
      typingLabel: null,
      isGroup: false,
      memberCount: 2,
      connection: "Connected",
      presence: { online: false, last_seen_at: "2026-10-18T12:30:00Z" },
      presenceReady: true,
    });
    expect(line.tone).toBe("muted");
    expect(line.text).toMatch(/^last seen /);
  });

  it("does not invent last seen when privacy omits it", () => {
    const line = headerStatusLine({
      typingLabel: null,
      isGroup: false,
      memberCount: 2,
      connection: "Connected",
      presence: { online: false },
      presenceReady: true,
    });
    expect(line).toEqual({ text: "", tone: "muted" });
  });

  it("does not fake presence while loading or disconnected", () => {
    expect(
      headerStatusLine({
        typingLabel: null,
        isGroup: false,
        memberCount: 2,
        connection: "Connected",
        presence: null,
        presenceReady: false,
      }).text,
    ).toBe("");
    expect(
      headerStatusLine({
        typingLabel: null,
        isGroup: false,
        memberCount: 2,
        connection: "Offline",
        presence: { online: true },
        presenceReady: true,
      }),
    ).toEqual({ text: "Waiting for network", tone: "muted" });
  });

  it("reports permanent realtime authentication failures instead of network loss", () => {
    const state = {
      typingLabel: null,
      isGroup: false,
      memberCount: 2,
      presence: { online: true },
      presenceReady: true,
    };
    expect(headerStatusLine({ ...state, connection: "Authentication failed" })).toEqual({
      text: "Realtime authentication failed",
      tone: "muted",
    });
    expect(headerStatusLine({ ...state, connection: "Sign in again" })).toEqual({
      text: "Sign in again",
      tone: "muted",
    });
  });

  it("keeps group member count when nobody is typing", () => {
    expect(
      headerStatusLine({
        typingLabel: typingLabel([], { a: "Ada" }, true),
        isGroup: true,
        memberCount: 4,
        connection: "Connected",
        presence: null,
        presenceReady: true,
      }).text,
    ).toBe("4 members");
    expect(typingLabel(["a"], { a: "Ada" }, true)).toBe("Ada is typing…");
  });
});
