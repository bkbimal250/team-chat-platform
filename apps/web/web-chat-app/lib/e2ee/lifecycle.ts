import { loadPersistedState } from "./persist";
import { resetE2eeRuntime } from "./runtime";

const STORAGE_PREFIX = "gc_e2ee/v1/";
const SIGNAL_DEVICE_MAP_KEY = "gc_auth/signal_device_map";

/** Drop in-memory WASM runtime (call on logout or account switch). */
export function resetE2eeRuntimeState(): void {
  resetE2eeRuntime();
}

export function clearE2eeLocalStorage(backendDeviceId?: string | null): void {
  if (typeof localStorage === "undefined") return;
  if (backendDeviceId) {
    localStorage.removeItem(`${STORAGE_PREFIX}${backendDeviceId}`);
  } else {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(STORAGE_PREFIX)) keys.push(key);
    }
    for (const key of keys) localStorage.removeItem(key);
  }
  localStorage.removeItem(SIGNAL_DEVICE_MAP_KEY);
}

export function wipeE2eeForLogout(backendDeviceId?: string | null): void {
  resetE2eeRuntimeState();
  clearE2eeLocalStorage(backendDeviceId);
}

/** True when persisted bundle exists for this linked device. */
export function hasPersistedE2eeDevice(backendDeviceId: string): boolean {
  return loadPersistedState(backendDeviceId) != null;
}
