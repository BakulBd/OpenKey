# Compatibility matrix

> The searchable, always-current version is the **Compatibility** page in the app; device states come
> from `packages/devices/src/catalog.ts`. This page documents per-transport details.

The [built-in USB layouts](protocol/via-profiles.md) cover 157 RGB keyboards from Keychron, Lemokey and
NuPhy in ANSI, ISO and JIS versions. The table includes USB IDs, layer counts, encoder support,
wireless sleep and magnetic settings. These profiles are simulator-tested and await physical verification.

The [Keychron and Lemokey HE boards](protocol/via-profiles.md#keychron-and-lemokey-he) (34 variants) use
VIA for standard editing and Keychron Launcher analog v4 for per-key actuation and Rapid Trigger.
Each protocol must answer independently over USB.

For the [CRS receiver](protocol/other-families.md#crs-aa55cc33-on-the-ak820-max-plus), check the
paired model before choosing the AK820 lighting profile. The receiver alone identifies no layout.

Legend: ✅ confirmed on hardware · 🟦 implemented from official code, not yet
hardware-tested · 🟨 community-documented / experimental · ⬜ not available on this model/link · ❔ unknown.
"Read" columns say whether the keyboard can report the setting (the Windows-protocol firmware is write-only
for most settings; OpenKey then shows what it last wrote).

| Device                                         | VID             | PID             | Firmware             | Protocol                      | USB                                   | 2.4 GHz                                | BT                           | Device info        | Keymap / Fn             | RGB             | Per-key RGB        | Macros        | TFT                                   | Settings                              |
| ---------------------------------------------- | --------------- | --------------- | -------------------- | ----------------------------- | ------------------------------------- | -------------------------------------- | ---------------------------- | ------------------ | ----------------------- | --------------- | ------------------ | ------------- | ------------------------------------- | ------------------------------------- |
| AK820 MAX / MAX PLUS TFT ("AK820 MAX")         | 0x0C45          | 0x8009 (0x800A) | 1.07 (bcdDevice)     | sonix-feature                 | ✅ detection, handshake, per-key read | 🟨 receiver protocol known, not tested | ⬜ (official: not supported) | ✅ USB identity    | ✅ write (read: mirror) | ✅ write        | ✅ read · ✅ write | ✅ write      | ✅ image/GIF/clock                    | ✅ sleep, key response, Win/Alt locks |
| AK820 Pro, Windows-protocol firmware ("AK820") | 0x0C45          | 0x8009 / 0x800A | ❔                   | sonix-feature                 | 🟦                                    | 🟨                                     | ⬜                           | 🟦                 | 🟦                      | 🟦              | 🟦                 | 🟦            | 🟦 (≤140 frames)                      | 🟦                                    |
| AK820 Pro, online-driver firmware ("AK820")    | 0x0C45          | 0x8009          | ❔ (reports its own) | sonix-aa55                    | 🟦                                    | ❔                                     | ⬜                           | 🟦 read            | 🟦 read/write           | 🟦 read/write   | 🟦 read/write      | 🟦 read/write | 🟨 experimental                       | 🟦 game mode, sleep                   |
| AK820 MAX HE (NACODEX)                         | 0x0C45          | 0x80B1          | ❔                   | sonix-aa55 (descriptor match) | 🟨                                    | ❔                                     | ❔                           | 🟨                 | 🟨                      | 🟨              | 🟨                 | 🟨            | ❔                                    | 🟨                                    |
| AK820 2.4 GHz receiver                         | 0x0C45 / 0x05AC | 0xFDFD / 0x024F | ❔                   | sonix-dongle                  | ⬜                                    | 🟨 detection + ping                    | ⬜                           | 🟨                 | ⬜                      | 🟨 experimental | ⬜                 | ⬜            | ⬜ (official: no screen over 2.4 GHz) | ⬜                                    |
| AK820 Max Plus, CRS controller                 | 0x1A2C          | 0xA036 / 0x8FFF | ❔                   | crs-aa55cc33                  | 🟨 A036                               | 🟨 8FFF shared                         | ⬜                           | 🟨 battery         | ⬜                      | 🟨 19 effects   | 🟨 live only       | ⬜            | ⬜                                    | ⬜                                    |
| AK820 Pro with community QMK                   | 0x0C45          | 0x8009          | QMK                  | qmk-via                       | identification only (use VIA)         | ❔                                     | ❔                           | ✅ via VIA version | —                       | —               | —                  | —             | —                                     | —                                     |
| AK820 MAX, SinoWealth MCU                      | 0x258A          | 0x010C          | ❔                   | not supported                 | ⬜                                    | ⬜                                     | ⬜                           | ⬜                 | ⬜                      | ⬜              | ⬜                 | ⬜            | ⬜                                    | ⬜                                    |

Knob: not configurable on any Sonix AK820 model through the official software (no wheel/knob mapping in
the Windows driver; `wheelKeys` empty for the AK820 Pro in the online driver).

Polling rate, game mode: not offered by the official Windows-protocol driver; available through the
online-driver game-mode struct only.

## Transports on the AK820 MAX PLUS

| Link      | Identity seen                              | Configuration                   | Evidence                                     |
| --------- | ------------------------------------------ | ------------------------------- | -------------------------------------------- |
| USB cable | 0C45:8009 "AK820 MAX" with FF13 + FF68     | Supported                       | hardware                                     |
| 2.4 GHz   | receiver 05AC:024F or 0C45:FDFD            | Partially supported (no screen) | official config.xml, menu_wireless           |
| Bluetooth | 0C45:FEFE observed on this machine earlier | Not supported                   | official message 62; no vendor pipe expected |

## Other brands (2026-10-17)

The model-by-model list with revisions and USB IDs is [MODEL_GUIDE.md](MODEL_GUIDE.md); per-feature
states are in [HARDWARE_TEST_MATRIX.md](HARDWARE_TEST_MATRIX.md#adapters-added-on-2026-10-17-no-hardware-run-yet).
None of these is hardware-tested by OpenKey yet (🟨). Boards added in December 2026 are at the end:

| Family                                                         | Configuration links | Read back           | Notes                                                                          |
| -------------------------------------------------------------- | ------------------- | ------------------- | ------------------------------------------------------------------------------ |
| HID LampArray                                                  | USB, 2.4 GHz        | layout              | colours not readable (standard); Windows Dynamic Lighting must be off          |
| Razer Chroma                                                   | USB, 2.4 GHz        | brightness          | effects stored; per-key until the next effect                                  |
| Wooting RGB SDK                                                | USB                 | —                   | colours not stored                                                             |
| Logitech HID++ 2.0                                             | USB, Lightspeed     | battery             | colours not stored; G HUB may take them back                                   |
| SteelSeries Apex                                               | USB, 2.4 GHz        | —                   | three firmware generations                                                     |
| EVision, Bloody B820R, Ducky One 2                             | USB                 | —                   | Ducky: unplug to restore its effects                                           |
| AULA F87S 8K (AA/55)                                           | USB, 2.4 GHz        | yes                 | per-key colours and knob ring                                                  |
| AJAZZ web-driver boards (72)                                   | USB, 2.4 GHz        | yes                 | features differ per board, see [MODEL_GUIDE.md](MODEL_GUIDE.md)                |
| AJAZZ AK820 MAX by NACODEX                                     | USB                 | yes, except key map | magnetic; base key map and macros are write-only                               |
| AJAZZ AK980 V2                                                 | USB                 | per-key             | owner picks the model                                                          |
| AJAZZ AK650, AK832 Pro                                         | USB                 | per-key             | key maps, macros, lighting, clock and screen; AK832 Pro also settings          |
| 24 AJAZZ, AULA, Epomaker, Feker and other Sonix boards         | USB                 | per-key             | the makers' Windows drivers; key maps, macros, lighting, screens               |
| AULA, Epomaker, LEOBOG, EWEADN … (404 boards)                  | USB, 2.4 GHz        | yes                 | the app about 34 makers share; features differ per board                       |
| ROYUAN boards (924 models of 99 makers)                        | USB                 | yes                 | Akko, MonsGeek, Epomaker, Attack Shark …; recognised by device number          |
| AULA F75, F87, F99, F108, AJAZZ AK870 V2                       | USB                 | yes                 | key maps with Fn layer, macros, per-key and effect colours                     |
| AJAZZ AK992, AK820, AK832, AK870, AULA F75 one colour (SEMICO) | USB                 | —                   | one change a second                                                            |
| AJAZZ AJ179 mouse                                              | USB, 2.4 GHz        | yes                 | shared settings on both links                                                  |
| HyperX Alloy and Origins (7 models)                            | USB                 | —                   | colours are refreshed while on; the keyboard's own lighting returns afterwards |
| Cooler Master (15 models)                                      | USB                 | —                   | colours not stored; can give the lighting back                                 |
| XPG Summoner, HYTE Keeb TKL                                    | USB                 | —                   | unplug to restore their effects                                                |
| Keyboardio, Dygma                                              | USB serial          | key map             | macros and colours stay in Chrysalis or Bazecor                                |
| AJAZZ AK35i V4 (German ISO)                                    | USB                 | per-key             | lighting only                                                                  |
| KeebMonkey WK870, BYGG CSB-ICL01                               | USB                 | yes                 | stored by the keyboard; logo and edge lights unchanged                         |
| ENDORFY Thock Wireless (26 boards)                             | USB                 | per-key             | key map, macros, lighting, polling rate and locks                              |
| ENDORFY Thock V2, Celeris (26 boards)                          | USB, 2.4 GHz        | yes, except macros  | four key layers, macros, lighting, locks; battery on wireless boards           |
| ENDORFY wired Thock and Omnis, SPC Gear GK630K (36 boards)     | USB                 | all but keys/macros | key map, macros, lighting, polling rate and locks                              |
