export type ThemeMode = "light" | "dark" | "system";
export type WallpaperId = "dots" | "plain" | "dim" | "doodle";

export type ThemePalette = {
  accent: string;
  bubbleOut: string;
  bubbleIn: string;
  wallpaper: WallpaperId | string;
};

export type CustomTheme = {
  id: string;
  name: string;
  accent: string;
  bubbleOut: string;
  bubbleIn: string;
  wallpaper: WallpaperId | string;
};

export type ChatOverride = {
  themeId?: string;
  wallpaper?: WallpaperId | string;
};

export type AppearanceState = {
  themeMode: ThemeMode;
  activeThemeId: string;
  themes: CustomTheme[];
  chatOverrides: Record<string, ChatOverride>;
};

export type ResolvedChatTheme = ThemePalette & {
  accentHover: string;
  bubbleOutText: string;
  bubbleInText: string;
  panelBg: string;
  panelPattern: string;
  wallpaperImage: string;
  wallpaperSize: string;
};

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
export const WALLPAPERS: { id: WallpaperId; label: string }[] = [
  { id: "dots", label: "Dotted" },
  { id: "plain", label: "Plain" },
  { id: "dim", label: "Dim" },
  { id: "doodle", label: "Doodle" },
];

export const PRESET_THEMES: { id: string; name: string; light: ThemePalette; dark: ThemePalette }[] = [
  {
    id: "default",
    name: "Default",
    light: { accent: "#00a884", bubbleOut: "#d9fdd3", bubbleIn: "#ffffff", wallpaper: "dots" },
    dark: { accent: "#00a884", bubbleOut: "#005c4b", bubbleIn: "#202c33", wallpaper: "dots" },
  },
  {
    id: "ocean",
    name: "Ocean",
    light: { accent: "#0284c7", bubbleOut: "#dbeafe", bubbleIn: "#ffffff", wallpaper: "plain" },
    dark: { accent: "#38bdf8", bubbleOut: "#0c4a6e", bubbleIn: "#1e293b", wallpaper: "dim" },
  },
  {
    id: "forest",
    name: "Forest",
    light: { accent: "#15803d", bubbleOut: "#dcfce7", bubbleIn: "#ffffff", wallpaper: "doodle" },
    dark: { accent: "#4ade80", bubbleOut: "#14532d", bubbleIn: "#1c1917", wallpaper: "dim" },
  },
  {
    id: "sunset",
    name: "Sunset",
    light: { accent: "#ea580c", bubbleOut: "#ffedd5", bubbleIn: "#ffffff", wallpaper: "plain" },
    dark: { accent: "#fb923c", bubbleOut: "#7c2d12", bubbleIn: "#292524", wallpaper: "dim" },
  },
  {
    id: "midnight",
    name: "Midnight",
    light: { accent: "#6d28d9", bubbleOut: "#ede9fe", bubbleIn: "#ffffff", wallpaper: "doodle" },
    dark: { accent: "#a78bfa", bubbleOut: "#4c1d95", bubbleIn: "#1e1b4b", wallpaper: "dim" },
  },
];

export const DEFAULT_APPEARANCE: AppearanceState = {
  themeMode: "system",
  activeThemeId: "default",
  themes: [],
  chatOverrides: {},
};

export function isHexColor(value: string): boolean {
  return HEX.test(value);
}

export function isWallpaper(value: string): boolean {
  return WALLPAPERS.some((row) => row.id === value) || isHexColor(value);
}

export function contrastText(hex: string): string {
  const { r, g, b } = parseRgb(hex);
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance > 0.55 ? "#111b21" : "#f7f8fc";
}

export function darkenHex(hex: string, amount = 0.14): string {
  const { r, g, b } = parseRgb(hex);
  const scale = 1 - amount;
  return rgbToHex(r * scale, g * scale, b * scale);
}

export function parseAppearance(raw: unknown): AppearanceState {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_APPEARANCE };
  const row = raw as Record<string, unknown>;
  const themeMode =
    row.theme_mode === "light" || row.theme_mode === "dark" || row.theme_mode === "system"
      ? row.theme_mode
      : DEFAULT_APPEARANCE.themeMode;
  const themes = Array.isArray(row.themes)
    ? row.themes
        .map(parseCustomTheme)
        .filter((item): item is CustomTheme => item !== null)
        .slice(0, 12)
    : [];
  const activeThemeId =
    typeof row.active_theme_id === "string" && findTheme(row.active_theme_id, themes)
      ? row.active_theme_id
      : "default";
  const chatOverrides: Record<string, ChatOverride> = {};
  if (row.chat_overrides && typeof row.chat_overrides === "object") {
    for (const [id, value] of Object.entries(row.chat_overrides as Record<string, unknown>)) {
      if (!isConversationId(id) || !value || typeof value !== "object") continue;
      const item = value as Record<string, unknown>;
      const override: ChatOverride = {};
      if (typeof item.theme_id === "string" && findTheme(item.theme_id, themes)) {
        override.themeId = item.theme_id;
      }
      if (typeof item.wallpaper === "string" && isWallpaper(item.wallpaper)) {
        override.wallpaper = item.wallpaper;
      }
      if (override.themeId || override.wallpaper) chatOverrides[id.toLowerCase()] = override;
      if (Object.keys(chatOverrides).length >= 200) break;
    }
  }
  return { themeMode, activeThemeId, themes, chatOverrides };
}

