// @vitest-environment node
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "../features/chat/api";
import { chatApi } from "../features/chat/api";
import { e2eeApi } from "../lib/e2ee/e2ee-api";
import { parseE2eeEnvelope } from "../lib/e2ee/envelope";
import {
  decryptChatMessage,
  ensureE2eeBootstrap,
  resetE2eeRuntime,
  sendE2eeTextMessage,
  setSignalWasmModule,
} from "../lib/e2ee/runtime";

const wasmBytes = readFileSync(
  createRequire(import.meta.url).resolve(
    "@getmaapp/signal-wasm/signal_wasm_bg.wasm",
  ),
);
setSignalWasmModule(wasmBytes);

vi.mock("../lib/e2ee/e2ee-api", () => ({
  e2eeApi: {
    uploadDeviceKeys: vi.fn(),
    listUserDevices: vi.fn(),
    fetchPreKeyBundle: vi.fn(),
  },
}));

vi.mock("../features/chat/api", () => ({
  chatApi: {
    listMembers: vi.fn(),
    sendE2eeMessage: vi.fn(),
  },
}));

const ALICE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const BOB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ALICE_DEV = "11111111-1111-4111-8111-111111111111";
const ALICE_DEV2 = "33333333-3333-4333-8333-333333333333";
const BOB_DEV = "22222222-2222-4222-8222-222222222222";
const DIRECT_CHAT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const GROUP_CHAT = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

type Published = {
  identityId: string;
  deviceId: string;
  registration_id: number;
  identity_key: string;
  signed_pre_key: { key_id: number; public_key: string; signature: string };
  kyber_pre_key: { key_id: number; public_key: string; signature: string };
  otps: { pre_key_id: number; public_key: string }[];
};

const users = [
  { identityId: ALICE, deviceId: ALICE_DEV, token: "alice-token" },
  { identityId: ALICE, deviceId: ALICE_DEV2, token: "alice2-token" },
  { identityId: BOB, deviceId: BOB_DEV, token: "bob-token" },
];

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    clear: () => data.clear(),
    key: (index: number) => [...data.keys()][index] ?? null,
    get length() {
      return data.size;
    },
  } as Storage;
}

