import type { ChatMessage } from "@/features/chat/api";
import { chatApi } from "@/features/chat/api";
import { bytesToBase64, base64ToBytes } from "./bytes";
import { e2eeApi, type PreKeyBundleResponse } from "./e2ee-api";
import {
  ciphertextForLocalDevice,
  envelopeToApiBody,
  payloadForLocalDevice,
} from "./envelope";
import {
  decodeMessagePayload,
  encodeMessagePayload,
} from "./message-payload";
import {
  loadPersistedState,
  savePersistedState,
  type PersistedSenderKey,
  type PersistedSession,
} from "./persist";
import { ApiError } from "@/lib/api/client";
import {
  assertRemoteEncryptableTargets,
  encryptableTargetsForIdentity,
  isLocalSendingDevice,
  uniqueDeviceTargets,
} from "./e2ee-targets";
import {
  importSentCopyKey,
  mintSentCopyKeyBytes,
  openSentCopy,
  rememberSealedCopy,
  sealSentCopy,
} from "./sent-copies";
import { resolveSignalDeviceId } from "./signal-device-id";
import type { DecryptOutcome, E2eeEnvelope } from "./types";
import type { EncryptedAttachmentMeta } from "./attachment-crypto";

type SignalModule = typeof import("@getmaapp/signal-wasm");

export type E2eeBootstrapInput = {
  token: string;
  identityId: string;
  backendDeviceId: string;
};

type DeviceTarget = { identityId: string; deviceId: string };

type RuntimeContext = {
  signal: SignalModule;
  identityId: string;
  backendDeviceId: string;
  signalDeviceId: number;
  localAddress: InstanceType<SignalModule["WasmProtocolAddress"]>;
  identityKeyPair: InstanceType<SignalModule["WasmIdentityKeyPair"]>;
  registrationId: number;
  identityStore: InstanceType<SignalModule["WasmInMemIdentityKeyStore"]>;
  sessionStore: InstanceType<SignalModule["WasmInMemSessionStore"]>;
  preKeyStore: InstanceType<SignalModule["WasmInMemPreKeyStore"]>;
  signedPreKeyStore: InstanceType<SignalModule["WasmInMemSignedPreKeyStore"]>;
  kyberPreKeyStore: InstanceType<SignalModule["WasmInMemKyberPreKeyStore"]>;
  senderKeyStore: InstanceType<SignalModule["WasmInMemSenderKeyStore"]>;
  signedPreKeyId: number;
  kyberPreKeyId: number;
  preKeyIds: number[];
  sessionIndex: PersistedSession[];
  senderKeyIndex: PersistedSenderKey[];
  sentCopyKeyBytes: Uint8Array;
  sentCopyKey: CryptoKey;
  sentCopies: Map<string, string>;
};

type RuntimeContextWithMeta = RuntimeContext & {
  uploadMeta?: {
    signedPreKeyPublic: Uint8Array;
    signedPreKeySignature: Uint8Array;
    kyberPreKeyPublic: Uint8Array;
    kyberPreKeySignature: Uint8Array;
    oneTimePreKeys: { pre_key_id: number; public_key: string }[];
  };
};

export type E2eeStatus = "idle" | "loading" | "ready" | "error";

let status: E2eeStatus = "idle";
let ctx: RuntimeContext | null = null;
let bootstrapPromise: Promise<void> | null = null;
let wasmModuleOverride: BufferSource | undefined;
const decryptResults = new Map<string, DecryptOutcome>();
const decryptInflight = new Map<string, Promise<DecryptOutcome>>();

/** Node/Vitest: pass wasm bytes so init does not rely on fetch(). */
export function setSignalWasmModule(module: BufferSource | undefined): void {
  wasmModuleOverride = module;
}

export function getE2eeStatus(): E2eeStatus {
  return status;
}

export function resetE2eeRuntime(): void {
  ctx = null;
  status = "idle";
  bootstrapPromise = null;
  decryptResults.clear();
  decryptInflight.clear();
}

function decryptCacheKey(
  message: ChatMessage,
  backendDeviceId: string,
): string {
  const env = message.e2ee;
  const local = env
    ? ciphertextForLocalDevice(env, backendDeviceId)
    : null;
  return `${backendDeviceId}:${message.id}:${local?.ciphertext ?? env?.ciphertext ?? ""}`;
}

async function loadSignal(): Promise<SignalModule> {
  const signal = await import("@getmaapp/signal-wasm");
  await signal.default(
    wasmModuleOverride
      ? { module_or_path: wasmModuleOverride }
      : undefined,
  );
  signal.init();
  return signal;
}

