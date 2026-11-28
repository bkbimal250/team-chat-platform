"use client";

import { useMemo, useState, type CSSProperties } from "react";
import { DetailScaffold } from "@/components/ui/detail-scaffold";
import { SectionGroup } from "@/components/workspace/section-group";
import { useAppearance, useAppearanceBootstrap } from "@/features/appearance/use-appearance";
import {
  CustomTheme,
  PRESET_THEMES,
  ResolvedChatTheme,
  resolvePalette,
  resolvedScheme,
  ThemeMode,
  WALLPAPERS,
  isHexColor,
} from "@/lib/appearance/model";
import { applyTheme as persistTheme } from "@/lib/appearance/store";

export type Theme = ThemeMode;
export const applyTheme = persistTheme;

const MODES: { id: ThemeMode; label: string; hint: string }[] = [
  { id: "light", label: "Light", hint: "Always light" },
  { id: "dark", label: "Dark", hint: "Always dark" },
  { id: "system", label: "System", hint: "Match device" },
];

export function Appearance() {
  const {
    state,
    setThemeMode,
    setActiveTheme,
    saveCustomTheme,
    deleteCustomTheme,
    resetDefaults,
  } = useAppearance();
  const [editing, setEditing] = useState<CustomTheme | null>(null);
  const [notice, setNotice] = useState("");
  const scheme = resolvedScheme(
    state.themeMode,
    typeof window !== "undefined"
      ? window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false
      : false,
  );
  const preview = resolvePalette(state, scheme);

  return (
    <DetailScaffold
      width="narrow"
      title="Appearance"
      subtitle="Themes, colors, and chat wallpapers on this account"
    >
      <SectionGroup title="Theme">
        <fieldset className="flex flex-wrap gap-2 py-3">
          <legend className="sr-only">Choose your theme</legend>
          {MODES.map((mode) => (
            <label
              key={mode.id}
              className={`cursor-pointer rounded-xl border px-4 py-3 text-sm capitalize transition-colors ${
                state.themeMode === mode.id
                  ? "border-[var(--chat-accent)] bg-[var(--chat-accent)]/10"
                  : "border-aurora-border bg-aurora-surface hover:bg-aurora-surface-alt"
              }`}
            >
              <input
                type="radio"
                name="theme"
                className="sr-only"
                aria-label={mode.id}
                checked={state.themeMode === mode.id}
                onChange={() => setThemeMode(mode.id)}
              />
              <span className="block font-medium">{mode.label}</span>
              <span className="block text-xs text-aurora-muted">{mode.hint}</span>
            </label>
          ))}
        </fieldset>
      </SectionGroup>

      <SectionGroup title="Chat theme">
        <div className="grid grid-cols-2 gap-2 py-3 sm:grid-cols-3">
          {PRESET_THEMES.map((preset) => (
            <ThemeCard
              key={preset.id}
              name={preset.name}
              selected={state.activeThemeId === preset.id}
              preview={resolvePalette({ ...state, activeThemeId: preset.id }, scheme)}
              onSelect={() => setActiveTheme(preset.id)}
            />
          ))}
          {state.themes.map((theme) => (
            <ThemeCard
              key={theme.id}
              name={theme.name}
              selected={state.activeThemeId === theme.id}
              preview={resolvePalette({ ...state, activeThemeId: theme.id }, scheme)}
              onSelect={() => setActiveTheme(theme.id)}
              onEdit={() => setEditing(theme)}
              onDelete={() => deleteCustomTheme(theme.id)}
            />
          ))}
        </div>
        <div className="flex flex-wrap gap-2 border-t border-aurora-border py-3">
          <button
            type="button"
            className="rounded-lg bg-[var(--chat-accent)] px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
            disabled={state.themes.length >= 12}
            onClick={() =>
              setEditing({
                id: "",
                name: "Custom theme",
                accent: preview.accent,
                bubbleOut: preview.bubbleOut,
                bubbleIn: preview.bubbleIn,
                wallpaper: preview.wallpaper,
              })
            }
          >
            Create theme
          </button>
          <button
            type="button"
            className="rounded-lg border border-aurora-border px-3 py-2 text-sm"
            onClick={() => {
              resetDefaults();
              setNotice("Appearance reset to default.");
            }}
          >
            Reset to default
          </button>
        </div>
        {notice && (
          <p role="status" className="pb-3 text-sm text-emerald-700">
            {notice}
          </p>
        )}
      </SectionGroup>

      <SectionGroup title="Preview">
        <ThemePreview theme={preview} />
      </SectionGroup>

      {editing && (
        <ThemeEditor
          draft={editing}
          onCancel={() => setEditing(null)}
          onSave={(theme) => {
            saveCustomTheme(theme);
            setEditing(null);
            setNotice("Theme saved.");
          }}
        />
      )}
    </DetailScaffold>
  );
}

