# OpenKey Protocol Coverage Matrix & Compatibility Expansion Report

> **Snapshot of 2026-12-07.** OpenKey has gained adapters since. Current numbers are in the
> [README](../README.md#is-my-keyboard-supported) and the app's Compatibility page.

This document summarizes OpenKey's full hardware-compatibility architecture after the multi-ecosystem
expansion across **41 researched keyboard, Hall-effect, RGB, and HID ecosystems** (P0, P1, and P2),
including Royal Kludge's new web driver (`drive2.rkgaming.com`).

> **Non-regression rule:** Every previously implemented individual keyboard adapter (`sonix-feature`,
> `sonix-aa55`, `hub-aa55`, `by-tech`, `by-tech-v3`, `dareu-tg`, `sparklink`, `royuan`, `qmk-via`,
> `zmk`, `hmk`, `logitech-hidpp`, `corsair-cue`, `corsair-bragi`, `razer-chroma`, `wooting-rgb`,
> `asus-rog`, `cherry-rgb`, `roccat-vulcan`, `fnatic-streak`, `mountain-everest`, `drunkdeer`,
> `evision`, `rk-classic`, `winbond-lighting`, `semico-lighting`, `hid-lamparray`, etc.) was kept
> untouched and verified with zero regressions.

---

## 1. Before vs. After Compatibility Summary

| Metric                                   | Before Expansion     | After Expansion                                  | Delta                          |
| ---------------------------------------- | -------------------- | ------------------------------------------------ | ------------------------------ |
| Registered WebHID / Serial Adapters      | 37 (36 WebHID + ZMK) | **41** (40 WebHID + ZMK)                         | **+4**                         |
| Device Catalog Entries (`CATALOG`)       | 502                  | **571** (548 unique VID:PIDs)                    | **+69**                        |
| VIA Indexed Keyboards (`via-index.json`) | 2,021                | **2,021**                                        | Maintained                     |
| Linux `udev` Hardware Rules              | 506                  | **569** (0 drift)                                | **+63**                        |
| Built-in Interactive Demo Keyboards      | 28                   | **32**                                           | **+4**                         |
| Royal Kludge SparkLink KB2 HE Models     | 21                   | **27**                                           | **+6** (`drive2.rkgaming.com`) |
| MADLIONS / FGG Hall-Effect Models        | 0 (depends)          | **26**                                           | **+26**                        |
| Zuoya GMK87 LCD Screen Keyboards         | 0                    | **2** (wired + 2.4 GHz)                          | **+2**                         |
| Logitech G-Series Wired RGB Keyboards    | 0 (HID++ only)       | **12**                                           | **+12**                        |
| Alienware RGB Mechanical Keyboards       | 0                    | **2**                                            | **+2**                         |
| Additional Sharkfin ROYUAN OEM Boards    | 0                    | **21**                                           | **+21**                        |
| Procedural Screen Studio Animations      | 47                   | **64** (+17 with wallpapers, GIF and PNG export) | **+17**                        |
| Automated Upstream Audit CLI             | None                 | `pnpm sync:upstream`                             | Added                          |

---

## 2. Royal Kludge New Web Driver (`drive2.rkgaming.com`) Analysis

Live static analysis of `https://drive2.rkgaming.com` (`assets/index-Cq0ERv1u.js`) confirmed:

1. **Same Wire Protocol (`sparklink` KB2):** `0x5C` packet header, additive checksum with seed `53`,
   vendor collection `0xFFA0 / 0x0001`, 64-byte input/output reports, micron-encoded travel (`mm × 1000`).
2. **6 Additional USB PIDs (`1CA2:1601..161B` complete):** `1601`, `1602`, `1603`, `160C`, `160D`, and
   `1618` were added alongside the 21 PIDs from `drive.rkgaming.com`, giving complete coverage across all
   **27 `1CA2:1601..161B`** RK/SparkLink KB2 Hall-effect models.
3. **Additional Screen-Bootloader Safety Blocks:** Commands `13`, `50`, `51`, and `52` (screen DFU /
   flash routines present in `drive2.rkgaming.com`) are now hard-blocked alongside `8..12, 14, 18` in
   `SPARKLINK_FORBIDDEN_CMDS`.
4. **Actuation Scaling Bug Immunity:** OpenKey encodes `globalTouchTravelMm` directly as exact microns
   (`Math.round(mm * 1000)`), completely avoiding the `10 ** decimalPlace` scaling bug that caused
   hyper-sensitive triggers for Linux users on RK's web driver.

---

## 3. New Protocol Adapters Added

| Adapter ID      | Ecosystem / Source (License)                                | Hardware Covered                                                                                     | Capabilities                                                                                                   | Safety Protections                                                                                  |
| --------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `madlions`      | `NasirA1991/madlions-control` (MIT)                         | 26 MADLIONS / FGG HE boards (`VID 0x373B`: MAD60/68 HE, MAD68R, FIRE68, MAG68, Z60/Z68)              | Actuation (`0.05–3.40 mm`), Rapid Trigger, RGB + save, Per-Key RGB, 4-layer keymaps, Win lock, Game mode       | Hard-blocks DFU/calibration/EEPROM wipe (`0x0B`, `0x10`); priority `92` scoped strictly to `0x373B` |
| `gmk87`         | `misaid/gmk87-tauri-app` (MIT)                              | Zuoya GMK87 (`320F:5055` wired, `320F:5088` 2.4 GHz)                                                 | 240×135 RGB565BE LCD screen upload (up to 36 frames), BCD clock sync, 19 underglow RGB effects, Win lock       | Hard-blocks unsafe `PREP_READ` (`0x03`) & `READ_CFG` (`0x05`); u16 LE packet checksum               |
| `logitech-gled` | `MatMoul/g810-led` (GPL-3.0, clean-room facts only)         | 12 wired Logitech G-series (`046D:C32B–C342`: G213, G410, G413, G512, G513, G610, G810, G910, G Pro) | Native RGB effects + Per-Key RGB Pattern Studio + commit packet; leaves `logitech-hidpp` (G915/G815) untouched | Scoped strictly to 12 wired PIDs; never touches firmware/DFU                                        |
| `alienware-rgb` | `BusyBeaverSoftware/k-rgb` (GPL-2.0, clean-room facts only) | Alienware AW410K (`04F2:1968`) & AW510K (`04F2:1830`)                                                | Hardware RGB effects + Per-Key RGB Pattern Studio over 64B HID output/feature reports                          | Scoped strictly to `04F2:1968` & `04F2:1830`                                                        |

---

## 4. Full 41-Ecosystem Audit Status

### P0 — Universal Keyboard Firmware Ecosystems

- **Vial** (`qmk-via` + Vial protocol): **Implemented** — dynamic LZMA definitions, keymaps, layers, macros, tap dance, combos, key overrides, encoders, QMK settings, security unlock.
- **VIA** (`qmk-via` + `via-index.json`, 2,021 indexed boards): **Implemented** — VIA v9–v12, dynamic keymaps, custom menus, RGB, macros, layout options.
- **QMK Firmware** (`qmk-via` + QMK `info.json` import): **Implemented** — keycodes, matrix layout import, Raw HID `0xFF60/0x61`, RGB Matrix, encoders.
- **ZMK** (`zmk` over Web Serial Studio RPC): **Implemented** — wireless/split keyboards, layers, keymap behaviors, Studio unlock flow.

### P0 — Stock-Firmware & Multi-Brand Compatibility

- **Sharkfin / ROYUAN** (`royuan`): **Implemented + Expanded** — `yc500` & `gen2`/`RY5088` RGB, keymaps with Fn layers, macros, Hall-effect actuation & RT (`0xE5`/`0x65`); since December 2026 all 1,221 boards ROYUAN's own web driver lists for these command sets, by device number; plus 21 additional verified USB IDs (MSI STRIKE 700 HE, Cherry MX 8.2 TMR/K5 HE, Trust GXT873/1873, Akko 3098B/5075 V3/5087 V3, VGN Neon75 HE / Epomaker HE75 V2, MonsGeek MG108B, Kysona KM82 HE, VKMS MAG68/75/NB68/VK75/VK99, ABKO AR87G, SPM PL87WA/PL108W).
- **OpenRGB** (`evision`, `razer-chroma`, `corsair-cue`, `corsair-bragi`, `asus-rog`, `cherry-rgb`, `roccat-vulcan`, `fnatic-streak`, `mountain-everest`, `bloody-b820r`, `hyperx-alloy-origins`, `ducky-rgb`, `steelseries-apex`): **Implemented** across 13 dedicated clean-room WebHID adapters.
- **Rangoli / RK Classic & RK Configurator** (`rk-classic`, `by-tech`, `sparklink`, `rk-m87-receiver`): **Implemented** across 78 classic RK boards + BY Tech R75/M87 + 27 SparkLink KB2 HE models.

### P0 — Hall Effect & Magnetic Keyboards

- **MADLIONS Control** (`madlions`): **Implemented** (26 boards, `373B`).
- **libhmk** (`hmk`): **Implemented** (keymaps, per-key actuation, Rapid Trigger, dynamic layout).
- **MonsGeek HE / HallForge / Aether HE** (`royuan` `0xE5`/`0x65`, `drunkdeer`, `sparklink`, `sonix-aa55`, `hub-aa55`, `by-tech-v3`): **Implemented** with read-back verification across MonsGeek, Akko, DrunkDeer, NuPhy HE, RK HE, AJAZZ HE, and Dareu COOL 68 HE.
- **DrunkDeer and NuPhy** (`drunkdeer`, `drunkdeer-classic`, `nuphy-u1`): **Implemented** from the makers' web apps: actuation, Rapid Trigger, key maps, lighting; macros and advanced keys where the keyboard has them.
- **Wooting** (`wooting-rgb` + `qmk-via`): **Implemented** (RGB + direct per-key control; analog input remains OS-level SDK).

### P1 — Major Gaming & Additional Firmware Ecosystems

- **Corsair (`ckb-next`)** → `corsair-cue`, `corsair-bragi` & `corsair-k55-xt` (43 models): **Implemented**.
- **Razer (`OpenRazer`)** → `razer-chroma` (67 models): **Implemented**.
- **Logitech (`Solaar` + `g810-led`)** → `logitech-hidpp` (G915/G815/Lightspeed) + `logitech-gled` (12 wired G-series): **Implemented**.
- **ROCCAT (`Eruption`)** → `roccat-vulcan` (14 models): **Implemented**.
- **Redragon / EVision (`OpenPeripherals` / `k582-control`)** → `evision`: **Implemented**.
- **More boards from OpenRGB** → `cooler-master-v3`, `steelseries-apex3`, `steelseries-apex3-tkl`, `steelseries-apex-og`, `steelseries-m750`, `hyperx-elite-rgb`, `msi-gk30`, `aoc-gk500`, `cougar-700k`, `evga-z`, `das-keyboard-rgb`, `red-square-keyrox`, `lenovo-k500`, `lenovo-k510`, `skyloong-gk104`, `asus-sagaris`, `gaizhonggai`: **Implemented**, lighting only.
- **Alienware (`k-rgb`)** → `alienware-rgb` (AW410K / AW510K): **Implemented**.
- **System76 Launch / SonixQMK / Keychron QMK / Remap**: Supported natively via `qmk-via` (QMK/VIA/Vial).
- **Kaleidoscope (Focus serial)** → `kaleidoscope-focus` (Keyboardio, Dygma): **Implemented** in December 2026, key maps only.
- **TMK, KMK**: no settings channel a browser can use.
- **Kanata**: OS-level key remapper (explicitly NOT classified as onboard firmware configuration).

### P2 — Screens, Controllers & Transport Infrastructure

- **GMK87 Configurator** (`gmk87`): **Implemented** (240×135 RGB565BE LCD, BCD clock, 19 underglow RGB modes, Win lock).
- **Sinowealth Keyboard Tool**: Read-only controller identification only — OpenKey **never** auto-flashes firmware.
- **Transport Stack**: Browser WebHID (`@openkey/hid`), Web Serial (ZMK Studio), Node CLI via `node-hid` (`@openkey/hid-node`), Linux udev rules (`udev/70-openkey.rules` & `udev/install-openkey-udev.sh`), and automated upstream audit (`pnpm sync:upstream`).
