"""Extract hardware facts from three pinned, local manufacturer QMK checkouts.

python3 tools/via-profiles/generate.py /path/to/keychron-qmk /path/to/nuphy-qmk /path/to/keychron-he
Every RGB variant with a VIA keymap is considered. It joins auto-configuration only when the
firmware layout, the VIA JSON and the factory keymap agree on the board (see extract()).
"""
import json
import re
import subprocess
import sys
from math import cos, pi, radians, sin
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
KC_REV = "666862cb8123b64a6b96718d739c6203ad99031f"
HE_REV = "57e682caa0a821e6de1b589e6f983f266151ab02"
NU_REV = "f1856912d603800eaca227ae2e1c5c8548fdf261"
# The two vendor sources disagree about these boards, so neither one is trusted.
DISAGREE = {
    "Keychron k17_pro/ansi_encoder/rgb",  # two switches at other matrix positions
    "Keychron v1_max/iso_encoder",  # VIA puts the knob on the Esc switch
    "Keychron v6_max/ansi_encoder",  # two switches at other matrix positions
}


# Sold with 0.01 mm steps up to 3.35 mm, while this firmware counts in 0.1 mm. The layout and VIA
# features are usable, but its travel units are not settled, so OpenKey offers no magnetic controls.
UNSETTLED_TRAVEL = {"Lemokey p3_he/ansi"}


class Skip(Exception):
    """The vendor published only one of the sources."""


# Only the Windows base layer is used for physical legends. The driver reads the
# actual assignments (including all other layers) from connected firmware.
USAGES = {}
for start, names in [
    (4, list("ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890")),
    (40, "ENT ESC BSPC TAB SPC MINS EQL LBRC RBRC BSLS NUHS SCLN QUOT GRV COMM DOT SLSH CAPS".split()),
    (58, [f"F{i}" for i in range(1, 13)]),
    (70, "PSCR SCRL PAUS INS HOME PGUP DEL END PGDN RGHT LEFT DOWN UP NUM PSLS PAST PMNS PPLS PENT P1 P2 P3 P4 P5 P6 P7 P8 P9 P0 PDOT".split()),
    (100, ["NUBS"]), (101, ["APP"]), (104, [f"F{i}" for i in range(13, 25)]),
    (135, [f"INT{i}" for i in range(1, 6)]),
    (224, "LCTL LSFT LALT LGUI RCTL RSFT RALT RGUI".split()),
]:
    USAGES.update({f"KC_{n}": i for i, n in enumerate(names, start)})
for alias, target in dict(RIGHT="RGHT", PAUSE="PAUS", LCMD="LGUI", LWIN="LGUI", RWIN="RGUI").items():
    USAGES["KC_" + alias] = USAGES["KC_" + target]
USAGES.update(KC_MUTE="Mute", RGB_MOD="RGB", UG_NEXT="RGB", WIN_LOCK="Lock", KC_LOCK="Lock", KC_CTANA="Voice",
              WIN_PRTA="Print", MAC_PRTA="Print", _______="▽")
USAGES.update({f"MC_{i}": f"M{i+1}" for i in range(6)})


def read(path):
    text = path.read_text(encoding="utf-8-sig")
    text = re.sub(r"(?m)^\s*//.*|\s+//[^\n]*", "", text)
    # QMK's own reader accepts a missing comma between two lines (K3 Max, K5 Max).
    text = re.sub(r"([}\]])(\s*\n\s*)(?=[\"{\[])", r"\1,\2", text)
    return json.loads(re.sub(r",\s*(?=[]}])", "", text))


def layers(brand, name, source, variant, info, keymap):
    count = info.get("dynamic_keymap", {}).get("layer_count", 4)
    for path in [variant / "config.h", keymap / "rules.mk"]:
        if path.is_file():
            m = re.search(r"DYNAMIC_KEYMAP_LAYER_COUNT[=\s]+(\d+)", path.read_text())
            if m:
                count = int(m[1])
    if brand == "NuPhy":
        if name in ("air60_v2", "halo65_v2"):
            labels = ["Mac", "Mac Fn1", "Mac Fn2", "Windows", "Windows Fn1", "Windows Fn2"]
        else:
            labels = ["Mac", "Mac Fn", "Windows", "Windows Fn"]
        base = str(labels.index("Windows"))
    else:
        base = "WIN_BASE" if re.search(r"^\s*\[WIN_BASE\]\s*=\s*LAYOUT", source, re.M) else "BASE"
        keys = re.findall(r"^\s*\[(\w+)\]\s*=\s*LAYOUT\w*\s*\(", source, re.M)
        labels = [k.replace("_BASE", "").strip("_").replace("_", " ").title()
                  .replace("Win", "Windows") for k in keys]
    assert len(labels) <= count, (name, labels, count)
    return base, labels + [f"L{i}" for i in range(len(labels), count)]


