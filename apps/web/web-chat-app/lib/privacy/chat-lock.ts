const IDS_KEY = "globalchat.chatlock.ids";
const PIN_KEY = "globalchat.chatlock.pin";
const EVENT = "globalchat:chatlock";

let unlocked = false;

function readIds(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(IDS_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((item) => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function writeIds(ids: string[]) {
  localStorage.setItem(IDS_KEY, JSON.stringify([...new Set(ids)]));
  window.dispatchEvent(new Event(EVENT));
}

export function isChatLocked(conversationId: string): boolean {
  return readIds().includes(conversationId);
}

export function lockedConversationIds(): string[] {
  return readIds();
}

export function hasChatLockPin(): boolean {
  try {
    return Boolean(localStorage.getItem(PIN_KEY));
  } catch {
    return false;
  }
}

export function isChatLockSessionOpen(): boolean {
  return unlocked;
}

export async function hashPin(pin: string): Promise<string> {
  const bytes = new TextEncoder().encode(pin);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((item) => item.toString(16).padStart(2, "0")).join("");
}

export async function setChatLockPin(pin: string): Promise<void> {
  if (!/^\d{4,8}$/.test(pin)) throw new Error("Use a 4–8 digit PIN.");
  localStorage.setItem(PIN_KEY, await hashPin(pin));
  unlocked = true;
}

export async function verifyChatLockPin(pin: string): Promise<boolean> {
  const stored = localStorage.getItem(PIN_KEY);
  if (!stored) return false;
  const ok = stored === (await hashPin(pin));
  if (ok) unlocked = true;
  return ok;
}

export function lockChat(conversationId: string) {
  writeIds([...readIds(), conversationId]);
}

export function unlockChat(conversationId: string) {
  writeIds(readIds().filter((id) => id !== conversationId));
}

export function clearChatLock() {
  localStorage.removeItem(PIN_KEY);
  writeIds([]);
  unlocked = false;
}

export function closeChatLockSession() {
  unlocked = false;
}

export function subscribeChatLock(listener: () => void) {
  window.addEventListener(EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}
