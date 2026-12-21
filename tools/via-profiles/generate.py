"""Extract hardware facts from three pinned, local manufacturer QMK checkouts.

python3 tools/via-profiles/generate.py /path/to/keychron-qmk /path/to/nuphy-qmk /path/to/keychron-he
Only the reviewed ANSI RGB variants below may participate in auto-configuration.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
KC_REV = "666862cb8123b64a6b96718d739c6203ad99031f"
HE_REV = "57e682caa0a821e6de1b589e6f983f266151ab02"
NU_REV = "f1856912d603800eaca227ae2e1c5c8548fdf261"
KEYCHRON = """
k1_max/ansi/rgb k1_pro/ansi/rgb k2_max/ansi/rgb k2_pro/ansi/rgb k3_pro/ansi/rgb
k4_pro/ansi/rgb k5_pro/ansi/rgb k7_max/ansi/rgb k8_max/ansi/rgb k8_pro/ansi/rgb
k10_max/ansi/rgb k10_pro/ansi/rgb k12_pro/ansi/rgb k13_max/ansi/rgb k14_pro/ansi/rgb
k17_max/ansi_encoder/rgb q1_max/ansi_encoder q1_pro/ansi_knob q2_max/ansi_encoder
q2_pro/ansi_encoder q3_max/ansi_encoder q3_pro/ansi_encoder q4_pro/ansi
q5_max/ansi_encoder q5_pro/ansi_encoder q6_max/ansi_encoder q6_pro/ansi_encoder
q65_max/ansi_encoder v1_max/ansi_encoder v2_max/ansi_encoder v3_max/ansi_encoder
v4_max/ansi v5_max/ansi_encoder
""".split()
LEMOKEY = ["l3/ansi", "p1_pro/ansi_encoder"]
NUPHY = """
air60_v2/ansi air75_v2/ansi air96_v2/ansi gem80/ansi halo65_v2/ansi halo96_v2/ansi
""".split()

# Only the Windows base layer is used for physical legends. The driver reads the
# actual assignments (including all other layers) from connected firmware.
USAGES = {}
for start, names in [
    (4, list("ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890")),
    (40, "ENT ESC BSPC TAB SPC MINS EQL LBRC RBRC BSLS NUHS SCLN QUOT GRV COMM DOT SLSH CAPS".split()),
    (58, [f"F{i}" for i in range(1, 13)]),
    (70, "PSCR SCRL PAUS INS HOME PGUP DEL END PGDN RGHT LEFT DOWN UP NUM PSLS PAST PMNS PPLS PENT P1 P2 P3 P4 P5 P6 P7 P8 P9 P0 PDOT".split()),
    (101, ["APP"]), (104, ["F13", "F14", "F15"]),
    (224, "LCTL LSFT LALT LGUI RCTL RSFT RALT RGUI".split()),
]:
    USAGES.update({f"KC_{n}": i for i, n in enumerate(names, start)})
for alias, target in dict(RIGHT="RGHT", PAUSE="PAUS", LCMD="LGUI", LWIN="LGUI", RWIN="RGUI").items():
    USAGES["KC_" + alias] = USAGES["KC_" + target]
USAGES.update(KC_MUTE="Mute", RGB_MOD="RGB", UG_NEXT="RGB", WIN_LOCK="Lock", KC_CTANA="Voice",
              WIN_PRTA="Print", MAC_PRTA="Print", _______="▽")
USAGES.update({f"MC_{i}": f"M{i+1}" for i in range(6)})


def read(path):
    text = path.read_text(encoding="utf-8-sig")
    text = re.sub(r"(?m)^\s*//.*|\s+//[^\n]*", "", text)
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
        base = "BASE" if brand == "Lemokey" else "WIN_BASE"
        keys = re.findall(r"^\s*\[(\w+)\]\s*=\s*LAYOUT\w*\s*\(", source, re.M)
        labels = [k.replace("_BASE", "").strip("_").replace("_", " ").title()
                  .replace("Win", "Windows") for k in keys]
    assert len(labels) <= count, (name, labels, count)
    return base, labels + [f"L{i}" for i in range(len(labels), count)]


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
        elif model.name.endswith("_max") or model.name == "k8_he":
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
                  if "via" in f.parts or ("via_json" in str(f) and "ansi" in f.name.lower()
                  and "white" not in f.name.lower() and "non" not in f.name.lower())]
    via = next(v for v in map(read, candidates) if int(v["productId"], 16) == pid)
    assert int(via["vendorId"], 16) == vid
    rows, cols = [via["matrix"][k] for k in ("rows", "cols")]
    assert [len(info["matrix_pins"][k]) for k in ("rows", "cols")] == [rows, cols]
    keymap = variant / "keymaps" / ("keychron" if model.name == "k8_he" else "via")
    if model.name == "k8_he":
        assert "VIA_ENABLE = yes" in (keymap / "rules.mk").read_text()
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
    assert len(positions) == len(layout)
    # Some knobs sit above y=0. Preserve the relative geometry with a visible origin.
    left = min(k["x"] for k in layout)
    top = min(k["y"] for k in layout)
    keys = []
    for key, code in zip(layout, codes):
        r, c = key["matrix"]
        positions.remove((r, c))
        assert 0 <= r < rows and 0 <= c < cols
        x, y, w, h = [key.get(k, 1) for k in "xywh"]
        x, y = x - left, y - top
        assert w > 0 and h > 0
        for _, _, a, b, u, v in keys:
            assert x + w <= a + .001 or a + u <= x + .001 or y + h <= b + .001 or b + v <= y + .001
        legend = "Fn" if code.startswith("MO(") or code == "FN_WIN" else USAGES[code]
        keys.append([r * cols + c, legend, x, y, w, h])
    assert {4, 44} <= {key[1] for key in keys}
    options, = [it["options"] for menu in via["menus"] if isinstance(menu, dict)
                for sub in menu["content"] for it in sub["content"]
                if it.get("content", [])[1:] == [3, 2]]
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
    return dict(actions=actions.index(keys_by_offset), brand=brand, model=info["keyboard_name"].removeprefix(brand + " "),
                vendorId=vid, productId=pid, rows=rows, cols=cols, keys=len(keys),
                encoderSlot=encoders[0] if encoders else None, layers=labels,
                layout=layouts.index(keys), effects=effects.index(names), launcher=launcher)


def write_rules(profiles):
    rule_path = ROOT / "udev/70-openkey.rules"
    installer = ROOT / "udev/install-openkey-udev.sh"
    previous = rule_path.read_text()
    marker = "\n# Built-in QMK/VIA profiles (ANSI RGB, USB)\n"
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
    for root, brand, variants in [(kc, "Keychron", KEYCHRON), (kc, "Lemokey", LEMOKEY), (nu, "NuPhy", NUPHY),
                                  (he, "Keychron", ["k8_he/ansi"])]:
        for path in variants:
            profiles.append(extract(root / "keyboards" / brand.lower(), path, brand, layouts, effects, actions))
    write_tables(profiles, layouts, effects, actions)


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
