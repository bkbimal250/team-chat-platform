/** File keys live only in the Signal-encrypted message payload, never in media APIs. */
export type EncryptedAttachmentMeta = {
  encrypted: true;
  algorithm: "AES-256-GCM";
  media_id: string;
  media_type: "image" | "video" | "audio" | "document";
  filename: string;
  content_type: string;
  file_key: number[];
  nonce: number[];
  chunk_size: number;
  size_bytes: number;
};

const CHUNK_SIZE = 4 * 1024 * 1024;
const TAG_SIZE = 16;

function nonceForChunk(base: Uint8Array, index: number): Uint8Array<ArrayBuffer> {
  if (base.length !== 12 || index < 0 || index > 0xffffffff) {
    throw new Error("Invalid encrypted attachment nonce.");
  }
  const nonce = new Uint8Array(12);
  nonce.set(base);
  new DataView(nonce.buffer).setUint32(8, index, false);
  return nonce;
}

export async function encryptAttachmentBytes(
  file: Blob,
  signal?: AbortSignal,
): Promise<{ ciphertext: Blob; key: number[]; nonce: number[]; chunkSize: number }> {
  if (!file.size) throw new Error("The selected file is empty.");
  const keyBytes = crypto.getRandomValues(new Uint8Array(32));
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  // The last four bytes are a counter, leaving a random 64-bit per-file prefix.
  nonce.fill(0, 8);
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"]);
  const chunks: BlobPart[] = [];
  for (let offset = 0, index = 0; offset < file.size; offset += CHUNK_SIZE, index++) {
    if (signal?.aborted) throw new DOMException("Upload cancelled", "AbortError");
    const plain = await file.slice(offset, offset + CHUNK_SIZE).arrayBuffer();
    const encrypted = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonceForChunk(nonce, index), tagLength: 128 },
      key,
      plain,
    );
    chunks.push(encrypted);
  }
  return {
    ciphertext: new Blob(chunks, { type: "application/octet-stream" }),
    key: Array.from(keyBytes),
    nonce: Array.from(nonce),
    chunkSize: CHUNK_SIZE,
  };
}

export async function decryptAttachmentBytes(
  ciphertext: Blob,
  meta: EncryptedAttachmentMeta,
): Promise<Blob> {
  if (meta.algorithm !== "AES-256-GCM" || meta.file_key.length !== 32 || meta.nonce.length !== 12) {
    throw new Error("Unsupported encrypted attachment.");
  }
  const chunkSize = meta.chunk_size || meta.size_bytes;
  if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0 || !Number.isSafeInteger(meta.size_bytes) || meta.size_bytes <= 0) {
    throw new Error("Invalid encrypted attachment size.");
  }
  const count = Math.ceil(meta.size_bytes / chunkSize);
  if (ciphertext.size !== meta.size_bytes + count * TAG_SIZE) {
    throw new Error("Encrypted attachment size mismatch.");
  }
  const key = await crypto.subtle.importKey("raw", Uint8Array.from(meta.file_key), "AES-GCM", false, ["decrypt"]);
  const base = Uint8Array.from(meta.nonce);
  const plain: BlobPart[] = [];
  let offset = 0;
  for (let index = 0; index < count; index++) {
    const size = Math.min(chunkSize, meta.size_bytes - index * chunkSize) + TAG_SIZE;
    const bytes = await ciphertext.slice(offset, offset + size).arrayBuffer();
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: nonceForChunk(base, index), tagLength: 128 },
      key,
      bytes,
    );
    plain.push(decrypted);
    offset += size;
  }
  return new Blob(plain, { type: meta.content_type });
}

export function isEncryptedAttachmentMeta(value: unknown): value is EncryptedAttachmentMeta {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<EncryptedAttachmentMeta>;
  return item.encrypted === true && item.algorithm === "AES-256-GCM" &&
    typeof item.media_id === "string" && typeof item.filename === "string" &&
    typeof item.content_type === "string" && Array.isArray(item.file_key) &&
    Array.isArray(item.nonce) && typeof item.size_bytes === "number" &&
    typeof item.chunk_size === "number";
}
