/** WhatsApp-style linked device labels (no PII). */

export function formatPlatformLabel(
  platform: string,
  deviceModel?: string | null,
): string {
  const key = platform.toUpperCase();
  const model = deviceModel?.trim();
  if (key === "WEB") return model ? `Web · ${model}` : "Web browser";
  if (key === "ANDROID") return model ? `Android · ${model}` : "Android";
  if (key === "IOS") return model ? `iPhone · ${model}` : "iOS";
  if (key === "DESKTOP") return model ? `Desktop · ${model}` : "Desktop";
  return model ? `${platform} · ${model}` : platform;
}

export function formatLastActive(
  iso: string,
  nowMs: number = Date.now(),
): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "Last active unknown";
  const diffSec = Math.max(0, Math.floor((nowMs - then) / 1000));
  if (diffSec < 90) return "Active now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Last active ${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Last active ${diffHr} h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `Last active ${diffDay} d ago`;
  return `Last active ${new Date(iso).toLocaleDateString()}`;
}

export function formatDeviceStatus(status: string): string {
  const key = status.toUpperCase();
  if (key === "ACTIVE") return "Active";
  if (key === "REVOKED") return "Logged out";
  return status;
}

export function e2eeDeviceLabel(
  deviceStatus: string,
  hasPublishedKeys: boolean,
): string {
  if (deviceStatus.toUpperCase() === "REVOKED") {
    return "Encryption disabled (device logged out)";
  }
  return hasPublishedKeys
    ? "End-to-end encryption active"
    : "Encryption keys not set up on this device";
}

export function sortLinkedDevices<
  T extends { is_current: boolean; last_seen_at: string },
>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    if (a.is_current !== b.is_current) return a.is_current ? -1 : 1;
    return (
      new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime()
    );
  });
}