function ThemeCard({
  name,
  selected,
  preview,
  onSelect,
  onEdit,
  onDelete,
}: {
  name: string;
  selected: boolean;
  preview: ResolvedChatTheme;
  onSelect: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  return (
    <div
      className={`rounded-xl border p-2 ${
        selected ? "border-[var(--chat-accent)]" : "border-aurora-border"
      }`}
    >
      <button type="button" className="w-full text-left" onClick={onSelect}>
        <span
          className="mb-2 flex h-16 overflow-hidden rounded-lg"
          style={{ background: preview.panelBg }}
        >
          <span className="m-2 mt-6 h-6 flex-1 rounded-md" style={{ background: preview.bubbleIn }} />
          <span className="m-2 mb-6 h-6 flex-1 rounded-md" style={{ background: preview.bubbleOut }} />
        </span>
        <span className="flex items-center gap-2 text-sm font-medium">
          <span className="size-3 rounded-full" style={{ background: preview.accent }} />
          {name}
        </span>
      </button>
      {(onEdit || onDelete) && (
        <div className="mt-1 flex gap-2 text-xs">
          {onEdit && (
            <button type="button" className="text-[var(--chat-accent)]" onClick={onEdit}>
              Edit
            </button>
          )}
          {onDelete && (
            <button type="button" className="text-rose-600" onClick={onDelete}>
              Delete
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function ThemePreview({ theme }: { theme: ResolvedChatTheme }) {
  return (
    <div
      className="chat-panel-wallpaper my-3 space-y-2 rounded-xl p-4"
      style={
        {
          "--chat-panel-bg": theme.panelBg,
          "--chat-panel-pattern": theme.panelPattern,
          "--chat-wallpaper-image": theme.wallpaperImage,
          "--chat-wallpaper-size": theme.wallpaperSize,
        } as CSSProperties
      }
    >
      <div
        className="max-w-[70%] rounded-lg px-3 py-2 text-sm"
        style={{ background: theme.bubbleIn, color: theme.bubbleInText }}
      >
        Incoming message
      </div>
      <div
        className="ml-auto max-w-[70%] rounded-lg px-3 py-2 text-sm"
        style={{ background: theme.bubbleOut, color: theme.bubbleOutText }}
      >
        Outgoing message
      </div>
    </div>
  );
}

function ThemeEditor({
  draft,
  onCancel,
  onSave,
}: {
  draft: CustomTheme;
  onCancel: () => void;
  onSave: (theme: CustomTheme) => void;
}) {
  const [name, setName] = useState(draft.name);
  const [accent, setAccent] = useState(draft.accent);
  const [bubbleOut, setBubbleOut] = useState(draft.bubbleOut);
  const [bubbleIn, setBubbleIn] = useState(draft.bubbleIn);
  const [wallpaper, setWallpaper] = useState(draft.wallpaper);
  const valid = useMemo(
    () => name.trim().length > 0 && isHexColor(accent) && isHexColor(bubbleOut) && isHexColor(bubbleIn),
    [name, accent, bubbleOut, bubbleIn],
  );
  return (
    <SectionGroup title={draft.id ? "Edit theme" : "New theme"}>
      <div className="space-y-3 py-3">
        <label className="block text-sm">
          Name
          <input
            value={name}
            maxLength={40}
            onChange={(event) => setName(event.target.value)}
            className="mt-1 block w-full rounded-lg border border-aurora-border bg-aurora-surface px-3 py-2"
          />
        </label>
        <ColorField label="Accent" value={accent} onChange={setAccent} />
        <ColorField label="Outgoing bubble" value={bubbleOut} onChange={setBubbleOut} />
        <ColorField label="Incoming bubble" value={bubbleIn} onChange={setBubbleIn} />
        <fieldset>
          <legend className="text-sm">Wallpaper</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {WALLPAPERS.map((row) => (
              <label key={row.id} className="text-sm">
                <input
                  type="radio"
                  className="mr-1"
                  checked={wallpaper === row.id}
                  onChange={() => setWallpaper(row.id)}
                />
                {row.label}
              </label>
            ))}
          </div>
          <ColorField label="Solid wallpaper" value={isHexColor(wallpaper) ? wallpaper : "#efeae2"} onChange={setWallpaper} />
        </fieldset>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={!valid}
            className="rounded-lg bg-[var(--chat-accent)] px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
            onClick={() =>
              onSave({
                id: draft.id,
                name: name.trim(),
                accent,
                bubbleOut,
                bubbleIn,
                wallpaper,
              })
            }
          >
            Save theme
          </button>
          <button type="button" className="rounded-lg border border-aurora-border px-3 py-2 text-sm" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </SectionGroup>
  );
}

function ColorField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const picker = isHexColor(value) && value.length === 7 ? value : "#00a884";
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      {label}
      <span className="flex items-center gap-2">
        <input type="color" value={picker} aria-label={label} onChange={(event) => onChange(event.target.value)} />
        <input
          value={value}
          maxLength={7}
          onChange={(event) => onChange(event.target.value)}
          className="w-24 rounded border border-aurora-border px-2 py-1 font-mono text-xs"
        />
      </span>
    </label>
  );
}

export function ThemeListener() {
  useAppearanceBootstrap();
  return null;
}
