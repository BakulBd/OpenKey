# Built-in USB layouts for Keychron, Lemokey and NuPhy

OpenKey includes 42 ANSI RGB keyboards. Select **Connect keyboard** with the keyboard in cable mode.
Search by model or USB ID in **Compatibility** to check the variant or open its demo. With matching
firmware the **Keymap** page opens the physical layout directly. Use **Change layout** if the switches
or firmware differ. A saved layout takes precedence until you remove it.

**Community support.** All 42 models have simulator coverage. Physical verification is pending.
Writes on hardware require the experimental opt-in. Back up the current configuration first.
The demo starts with ordinary base key legends and transparent upper layers. The live editor reads
assignments from the keyboard. The demo uses separate storage for layout overrides.

## Models and revisions

Counts include the knob press. When both rotation reads succeed the editor adds two turn targets.
The sleep column indicates eligibility for the optional Keychron extension. The keyboard must
confirm the feature before a control appears. All configuration in this table uses USB.

| Keyboard         | VID:PID   | Keys | Matrix | Layers | Knob | Wireless sleep |
| ---------------- | --------- | ---- | ------ | ------ | ---- | -------------- |
| Keychron K1 Max  | 3434:0A10 | 87   | 6 × 17 | 4      | —    | Yes            |
| Keychron K1 Pro  | 3434:0210 | 87   | 6 × 17 | 4      | —    | —              |
| Keychron K2 Max  | 3434:0A20 | 84   | 6 × 16 | 4      | —    | Yes            |
| Keychron K2 Pro  | 3434:0220 | 84   | 6 × 16 | 4      | —    | —              |
| Keychron K3 Pro  | 3434:0230 | 84   | 6 × 16 | 4      | —    | —              |
| Keychron K4 Pro  | 3434:0240 | 100  | 6 × 18 | 4      | —    | —              |
| Keychron K5 Pro  | 3434:0250 | 108  | 6 × 21 | 4      | —    | —              |
| Keychron K7 Max  | 3434:0A70 | 68   | 5 × 16 | 5      | —    | Yes            |
| Keychron K8 HE   | 3434:0E80 | 87   | 6 × 16 | 4      | —    | —              |
| Keychron K8 Max  | 3434:0A80 | 87   | 6 × 17 | 4      | —    | Yes            |
| Keychron K8 Pro  | 3434:0280 | 87   | 6 × 17 | 4      | —    | —              |
| Keychron K10 Max | 3434:0AA0 | 108  | 6 × 20 | 4      | —    | Yes            |
| Keychron K10 Pro | 3434:02A0 | 108  | 6 × 21 | 4      | —    | —              |
| Keychron K12 Pro | 3434:02C0 | 61   | 5 × 14 | 5      | —    | —              |
| Keychron K13 Max | 3434:0AD0 | 90   | 6 × 17 | 4      | —    | Yes            |
| Keychron K14 Pro | 3434:02E0 | 72   | 5 × 16 | 5      | —    | —              |
| Keychron K17 Max | 3434:0A00 | 104  | 6 × 20 | 4      | Yes  | Yes            |
| Keychron Q1 Max  | 3434:0810 | 82   | 6 × 15 | 4      | Yes  | Yes            |
| Keychron Q1 Pro  | 3434:0610 | 82   | 6 × 16 | 4      | Yes  | —              |
| Keychron Q2 Max  | 3434:0820 | 67   | 5 × 15 | 5      | Yes  | Yes            |
| Keychron Q2 Pro  | 3434:0620 | 67   | 5 × 16 | 5      | Yes  | —              |
| Keychron Q3 Max  | 3434:0830 | 88   | 6 × 17 | 4      | Yes  | Yes            |
| Keychron Q3 Pro  | 3434:0633 | 88   | 6 × 16 | 4      | Yes  | —              |
| Keychron Q4 Pro  | 3434:0640 | 61   | 5 × 14 | 5      | —    | —              |
| Keychron Q5 Max  | 3434:0850 | 102  | 6 × 19 | 4      | Yes  | Yes            |
| Keychron Q5 Pro  | 3434:0650 | 102  | 6 × 20 | 4      | Yes  | —              |
| Keychron Q6 Max  | 3434:0860 | 109  | 6 × 20 | 4      | Yes  | Yes            |
| Keychron Q6 Pro  | 3434:0660 | 109  | 6 × 21 | 4      | Yes  | —              |
| Keychron Q65 Max | 3434:08B0 | 73   | 5 × 16 | 5      | Yes  | Yes            |
| Keychron V1 Max  | 3434:0913 | 82   | 6 × 16 | 4      | Yes  | Yes            |
| Keychron V2 Max  | 3434:0920 | 67   | 5 × 16 | 5      | Yes  | Yes            |
| Keychron V3 Max  | 3434:0933 | 88   | 6 × 17 | 4      | Yes  | Yes            |
| Keychron V4 Max  | 3434:0940 | 61   | 5 × 14 | 5      | —    | Yes            |
| Keychron V5 Max  | 3434:0950 | 98   | 6 × 19 | 4      | Yes  | Yes            |
| Lemokey L3       | 362D:0130 | 92   | 6 × 18 | 4      | Yes  | —              |
| Lemokey P1 Pro   | 362D:0303 | 82   | 6 × 15 | 4      | Yes  | —              |
| NuPhy Air60 V2   | 19F5:3255 | 64   | 6 × 17 | 8      | —    | —              |
| NuPhy Air75 V2   | 19F5:3246 | 84   | 6 × 17 | 8      | —    | —              |
| NuPhy Air96 V2   | 19F5:3266 | 100  | 6 × 21 | 8      | —    | —              |
| NuPhy Gem80      | 19F5:3275 | 88   | 6 × 17 | 8      | —    | —              |
| NuPhy Halo65 V2  | 19F5:3315 | 67   | 5 × 17 | 8      | —    | —              |
| NuPhy Halo96 V2  | 19F5:3302 | 99   | 6 × 21 | 8      | —    | —              |

