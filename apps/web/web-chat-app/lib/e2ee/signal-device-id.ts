const KEY = "gc_auth/signal_device_map";

/** Compare backend device UUIDs without depending on hyphenation or case. */
export function sameDeviceId(
  left?: string | null,
  right?: string | null,
): boolean {
  if (!left || !right) return false;
  return (
    left.replace(/-/g, "").toLowerCase() ===
    right.replace(/-/g, "").toLowerCase()
  );
}

/**
 * libsignal addresses are (identity, deviceId 1–127). Senders and the
 * recipient must compute the same id for a backend device UUID; a
 * first-available local map diverges across browser profiles.
 */
export function signalDeviceIdFromBackendUuid(backendDeviceUuid: string): number {
  const hex = backendDeviceUuid.replace(/-/g, "").toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < hex.length; i++) {
    hash ^= hex.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 127) + 1;
}

export function resolveSignalDeviceId(backendDeviceUuid: string): number {
  const id = signalDeviceIdFromBackendUuid(backendDeviceUuid);
  try {
    const raw = localStorage.getItem(KEY);
    const map: Record<string, number> = raw ? JSON.parse(raw) : {};
    if (map[backendDeviceUuid] !== id) {
      map[backendDeviceUuid] = id;
      localStorage.setItem(KEY, JSON.stringify(map));
    }
  } catch {
    // Persistence is optional; the id itself must stay deterministic.
  }
  return id;
}
