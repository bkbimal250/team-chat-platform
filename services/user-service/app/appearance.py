"""Account appearance JSON stored on user_preferences.appearance.

Wallpaper values are named presets or hex colors only — no remote URLs —
so personalization stays local, E2EE-safe, and does not fetch extra resources.
"""

from __future__ import annotations

import re
from typing import Any

from fastapi import HTTPException

HEX_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")
ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
UUID_RE = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)
THEME_MODES = frozenset({"light", "dark", "system"})
WALLPAPERS = frozenset({"dots", "plain", "dim", "doodle"})
PRESET_THEME_IDS = frozenset({"default", "ocean", "forest", "sunset", "midnight"})
MAX_CUSTOM_THEMES = 12
MAX_CHAT_OVERRIDES = 200
MAX_NAME_LEN = 40
MAX_SERIALIZED = 32_768

THEME_PREFERENCE_FROM_MODE = {
    "light": "LIGHT",
    "dark": "DARK",
    "system": "SYSTEM",
}


def theme_mode_from_preference(value: str | None) -> str:
    if not value:
        return "system"
    lowered = value.strip().lower()
    if lowered in THEME_MODES:
        return lowered
    return "system"


def _hex(value: Any, field: str) -> str:
    if not isinstance(value, str) or not HEX_RE.fullmatch(value):
        raise HTTPException(422, f"{field} must be a #RGB or #RRGGBB color")
    return value.lower()


def _wallpaper(value: Any, field: str) -> str:
    if not isinstance(value, str):
        raise HTTPException(422, f"{field} must be a wallpaper preset or hex color")
    if value in WALLPAPERS:
        return value
    return _hex(value, field)


def _theme_id(value: Any, field: str) -> str:
    if not isinstance(value, str) or not ID_RE.fullmatch(value):
        raise HTTPException(422, f"{field} must be 1–64 letters, numbers, _ or -")
    return value


def _custom_theme(raw: Any) -> dict[str, str]:
    if not isinstance(raw, dict):
        raise HTTPException(422, "each custom theme must be an object")
    theme_id = _theme_id(raw.get("id"), "theme id")
    if theme_id in PRESET_THEME_IDS:
        raise HTTPException(422, "cannot overwrite a built-in theme id")
    name = raw.get("name")
    if not isinstance(name, str) or not name.strip() or len(name) > MAX_NAME_LEN:
        raise HTTPException(422, "theme name must be 1–40 characters")
    return {
        "id": theme_id,
        "name": name.strip(),
        "accent": _hex(raw.get("accent"), "accent"),
        "bubble_out": _hex(raw.get("bubble_out"), "bubble_out"),
        "bubble_in": _hex(raw.get("bubble_in"), "bubble_in"),
        "wallpaper": _wallpaper(raw.get("wallpaper", "dots"), "wallpaper"),
    }


def _override(raw: Any) -> dict[str, str]:
    if not isinstance(raw, dict):
        raise HTTPException(422, "each chat override must be an object")
    out: dict[str, str] = {}
    if "theme_id" in raw and raw["theme_id"] is not None:
        out["theme_id"] = _theme_id(raw["theme_id"], "chat theme_id")
    if "wallpaper" in raw and raw["wallpaper"] is not None:
        out["wallpaper"] = _wallpaper(raw["wallpaper"], "chat wallpaper")
    if not out:
        raise HTTPException(422, "chat override needs theme_id or wallpaper")
    return out


def normalize_appearance(raw: Any) -> dict[str, Any]:
    if raw is None:
        return {
            "theme_mode": "system",
            "active_theme_id": "default",
            "themes": [],
            "chat_overrides": {},
        }
    if not isinstance(raw, dict):
        raise HTTPException(422, "appearance must be an object")
    mode = raw.get("theme_mode", "system")
    if mode not in THEME_MODES:
        raise HTTPException(422, "theme_mode must be light, dark, or system")
    active = _theme_id(raw.get("active_theme_id", "default"), "active_theme_id")
    themes_raw = raw.get("themes") or []
    if not isinstance(themes_raw, list):
        raise HTTPException(422, "themes must be a list")
    if len(themes_raw) > MAX_CUSTOM_THEMES:
        raise HTTPException(422, f"at most {MAX_CUSTOM_THEMES} custom themes")
    themes = [_custom_theme(item) for item in themes_raw]
    seen: set[str] = set()
    for theme in themes:
        if theme["id"] in seen:
            raise HTTPException(422, "duplicate custom theme id")
        seen.add(theme["id"])
    if active not in PRESET_THEME_IDS and active not in seen:
        raise HTTPException(422, "active_theme_id must match a preset or custom theme")
    overrides_raw = raw.get("chat_overrides") or {}
    if not isinstance(overrides_raw, dict):
        raise HTTPException(422, "chat_overrides must be an object")
    if len(overrides_raw) > MAX_CHAT_OVERRIDES:
        raise HTTPException(422, f"at most {MAX_CHAT_OVERRIDES} per-chat themes")
    overrides: dict[str, dict[str, str]] = {}
    for key, value in overrides_raw.items():
        if not isinstance(key, str) or not UUID_RE.fullmatch(key):
            raise HTTPException(422, "chat override keys must be conversation UUIDs")
        overrides[key.lower()] = _override(value)
    payload = {
        "theme_mode": mode,
        "active_theme_id": active,
        "themes": themes,
        "chat_overrides": overrides,
    }
    if len(str(payload)) > MAX_SERIALIZED:
        raise HTTPException(422, "appearance payload is too large")
    return payload
