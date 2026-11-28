import pytest
from fastapi import HTTPException

from app.appearance import normalize_appearance, theme_mode_from_preference


def test_normalize_defaults_and_preset():
    assert normalize_appearance(None)["active_theme_id"] == "default"
    payload = normalize_appearance(
        {
            "theme_mode": "dark",
            "active_theme_id": "ocean",
            "themes": [],
            "chat_overrides": {},
        }
    )
    assert payload["theme_mode"] == "dark"
    assert payload["active_theme_id"] == "ocean"


def test_custom_theme_and_chat_override():
    conversation = "11111111-1111-1111-1111-111111111111"
    payload = normalize_appearance(
        {
            "theme_mode": "light",
            "active_theme_id": "custom-forest",
            "themes": [
                {
                    "id": "custom-forest",
                    "name": "Forest",
                    "accent": "#1a7f4c",
                    "bubble_out": "#d9fdd3",
                    "bubble_in": "#fff",
                    "wallpaper": "dim",
                }
            ],
            "chat_overrides": {
                conversation: {"theme_id": "ocean", "wallpaper": "#ece5dd"},
            },
        }
    )
    assert payload["themes"][0]["accent"] == "#1a7f4c"
    assert payload["themes"][0]["bubble_in"] == "#fff"
    assert payload["chat_overrides"][conversation]["wallpaper"] == "#ece5dd"


def test_rejects_remote_wallpaper_url_and_bad_mode():
    with pytest.raises(HTTPException):
        normalize_appearance(
            {
                "theme_mode": "light",
                "active_theme_id": "default",
                "themes": [
                    {
                        "id": "custom-x",
                        "name": "X",
                        "accent": "#00a884",
                        "bubble_out": "#d9fdd3",
                        "bubble_in": "#ffffff",
                        "wallpaper": "https://evil.example/bg.png",
                    }
                ],
            }
        )
    with pytest.raises(HTTPException):
        normalize_appearance({"theme_mode": "solarized"})


def test_theme_mode_from_preference():
    assert theme_mode_from_preference("DARK") == "dark"
    assert theme_mode_from_preference("system") == "system"
    assert theme_mode_from_preference(None) == "system"