def kle(via):
    """VIA's Keyboard Layout Editor rows: position -> (x, y, w, h, angle about the key's centre)."""
    keys = {}
    x = y = rx = ry = angle = 0
    w = h = 1
    for row in via["layouts"]["keymap"]:
        for item in row:
            if isinstance(item, dict):
                angle = item.get("r", angle)
                if "rx" in item or "ry" in item:
                    rx, ry = item.get("rx", rx), item.get("ry", ry)
                    x, y = rx, ry
                x, y = x + item.get("x", 0), y + item.get("y", 0)
                w, h = item.get("w", w), item.get("h", h)
                continue
            pos = re.match(r"\s*(\d+)\s*,\s*(\d+)", item)
            if pos:
                turn = radians(angle)
                dx, dy = x + w / 2 - rx, y + h / 2 - ry
                keys[int(pos[1]), int(pos[2])] = (
                    round(rx + dx * cos(turn) - dy * sin(turn) - w / 2, 3),
                    round(ry + dx * sin(turn) + dy * cos(turn) - h / 2, 3), w, h, angle)
            x += w
            w = h = 1
        x, y = rx, y + 1
    return keys


def corners(x, y, w, h, angle=0):
    turn = radians(angle)
    return [(x + w / 2 + a * w / 2 * cos(turn) - b * h / 2 * sin(turn),
             y + h / 2 + a * w / 2 * sin(turn) + b * h / 2 * cos(turn))
            for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]


def overlaps(boxes):
    """Separating axis test for every pair. The vendor's angled drawings touch by up to 0.11 keys."""
    def apart(p, q, turn, slack):
        def span(points):
            values = [a * cos(turn) + b * sin(turn) for a, b in points]
            return min(values), max(values)
        (a, b), (c, d) = span(p), span(q)
        return b <= c + slack or d <= a + slack

    shapes = [(corners(*box), radians(box[4]) if len(box) > 4 else 0) for box in boxes]
    return any(not any(apart(p, q, t, .12 if s or u else .03) for t in (s, s + pi / 2, u, u + pi / 2))
               for i, (p, s) in enumerate(shapes) for q, u in shapes[:i])


# QK_KB starts at 0x7E00. Entries below are explicitly reviewed assignments.
# Leave firmware update, reset, pairing, transport changes and tests unassignable.
def vendor_keys(brand, model, variant, via):
    options = [item["name"].lower().replace("\n", " ") for item in via["customKeycodes"]]
    result = {}

    def add(offset, expected, label):
        if offset < len(options) and options[offset] == expected:
            result[offset] = label

    if brand == "NuPhy":
        source = (variant / "ansi.h").read_text()
        members = source.split("RF_DFU = QK_KB_0,", 1)[1].split("};", 1)[0]
        codes = ["RF_DFU"] + [s.strip() for s in members.split(",") if s.strip()]
        assert options[codes.index("DEV_RESET")] == "dev reset"
        labels = {
            "MAC_TASK": ("mac task", "Mission Control"),
            "MAC_SEARCH": ("mac search", "Spotlight"),
            "MAC_VOICE": ("mac voice", "Mac voice input"),
            "BAT_SHOW": ("bat show", "Show battery level"),
        }
        for part in ("SIDE", "LOGO"):
            for code, name, label in [
                ("VAI", "light+", "brightness +"), ("VAD", "light-", "brightness −"),
                ("MOD", "mode", "mode"), ("HUI", "color", "color"),
                ("MOD_A", "mode_a", "mode A"), ("MOD_B", "mode_b", "mode B"),
                ("SPI", "fast", "speed +"), ("SPD", "slow", "speed −"),
            ]:
                labels[f"{part}_{code}"] = (part.lower() + " " + name, part.title() + " light " + label)
        for symbol, (expected, label) in labels.items():
            if symbol in codes:
                add(codes.index(symbol), expected, label)
    else:
        if brand == "Lemokey":
            modifiers, task, battery = 5, 0, 13
        elif model.name.endswith(("_max", "_he")):
            modifiers, task, battery = 0, 6, 15
        else:
            header = (model / (model.name + ".h")).read_text()
            modifiers = int(re.search(r"define USER_START QK_KB_(\d+)", header)[1])
            task, battery = modifiers + 4, modifiers + 12
        for i, name in enumerate(["Left Option", "Right Option", "Left Cmd", "Right Cmd"]):
            add(modifiers + i, name.lower(), name)
        add(task, "task view", "Task View")
        add(task + 1, "file explorer", "File Explorer")
        add(battery, "battery level", "Show battery level")
        if brand == "Keychron":
            add(task + 2, "screen shot", "Screenshot")
            add(task + 4, "siri", "Siri")
    return result


