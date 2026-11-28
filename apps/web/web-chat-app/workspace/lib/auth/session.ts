import {
  getAccessToken,
  readStoredSession,
  saveSession as save,
  clearSession as clear,
} from "@/lib/auth/session";
import type { Tokens } from "../api/contracts";
export function readSession(): Tokens | null {
  const access_token = getAccessToken();
  if (!access_token) return null;
  try {
    const raw = readStoredSession();
    if (!raw) return null;
    const claims = JSON.parse(
      atob(access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    ) as {
      org?: string;
      mid?: string;
      did?: string;
      sid?: string;
      exp?: number;
    };
    const expiresIn =
      typeof claims.exp === "number"
        ? Math.max(0, claims.exp - Math.floor(Date.now() / 1000))
        : 0;
    return {
      access_token: raw.access_token ?? access_token,
      refresh_token: raw.refresh_token ?? null,
      organization_id: claims.org ?? null,
      member_id: claims.mid ?? null,
      device_id: claims.did ?? "",
      session_id: claims.sid ?? "",
      expires_in: expiresIn,
    };
  } catch {
    return null;
  }
}
export function saveSession(tokens: Tokens) { save(tokens); window.dispatchEvent(new Event("globalchat:workspace-session")); }
export function clearSession() { clear(); window.dispatchEvent(new Event("globalchat:session-expired")); }