export function serializeAppearance(state: AppearanceState) {
  return {
    theme_mode: state.themeMode,
    active_theme_id: state.activeThemeId,
    themes: state.themes.map((theme) => ({
      id: theme.id,
      name: theme.name,
      accent: theme.accent,
      bubble_out: theme.bubbleOut,
      bubble_in: theme.bubbleIn,
      wallpaper: theme.wallpaper,
    })),
    chat_overrides: Object.fromEntries(
      Object.entries(state.chatOverrides).map(([id, override]) => [
        id,
        {
          ...(override.themeId ? { theme_id: override.themeId } : {}),
          ...(override.wallpaper ? { wallpaper: override.wallpaper } : {}),
        },
      ]),
    ),
  };
}

export function appearanceEquals(a: AppearanceState, b: AppearanceState): boolean {
  return JSON.stringify(serializeAppearance(a)) === JSON.stringify(serializeAppearance(b));
}

export function resolvedScheme(mode: ThemeMode, prefersDark: boolean): "light" | "dark" {
  if (mode === "system") return prefersDark ? "dark" : "light";
  return mode;
}

export function findTheme(id: string, custom: CustomTheme[]) {
  return PRESET_THEMES.find((row) => row.id === id) ?? custom.find((row) => row.id === id) ?? null;
}

export function resolvePalette(
  state: AppearanceState,
  scheme: "light" | "dark",
  conversationId?: string,
): ResolvedChatTheme {
  const override = conversationId ? state.chatOverrides[conversationId.toLowerCase()] : undefined;
  const themeId = override?.themeId ?? state.activeThemeId;
  const preset = PRESET_THEMES.find((row) => row.id === themeId);
  const custom = state.themes.find((row) => row.id === themeId);
  const palette: ThemePalette = custom
    ? {
        accent: custom.accent,
        bubbleOut: custom.bubbleOut,
        bubbleIn: custom.bubbleIn,
        wallpaper: custom.wallpaper,
      }
    : (preset ?? PRESET_THEMES[0])[scheme];
  const wallpaper = override?.wallpaper ?? palette.wallpaper;
  return {
    ...palette,
    wallpaper,
    accentHover: darkenHex(palette.accent),
    bubbleOutText: contrastText(palette.bubbleOut),
    bubbleInText: contrastText(palette.bubbleIn),
    ...wallpaperCss(wallpaper, scheme),
  };
}

export function wallpaperCss(wallpaper: string, scheme: "light" | "dark") {
  if (isHexColor(wallpaper)) {
    return {
      panelBg: wallpaper,
      panelPattern: wallpaper,
      wallpaperImage: "none",
      wallpaperSize: "auto",
    };
  }
  if (wallpaper === "plain") {
    return {
      panelBg: scheme === "dark" ? "#0b141a" : "#efeae2",
      panelPattern: scheme === "dark" ? "#0b141a" : "#efeae2",
      wallpaperImage: "none",
      wallpaperSize: "auto",
    };
  }
  if (wallpaper === "dim") {
    return {
      panelBg: scheme === "dark" ? "#0a1014" : "#d7d3cc",
      panelPattern: scheme === "dark" ? "#152028" : "#c8c3bb",
      wallpaperImage: "none",
      wallpaperSize: "auto",
    };
  }
  if (wallpaper === "doodle") {
    return {
      panelBg: scheme === "dark" ? "#0b141a" : "#e5ddd5",
      panelPattern: scheme === "dark" ? "#1f2c34" : "#cfc8c0",
      wallpaperImage: `radial-gradient(circle at 1px 1px, var(--chat-panel-pattern) 1px, transparent 0),
        radial-gradient(circle at 12px 12px, var(--chat-panel-pattern) 1px, transparent 0)`,
      wallpaperSize: "24px 24px",
    };
  }
  return {
    panelBg: scheme === "dark" ? "#0b141a" : "#efeae2",
    panelPattern: scheme === "dark" ? "#1f2c34" : "#d6d0c8",
    wallpaperImage:
      "radial-gradient(circle at 1px 1px, var(--chat-panel-pattern) 1px, transparent 0)",
    wallpaperSize: "24px 24px",
  };
}

export function newCustomThemeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `custom-${crypto.randomUUID()}`;
  }
  return `custom-${Date.now().toString(36)}`;
}

function parseCustomTheme(raw: unknown): CustomTheme | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.id !== "string" || typeof row.name !== "string") return null;
  if (PRESET_THEMES.some((item) => item.id === row.id)) return null;
  if (!isHexColor(String(row.accent)) || !isHexColor(String(row.bubble_out)) || !isHexColor(String(row.bubble_in))) {
    return null;
  }
  const wallpaper = typeof row.wallpaper === "string" ? row.wallpaper : "dots";
  if (!isWallpaper(wallpaper)) return null;
  const name = row.name.trim().slice(0, 40);
  if (!name) return null;
  return {
    id: row.id,
    name,
    accent: String(row.accent).toLowerCase(),
    bubbleOut: String(row.bubble_out).toLowerCase(),
    bubbleIn: String(row.bubble_in).toLowerCase(),
    wallpaper,
  };
}

function isConversationId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function parseRgb(hex: string): { r: number; g: number; b: number } {
  const value = hex.replace("#", "");
  const full =
    value.length === 3
      ? value
          .split("")
          .map((part) => part + part)
          .join("")
      : value;
  const n = Number.parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function rgbToHex(r: number, g: number, b: number): string {
  const to = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`;
}

export function themePreferenceFromMode(mode: ThemeMode): "LIGHT" | "DARK" | "SYSTEM" {
  if (mode === "light") return "LIGHT";
  if (mode === "dark") return "DARK";
  return "SYSTEM";
}

export function themeModeFromPreference(value: unknown): ThemeMode | null {
  if (typeof value !== "string") return null;
  const lowered = value.toLowerCase();
  if (lowered === "light" || lowered === "dark" || lowered === "system") return lowered;
  return null;
}