## How a layout is chosen

1. Find the QMK raw HID collection FF60:0061. Where descriptors include sizes, require 32-byte
   input and output reports, both unnumbered. Start with VIA command 01. Only the K8 HE has the fallback below.
2. Require an exact USB identity from the table, VIA version 000C, a matching number of dynamic
   layers and no saved definition or Vial serial marker.
3. Compare single-key reads against the same absolute offsets in the bulk keymap on two layers.
   This catches common matrix stride mismatches. Two samples cannot rule out every custom build.
   A mismatch leaves the generic VIA definition loader available.
4. Ask for both directions of encoder zero on applicable boards. A missing encoder map leaves
   the press available. Read macro capacity and lighting channels from firmware.
5. Use the manufacturer's RGB matrix effect list on channel 3. Different builds can have different
   compiled effects. The driver rejects unknown effect indices and checks the selected effect after saving.

The assignment picker includes selected manufacturer functions such as battery display, macOS shortcuts
and NuPhy side lighting. These are actions triggered by pressing a key. They do not measure battery
level in the browser. OpenKey checks the firmware offset against the matching definition and skips
disagreements such as the K5 Pro custom key table. Existing factory bindings remain readable.
The picker excludes firmware updates, pairing, radio selection, factory tests and reset.

## Keychron K8 HE ANSI RGB

Set the switch to **Cable**, wake the keyboard, close other Launcher or VIA sessions and select
**Connect keyboard**. The [macOS diagnostic excerpt](../../fixtures/diagnostics/keychron-k8-he-3434-0e80.json)
has fingerprint `0b8be206`. The joystick and consumer-control interfaces carry no configuration
traffic. The original export records a failed VIA probe without a reply payload. Its descriptors
cannot establish the firmware version or verify a working connection.

OpenKey retries a timed-out VIA version read once on this USB variant. A second timeout or an
explicit unhandled reply allows a read-only Keychron Launcher handshake. Malformed VIA replies
and transport failures stop identification. If neither handshake succeeds, reconnect and export
fresh diagnostics. The new export distinguishes timeouts, wrong echoes, lengths and versions.

- A successful VIA connection with matching matrix checks provides the physical Mac, Mac Fn,
  Windows and Windows Fn layers. Macro and RGB controls depend on firmware responses. The two
  extra RGB effects require the Keychron RGB feature bit.
- Launcher v2 and analog matrix v4 can independently confirm magnetic controls. The driver checks
  the OS switch and all profile dimensions on each connection. A Launcher-only session offers
  **Actuation** and **Rapid Trigger**. It never sends VIA keymap, lighting or macro commands.
