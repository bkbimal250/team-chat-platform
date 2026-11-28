"use client";

import { PRESET_THEMES, WALLPAPERS } from "@/lib/appearance/model";
import { useAppearance } from "./use-appearance";

export function ChatThemePicker({ conversationId }: { conversationId: string }) {
  const { state, setChatOverride } = useAppearance();
  const override = state.chatOverrides[conversationId.toLowerCase()] ?? {};
  const themeId = override.themeId ?? "";
  const wallpaper = override.wallpaper ?? "";

  return (
    <section className="border-t border-[color:var(--chat-sidebar-header)] px-4 py-4">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-aurora-muted">
        Chat theme
      </h3>
      <p className="mt-1 text-xs text-aurora-muted">
        Wallpaper and colors for this chat only. Does not change message encryption.
      </p>
      <label className="mt-3 block text-sm">
        Theme
        <select
          className="mt-1 block w-full rounded-lg border border-aurora-border bg-aurora-surface px-2 py-2"
          value={themeId}
          onChange={(event) =>
            setChatOverride(conversationId, {
              ...override,
              themeId: event.target.value || undefined,
            })
          }
        >
          <option value="">Account default</option>
          {PRESET_THEMES.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.name}
            </option>
          ))}
          {state.themes.map((theme) => (
            <option key={theme.id} value={theme.id}>
              {theme.name}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-3 block text-sm">
        Wallpaper
        <select
          className="mt-1 block w-full rounded-lg border border-aurora-border bg-aurora-surface px-2 py-2"
          value={wallpaper}
          onChange={(event) =>
            setChatOverride(conversationId, {
              ...override,
              wallpaper: event.target.value || undefined,
            })
          }
        >
          <option value="">Theme default</option>
          {WALLPAPERS.map((row) => (
            <option key={row.id} value={row.id}>
              {row.label}
            </option>
          ))}
        </select>
      </label>
      {(themeId || wallpaper) && (
        <button
          type="button"
          className="mt-3 text-sm font-medium text-[var(--chat-accent)]"
          onClick={() => setChatOverride(conversationId, null)}
        >
          Reset this chat
        </button>
      )}
    </section>
  );
}
