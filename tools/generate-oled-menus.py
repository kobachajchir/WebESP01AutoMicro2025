"""Generate the OLED simulator's menu graph from F4's static declarations."""
import argparse
import json
import re
from pathlib import Path

WEB = Path(__file__).resolve().parents[1]
F4 = WEB.parents[1] / "FirmwareF4"
DESTINATION = WEB / "src/features/oledLibrary/firmwareMenus.ts"


def build(source):
    rows = {}
    for name, body in re.findall(r'\bMenuItem\s+(\w+)\[\]\s*=\s*\{(.*?)^\s*\};', source, re.M | re.S):
        rows[name] = []
        for fields in re.findall(r'\{\s*("(?:\\.|[^"\\])*"(?:[^{}])*?)\}', body):
            fields = re.split(r',\s*(?=(?:[^"]*"[^"]*")*[^"]*$)', fields)
            if len(fields) < 8:
                raise ValueError(f"Fila incompleta en {name}: {fields}")
            label = json.loads(fields[0].strip())
            action, submenu, icon, _, _, guard, code = (value.strip() for value in fields[1:8])
            label_fn = fields[9].strip() if len(fields) > 9 else "NULL"
            rows[name].append([
                label, code.removeprefix("SCREEN_CODE_"),
                "" if submenu == "NULL" else submenu.removeprefix("&"),
                "" if icon == "NULL" else icon,
                "" if guard == "NULL" else guard.removeprefix("MenuItem_"),
                "" if action == "NULL" else action,
                "" if label_fn == "NULL" else label_fn.removeprefix("MenuName_"),
            ])

    menus = {}
    for name, body in re.findall(r'\bSubMenu\s+(\w+)\s*=\s*\{(.*?)\};', source, re.S):
        menu = re.search(r'\.name\s*=\s*"([^"]+)"', body)
        items = re.search(r'\.items\s*=\s*(\w+)', body)
        code = re.search(r'\.screen_code\s*=\s*SCREEN_CODE_(\w+)', body)
        if not (menu and items and code):
            raise ValueError(f"Menú F4 incompleto: {name}")
        menus[name] = [menu[1], code[1], rows[items[1]]]

    if "mainMenu" not in menus or len(menus) != len(rows):
        raise ValueError(f"Se declararon {len(menus)} menús y {len(rows)} listas, revisá el extractor")
    return menus


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    source = (F4 / "Core/Src/menu_definition.c").read_text(encoding="utf-8")
    menus = build(source)
    generated = "// Generado por tools/generate-oled-menus.py.\nexport default {\n" + ",\n".join(
        f"  {json.dumps(key)}: {json.dumps(value, ensure_ascii=False, separators=(',', ':'))}"
        for key, value in menus.items()
    ) + "\n} as const;\n"
    if args.check:
        if DESTINATION.read_text(encoding="utf-8") != generated:
            raise SystemExit("El árbol OLED no coincide con menu_definition.c")
    else:
        DESTINATION.parent.mkdir(parents=True, exist_ok=True)
        DESTINATION.write_text(generated, encoding="utf-8")
    print(f"{len(menus)} menús de F4")
