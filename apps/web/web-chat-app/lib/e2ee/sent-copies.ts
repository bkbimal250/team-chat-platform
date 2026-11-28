import { base64ToBytes, bytesToBase64 } from "./bytes";

const SENT_COPY_LIMIT = 4000;

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

export async function importSentCopyKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", toArrayBuffer(raw), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

export function mintSentCopyKeyBytes(): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(32));
}

export async function sealSentCopy(
  key: CryptoKey,
  plaintext: Uint8Array,
): Promise<string> {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: toArrayBuffer(nonce) },
      key,
      toArrayBuffer(plaintext),
    ),
  );
  const packed = new Uint8Array(nonce.length + cipher.length);
  packed.set(nonce, 0);
  packed.set(cipher, nonce.length);
  return bytesToBase64(packed);
}

export async function openSentCopy(
  key: CryptoKey,
  sealed: string,
): Promise<Uint8Array> {
  const packed = base64ToBytes(sealed);
  if (packed.length < 13) throw new Error("Invalid sender copy.");
  const nonce = packed.slice(0, 12);
  const cipher = packed.slice(12);
  return new Uint8Array(
    await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: toArrayBuffer(nonce) },
      key,
      toArrayBuffer(cipher),
    ),
  );
}

export function rememberSealedCopy(
  copies: Map<string, string>,
  ids: Array<string | null | undefined>,
  sealed: string,
): void {
  for (const id of ids) {
    if (id) copies.set(id, sealed);
  }
  while (copies.size > SENT_COPY_LIMIT) {
    const oldest = copies.keys().next().value;
    if (!oldest) break;
    copies.delete(oldest);
  }
}
