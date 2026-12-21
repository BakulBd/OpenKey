<h1 align="center">OpenKey</h1>

<p align="center">
  <strong>An open-source, local-first keyboard configurator that runs in your browser.</strong>
</p>

<p align="center">
  <a href="https://openkey-lovat.vercel.app"><img alt="Open the app" src="https://img.shields.io/badge/open-the%20app-6c7cff?style=for-the-badge"></a>
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-2ea44f?style=for-the-badge"></a>
  <img alt="WebHID" src="https://img.shields.io/badge/WebHID-no%20installer-333?style=for-the-badge">
  <img alt="No telemetry" src="https://img.shields.io/badge/telemetry-none-333?style=for-the-badge">
</p>

<p align="center">
  <img src="docs/images/landing.png" alt="OpenKey start page: connect a keyboard, try a demo keyboard or inspect any HID device" width="900">
</p>

OpenKey talks to a keyboard directly over WebHID. There is no installer, no account, no server and no
telemetry: the deployment is static files, and everything you create stays in your browser. Keyboards
are supported through protocol adapters, and OpenKey says exactly what it has verified for each one.

**Live app:** https://openkey-lovat.vercel.app · **Source:** https://github.com/BakulBd/openkey ·
**Try it without hardware:** open the app and click _Try demo_.

> OpenKey configures the AJAZZ AK820 family & FL Esports MK870 (verified on hardware) and supports
> **41 protocol families** across Asia, Europe, and global brands: **AJAZZ** (72+ models incl.
> AK820, AK680 MAX/V2 HE, AK980, ALUX), **Royal Kludge** (RK C87 HE & all 27 SparkLink KB2 HE boards
> across `drive.rkgaming.com` & `drive2.rkgaming.com`, RK R75/M87, 78 classic RK models), **MADLIONS
> / FGG** (26 Hall-effect models: MAD60/68 HE, FIRE68, MAG68, Z60/Z68), **Zuoya GMK87** (240×135 LCD
> & underglow RGB), **Dareu** (COOL 68 HE, COOL 60, 71 TG/HS boards), **AULA**
> (F75/F87/F87S/F99/NOVA75/WIN60 HE), **Akko & MonsGeek** (ROYUAN gen2 HE + 21 Sharkfin OEM models),
> **DrunkDeer & NuPhy HE**, **Corsair** (CUE & Bragi V2), **ASUS ROG / TUF**, **Cherry RGB**,
> **Roccat / Turtle Beach Vulcan**, **Fnatic Streak**, **Mountain Everest**, **Razer**, **Wooting**,
> **Logitech** (HID++ G915/G815 + 12 wired G-series G213–G910), **Alienware** (AW410K/AW510K),
> **SteelSeries**, **EVision**, **HyperX**, **Ducky**, **A4Tech Bloody**, **QMK / VIA / Vial**,
> **ZMK Studio**, **libhmk**, **HID LampArray**, and **AJAZZ mice**. Any other HID device can be
> inspected read-only. OpenKey never flashes firmware or sends factory-reset/bootloader commands.

## Screenshots

All pictures come from the built-in demo keyboards (`pnpm screenshots`), which run the real protocol
code against a firmware simulator, so you can try every screen without hardware.

<table>
  <tr>
    <td width="50%"><img src="docs/images/per-key.png" alt="Per-key colour painting on an AJAZZ AK820 MAX, with the changes listed before they are written"><br><sub><b>Per-key lighting</b>: paint, review, then write once</sub></td>
    <td width="50%"><img src="docs/images/keymap.png" alt="Keymap studio with a key selected and the searchable action list"><br><sub><b>Keymap studio</b>: every layer, undo, diff before apply</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/screen.png" alt="Screen studio previewing a plasma animation for a 128×128 keyboard screen"><br><sub><b>Screen studio</b>: images, GIFs and a gallery for keyboard screens</sub></td>
    <td><img src="docs/images/lighting.png" alt="Hardware lighting effects with colour, brightness, speed and direction"><br><sub><b>Hardware effects</b>: the keyboard's own effects and settings</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/overview.png" alt="Overview page explaining how OpenKey identified the keyboard"><br><sub><b>Detection you can read</b>: what was matched, asked and verified</sub></td>
    <td><img src="docs/images/macros.png" alt="Macro studio with recorded key sequences and delays"><br><sub><b>Macro studio</b>: record, edit delays, bind to a key</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/doctor.png" alt="Connection doctor checking browser, permissions and keyboard interfaces"><br><sub><b>Connection doctor</b>: names the fix when a keyboard will not connect</sub></td>
    <td><img src="docs/images/compatibility.png" alt="Compatibility center listing keyboards by verification state"><br><sub><b>Compatibility center</b>: every model with its evidence</sub></td>
  </tr>
  <tr>
    <td><img src="docs/images/tester.png" alt="Keyboard tester showing pressed keys and chatter detection"><br><sub><b>Keyboard tester</b>: every switch, chatter and rollover</sub></td>
    <td><img src="docs/images/keymap-light.png" alt="Keymap studio in the light theme"><br><sub><b>Light and dark themes</b>, 11 languages, works offline</sub></td>
  </tr>