function address(
  signal: SignalModule,
  name: string,
  deviceId: number,
): InstanceType<SignalModule["WasmProtocolAddress"]> {
  return new signal.WasmProtocolAddress(name, deviceId);
}

async function persistStores(
  runtime: RuntimeContextWithMeta,
  backendDeviceId: string,
) {
  const sessions: PersistedSession[] = [];
  for (const row of runtime.sessionIndex) {
    const addr = address(runtime.signal, row.name, row.deviceId);
    const exported = await runtime.sessionStore.export_session(addr);
    if (exported) {
      sessions.push({
        name: row.name,
        deviceId: row.deviceId,
        record: bytesToBase64(exported),
      });
    }
  }
  const senderKeys: PersistedSenderKey[] = [];
  for (const row of runtime.senderKeyIndex) {
    const addr = address(runtime.signal, row.name, row.deviceId);
    const exported = await runtime.senderKeyStore.export_sender_key(
      addr,
      row.distributionId,
    );
    if (exported) {
      senderKeys.push({
        name: row.name,
        deviceId: row.deviceId,
        distributionId: row.distributionId,
        record: bytesToBase64(exported),
      });
    }
  }
  const preKeyRecords = [];
  for (const id of runtime.preKeyIds) {
    const record = await runtime.preKeyStore.export_pre_key(id);
    if (record) preKeyRecords.push({ id, record: bytesToBase64(record) });
  }
  const signedPreKeyRecord = await runtime.signedPreKeyStore.export_signed_pre_key(
    runtime.signedPreKeyId,
  );
  const kyberPreKeyRecord = await runtime.kyberPreKeyStore.export_kyber_pre_key(
    runtime.kyberPreKeyId,
  );
  const kyberUsage = await runtime.kyberPreKeyStore.export_kyber_usage();
  const uploadBundleMeta = runtime.uploadMeta
    ? {
        signedPreKeyPublic: bytesToBase64(runtime.uploadMeta.signedPreKeyPublic),
        signedPreKeySignature: bytesToBase64(
          runtime.uploadMeta.signedPreKeySignature,
        ),
        kyberPreKeyPublic: bytesToBase64(runtime.uploadMeta.kyberPreKeyPublic),
        kyberPreKeySignature: bytesToBase64(
          runtime.uploadMeta.kyberPreKeySignature,
        ),
        oneTimePreKeys: runtime.uploadMeta.oneTimePreKeys,
      }
    : undefined;
  savePersistedState(backendDeviceId, {
    identityKeyPair: bytesToBase64(runtime.identityKeyPair.serialize()),
    registrationId: runtime.registrationId,
    signedPreKeyId: runtime.signedPreKeyId,
    signedPreKeyRecord: signedPreKeyRecord
      ? bytesToBase64(signedPreKeyRecord)
      : undefined,
    kyberPreKeyId: runtime.kyberPreKeyId,
    kyberPreKeyRecord: kyberPreKeyRecord
      ? bytesToBase64(kyberPreKeyRecord)
      : undefined,
    preKeyRecords,
    sessions,
    senderKeys,
    kyberUsage: bytesToBase64(kyberUsage),
    sentCopyKey: bytesToBase64(runtime.sentCopyKeyBytes),
    sentCopies: Object.fromEntries(runtime.sentCopies),
    uploadBundleMeta,
  });
}

async function trackSession(
  runtime: RuntimeContext,
  name: string,
  deviceId: number,
) {
  if (
    !runtime.sessionIndex.some(
      (row) => row.name === name && row.deviceId === deviceId,
    )
  ) {
    runtime.sessionIndex.push({ name, deviceId, record: "" });
  }
}

async function trackSenderKey(
  runtime: RuntimeContext,
  name: string,
  deviceId: number,
  distributionId: string,
) {
  if (
    !runtime.senderKeyIndex.some(
      (row) =>
        row.name === name &&
        row.deviceId === deviceId &&
        row.distributionId === distributionId,
    )
  ) {
    runtime.senderKeyIndex.push({
      name,
      deviceId,
      distributionId,
      record: "",
    });
  }
}

async function applyDecryptTombstones(
  runtime: RuntimeContext,
  result: Awaited<ReturnType<SignalModule["decryptMessage"]>>,
) {
  if (result.kyberPreKeyId !== undefined) {
    runtime.kyberPreKeyStore.remove_kyber_pre_key(result.kyberPreKeyId);
  }
  if (result.oneTimePreKeyId !== undefined) {
    await runtime.preKeyStore.export_pre_key(result.oneTimePreKeyId);
    // Consumed one-time pre-keys are removed inside wasm; drop from index.
    runtime.preKeyIds = runtime.preKeyIds.filter(
      (id) => id !== result.oneTimePreKeyId,
    );
  }
}

