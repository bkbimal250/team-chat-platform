import { describe, expect, it } from "vitest";
import {
  e2eeDeviceLabel,
  formatLastActive,
  formatPlatformLabel,
  sortLinkedDevices,
} from "../lib/devices/display";

describe("device display helpers", () => {
  it("formats platform labels", () => {
    expect(formatPlatformLabel("WEB", "Chrome")).toBe("Web · Chrome");
    expect(formatPlatformLabel("ANDROID", null)).toBe("Android");
  });

  it("formats relative last active", () => {
    const now = Date.parse("2026-01-15T12:00:00Z");
    expect(formatLastActive("2026-01-15T11:59:30Z", now)).toBe("Active now");
    expect(formatLastActive("2026-01-15T11:00:00Z", now)).toBe(
      "Last active 1 h ago",
    );
  });

  it("describes E2EE key state", () => {
    expect(e2eeDeviceLabel("ACTIVE", true)).toContain("active");
    expect(e2eeDeviceLabel("ACTIVE", false)).toContain("not set up");
    expect(e2eeDeviceLabel("REVOKED", true)).toContain("disabled");
  });

  it("sorts current device first then by last seen", () => {
    const sorted = sortLinkedDevices([
      {
        is_current: false,
        last_seen_at: "2026-01-01T00:00:00Z",
        id: "b",
      },
      {
        is_current: true,
        last_seen_at: "2025-01-01T00:00:00Z",
        id: "a",
      },
      {
        is_current: false,
        last_seen_at: "2026-06-01T00:00:00Z",
        id: "c",
      },
    ] as { is_current: boolean; last_seen_at: string; id: string }[]);
    expect(sorted.map((r) => r.id)).toEqual(["a", "c", "b"]);
  });
});