- Use **Actuation → Export JSON** to keep a copy of the effective settings for the active profile.
  This is separate from a standard VIA backup. Importing requires the same model and profile.
  The [K8 HE actuation range](https://www.keychron.com/products/keychron-k8-he-wireless-magnetic-switch-custom-keyboard)
  is 0.2–3.8 mm in 0.1 mm steps. Each edited key gets an explicit override. Switch profiles on the keyboard and reconnect to edit
  another profile. Calibration, profile switching, advanced bindings and global defaults stay with
  the firmware. Advanced keys are locked in the editor.

## Command ledger

These commands have **OBSERVED** evidence from the pinned firmware sources below. Persistent
actions are experimental and use the existing write guard. Each packet is a 32-byte report with
zero padding. Numbers in this table are hexadecimal.

| Command                  | Capability                       | Effect and validation                                                                                                                                                          |
| ------------------------ | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 01, 02, 11               | Identification, firmware, layers | Read version, firmware value and layer count. Require a complete reply and a valid version.                                                                                    |
| 04, 12, 14               | Keymap and knob                  | Read keycodes, absolute keymap ranges and encoder turns. Check echoed addresses and lengths.                                                                                   |
| 05, 15                   | Keymap and knob                  | Persist only changed slots in the layout. Read the layer and knob back.                                                                                                        |
| 0C, 0D, 0E, 0F           | Macros                           | Read count, size and contents. The last command changes macro storage. Compare the full buffer after a write.                                                                  |
| 08, 07, 09               | Lighting                         | Read channel values, set values, then save. Read the configuration again.                                                                                                      |
| A0, A2, A3               | Keychron Max identification      | Require Launcher v2, QMK command set 2, wireless feature bits and a valid Mac or Windows base layer.                                                                           |
| A0, A2, A3, A9 01, A9 10 | K8 HE identification             | Require Launcher 2, legacy or QMK command set 2, feature bits 0–3, base 0 or 2, analog version 4 and three 860-byte profiles with 20 advanced bindings and 20 SOCD pairs each. |
| A9 12                    | K8 HE profile read               | Check profile index, little-endian offset and count on every reply. Read only the 388 bytes covering the defaults and 96 matrix positions, at most 26 bytes per report.        |
| A9 14, A9 1F             | K8 HE travel and save            | Validate the entire batch before staging. Send six 24-bit row masks per group of equal settings. Check status, compare all travel records, save once and read back again.      |
| A7 01                    | Keychron power capabilities      | Require status zero, misc protocol 2 and feature bit 0x10.                                                                                                                     |
| A7 0B                    | Wireless sleep                   | Read status at byte 2 and two little-endian 16-bit timers in seconds at offsets 3 and 5.                                                                                       |
| A7 0C                    | Wireless sleep                   | Persist the freshly read backlight timer at offset 2 and selected idle timer at offset 4. Require success and compare both timers with a new A7 0B. No automatic retries.      |
| 06, 0A, 0B, 10, AA, AB   | None                             | Blocked. No keymap or EEPROM reset, bootloader, macro reset, radio firmware update or factory test.                                                                            |

The wireless sleep extension runs only on eligible USB sessions after ordinary VIA identification and matrix checks.
Missing or inconsistent replies keep the extension disabled. The backlight timer must be at least
5 seconds. The idle timer must be at least 60 seconds. OpenKey offers 1, 2, 5, 10, 15, 30 and 60 minutes
and displays an existing custom value without rounding it.

## Evidence and regeneration

- [K8 HE ANSI firmware](https://github.com/Keychron/qmk_firmware/tree/57e682caa0a821e6de1b589e6f983f266151ab02/keyboards/keychron/k8_he) and the [analog matrix implementation](https://github.com/Keychron/qmk_firmware/tree/57e682caa0a821e6de1b589e6f983f266151ab02/keyboards/keychron/common/analog_matrix) supply the HE variant and packet facts. The [earlier raw HID handler](https://github.com/Keychron/qmk_firmware/blob/bc56b3c611dcc1a8ed9a2acb8bdc4da5e1a80c27/keyboards/keychron/common/keychron_raw_hid.c) leaves the command-set byte at zero.
- [Keychron and Lemokey QMK firmware](https://github.com/Keychron/qmk_firmware/tree/666862cb8123b64a6b96718d739c6203ad99031f/keyboards) supplies variant matrices, VIA JSON, keymap layers and vendor keycode offsets.
- [Keychron raw HID handler](https://github.com/Keychron/qmk_firmware/blob/666862cb8123b64a6b96718d739c6203ad99031f/keyboards/keychron/common/keychron_raw_hid.c) identifies the protocol and feature flags.
- [Keychron wireless handler](https://github.com/Keychron/qmk_firmware/blob/666862cb8123b64a6b96718d739c6203ad99031f/keyboards/keychron/common/wireless/wireless.c) defines timer units, byte order, persistence and result status.
- [NuPhy firmware](https://github.com/nuphy-src/qmk_firmware/tree/f1856912d603800eaca227ae2e1c5c8548fdf261/keyboards/nuphy) supplies the corresponding layout, lighting, keycode and layer facts for non-HE models.

Use clean local checkouts at those revisions. Python 3.9 or newer and Git are sufficient.
The generator reads files as data and checks the pinned revisions, matching VID/PID, matrix pin
counts, occupied positions, encoder flags and non-overlapping geometry. It writes compact tables
and synchronizes the exact USB IDs in both Linux rule files. No downloads run at connection time.

    python3 tools/via-profiles/generate.py /path/to/keychron-qmk /path/to/nuphy-qmk /path/to/keychron-he
    pnpm exec vitest run tests/protocol/via-profiles.test.ts tests/protocol/keychron-he.test.ts tests/platform/udev-installer.test.ts

Other variants remain available through generic VIA where supported by their firmware. For example,
the reviewed K17 Pro and V6 Max definitions disagree with firmware on switch locations. ISO, JIS,
white-backlight and other HE versions require their own evidence.
