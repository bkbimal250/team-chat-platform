import { describe, expect, it } from "vitest";
import {
  decodeMessagePayload,
  encodeMessagePayload,
} from "../lib/e2ee/message-payload";

describe("e2ee message payload codec", () => {
  it("round-trips text bodies", () => {
    const bytes = encodeMessagePayload({ body: "hello" });
    const payload = decodeMessagePayload(bytes);
    expect(payload.v).toBe(1);
    expect(payload.body).toBe("hello");
  });

  it("preserves reply preview and edited flag", () => {
    const bytes = encodeMessagePayload({
      body: "updated",
      replyPreview: "earlier",
      edited: true,
    });
    const payload = decodeMessagePayload(bytes);
    expect(payload.reply_preview).toBe("earlier");
    expect(payload.edited).toBe(true);
  });
});
