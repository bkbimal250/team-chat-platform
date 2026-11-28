import json
from pathlib import Path

root = Path(__file__).resolve().parents[4]
src = root / "apps/web/web-chat-app/workspace/features/auth/countries.json"
out = root / "apps/mobile/globalchatapp/lib/features/auth/data/dial_countries.dart"
data = json.loads(src.read_text(encoding="utf-8"))
out.parent.mkdir(parents=True, exist_ok=True)
lines = [
    "class DialCountry {",
    "  const DialCountry({required this.code, required this.name, required this.dial});",
    "  final String code;",
    "  final String name;",
    "  final String dial;",
    "}",
    "",
    "const kDialCountries = <DialCountry>[",
]
for country in data:
    name = country["name"].replace("\\", "\\\\").replace("'", "\\'")
    lines.append(
        f"  DialCountry(code: '{country['code']}', name: '{name}', dial: '{country['dial']}'),"
    )
lines.append("];")
lines.append("")
out.write_text("\n".join(lines), encoding="utf-8")
print(f"wrote {len(data)} countries to {out}")
