import { describe, expect, it } from "vitest";
import {
  normalizePreferences,
  preferencesPatchBody,
} from "../features/notifications/preferences-model";

describe("notification preferences model", () => {
  it("normalizes API preview field names", () => {
    const prefs = normalizePreferences({
      push_enabled: false,
      preview: "SENDER_ONLY",
      message_notifications: true,
      group_notifications: false,
    });
    expect(prefs.preview).toBe("SENDER_ONLY");
    expect(prefs.group_notifications).toBe(false);
  });

  it("builds PATCH body for gateway", () => {
    const body = preferencesPatchBody(
      normalizePreferences({ push_enabled: true, preview: "NONE" }),
    );
    expect(body.notification_preview).toBe("NONE");
    expect(body.message_notifications).toBe(true);
  });
});