async function buildUploadBundle(
  runtime: RuntimeContextWithMeta,
): Promise<Record<string, unknown>> {
  const uploadMeta = runtime.uploadMeta;
  if (!uploadMeta) throw new Error("Key metadata missing.");
  return {
    registration_id: runtime.registrationId,
    identity_key: bytesToBase64(runtime.identityKeyPair.public_key.serialize()),
    signed_pre_key: {
      key_id: runtime.signedPreKeyId,
      public_key: bytesToBase64(uploadMeta.signedPreKeyPublic),
      signature: bytesToBase64(uploadMeta.signedPreKeySignature),
    },
    kyber_pre_key: {
      key_id: runtime.kyberPreKeyId,
      public_key: bytesToBase64(uploadMeta.kyberPreKeyPublic),
      signature: bytesToBase64(uploadMeta.kyberPreKeySignature),
    },
    one_time_pre_keys: uploadMeta.oneTimePreKeys,
  };
}

async function hydrateOrCreate(
  signal: SignalModule,
  identityId: string,
  backendDeviceId: string,
): Promise<RuntimeContextWithMeta> {
  const signalDeviceId = resolveSignalDeviceId(backendDeviceId);
  const localAddress = address(signal, identityId, signalDeviceId);
  const persisted = loadPersistedState(backendDeviceId);

  const sessionStore = new signal.WasmInMemSessionStore();
  const preKeyStore = new signal.WasmInMemPreKeyStore();
  const signedPreKeyStore = new signal.WasmInMemSignedPreKeyStore();
  const kyberPreKeyStore = new signal.WasmInMemKyberPreKeyStore();
  const senderKeyStore = new signal.WasmInMemSenderKeyStore();

  let identityKeyPair: InstanceType<SignalModule["WasmIdentityKeyPair"]>;
  let registrationId: number;
  let signedPreKeyId = 1;
  let kyberPreKeyId = 1;
  let preKeyIds: number[] = [];
  const sessionIndex: PersistedSession[] = [];
  const senderKeyIndex: PersistedSenderKey[] = [];
  let uploadMeta: RuntimeContextWithMeta["uploadMeta"];

  if (persisted) {
    identityKeyPair = signal.WasmIdentityKeyPair.deserialize(
      base64ToBytes(persisted.identityKeyPair),
    );
    registrationId = persisted.registrationId;
    signedPreKeyId = persisted.signedPreKeyId;
    kyberPreKeyId = persisted.kyberPreKeyId;
    if (persisted.signedPreKeyRecord) {
      await signedPreKeyStore.import_signed_pre_key(
        signedPreKeyId,
        base64ToBytes(persisted.signedPreKeyRecord),
      );
    }
    if (persisted.kyberPreKeyRecord) {
      await kyberPreKeyStore.import_kyber_pre_key(
        kyberPreKeyId,
        base64ToBytes(persisted.kyberPreKeyRecord),
      );
    }
    for (const row of persisted.preKeyRecords ?? []) {
      await preKeyStore.import_pre_key(row.id, base64ToBytes(row.record));
      preKeyIds.push(row.id);
    }
    if (persisted.kyberUsage) {
      await kyberPreKeyStore.import_kyber_usage(
        base64ToBytes(persisted.kyberUsage),
      );
    }
    if (persisted.uploadBundleMeta) {
      uploadMeta = {
        signedPreKeyPublic: base64ToBytes(
          persisted.uploadBundleMeta.signedPreKeyPublic,
        ),
        signedPreKeySignature: base64ToBytes(
          persisted.uploadBundleMeta.signedPreKeySignature,
        ),
        kyberPreKeyPublic: base64ToBytes(
          persisted.uploadBundleMeta.kyberPreKeyPublic,
        ),
        kyberPreKeySignature: base64ToBytes(
          persisted.uploadBundleMeta.kyberPreKeySignature,
        ),
        oneTimePreKeys: persisted.uploadBundleMeta.oneTimePreKeys,
      };
    }
    for (const row of persisted.sessions) {
      await sessionStore.import_session(
        address(signal, row.name, row.deviceId),
        base64ToBytes(row.record),
      );
      sessionIndex.push(row);
    }
    for (const row of persisted.senderKeys) {
      await senderKeyStore.import_sender_key(
        address(signal, row.name, row.deviceId),
        row.distributionId,
        base64ToBytes(row.record),
      );
      senderKeyIndex.push(row);
    }
    // If signed/kyber/prekeys not in stores, regenerate upload bundle keys.
    const signedMissing = !(await signedPreKeyStore.export_signed_pre_key(
      signedPreKeyId,
    ));
    const kyberMissing = !(await kyberPreKeyStore.export_kyber_pre_key(
      kyberPreKeyId,
    ));
    if (signedMissing || kyberMissing || preKeyIds.length < 50 || !uploadMeta) {
      const minted = await mintPreKeys(
        signal,
        identityKeyPair,
        signedPreKeyStore,
        kyberPreKeyStore,
        preKeyStore,
        signedPreKeyId,
        kyberPreKeyId,
        preKeyIds,
      );
      preKeyIds = minted.preKeyIds;
      uploadMeta = {
        signedPreKeyPublic: minted.signedPreKeyPublic,
        signedPreKeySignature: minted.signedPreKeySignature,
        kyberPreKeyPublic: minted.kyberPreKeyPublic,
        kyberPreKeySignature: minted.kyberPreKeySignature,
        oneTimePreKeys: [
          ...(uploadMeta?.oneTimePreKeys ?? []),
          ...minted.oneTimePreKeys,
        ],
      };
    }
  } else {
    const privateKey = signal.WasmPrivateKey.generate();
    const publicKey = privateKey.getPublicKey();
    identityKeyPair = new signal.WasmIdentityKeyPair(publicKey, privateKey);
    registrationId = signal.generateRegistrationId();
    const minted = await mintPreKeys(
      signal,
      identityKeyPair,
      signedPreKeyStore,
      kyberPreKeyStore,
      preKeyStore,
      signedPreKeyId,
      kyberPreKeyId,
      preKeyIds,
    );
    preKeyIds = minted.preKeyIds;
    uploadMeta = {
      signedPreKeyPublic: minted.signedPreKeyPublic,
      signedPreKeySignature: minted.signedPreKeySignature,
      kyberPreKeyPublic: minted.kyberPreKeyPublic,
      kyberPreKeySignature: minted.kyberPreKeySignature,
      oneTimePreKeys: minted.oneTimePreKeys,
    };
  }

  const identityStore = new signal.WasmInMemIdentityKeyStore(
    identityKeyPair,
    registrationId,
  );
  const sentCopyKeyBytes = persisted?.sentCopyKey
    ? base64ToBytes(persisted.sentCopyKey)
    : mintSentCopyKeyBytes();
  const sentCopyKey = await importSentCopyKey(sentCopyKeyBytes);
  const sentCopies = new Map(
    Object.entries(persisted?.sentCopies ?? {}),
  );

  const runtime: RuntimeContextWithMeta = {
    signal,
    identityId,
    backendDeviceId,
    signalDeviceId,
    localAddress,
    identityKeyPair,
    registrationId,
    identityStore,
    sessionStore,
    preKeyStore,
    signedPreKeyStore,
    kyberPreKeyStore,
    senderKeyStore,
    signedPreKeyId,
    kyberPreKeyId,
    preKeyIds,
    sessionIndex,
    senderKeyIndex,
    sentCopyKeyBytes,
    sentCopyKey,
    sentCopies,
    uploadMeta,
  };

  await persistStores(runtime, backendDeviceId);
  return runtime;
}

