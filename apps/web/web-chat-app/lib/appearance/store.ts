import { apiRequest } from "@/lib/api/client";
import { getAccessToken } from "@/lib/auth/session";
import {
  AppearanceState,
  appearanceEquals,
  DEFAULT_APPEARANCE,
  parseAppearance,
  ResolvedChatTheme,
  resolvePalette,
  resolvedScheme,
  serializeAppearance,
  ThemeMode,
  themeModeFromPreference,
} from "./model";

export const APPEARANCE_STORAGE_KEY = "globalchat.appearance";
export const THEME_STORAGE_KEY = "globalchat.theme";
export const APPEARANCE_EVENT = "globalchat:appearance";

let syncTimer: ReturnType<typeof setTimeout> | null = null;
let inflight: Promise<void> | null = null;

export function cancelAppearanceSync() {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = null;
}

export function readLocalAppearance(): AppearanceState {
  try {
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (raw) return parseAppearance(JSON.parse(raw));
    const legacy = localStorage.getItem(THEME_STORAGE_KEY);
    const themeMode = themeModeFromPreference(legacy) ?? "system";
    return { ...DEFAULT_APPEARANCE, themeMode };
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

export function writeLocalAppearance(state: AppearanceState) {
  try {
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(serializeAppearance(state)));
    localStorage.setItem(THEME_STORAGE_KEY, state.themeMode);
  } catch {}
  applyDocumentAppearance(state);
  window.dispatchEvent(new Event(APPEARANCE_EVENT));
}

export function applyTheme(theme: ThemeMode) {
  const next = { ...readLocalAppearance(), themeMode: theme };
  writeLocalAppearance(next);
  scheduleRemoteSync(next);
}

export function applyDocumentAppearance(state: AppearanceState = readLocalAppearance()) {
  if (typeof document === "undefined") return;
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  const scheme = resolvedScheme(state.themeMode, prefersDark);
  document.documentElement.dataset.theme = scheme;
  setCssVars(document.documentElement, resolvePalette(state, scheme));
}

export function applyChatAppearance(conversationId: string, element: HTMLElement | null) {
  if (!element) return;
  const state = readLocalAppearance();
  const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  const scheme = resolvedScheme(state.themeMode, prefersDark);
  setCssVars(element, resolvePalette(state, scheme, conversationId));
}

export function setCssVars(element: HTMLElement, theme: ResolvedChatTheme) {
  const vars: Record<string, string> = {
    "--chat-accent": theme.accent,
    "--chat-accent-hover": theme.accentHover,
    "--chat-accent-muted": theme.accent,
    "--chat-unread": theme.accent,
    "--chat-bubble-out": theme.bubbleOut,
    "--chat-bubble-out-text": theme.bubbleOutText,
    "--chat-bubble-in": theme.bubbleIn,
    "--chat-bubble-in-text": theme.bubbleInText,
    "--chat-panel-bg": theme.panelBg,
    "--chat-panel-pattern": theme.panelPattern,
    "--chat-wallpaper-image": theme.wallpaperImage,
    "--chat-wallpaper-size": theme.wallpaperSize,
  };
  for (const [name, value] of Object.entries(vars)) {
    element.style.setProperty(name, value);
  }
}

export function scheduleRemoteSync(state: AppearanceState = readLocalAppearance()) {
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    void pushRemoteAppearance(state);
  }, 700);
}

export async function hydrateAppearanceFromRemote() {
  if (inflight) return inflight;
  inflight = (async () => {
    const token = getAccessToken();
    if (!token) {
      applyDocumentAppearance();
      return;
    }
    try {
      const remote = await apiRequest<{
        theme_preference?: string;
        appearance?: unknown;
      }>("/api/v1/users/me/preferences", {}, token);
      const local = readLocalAppearance();
      if (remote.appearance && typeof remote.appearance === "object") {
        const parsed = parseAppearance(remote.appearance);
        if (!appearanceEquals(parsed, local)) writeLocalAppearance(parsed);
        else applyDocumentAppearance(parsed);
        return;
      }
      const mode = themeModeFromPreference(remote.theme_preference);
      if (mode && mode !== local.themeMode) {
        writeLocalAppearance({ ...local, themeMode: mode });
      } else {
        applyDocumentAppearance(local);
      }
    } catch {
      applyDocumentAppearance();
    }
  })();
  try {
    await inflight;
  } finally {
    inflight = null;
  }
}

async function pushRemoteAppearance(state: AppearanceState) {
  const token = getAccessToken();
  if (!token) return;
  try {
    await apiRequest(
      "/api/v1/users/me/preferences",
      {
        method: "PATCH",
        body: JSON.stringify({
          theme_preference: state.themeMode === "light" ? "LIGHT" : state.themeMode === "dark" ? "DARK" : "SYSTEM",
          appearance: serializeAppearance(state),
        }),
      },
      token,
    );
  } catch {
    /* Local prefs stay; sync retries on the next edit. */
  }
}
