import { describe, expect, it, vi } from "vitest";
import {
  ciphertextForLocalDevice,
  envelopeToApiBody,
  parseE2eeEnvelope,
} from "../lib/e2ee/envelope";
import { fanOutGroupSenderKeyDistribution } from "../lib/e2ee/group-distribution";
import {
  resolveSignalDeviceId,
  sameDeviceId,
  signalDeviceIdFromBackendUuid,
} from "../lib/e2ee/signal-device-id";
import groupFixture from "./fixtures/e2ee-envelope-group.json";

describe("E2EE Flutter envelope compatibility", () => {
  it("parses mobile-style group envelope JSON", () => {
    const env = parseE2eeEnvelope(groupFixture);
    expect(env).not.toBeNull();
    expect(env?.mode).toBe("group");
    expect(env?.message_type).toBe(6);
    expect(env?.distribution_id).toBe(groupFixture.distribution_id);
    expect(env?.device_payloads[0].ciphertext).toBe(
      groupFixture.device_payloads[0].ciphertext,
    );
    const apiBody = envelopeToApiBody(env!);
    expect(apiBody.ciphertext).toBe(groupFixture.ciphertext);
    expect(apiBody.device_payloads).toHaveLength(1);
  });

  it("fans out sender-key distribution frames like Flutter realtime client", () => {
    const env = parseE2eeEnvelope(groupFixture)!;
    const sent: unknown[] = [];
    fanOutGroupSenderKeyDistribution(
      "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      env,
      (frame) => sent.push(frame),
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual({
      version: 1,
      type: "e2ee.sender_key_distribution",
      conversation_id: "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
      distribution_id: groupFixture.distribution_id,
      message_type: 3,
      ciphertext: groupFixture.device_payloads[0].ciphertext,
      target_device_id: groupFixture.device_payloads[0].device_id,
    });
  });
});

describe("device payload addressing", () => {
  it("preserves a server history-unavailable reason for the device UI", () => {
    expect(
      parseE2eeEnvelope({
        version: 1,
        mode: "direct",
        message_type: 3,
        ciphertext: "",
        device_payloads: [],
        unavailable_reason: "MISSING_DEVICE_COPY",
      }),
    ).toMatchObject({ unavailable_reason: "MISSING_DEVICE_COPY" });
  });

  it("matches UUIDs regardless of case and does not reuse another device ciphertext", () => {
    expect(
      sameDeviceId(
        "AAAAAAAA-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      ),
    ).toBe(true);
    const env = {
      version: 1,
      mode: "direct" as const,
      message_type: 3,
      ciphertext: "sender-self-copy",
      device_payloads: [
        {
          device_id: "AAAAAAAA-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          message_type: 3,
          ciphertext: "for-alice",
        },
        {
          device_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          message_type: 3,
          ciphertext: "for-bob",
        },
      ],
    };
    expect(
      ciphertextForLocalDevice(
        env,
        "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      )?.ciphertext,
    ).toBe("for-alice");
    expect(
      ciphertextForLocalDevice(
        env,
        "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      ),
    ).toBeNull();
  });
});

describe("signal device id registry", () => {
  it("maps backend device UUIDs to stable libsignal ids 1–127", () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
    });
    const a = "11111111-1111-4111-8111-111111111111";
    const b = "22222222-2222-4222-8222-222222222222";
    const idA = resolveSignalDeviceId(a);
    const idB = resolveSignalDeviceId(b);
    expect(idA).toBeGreaterThanOrEqual(1);
    expect(idA).toBeLessThanOrEqual(127);
    expect(idB).not.toBe(idA);
    expect(resolveSignalDeviceId(a)).toBe(idA);
    expect(idA).toBe(signalDeviceIdFromBackendUuid(a));
    expect(idB).toBe(signalDeviceIdFromBackendUuid(b));
    vi.unstubAllGlobals();
  });
});