async function mintPreKeys(
  signal: SignalModule,
  identityKeyPair: InstanceType<SignalModule["WasmIdentityKeyPair"]>,
  signedPreKeyStore: InstanceType<SignalModule["WasmInMemSignedPreKeyStore"]>,
  kyberPreKeyStore: InstanceType<SignalModule["WasmInMemKyberPreKeyStore"]>,
  preKeyStore: InstanceType<SignalModule["WasmInMemPreKeyStore"]>,
  signedPreKeyId: number,
  kyberPreKeyId: number,
  existingPreKeyIds: number[],
) {
  const signed = await signal.generateSignedPreKey(
    signedPreKeyId,
    identityKeyPair,
    signedPreKeyStore,
  );
  const kyber = await signal.generateKyberPreKey(
    kyberPreKeyId,
    identityKeyPair,
    kyberPreKeyStore,
  );
  const startId = existingPreKeyIds.length
    ? Math.max(...existingPreKeyIds) + 1
    : 100;
  const need = Math.max(0, 50 - existingPreKeyIds.length);
  const generated = need
    ? await signal.generatePreKeys(startId, need, preKeyStore)
    : [];
  const preKeyIds = [...existingPreKeyIds];
  const oneTimePreKeys: { pre_key_id: number; public_key: string }[] = [];
  for (const key of generated) {
    preKeyIds.push(key.id);
    oneTimePreKeys.push({
      pre_key_id: key.id,
      public_key: bytesToBase64(key.public_key),
    });
  }
  return {
    signedPreKeyPublic: signed.public_key,
    signedPreKeySignature: signed.signature,
    kyberPreKeyPublic: kyber.public_key,
    kyberPreKeySignature: kyber.signature,
    oneTimePreKeys,
    preKeyIds,
  };
}