</table>

## What works today

| Area                                                                                                                        | State                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Flagship: AJAZZ AK820 MAX / MAX PLUS (TFT), `0C45:8009`                                                                     | **Verified on hardware** over USB: detection, handshake, per-key read, and keymap, Fn layer, macros, lighting, per-key colours, screen image and GIF upload, clock and settings writes (owner test 2026-10-11). Each write still asks for confirmation; screen uploads every time. Live per-key preview and default restore remain experimental.                                                                               |
| [AK820 Max Plus (CRS)](docs/protocol/other-families.md#crs-aa55cc33-on-the-ak820-max-plus)                                  | Battery and link status with consent on `1A2C:8FFF` (2.4 GHz) and `1A2C:A036` (USB). Confirm the paired model on shared receivers to try 19 effects and live 82-key RGB. Experimental, awaiting hardware verification.                                                                                                                                                                                                         |
| Other AK820 variants                                                                                                        | Community or research status; see the Compatibility page.                                                                                                                                                                                                                                                                                                                                                                      |
| Royal Kludge SparkLink HE (`1CA2:1601..161B`: 27 models incl. RK C87 HE, C61/C68/C84/C96/C98, X87, M75 HE)                  | **SparkLink KB2** adapter (`drive.rkgaming.com` & `drive2.rkgaming.com`, USB WebHID on Linux/macOS/Windows): per-key & global Hall-effect actuation (`0.05–3.50 mm` encoded in exact microns, avoiding the 10× scaling bug in RK's own web driver), Rapid Trigger, 21 RGB effects, **Per-Key RGB Pattern Studio**, Base + Fn keymaps, `125–8000 Hz` polling rate, and 4 onboard profiles — all verified by read-back.          |
| MADLIONS / FGG Hall-Effect (`373B`: 26 models incl. MAD60/68 HE, MAD68R, FIRE68, MAG68, Z60/Z68)                            | **MADLIONS** adapter (USB WebHID): per-key Hall-effect actuation (`0.05–3.40 mm`), Rapid Trigger, global RGB + persistent save, **Per-Key RGB Pattern Studio**, 4-layer keymaps, Win lock, and Game mode — with hard blocks on DFU/EEPROM-wipe commands.                                                                                                                                                                       |
| Zuoya GMK87 (`320F:5055` wired & `320F:5088` 2.4 GHz)                                                                       | **GMK87** adapter: 240×135 RGB565BE TFT LCD image & animated GIF upload (up to 36 frames, including **57 built-in animated wallpapers** & PNG export), BCD clock sync, 19 underglow RGB effects, and Win lock — blocking unsafe read commands (`0x03`/`0x05`).                                                                                                                                                                 |
| Logitech G-Series Wired RGB (12 models: G213, G410, G413, G512, G513, G610, G810, G910, G Pro) & Alienware AW410K / AW510K  | **Logitech G-LED** & **Alienware RGB** adapters: native hardware RGB effects and **Per-Key RGB Pattern Studio** over USB WebHID, while keeping Logitech HID++ wireless boards (G915/G815) untouched on `logitech-hidpp`.                                                                                                                                                                                                       |
| Dareu COOL 68 (`372E:1083`, BY Tech v3) & 71 Dareu TG/HS boards                                                             | **BY Tech v3** adapter (Dareu COOL 68): 19 hardware RGB effects, per-key RGB + **Per-Key RGB Pattern Studio** (smooth waves, spirals, reactive themes), 3-layer keymaps (Base/FN1/FN2), 16 macro slots, `1000–8000 Hz` polling rate, Win lock, per-key Hall-effect actuation & Rapid Trigger — all read-back verified. Plus **Dareu TG/HS** adapter for 71 wired/wireless models (COOL 60, EK/EM series).                      |
| AJAZZ Web-Driver / Hub AA/55 (72 USB models: AK680 MAX/V2, AK820 MAX HE, AK980, ALUX75, SK98 …)                             | **sonix-aa55** & **hub-aa55** adapters: hardware lighting, per-key colours, Base + Fn keymaps, macros, TFT screen upload, **`1000–8000 Hz` polling rate**, and per-key **Hall-effect actuation, Rapid Trigger & Continuous RT** (`0x17`/`0x27`) with read-back verification.                                                                                                                                                   |
| AULA F75 / F87 / F87S 8K / F99 / F108 Pro / NOVA75 (`0C45:800A` & `05AC:024F`) / WIN60 & WIN68 HE                           | **BY Tech**, **Hub AA/55**, **Sonix Feature**, **Sonix Dongle** & **Winbond** adapters: full wired lighting, per-key RGB, keymaps, macros, 240×135 screens, and **AULA-NOVA75-2** (`05AC:024F`) 2.4 GHz battery, RGB lighting mirror, sleep, key response, Game mode, Win lock & Alt+Tab/Alt+F4 locks.                                                                                                                         |
| [42 built-in ANSI RGB models](docs/protocol/via-profiles.md) from Keychron, Lemokey and NuPhy                               | Connect over USB with matching VIA firmware for automatic layouts, named layers, macro editing, model-specific lighting and supported knobs. Compatible Keychron Max firmware exposes wireless sleep. The K8 HE (3434:0E80) also supports actuation and Rapid Trigger with analog matrix v4. Try every model from **Compatibility**. Simulator-tested, hardware verification pending.                                          |
| QMK / VIA and Vial keyboards (Keychron, GMMK, IDOBAO, KBDfans, MelGeek … 2,021 indexed from VIA)                            | **VIA** adapter: keymap on every layer, knobs, layer keys, macros, QMK lighting and the definition's own **Keyboard menus**, read back after writing (experimental until verified on a physical board). The layout comes from VIA with one click, from the keyboard on **Vial** boards, from a file, or a matrix grid; layout options are applied. Vial boards also get **QMK settings, tap dance, combos and key overrides**. |
| ROYUAN boards (Akko, MonsGeek FUN60/M1 HE, MageGee, AJAZZ AK820/AK600/AKC087/AC081 …)                                       | **ROYUAN** adapter: lighting, keymaps (yc500 & gen2 with read-back), plus **gen2/RY5088 Hall-effect actuation & Rapid Trigger** (`0xE5`/`0x65`).                                                                                                                                                                                                                                                                               |
| DrunkDeer (A75/G60/G65/G75) & NuPhy HE (Air60/Air75/Field75/Halo65 HE) — 36 USB IDs                                         | **DrunkDeer Antler / NuPhyIO U1** adapter: Hall-effect actuation, Rapid Trigger, Continuous RT, RGB & per-key colours with read-back verification.                                                                                                                                                                                                                                                                             |
| Corsair (42 CUE & Bragi V2 models), ASUS ROG / TUF (29 models), Razer (52), Wooting, Logitech, SteelSeries                  | **Experimental** USB RGB & per-key lighting adapters (CUE, Bragi V2, ASUS ROG Aura, openrazer, Wooting RGB, Solaar, SteelSeries Apex) — works with **Per-Key RGB Pattern Studio**!                                                                                                                                                                                                                                             |
| European & Asian Gaming: Cherry RGB (25 models), Roccat / Turtle Beach Vulcan (14), Fnatic Streak (3), Mountain Everest (3) | **Cherry RGB**, **Roccat Vulcan**, **Fnatic Streak**, and **Mountain Everest / Everest 60** WebHID adapters with hardware effects, per-key RGB, and Pattern Studio support.                                                                                                                                                                                                                                                    |
| Royal Kludge RK61, RK68, RK84, RK87, RK100 … (78 models on RK's own list)                                                   | **Classic RK** adapter: lighting effect, colour, brightness, speed and sleep; **key maps and per-key colours** on each model's own layout from RK's key table.                                                                                                                                                                                                                                                                 |
| ZMK keyboards (Corne, Sofle, Lily58 … with ZMK Studio)                                                                      | **ZMK Studio** over USB serial: keymap on every layer, saved and read back; the board's own Studio unlock key is required for changes.                                                                                                                                                                                                                                                                                         |
| libhmk Hall-effect keyboards                                                                                                | **libhmk** adapter: keymaps, per-key actuation point and Rapid Trigger, layout read from the keyboard.                                                                                                                                                                                                                                                                                                                         |
| Any Windows Dynamic Lighting keyboard (HID LampArray)                                                                       | **Experimental** standards-based adapter: the lamp layout is read from the keyboard; per-key and solid colours.                                                                                                                                                                                                                                                                                                                |
| EVision boards (Redragon K552/K556 …), HyperX Alloy Origins, Ducky One 2 RGB, A4Tech Bloody B820R                           | **Experimental** lighting from OpenRGB facts: EVision effects and per-key colours; direct per-key colours on the others.                                                                                                                                                                                                                                                                                                       |
| FL Esports MK870, Pulsar PCMK TKL (Winbond `0416`)                                                                          | **Verified on hardware** (MK870, by its owner): lighting, per-key colours, the base and FN1 (Fn+Tab) key maps (keys, combinations, media keys, macros), 10 on-keyboard macros and restore defaults. **Experimental:** sleep time; the Pulsar PCMK. Owners: [test checklist](docs/FL_ESPORTS_MK870.md).                                                                                                                         |
| AJAZZ mice: AJ139 V2 MC, AJ179                                                                                              | **Mouse settings**: debounce, polling rate, DPI levels, sleep, lift-off, Motion Sync, Angle Snap, lighting, battery, all read back; AJ179 **button mapping and macros** (experimental; the left button stays a click).                                                                                                                                                                                                         |
| Any HID device & 32 Simulated Demos                                                                                         | Read-only inspection with explained verdict, sanitized diagnostic package, offline analysis, and **32 built-in demo keyboards** running the real protocol stack in-browser.                                                                                                                                                                                                                                                    |

Popular keyboards by name (Redragon, Fantech, RK, AULA, Keychron, Akko, MADLIONS, Zuoya GMK87, Wooting, Razer, Logitech, Alienware …):
[docs/MODEL_GUIDE.md](docs/MODEL_GUIDE.md). Full 41-adapter coverage matrix & expansion report:
[docs/PROTOCOL_COVERAGE_MATRIX.md](docs/PROTOCOL_COVERAGE_MATRIX.md). Every hardware revision of a model (one name often ships on
several chips) and the open-source projects found for it: [docs/RESEARCH_INVENTORY.md](docs/RESEARCH_INVENTORY.md).

Keyboard not connecting? Open **Connection doctor** in the app (or run `pnpm openkey doctor`): it checks
the browser, the operating system's permissions and the keyboard's interfaces, and names the fix. Feature-level detail with evidence: [docs/HARDWARE_TEST_MATRIX.md](docs/HARDWARE_TEST_MATRIX.md),
[docs/COMPATIBILITY.md](docs/COMPATIBILITY.md).

## How it works

```text
transport (WebHID) → device discovery (HID collections) → descriptor match → declared probe
(automatic only for identities known to accept it, otherwise after your consent) → family identified?
→ verdict → adapter → capabilities → normalized model → UI
```

- Detection never trusts VID/PID alone: `258A:010C` is used by two unrelated products.
- Every device gets a verdict — verified match, unverified firmware, strong candidate, resembles a
  family, inspection only, unknown … — with reasons, conflicting evidence, what was not observed, and
  the next safe step. A resemblance never unlocks a write: a driver exists only after the device
  answered a family-specific request.
- Every feature has a status (supported, read-only, write-only, fixed, hardware-only, research needed,
  not on this connection, unknown …) and an evidence level (VERIFIED, OBSERVED, INFERRED, HYPOTHESIS,
  UNKNOWN, NOT_TESTED).
- Every write has a safety level, goes through a diff and a confirmation, and is reported as _verified_
  only after it was read back from the device.

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## The app

Keymap studio (staged edits, undo/redo, searchable keycodes, diff before apply) · lighting and per-key
colour · macro studio · screen studio (images, GIFs, rotate, dither, timeline) · backup and restore with
read-back · local profiles · keyboard tester · latency lab (declared vs measured, never inferred) ·
research lab (inspector, protocol trace, report monitor, diagnostics) · compatibility center · command
palette (Ctrl/Cmd+K) · 11 languages · installable PWA that works offline.

Browser requirements: Chrome, Edge, Opera or Brave on Windows, macOS, Linux or ChromeOS for hardware
access; any modern browser (including phones) for the demo, offline analysis and tools. Windows and
macOS need no setup. On Linux the app detects a missing permission and walks you through a one-time
udev rule (downloadable installer you run yourself with `sudo`). Details:
[Windows](docs/PLATFORM_WINDOWS.md) · [macOS](docs/PLATFORM_MACOS.md) · [Linux](docs/PLATFORM_LINUX.md) ·
[browsers](docs/BROWSER_SUPPORT.md).

The screen studio includes a gallery of **47 original seamless animations** generated by OpenKey
across 8 categories (Cute, Nature, Space, Abstract, Cyber, Retro, Festive, Tech), **11 public-domain
GIFs** (with search, category counts, favourites, and one-click _Surprise me_), **16 animated Name
Studio styles**, drag-and-drop image/GIF import, and frame-by-frame playback controls — all rendered
locally before upload.

## Deploy

Static files only: Vercel (`vercel.json`), Netlify and Cloudflare Pages (generated `_headers`), Docker
(`docker build -t openkey . && docker run -p 8080:8080 openkey`, unprivileged nginx) or any web server.
Managed fleets can pre-approve OpenKey for specific keyboards with Chrome/Edge enterprise policies. See
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Privacy

No account, analytics, tracking or cloud storage. Typing is never captured outside the tester while you
run it. Diagnostic packages exclude typing, macros, keymaps and serial numbers. Read
[PRIVACY.md](PRIVACY.md).

## CLI (Linux)

```sh
pnpm openkey doctor                      # why a keyboard does not connect, with the fix
pnpm openkey detect --verbose            # prints the verdict and next safe step
pnpm openkey analyze diagnostics.json    # offline analysis, no device needed
pnpm openkey info [--read-lighting]
pnpm openkey keymap get --layer layer2  # third layer on a multi-layer keyboard
pnpm openkey keymap get --layer "Windows Fn"  # a unique layer name on supported layouts
pnpm openkey settings get               # lists device-specific choices and read source
pnpm openkey keymap set Caps=key:ctrl F12=consumer:mute [--layer fn] --experimental
pnpm openkey rgb set --effect Static --color '#ff0000' --brightness 5 --experimental
pnpm openkey verify per-key --experimental   # guided hardware verification with read-back
pnpm openkey backup backup.json
pnpm openkey restore backup.json --dry-run
pnpm openkey polling        # measured report cadence
```

`openak820` remains an alias. The CLI applies the same write policy as the web app: writes that are not
yet verified on hardware need `--experimental`, every write asks for confirmation (or `--yes`) and
backs up first. Handshakes for identities that are not known to accept them need
`--allow-probe <adapter>`.

## Development

```sh
pnpm install
pnpm dev        # http://localhost:5173
pnpm test       # no hardware needed: simulators, fixtures, mock HID with fault injection
pnpm lint && pnpm typecheck
pnpm build      # static site in apps/web/dist + CLI
pnpm e2e        # browser smoke test of the build with production headers
pnpm e2e:devices # open every simulator, check its editors and review a backup
pnpm check:release # run all checks above, including formatting and the production build
```

See the [release and deployment checks](docs/DEPLOYMENT.md) for Chrome requirements, static hosting,
Docker and physical keyboard verification.

Repository: `packages/` (core, hid, hid-node, protocols, devices, tft), `apps/web`, `tools/` (cli,
inspector, probe, packet-diff, capture, e2e), `devices/`, `fixtures/`, `re/` (raw evidence), `tests/`,
`docs/`.

## Contributing

Add a keyboard: [docs/CONTRIBUTING_KEYBOARDS.md](docs/CONTRIBUTING_KEYBOARDS.md) · write an adapter:
[docs/ADAPTER_GUIDE.md](docs/ADAPTER_GUIDE.md) · safety rules: [docs/SAFETY_INVARIANTS.md](docs/SAFETY_INVARIANTS.md) ·
reference keyboard: [docs/AK820_INVESTIGATION.md](docs/AK820_INVESTIGATION.md) · decisions:
[docs/ARCHITECTURE_DECISION.md](docs/ARCHITECTURE_DECISION.md) · code and translations:
[CONTRIBUTING.md](CONTRIBUTING.md) · research: [docs/PROTOCOL_RESEARCH.md](docs/PROTOCOL_RESEARCH.md) ·
plan: [docs/ROADMAP.md](docs/ROADMAP.md) · security: [SECURITY.md](SECURITY.md).

If OpenKey is useful to you, a star on GitHub helps others find it.

## License

MIT ([LICENSE](LICENSE), [THIRD_PARTY.md](THIRD_PARTY.md), [docs/LICENSE_NOTES.md](docs/LICENSE_NOTES.md)).
Not affiliated with AJAZZ, AULA or any keyboard brand; names are trademarks of their owners. OpenKey does
not distribute proprietary firmware or driver binaries.