describe("Web↔Web Signal round-trip", () => {
  const published = new Map<string, Published>();
  const aliceStorage = memoryStorage();
  const alice2Storage = memoryStorage();
  const bobStorage = memoryStorage();
  let sequence = 0;

  beforeEach(() => {
    published.clear();
    sequence = 0;
    resetE2eeRuntime();
    aliceStorage.clear();
    alice2Storage.clear();
    bobStorage.clear();

    vi.mocked(e2eeApi.uploadDeviceKeys).mockImplementation(
      async (deviceId, body) => {
        const who = users.find((row) => row.deviceId === deviceId);
        if (!who) throw new Error("unknown device");
        const otps = Array.isArray(body.one_time_pre_keys)
          ? [...(body.one_time_pre_keys as Published["otps"])]
          : [];
        published.set(deviceId, {
          identityId: who.identityId,
          deviceId,
          registration_id: Number(body.registration_id),
          identity_key: String(body.identity_key),
          signed_pre_key: body.signed_pre_key as Published["signed_pre_key"],
          kyber_pre_key: body.kyber_pre_key as Published["kyber_pre_key"],
          otps,
        });
      },
    );
    vi.mocked(e2eeApi.listUserDevices).mockImplementation(async (identityId) =>
      [...published.values()]
        .filter((row) => row.identityId === identityId)
        .map((row) => ({
          device_id: row.deviceId,
          platform: "web",
          device_name: "test",
          status: "ACTIVE",
          registration_id: row.registration_id,
          key_version: 1,
          keys_published: true,
        })),
    );
    vi.mocked(e2eeApi.fetchPreKeyBundle).mockImplementation(
      async (_identityId, deviceId) => {
        const row = published.get(deviceId);
        if (!row) throw new Error("missing bundle");
        const otp = row.otps.shift() ?? null;
        return {
          registration_id: row.registration_id,
          device_id: deviceId,
          identity_id: row.identityId,
          key_version: 1,
          identity_key: row.identity_key,
          signed_pre_key: row.signed_pre_key,
          kyber_pre_key: row.kyber_pre_key,
          one_time_pre_key: otp,
        };
      },
    );
    vi.mocked(chatApi.listMembers).mockResolvedValue([
      { member_id: ALICE, user_id: ALICE, role: "MEMBER", status: "ACTIVE" },
      { member_id: BOB, user_id: BOB, role: "MEMBER", status: "ACTIVE" },
    ]);
    vi.mocked(chatApi.sendE2eeMessage).mockImplementation(
      async (conversationId, e2ee, clientMessageId, token) => {
        const who = users.find((row) => row.token === token);
        if (!who) throw new Error("unknown sender");
        sequence += 1;
        return {
          id: crypto.randomUUID(),
          conversation_id: conversationId,
          sender_member_id: who.identityId,
          sender_user_id: who.identityId,
          sender_device_id: who.deviceId,
          text: null,
          type: "E2EE",
          sequence,
          status: "SENT",
          created_at: new Date().toISOString(),
          e2ee: parseE2eeEnvelope(e2ee),
          client_message_id: clientMessageId,
        } as ChatMessage;
      },
    );
  });

  async function asBrowser(
    storage: Storage,
    identityId: string,
    deviceId: string,
    token: string,
  ) {
    vi.stubGlobal("localStorage", storage);
    resetE2eeRuntime();
    await ensureE2eeBootstrap({
      token,
      identityId,
      backendDeviceId: deviceId,
    });
  }

  function payloadDeviceIds(message: ChatMessage): string[] {
    return (message.e2ee?.device_payloads ?? []).map((row) => row.device_id);
  }

  it(
    "lets Alice read her own sent copy while Bob decrypts the recipient payload",
    async () => {
      await asBrowser(aliceStorage, ALICE, ALICE_DEV, "alice-token");
      await asBrowser(alice2Storage, ALICE, ALICE_DEV2, "alice2-token");
      await asBrowser(bobStorage, BOB, BOB_DEV, "bob-token");

      await asBrowser(aliceStorage, ALICE, ALICE_DEV, "alice-token");
      const first = await sendE2eeTextMessage({
        token: "alice-token",
        identityId: ALICE,
        backendDeviceId: ALICE_DEV,
        conversationId: DIRECT_CHAT,
        isGroup: false,
        text: "hello-prekey",
        clientMessageId: crypto.randomUUID(),
      });
      expect(first.e2ee?.mode).toBe("direct");
      expect(payloadDeviceIds(first)).toEqual(
        expect.arrayContaining([BOB_DEV, ALICE_DEV2]),
      );
      expect(payloadDeviceIds(first)).not.toContain(ALICE_DEV);

      await asBrowser(bobStorage, BOB, BOB_DEV, "bob-token");
      const [strictA, strictB] = await Promise.all([
        decryptChatMessage(first, "bob-token", BOB, BOB_DEV),
        decryptChatMessage(first, "bob-token", BOB, BOB_DEV),
      ]);
      expect(strictA).toMatchObject({ ok: true, body: "hello-prekey" });
      expect(strictB).toMatchObject({ ok: true, body: "hello-prekey" });

      await asBrowser(aliceStorage, ALICE, ALICE_DEV, "alice-token");
      const aliceOwn = await decryptChatMessage(
        first,
        "alice-token",
        ALICE,
        ALICE_DEV,
      );
      expect(aliceOwn).toMatchObject({ ok: true, body: "hello-prekey" });

      await asBrowser(alice2Storage, ALICE, ALICE_DEV2, "alice2-token");
      const aliceLinked = await decryptChatMessage(
        first,
        "alice2-token",
        ALICE,
        ALICE_DEV2,
      );
      expect(aliceLinked).toMatchObject({ ok: true, body: "hello-prekey" });

      await asBrowser(aliceStorage, ALICE, ALICE_DEV, "alice-token");
      const aliceRefresh = await decryptChatMessage(
        first,
        "alice-token",
        ALICE,
        ALICE_DEV,
      );
      expect(aliceRefresh).toMatchObject({ ok: true, body: "hello-prekey" });
      await asBrowser(bobStorage, BOB, BOB_DEV, "bob-token");
      const bobRefresh = await decryptChatMessage(
        first,
        "bob-token",
        BOB,
        BOB_DEV,
      );
      expect(bobRefresh).toMatchObject({ ok: true, body: "hello-prekey" });

      resetE2eeRuntime();
      vi.mocked(e2eeApi.uploadDeviceKeys).mockRejectedValueOnce(
        new Error("temporarily unavailable"),
      );
      expect(
        await decryptChatMessage(first, "bob-token", BOB, BOB_DEV),
      ).toEqual({ ok: false, code: "missing_keys" });
      expect(
        await decryptChatMessage(first, "bob-token", BOB, BOB_DEV),
      ).toMatchObject({ ok: true, body: "hello-prekey" });

      const laterDevice = {
        ...first,
        id: crypto.randomUUID(),
        client_message_id: crypto.randomUUID(),
        e2ee: first.e2ee
          ? {
              ...first.e2ee,
              device_payloads: first.e2ee.device_payloads.filter(
                (row) => row.device_id !== BOB_DEV,
              ),
            }
          : null,
      };
      const historical = await decryptChatMessage(
        laterDevice,
        "bob-token",
        BOB,
        BOB_DEV,
      );
      expect(historical).toEqual({ ok: false, code: "missing_keys" });

      await asBrowser(aliceStorage, ALICE, ALICE_DEV, "alice-token");
      const second = await sendE2eeTextMessage({
        token: "alice-token",
        identityId: ALICE,
        backendDeviceId: ALICE_DEV,
        conversationId: DIRECT_CHAT,
        isGroup: false,
        text: "hello-whisper",
        clientMessageId: crypto.randomUUID(),
      });
      await asBrowser(bobStorage, BOB, BOB_DEV, "bob-token");
      expect(
        await decryptChatMessage(second, "bob-token", BOB, BOB_DEV),
      ).toMatchObject({ ok: true, body: "hello-whisper" });
      await asBrowser(aliceStorage, ALICE, ALICE_DEV, "alice-token");
      expect(
        await decryptChatMessage(second, "alice-token", ALICE, ALICE_DEV),
      ).toMatchObject({ ok: true, body: "hello-whisper" });

      await asBrowser(aliceStorage, ALICE, ALICE_DEV, "alice-token");
      const groupFirst = await sendE2eeTextMessage({
        token: "alice-token",
        identityId: ALICE,
        backendDeviceId: ALICE_DEV,
        conversationId: GROUP_CHAT,
        isGroup: true,
        text: "group-one",
        clientMessageId: crypto.randomUUID(),
      });
      expect(groupFirst.e2ee?.mode).toBe("group");
      expect(payloadDeviceIds(groupFirst)).toEqual(
        expect.arrayContaining([BOB_DEV, ALICE_DEV2]),
      );
      expect(payloadDeviceIds(groupFirst)).not.toContain(ALICE_DEV);

      await asBrowser(bobStorage, BOB, BOB_DEV, "bob-token");
      expect(
        await decryptChatMessage(groupFirst, "bob-token", BOB, BOB_DEV),
      ).toMatchObject({ ok: true, body: "group-one" });
      await asBrowser(aliceStorage, ALICE, ALICE_DEV, "alice-token");
      expect(
        await decryptChatMessage(groupFirst, "alice-token", ALICE, ALICE_DEV),
      ).toMatchObject({ ok: true, body: "group-one" });
      await asBrowser(alice2Storage, ALICE, ALICE_DEV2, "alice2-token");
      expect(
        await decryptChatMessage(
          groupFirst,
          "alice2-token",
          ALICE,
          ALICE_DEV2,
        ),
      ).toMatchObject({ ok: true, body: "group-one" });

      await asBrowser(aliceStorage, ALICE, ALICE_DEV, "alice-token");
      const groupSecond = await sendE2eeTextMessage({
        token: "alice-token",
        identityId: ALICE,
        backendDeviceId: ALICE_DEV,
        conversationId: GROUP_CHAT,
        isGroup: true,
        text: "group-two",
        clientMessageId: crypto.randomUUID(),
      });
      await asBrowser(bobStorage, BOB, BOB_DEV, "bob-token");
      expect(
        await decryptChatMessage(groupSecond, "bob-token", BOB, BOB_DEV),
      ).toMatchObject({ ok: true, body: "group-two" });
      await asBrowser(aliceStorage, ALICE, ALICE_DEV, "alice-token");
      expect(
        await decryptChatMessage(groupSecond, "alice-token", ALICE, ALICE_DEV),
      ).toMatchObject({ ok: true, body: "group-two" });
    },
    120_000,
  );
});
