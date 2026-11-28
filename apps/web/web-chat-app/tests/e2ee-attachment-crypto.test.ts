import { Blob as NodeBlob } from "node:buffer";
import { webcrypto } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  decryptAttachmentBytes,
  encryptAttachmentBytes,
  type EncryptedAttachmentMeta,
} from "../lib/e2ee/attachment-crypto";

beforeAll(() => {
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("Blob", NodeBlob);
});
afterAll(() => vi.unstubAllGlobals());

describe("E2EE attachment bytes", () => {
  const meta = (key: number[], nonce: number[], chunkSize: number, size: number): EncryptedAttachmentMeta => ({
    encrypted: true,
    algorithm: "AES-256-GCM",
    media_id: "media-id",
    media_type: "document",
    filename: "private.pdf",
    content_type: "application/pdf",
    file_key: key,
    nonce,
    chunk_size: chunkSize,
    size_bytes: size,
  });

  it("uploads ciphertext and decrypts the exact original bytes", async () => {
    const original = new Uint8Array(1024).map((_, i) => i % 251);
    const encrypted = await encryptAttachmentBytes(new NodeBlob([original]) as Blob);
    expect(encrypted.ciphertext.size).toBe(original.length + 16);
    expect(new Uint8Array(await encrypted.ciphertext.arrayBuffer())).not.toEqual(original);
    const plain = await decryptAttachmentBytes(encrypted.ciphertext, meta(encrypted.key, encrypted.nonce, encrypted.chunkSize, original.length));
    expect(new Uint8Array(await plain.arrayBuffer())).toEqual(original);
  });

  it("rejects modified ciphertext instead of displaying corrupt data", async () => {
    const encrypted = await encryptAttachmentBytes(new NodeBlob(["secret"]) as Blob);
    const bytes = new Uint8Array(await encrypted.ciphertext.arrayBuffer());
    bytes[0] ^= 1;
    await expect(decryptAttachmentBytes(new NodeBlob([bytes]) as Blob, meta(encrypted.key, encrypted.nonce, encrypted.chunkSize, 6))).rejects.toThrow();
  });
});
