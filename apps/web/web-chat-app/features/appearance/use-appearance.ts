"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AppearanceState,
  ChatOverride,
  CustomTheme,
  DEFAULT_APPEARANCE,
  newCustomThemeId,
  ThemeMode,
} from "@/lib/appearance/model";
import {
  APPEARANCE_EVENT,
  applyDocumentAppearance,
  hydrateAppearanceFromRemote,
  readLocalAppearance,
  scheduleRemoteSync,
  writeLocalAppearance,
} from "@/lib/appearance/store";

function snapshot(): AppearanceState {
  if (typeof window === "undefined") return DEFAULT_APPEARANCE;
  return readLocalAppearance();
}

export function useAppearance() {
  const [state, setState] = useState<AppearanceState>(snapshot);

  useEffect(() => {
    const sync = () => setState(readLocalAppearance());
    sync();
    window.addEventListener(APPEARANCE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(APPEARANCE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const commit = useCallback((next: AppearanceState) => {
    writeLocalAppearance(next);
    scheduleRemoteSync(next);
    setState(next);
  }, []);

  const setThemeMode = useCallback(
    (themeMode: ThemeMode) => commit({ ...readLocalAppearance(), themeMode }),
    [commit],
  );

  const setActiveTheme = useCallback(
    (activeThemeId: string) => commit({ ...readLocalAppearance(), activeThemeId }),
    [commit],
  );

  const saveCustomTheme = useCallback(
    (draft: Omit<CustomTheme, "id"> & { id?: string }) => {
      const current = readLocalAppearance();
      const id = draft.id && draft.id.length > 0 ? draft.id : newCustomThemeId();
      const theme: CustomTheme = { ...draft, id };
      const existing = current.themes.findIndex((row) => row.id === id);
      const themes =
        existing >= 0
          ? current.themes.map((row, index) => (index === existing ? theme : row))
          : [...current.themes, theme].slice(0, 12);
      commit({ ...current, themes, activeThemeId: id });
      return id;
    },
    [commit],
  );

  const deleteCustomTheme = useCallback(
    (id: string) => {
      const current = readLocalAppearance();
      const themes = current.themes.filter((row) => row.id !== id);
      const chatOverrides = Object.fromEntries(
        Object.entries(current.chatOverrides).map(([chatId, override]) => [
          chatId,
          override.themeId === id ? { ...override, themeId: undefined } : override,
        ]),
      );
      commit({
        ...current,
        themes,
        chatOverrides,
        activeThemeId: current.activeThemeId === id ? "default" : current.activeThemeId,
      });
    },
    [commit],
  );

  const setChatOverride = useCallback(
    (conversationId: string, override: ChatOverride | null) => {
      const current = readLocalAppearance();
      const chatOverrides = { ...current.chatOverrides };
      const key = conversationId.toLowerCase();
      if (!override || (!override.themeId && !override.wallpaper)) delete chatOverrides[key];
      else chatOverrides[key] = override;
      commit({ ...current, chatOverrides });
    },
    [commit],
  );

  const resetDefaults = useCallback(() => commit({ ...DEFAULT_APPEARANCE, themes: [] }), [commit]);

  return {
    state,
    setThemeMode,
    setActiveTheme,
    saveCustomTheme,
    deleteCustomTheme,
    setChatOverride,
    resetDefaults,
  };
}

export function useAppearanceBootstrap() {
  useEffect(() => {
    applyDocumentAppearance();
    void hydrateAppearanceFromRemote();
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    const onScheme = () => applyDocumentAppearance();
    media?.addEventListener?.("change", onScheme);
    window.addEventListener("storage", onScheme);
    return () => {
      media?.removeEventListener?.("change", onScheme);
      window.removeEventListener("storage", onScheme);
    };
  }, []);
}
