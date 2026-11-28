import { describe, expect, it } from "vitest";
import {
  LIST_PREVIEW_DELETED,
  LIST_PREVIEW_UNAVAILABLE,
  formatListPreview,
} from "@/features/chat/message-preview";

describe("conversation list preview", () => {
  it("uses locally decrypted plaintext for incoming and own messages", () => {
    expect(
      formatListPreview({
        type: "E2EE",
        localBody: "See you at 5",
      }),
    ).toBe("See you at 5");
    expect(
      formatListPreview({
        type: "E2EE",
        localBody: "On my way",
        fromSelf: true,
      }),
    ).toBe("You: On my way");
  });

  it("prefixes group senders and labels media or voice notes", () => {
    expect(
      formatListPreview({
        type: "E2EE",
        localBody: "done",
        group: true,
        senderLabel: "Priya",
      }),
    ).toBe("Priya: done");
    expect(
      formatListPreview({
        type: "E2EE",
        encryptedMedia: true,
        mediaType: "image",
        fromSelf: true,
      }),
    ).toBe("You: Photo");
    expect(
      formatListPreview({
        type: "VOICE",
      }),
    ).toBe("Voice message");
  });

  it("falls back when this device cannot decrypt", () => {
    expect(
      formatListPreview({
        type: "E2EE",
        localFailed: true,
      }),
    ).toBe(LIST_PREVIEW_UNAVAILABLE);
    expect(
      formatListPreview({
        type: "E2EE",
      }),
    ).toBe(LIST_PREVIEW_UNAVAILABLE);
  });

  it("labels deleted and disappearing messages", () => {
    expect(
      formatListPreview({
        type: "E2EE",
        localBody: "secret",
        deleted: true,
      }),
    ).toBe(LIST_PREVIEW_DELETED);
    expect(
      formatListPreview({
        disappearing: true,
      }),
    ).toBe("Disappearing message");
  });
});