async function establishSession(
  runtime: RuntimeContextWithMeta,
  target: DeviceTarget,
  bundle: PreKeyBundleResponse,
) {
  const signalDeviceId = resolveSignalDeviceId(target.deviceId);
  const remote = address(runtime.signal, target.identityId, signalDeviceId);
  const has = await runtime.sessionStore.has_session(remote);
  if (has) return;
  const signed = bundle.signed_pre_key;
  const kyber = bundle.kyber_pre_key;
  const otp = bundle.one_time_pre_key;
  await runtime.signal.processPreKeyBundle(
    remote,
    runtime.localAddress,
    bundle.registration_id,
    runtime.signal.WasmPublicKey.deserialize(base64ToBytes(bundle.identity_key)),
    signed.key_id,
    runtime.signal.WasmPublicKey.deserialize(base64ToBytes(signed.public_key)),
    base64ToBytes(signed.signature),
    otp?.pre_key_id ?? null,
    otp ? base64ToBytes(otp.public_key) : null,
    kyber.key_id,
    base64ToBytes(kyber.public_key),
    base64ToBytes(kyber.signature),
    runtime.sessionStore,
    runtime.identityStore,
  );
  await trackSession(runtime, target.identityId, signalDeviceId);
}

async function encryptDirect(
  runtime: RuntimeContextWithMeta,
  target: DeviceTarget,
  plaintext: Uint8Array,
  token: string,
) {
  const signalDeviceId = resolveSignalDeviceId(target.deviceId);
  const remote = address(runtime.signal, target.identityId, signalDeviceId);
  if (!(await runtime.sessionStore.has_session(remote))) {
    let bundle;
    try {
      bundle = await e2eeApi.fetchPreKeyBundle(
        target.identityId,
        target.deviceId,
        token,
      );
    } catch (err) {
      if (err instanceof ApiError && err.code === "E2EE_NOT_CONFIGURED") {
        throw new Error(
          "A linked device has no published encryption keys. Ask that device to open GlobalChat.",
        );
      }
      throw err;
    }
    await establishSession(runtime, target, bundle);
  }
  await trackSession(runtime, target.identityId, signalDeviceId);
  const cipher = await runtime.signal.encryptMessage(
    plaintext,
    remote,
    runtime.localAddress,
    runtime.sessionStore,
    runtime.identityStore,
  );
  await persistStores(runtime, runtime.backendDeviceId);
  return {
    device_id: target.deviceId,
    message_type: cipher.message_type,
    ciphertext: bytesToBase64(cipher.body),
  };
}

async function listDeviceTargets(
  conversationId: string,
  identityId: string,
  isGroup: boolean,
  token: string,
): Promise<DeviceTarget[]> {
  const members = await chatApi.listMembers(conversationId, token);
  const targets: DeviceTarget[] = [];
  for (const member of members.filter((m) => m.status === "ACTIVE")) {
    const memberIdentity = member.user_id ?? member.member_id;
    const devices = await e2eeApi.listUserDevices(memberIdentity, token);
    targets.push(...encryptableTargetsForIdentity(memberIdentity, devices));
  }
  if (!isGroup) {
    const selfDevices = await e2eeApi.listUserDevices(identityId, token);
    targets.push(...encryptableTargetsForIdentity(identityId, selfDevices));
  }
  const unique = uniqueDeviceTargets(targets);
  assertRemoteEncryptableTargets(unique, identityId);
  return unique;
}

