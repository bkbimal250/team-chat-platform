import { expect, it } from "vitest";
import {
  contrastText,
  DEFAULT_APPEARANCE,
  parseAppearance,
  resolvePalette,
  serializeAppearance,
} from "@/lib/appearance/model";

it("parses custom themes and per-chat overrides", () => {
  const conversation = "11111111-1111-1111-1111-111111111111";
  const state = parseAppearance({
    theme_mode: "dark",
    active_theme_id: "custom-a",
    themes: [
      {
        id: "custom-a",
        name: "Forest",
        accent: "#15803d",
        bubble_out: "#dcfce7",
        bubble_in: "#ffffff",
        wallpaper: "dim",
      },
    ],
    chat_overrides: { [conversation]: { wallpaper: "plain" } },
  });
  expect(state.themeMode).toBe("dark");
  expect(state.themes[0].bubbleOut).toBe("#dcfce7");
  const chat = resolvePalette(state, "dark", conversation);
  expect(chat.wallpaper).toBe("plain");
  expect(chat.wallpaperImage).toBe("none");
});

it("drops remote wallpaper URLs and unknown modes", () => {
  const state = parseAppearance({
    theme_mode: "neon",
    active_theme_id: "default",
    themes: [
      {
        id: "custom-bad",
        name: "Bad",
        accent: "#00a884",
        bubble_out: "#d9fdd3",
        bubble_in: "#ffffff",
        wallpaper: "https://example.com/x.png",
      },
    ],
  });
  expect(state).toEqual(DEFAULT_APPEARANCE);
});

it("reset payload matches defaults and contrast stays readable", () => {
  expect(serializeAppearance(DEFAULT_APPEARANCE).active_theme_id).toBe("default");
  expect(contrastText("#d9fdd3")).toBe("#111b21");
  expect(contrastText("#005c4b")).toBe("#f7f8fc");
});