def extract(root, path, brand, layouts, effects, actions):
    model = root / path.split("/")[0]
    variant = root / path
    info = {}
    for f in dict.fromkeys([model / "info.json", variant.parent / "info.json",
                            variant / "info.json", variant / "keyboard.json"]):
        if f.is_file():
            for key, value in read(f).items():
                if isinstance(value, dict):
                    info.setdefault(key, {}).update(value)
                else:
                    info[key] = value
    vid, pid = [int(info["usb"][k], 16) for k in ("vid", "pid")]
    candidates = [f for f in sorted(model.glob("**/*.json"))
                  if "via" in f.parts or ("via_json" in str(f)
                  and "white" not in f.name.lower() and "non" not in f.name.lower())]
    via = next((v for v in map(read, candidates) if int(v["productId"], 16) == pid), None)
    if via is None:
        raise Skip(f"no VIA JSON for {vid:04X}:{pid:04X}")
    assert int(via["vendorId"], 16) == vid
    rows, cols = [via["matrix"][k] for k in ("rows", "cols")]
    assert [len(info["matrix_pins"][k]) for k in ("rows", "cols")] == [rows, cols]
    hall_effect = model.name.endswith("_he")
    keymap = variant / "keymaps" / (brand.lower() if hall_effect else "via")
    if hall_effect:
        assert "VIA_ENABLE = yes" in (keymap / "rules.mk").read_text()
        assert "common/analog_matrix/analog_matrix.mk" in (model / "rules.mk").read_text()
    source = re.sub(r"//.*", "", (keymap / "keymap.c").read_text())
    base, labels = layers(brand, model.name, source, variant, info, keymap)
    m = re.search(r"\[" + base + r"\]\s*=\s*(LAYOUT\w*)\s*\(((?:[^()]|\([^()]*\))*)\)", source)
    layout = info["layouts"][m[1]]["layout"]
    codes = [s.strip() for s in m[2].split(",") if s.strip()]
    assert len(codes) == len(layout)
    positions, encoders = set(), []
    for row in via["layouts"]["keymap"]:
        for item in row:
            if not isinstance(item, str):
                continue
            pos = re.match(r"\s*(\d+)\s*,\s*(\d+)", item)
            if pos:
                r, c = int(pos[1]), int(pos[2])
                positions.add((r, c))
                if "e0" in item.lower():
                    encoders.append(r * cols + c)
    assert len(encoders) == int("ENCODER_CCW_CW" in source)
    boxes = {tuple(k["matrix"]): tuple(k.get(p, 1) for p in "xywh") for k in layout}
    drawn = kle(via)
    # A knob without a switch still needs a position in VIA's file. Slot -1 marks it here.
    knob = None
    if encoders and positions - boxes.keys() == {divmod(encoders[0], cols)}:
        knob = divmod(encoders[0], cols)
        positions.remove(knob)
        encoders = [-1]
    assert boxes.keys() == positions
    if knob or any(box[4] for box in drawn.values()) or overlaps(list(boxes.values())):
        # Firmware files flatten angled keys, and some misplace the ISO Enter key. VIA draws both.
        boxes = drawn
        assert not overlaps(list(boxes.values()))
    # Some knobs sit above y=0. Preserve the relative geometry with a visible origin.
    points = [p for box in boxes.values() for p in corners(*box)]
    left, top = min(p[0] for p in points), min(p[1] for p in points)
    keys = []

    def place(slot, legend, x, y, w, h, angle=0):
        assert w > 0 and h > 0
        x, y = round(x - left, 3), round(y - top, 3)
        x, y = [int(v) if v == int(v) else v for v in (x, y)]
        keys.append([slot, legend, x, y, w, h] + ([angle] if angle else []))

    for key, code in zip(layout, codes):
        r, c = key["matrix"]
        assert 0 <= r < rows and 0 <= c < cols
        legend = "Fn" if code.startswith("MO(") or re.fullmatch(r"FN\d?_WIN", code) else USAGES[code]
        place(r * cols + c, legend, *boxes[r, c])
    if knob:
        place(-1, "Knob", *boxes[knob])
    # Every full board has A and Space. A numpad has 7 and 0.
    assert any(pair <= {key[1] for key in keys} for pair in ({4, 44}, {95, 98}))
    menus = [it["options"] for menu in via["menus"] if isinstance(menu, dict)
                for sub in menu["content"] for it in sub["content"]
                if it.get("content", [])[1:] == [3, 2]]
    if not menus:
        raise Skip("VIA JSON lists no RGB effects")
    options, = menus
    names = []
    for i, opt in enumerate(options):
        if isinstance(opt, list):
            assert opt[1] == i
            opt = opt[0]
        names.append(opt.replace("_", " ").strip())
    if names not in effects:
        effects.append(names)
    if keys not in layouts:
        layouts.append(keys)
    launcher = brand == "Keychron" and model.name.endswith("_max")
    if launcher:
        rules = (model / "rules.mk").read_text()
        assert "common/keychron_common.mk" in rules and "common/wireless/wireless.mk" in rules
    keys_by_offset = vendor_keys(brand, model, variant, via)
    if keys_by_offset not in actions:
        actions.append(keys_by_offset)
    name = info["keyboard_name"].removeprefix(brand + " ")
    for part, suffix in [("_se", " SE"), ("iso", " ISO"), ("jis", " JIS")]:
        if part in path.split("/")[1] and not name.endswith(suffix):
            name += suffix
    return dict(actions=actions.index(keys_by_offset), brand=brand, model=name, hallEffect=hall_effect,
                magnetic=hall_effect and brand + " " + path not in UNSETTLED_TRAVEL,
                vendorId=vid, productId=pid, rows=rows, cols=cols, keys=len(codes),
                encoderSlot=encoders[0] if encoders else None, layers=labels,
                layout=layouts.index(keys), effects=effects.index(names), launcher=launcher)