export async function ensureE2eeBootstrap(
  input: E2eeBootstrapInput,
): Promise<void> {
  if (
    ctx &&
    (ctx.backendDeviceId !== input.backendDeviceId ||
      ctx.identityId !== input.identityId)
  ) {
    resetE2eeRuntime();
  }
  if (status === "ready" && ctx) return;
  if (!bootstrapPromise) {
    status = "loading";
    bootstrapPromise = (async () => {
      const runtime = await hydrateOrCreate(
        await loadSignal(),
        input.identityId,
        input.backendDeviceId,
      );
      const body = await buildUploadBundle(runtime);
      try {
        await e2eeApi.uploadDeviceKeys(
          input.backendDeviceId,
          body,
          input.token,
        );
      } catch (err) {
        if (err instanceof ApiError && err.code === "IDENTITY_KEY_MISMATCH") {
          throw new Error(
            "This browser's encryption keys do not match the keys already published for this device. Log out this device from Linked devices, then sign in again.",
          );
        }
        throw err;
      }
      ctx = runtime;
      status = "ready";
      await persistStores(runtime, input.backendDeviceId);
    })().catch((err) => {
      status = "error";
      bootstrapPromise = null;
      throw err;
    });
  }
  return bootstrapPromise;
}

function requireCtx(): RuntimeContextWithMeta {
  if (!ctx) throw new Error("E2EE is not ready on this browser.");
  return ctx as RuntimeContextWithMeta;
}

type SendE2eeOptions = {
  token: string;
  identityId: string;
  backendDeviceId: string;
  conversationId: string;
  isGroup: boolean;
  text: string;
  clientMessageId: string;
  replyToMessageId?: string;
  replyPreview?: string;
  media?: EncryptedAttachmentMeta;
};

export async function sendE2eeTextMessage(opts: SendE2eeOptions): Promise<ChatMessage> {
  return sendE2eePayload(opts);
}

export async function sendE2eeMediaMessage(opts: SendE2eeOptions & { media: EncryptedAttachmentMeta }): Promise<ChatMessage> {
  return sendE2eePayload(opts);
}

async function sendE2eePayload(opts: SendE2eeOptions): Promise<ChatMessage> {
  await ensureE2eeBootstrap({
    token: opts.token,
    identityId: opts.identityId,
    backendDeviceId: opts.backendDeviceId,
  });
  const runtime = requireCtx();
  const plaintext = encodeMessagePayload({
    body: opts.text,
    replyPreview: opts.replyPreview,
    media: opts.media,
  });
  const targets = await listDeviceTargets(
    opts.conversationId,
    opts.identityId,
    opts.isGroup,
    opts.token,
  );
  let envelope: E2eeEnvelope;
  if (opts.isGroup) {
    const distributionId = opts.conversationId;
    const distributionBytes =
      await runtime.signal.createSenderKeyDistribution(
        runtime.localAddress,
        distributionId,
        runtime.senderKeyStore,
      );
    await trackSenderKey(
      runtime,
      opts.identityId,
      runtime.signalDeviceId,
      distributionId,
    );
    const groupCipher = await runtime.signal.encryptGroupMessage(
      runtime.localAddress,
      distributionId,
      plaintext,
      runtime.senderKeyStore,
    );
    const directPlain = new TextEncoder().encode(
      JSON.stringify({
        kind: "sender_key_distribution",
        distribution_id: distributionId,
        bytes: bytesToBase64(distributionBytes),
      }),
    );
    const devicePayloads = [];
    for (const target of targets) {
      if (
        isLocalSendingDevice(
          target,
          opts.identityId,
          runtime.backendDeviceId,
        )
      ) {
        continue;
      }
      devicePayloads.push(
        await encryptDirect(runtime, target, directPlain, opts.token),
      );
    }
    envelope = {
      version: 1,
      mode: "group",
      distribution_id: distributionId,
      message_type: runtime.signal.message_type_sender_key(),
      ciphertext: bytesToBase64(groupCipher),
      device_payloads:
        devicePayloads.length > 0
          ? devicePayloads
          : [
              {
                device_id: runtime.backendDeviceId,
                message_type: runtime.signal.message_type_sender_key(),
                ciphertext: bytesToBase64(groupCipher),
              },
            ],
    };
  } else {
    const devicePayloads = [];
    for (const target of targets) {
      if (
        isLocalSendingDevice(
          target,
          opts.identityId,
          runtime.backendDeviceId,
        )
      ) {
        continue;
      }
      devicePayloads.push(
        await encryptDirect(runtime, target, plaintext, opts.token),
      );
    }
    const headerPayload = devicePayloads[0];
    if (!headerPayload) {
      throw new Error("No recipient device could be encrypted to.");
    }
    envelope = {
      version: 1,
      mode: "direct",
      message_type: headerPayload.message_type,
      ciphertext: headerPayload.ciphertext,
      device_payloads: devicePayloads,
    };
  }
  const created = await chatApi.sendE2eeMessage(
    opts.conversationId,
    envelopeToApiBody(envelope),
    opts.clientMessageId,
    opts.token,
    opts.replyToMessageId,
    opts.media?.media_id,
  );
  const sealed = await sealSentCopy(runtime.sentCopyKey, plaintext);
  rememberSealedCopy(
    runtime.sentCopies,
    [created.id, created.client_message_id, opts.clientMessageId],
    sealed,
  );
  await persistStores(runtime, runtime.backendDeviceId);
  return created;
}

export async function decryptChatMessage(
  message: ChatMessage,
  token: string,
  identityId: string,
  backendDeviceId: string,
): Promise<DecryptOutcome> {
  if (message.type !== "E2EE" || !message.e2ee) {
    return message.text
      ? { ok: true, body: message.text }
      : { ok: false, code: "not_encrypted" };
  }
  const key = decryptCacheKey(message, backendDeviceId);
  const cached = decryptResults.get(key);
  if (cached) return cached;
  const pending = decryptInflight.get(key);
  if (pending) return pending;
  const work = decryptChatMessageUncached(
    message,
    token,
    identityId,
    backendDeviceId,
  )
    .then((outcome) => {
      if (outcome.ok) {
        decryptResults.set(key, outcome);
      }
      decryptInflight.delete(key);
      return outcome;
    })
    .catch((err) => {
      decryptInflight.delete(key);
      throw err;
    });
  decryptInflight.set(key, work);
  return work;
}

async function decryptChatMessageUncached(
  message: ChatMessage,
  token: string,
  identityId: string,
  backendDeviceId: string,
): Promise<DecryptOutcome> {
  try {
    await ensureE2eeBootstrap({ token, identityId, backendDeviceId });
  } catch {
    return { ok: false, code: "missing_keys" };
  }
  const runtime = requireCtx();
  const env = message.e2ee;
  if (!env) {
    return { ok: false, code: "not_encrypted" };
  }
  const sealed =
    runtime.sentCopies.get(message.id) ??
    (message.client_message_id
      ? runtime.sentCopies.get(message.client_message_id)
      : undefined);
  if (sealed) {
    try {
      const payload = decodeMessagePayload(
        await openSentCopy(runtime.sentCopyKey, sealed),
      );
      return {
        ok: true,
        body: payload.body,
        replyPreview: payload.reply_preview,
        encryptedMedia: Boolean(payload.media),
        media: payload.media,
      };
    } catch {
      // Fall through to device-addressed ciphertext.
    }
  }
  const senderUserId = message.sender_user_id;
  const senderDeviceId = message.sender_device_id;
  if (!senderUserId || !senderDeviceId) {
    return { ok: false, code: "failed" };
  }
  const senderSignalId = resolveSignalDeviceId(senderDeviceId);
  const sender = address(runtime.signal, senderUserId, senderSignalId);
  try {
    if (env.mode === "group") {
      await ingestEmbeddedSenderKeyDistribution(
        runtime,
        message,
        env,
        backendDeviceId,
      );
      try {
        return await decryptGroupPlain(
          runtime,
          message,
          sender,
          env,
          backendDeviceId,
        );
      } catch {
        await ingestEmbeddedSenderKeyDistribution(
          runtime,
          message,
          env,
          backendDeviceId,
        );
        try {
          return await decryptGroupPlain(
            runtime,
            message,
            sender,
            env,
            backendDeviceId,
          );
        } catch {
          const known = runtime.senderKeyIndex.some(
            (row) =>
              row.name === senderUserId &&
              row.distributionId ===
                (env.distribution_id ?? message.conversation_id),
          );
          return { ok: false, code: known ? "failed" : "missing_keys" };
        }
      }
    }
    const local = ciphertextForLocalDevice(env, backendDeviceId);
    if (!local) {
      return { ok: false, code: "missing_keys" };
    }
    const result = await runtime.signal.decryptMessage(
      base64ToBytes(local.ciphertext),
      local.message_type,
      sender,
      runtime.localAddress,
      runtime.sessionStore,
      runtime.identityStore,
      runtime.preKeyStore,
      runtime.signedPreKeyStore,
      runtime.kyberPreKeyStore,
    );
    await applyDecryptTombstones(runtime, result);
    await trackSession(runtime, senderUserId, senderSignalId);
    return persistDecryptedPlaintext(
      runtime,
      message,
      backendDeviceId,
      result.plaintext,
    );
  } catch {
    const hasSession = await runtime.sessionStore.has_session(sender);
    const local = ciphertextForLocalDevice(env, backendDeviceId);
    const isPreKey =
      local?.message_type === runtime.signal.message_type_pre_key();
    if (!hasSession && !isPreKey) {
      return { ok: false, code: "missing_keys" };
    }
    if (hasSession && isPreKey) {
      return { ok: false, code: "missing_keys" };
    }
    return { ok: false, code: "failed" };
  }
}