def write_rules(profiles):
    rule_path = ROOT / "udev/70-openkey.rules"
    installer = ROOT / "udev/install-openkey-udev.sh"
    previous = rule_path.read_text()
    marker = "\n# Built-in QMK/VIA profiles (USB)\n"
    prefix, _, block = previous.partition(marker)
    end = "# End of built-in QMK/VIA profiles\n"
    suffix = block.partition(end)[2]
    rules = prefix + marker
    for p in profiles:
        rules += (f'SUBSYSTEM=="hidraw", ATTRS{{idVendor}}=="{p["vendorId"]:04x}", '
                  f'ATTRS{{idProduct}}=="{p["productId"]:04x}", MODE="0660", GROUP="plugdev", TAG+="uaccess"\n')
    rules += end + suffix
    script = installer.read_text()
    assert previous in script
    installer.write_text(script.replace(previous, rules))
    rule_path.write_text(rules)


def generate(kc, nu, he):
    for repo, rev in [(kc, KC_REV), (nu, NU_REV), (he, HE_REV)]:
        assert subprocess.check_output(["git", "-C", repo, "rev-parse", "HEAD"], text=True).strip() == rev
    layouts, effects, profiles, actions = [], [], [], []
    for repo, brand, folder in [(kc, "Keychron", "via"), (kc, "Lemokey", "via"), (nu, "NuPhy", "via"),
                                (he, "Keychron", "keychron"), (he, "Lemokey", "lemokey")]:
        root = repo / "keyboards" / brand.lower()
        for keymap in sorted(root.glob("*/**/keymaps/" + folder), key=natural):
            path = str(keymap.parent.parent.relative_to(root))
            if repo == he and "_he/" not in path or re.search("white|lightless", path):
                continue
            try:
                if brand + " " + path in DISAGREE:
                    raise Skip("firmware and VIA disagree")
                profile = extract(root, path, brand, layouts, effects, actions)
            except Skip as reason:
                print(f"skipped {brand} {path}: {reason}")
                continue
            if any(p["model"] == profile["model"] and p["brand"] == brand for p in profiles):
                assert profile["encoderSlot"] is not None
                profile["model"] += " Knob"
            profiles.append(profile)
    write_tables(profiles, layouts, effects, actions)


def natural(path):
    return [int(t) if t.isdigit() else t for t in re.split(r"(\d+)", str(path))]


def write_tables(profiles, layouts, effects, actions):
    assert len({(p["vendorId"], p["productId"]) for p in profiles}) == len(profiles)
    write_rules(profiles)
    for filename, records in [("packages/devices/src/via-profiles.json", profiles),
                              ("packages/protocols/src/families/via/board-layouts.json", layouts),
                              ("packages/protocols/src/families/via/board-actions.json", actions),
                              ("packages/protocols/src/families/via/board-effects.json", effects)]:
        lines = [json.dumps(record, separators=(",", ":"), ensure_ascii=False) for record in records]
        (ROOT / filename).write_text("[\n" + ",\n".join(lines) + "\n]\n")
    print(f"{len(profiles)} boards, {len(layouts)} distinct layouts, {len(effects)} effect lists")


if __name__ == "__main__":
    if not __debug__ or len(sys.argv) != 4:
        raise SystemExit(__doc__)
    generate(*map(Path, sys.argv[1:]))