async function persistDecryptedPlaintext(
  runtime: RuntimeContextWithMeta,
  message: ChatMessage,
  backendDeviceId: string,
  plaintext: Uint8Array,
): Promise<DecryptOutcome> {
  const payload = decodeMessagePayload(plaintext);
  const sealed = await sealSentCopy(runtime.sentCopyKey, plaintext);
  rememberSealedCopy(
    runtime.sentCopies,
    [message.id, message.client_message_id],
    sealed,
  );
  await persistStores(runtime, backendDeviceId);
  return {
    ok: true,
    body: payload.body,
    replyPreview: payload.reply_preview,
    encryptedMedia: Boolean(payload.media),
    media: payload.media,
  };
}

async function decryptGroupPlain(
  runtime: RuntimeContextWithMeta,
  message: ChatMessage,
  sender: InstanceType<SignalModule["WasmProtocolAddress"]>,
  env: E2eeEnvelope,
  backendDeviceId: string,
): Promise<DecryptOutcome> {
  const plain = await runtime.signal.decryptGroupMessage(
    sender,
    base64ToBytes(env.ciphertext),
    runtime.senderKeyStore,
  );
  return persistDecryptedPlaintext(runtime, message, backendDeviceId, plain);
}

async function ingestEmbeddedSenderKeyDistribution(
  runtime: RuntimeContextWithMeta,
  message: ChatMessage,
  env: E2eeEnvelope,
  backendDeviceId: string,
) {
  const devicePayload = payloadForLocalDevice(env, backendDeviceId);
  if (!devicePayload || !message.sender_user_id || !message.sender_device_id) {
    return;
  }
  try {
    await processSenderKeyDistribution({
      senderUserId: message.sender_user_id,
      senderBackendDeviceId: message.sender_device_id,
      distributionId: env.distribution_id ?? message.conversation_id,
      messageType: devicePayload.message_type,
      ciphertextB64: devicePayload.ciphertext,
      backendDeviceId,
    });
  } catch {
    // Distribution may already be installed.
  }
}

export async function processSenderKeyDistribution(opts: {
  senderUserId: string;
  senderBackendDeviceId: string;
  distributionId: string;
  messageType: number;
  ciphertextB64: string;
  backendDeviceId: string;
  token?: string;
  identityId?: string;
}) {
  if (opts.token && opts.identityId) {
    await ensureE2eeBootstrap({
      token: opts.token,
      identityId: opts.identityId,
      backendDeviceId: opts.backendDeviceId,
    });
  }
  const runtime = requireCtx();
  const senderSignalId = resolveSignalDeviceId(opts.senderBackendDeviceId);
  const sender = address(runtime.signal, opts.senderUserId, senderSignalId);
  const result = await runtime.signal.decryptMessage(
    base64ToBytes(opts.ciphertextB64),
    opts.messageType,
    sender,
    runtime.localAddress,
    runtime.sessionStore,
    runtime.identityStore,
    runtime.preKeyStore,
    runtime.signedPreKeyStore,
    runtime.kyberPreKeyStore,
  );
  await applyDecryptTombstones(runtime, result);
  await trackSession(runtime, opts.senderUserId, senderSignalId);
  const json = JSON.parse(new TextDecoder().decode(result.plaintext)) as {
    kind?: string;
    bytes?: string;
  };
  if (json.kind !== "sender_key_distribution" || !json.bytes) return;
  await runtime.signal.processSenderKeyDistribution(
    sender,
    base64ToBytes(json.bytes),
    runtime.senderKeyStore,
  );
  await trackSenderKey(
    runtime,
    opts.senderUserId,
    senderSignalId,
    opts.distributionId,
  );
  await persistStores(runtime, opts.backendDeviceId);
}

export {
  E2EE_UNAVAILABLE_TEXT,
  E2EE_UNAVAILABLE_DETAIL,
  E2EE_ENCRYPTED_MEDIA_TEXT,
  E2EE_BOOTSTRAP_ERROR,
  E2EE_MISSING_DEVICE_CLAIM,
} from "./messages";
