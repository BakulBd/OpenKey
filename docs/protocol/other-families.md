# Other protocol families

## `sonix-dongle`: 2.4 GHz receiver

Evidence: official AK820 MAX driver `config.xml` (modes `2.4G TYPE-A`: `05AC:024F` "AJAZZ AK820 MAX 2.4G",
`0C45:FDFD` "2.4G Dongle"), `FUN_0044f5f0` and `FUN_0042b2a0`; afonsusousa/mrworldwide.

- 32-byte output reports (report ID 0). Byte 31 = sum of bytes 0–30 (mod 256).
- The official driver waits for an input report whose bytes 1–3 match the request.
- Lighting: `05 10 00 effect R G B 00 00 00 00 colorful brightness speed direction 00 00 AA 55 …`.
- Ping `20 01` → pong `20 01` (link up); status reports on page FFFF (`05 A6 … state`).
- Official `menu_wireless`: macro, lighting, user lighting and music available; **screen not available**.

OpenKey status: detection + ping probe; lighting writes behind experimental mode.

## `crs-aa55cc33` on the AK820 Max Plus

[Issue #20](https://github.com/BakulBd/OpenKey/issues/20) reports the shared `1A2C:8FFF` receiver
on Linux. The [diagnostic fixture](../../fixtures/diagnostics/crs-1a2c-8fff.json) reconstructs the
reported descriptors and fingerprint `ae7a2a2f`. It contains no hardware replies.

1. Wake the keyboard, select 2.4 GHz and connect **2.4 Wireless Device**. The corresponding cable
   identity is `1A2C:A036`. Bluetooth configuration is unsupported.
2. Choose **Identify my keyboard** to read link status and battery. If it times out, check
   the mode switch and pairing, then reconnect. Charging state and firmware version are unknown.
3. The [X98 shares the receiver ID](https://github.com/maoleng/Wireless-Device-Battery-Monitor/blob/main/src/drivers/semico.cpp).
   Confirm **AJAZZ AK820 Max Plus (CRS)** only if that is the keyboard paired to the receiver.
   Otherwise keep the battery-only view. This choice expires on disconnect.
4. For that model, choose **Lighting**, edit locally and enable experimental writes when applying.
   Only use the 82-key colour editor if you want to replace the entire frame. Untouched LEDs go
   dark on the first frame. Keep OpenKey connected for live preview.

The [community protocol description](https://github.com/armoredvortex/ajazz-ak820-max-plus/blob/main/PROTOCOL.md)
and [OpenRGB plugin](https://github.com/arafatamim/OpenRGBAK820Plugin) document the packet format
and LED wiring. All commands below have inferred evidence in `CRS_LEDGER`. OpenKey has yet to verify
these on physical hardware.

### Command ledger

A single `FF02:0002` command channel carries unnumbered 64-byte input and output reports. The CLI's
hidapi backend can omit sizes during enumeration, so it requires the same exact status reply.
OpenKey ignores the consumer controls and input-only `FF01:FF01` collection. Commands start with
`AA 55 CC 33`, followed by the opcode and payload, with zero padding.

| Opcode           | Use                    | Conditions and effects                                                                                                                                     |
| ---------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0E`             | Read status            | The reply must match the header and opcode. Byte 5 is 0–100 percent. Byte 6 must be 1 for the receiver or 3 for USB. Timeout is 750 ms.                    |
| `07`             | Select hardware effect | Effect 0–18, brightness and speed 0–4, direction, primary palette index 0–7 and secondary colour for Dual Wave. Replaces the current mode.                 |
| `07`, `0B`, `09` | Enter live mode        | Send `17 04 03 00 07 00` after `07`. Wait 50 ms after each command.                                                                                        |
| `F6`–`FB`        | Send live frame        | Six packets of 18 RGB triples, 4 ms apart. Values are capped at 254. Of the 108 slots, 82 map to keys. A status poll every 3 seconds keeps preview active. |
| `0A`             | Save to flash          | Never sent.                                                                                                                                                |

Each lighting transaction checks the link before sending. No automatic write retries, acknowledgements
or settings read-back are available. The editor starts with defaults. Backups include only the last
lighting mode sent in this session. Keymaps, macros, TFT and settings writes are unavailable.

### CLI

```sh
openkey info --allow-probe crs-aa55cc33
openkey rgb effects --allow-probe crs-aa55cc33 --profile ak820-max-crs
openkey rgb set --effect Static --color '#00ff00' --allow-probe crs-aa55cc33 --profile ak820-max-crs --experimental
```

## `qmk-via`: community QMK

OpenKey identifies VIA firmware on FF60:0061 with a 32-byte version request (01). It edits
keymaps, encoder turns, macros and lighting where supported. See the [built-in USB layouts and
Keychron command ledger](via-profiles.md) for the manufacturer profiles. Other keyboards can use
a VIA definition, a QMK layout, a matrix grid or an on-device Vial definition.

## `kaleidoscope-focus`: Keyboardio and Dygma

The keyboard opens a USB serial port and answers text commands, one per line. Each reply ends with a line that
holds a single dot. OpenKey uses 200-byte pieces because the firmware's receive buffer is small.

| Command                                                        | Use                                                               | Writes |
| -------------------------------------------------------------- | ----------------------------------------------------------------- | ------ |
| `help`                                                         | lists the commands; OpenKey stops when `keymap.custom` is missing | no     |
| `version`, `hardware.version`, `hardware.layout`               | firmware, model, ANSI or ISO                                      | no     |
| `settings.defaultLayer`, `keymap.onlyCustom`, `keymap.default` | layer numbering and the built-in layers                           | no     |
| `keymap.custom`                                                | the whole custom map as decimal 16-bit codes                      | yes    |

Before a write OpenKey reads the map again, changes only the edited keys, sends the whole map and compares the
reply with what it sent. Every other command is refused in code, and a port in bootloader mode is not opened. Key
codes OpenKey does not know are kept as they are.

## Direct lighting: HyperX, Cooler Master, XPG, HYTE, Fnatic

These adapters send colours and store nothing. Cooler Master can give the lighting back with a command. HyperX returns to
its own lighting when updates stop. Ducky, XPG and HYTE need to be unplugged.

| Adapter                                                        | Repeated while colours are on         |
| -------------------------------------------------------------- | ------------------------------------- |
| `hyperx-alloy-origins`, `-origins-60`, `-origins-2-65`, `-fps` | last frame, every 50 ms               |
| `hyperx-alloy-elite-2`, `hyperx-alloy-origins-core`            | last frame, every second              |
| `fnatic-streak`                                                | keep-alive command `07`, every 500 ms |
| `corsair-bragi`                                                | keep-alive, every 25 s                |

A repeat that fails ends the repeating, so an unplugged keyboard does not produce endless errors. Repeats are left out of
the packet log unless they fail.

## Direct lighting with built-in effects

These adapters also start the effects that run in the keyboard. None can read its lighting back. "Back" says whether a command
returns the keyboard to its own lighting.

| Adapter             | Channel                                       | Colours from the computer                                       | Back |
| ------------------- | --------------------------------------------- | --------------------------------------------------------------- | ---- |
| `cooler-master-v3`  | `FF00:0002`, 64 B; receiver `FF0A:0001`, 32 B | command `0A` after choosing effect Custom in the active profile | no   |
| `evga-z`            | `0008:004B`, feature 6 (791 B) and 7 (135 B)  | one frame of 196 slots with a checksum                          | yes  |
| `das-keyboard-rgb`  | feature 1; `0001:0080` on the 4Q              | one packet for each key, then Apply                             | no   |
| `red-square-keyrox` | `FF00:0002`, feature 0, 520 B                 | one frame                                                       | no   |
| `lenovo-k500`       | feature 0 (8 B), output 0 (64 B)              | one colour and a bit for each key                               | no   |
| `lenovo-k510`       | `FF1C:0092`, output 4, 63 B                   | none                                                            | no   |
| `skyloong-gk104`    | output 0, 64 B, CRC-16                        | ten packets, then apply; no built-in effects                    | yes  |
| `asus-sagaris`      | `FF02:0002`, output 6, 64 B                   | none; seven shared colours with 4 bits each                     | no   |
| `gaizhonggai`       | output 0, 64 B                                | 21 keys in a packet, green before red; no built-in effects      | yes  |

The commands that save a profile, change the sleep time, reset a keyboard or update its firmware are never sent. The Lenovo and ASUS
keyboards keep an effect by themselves.

## `evision-v2`: ENDORFY, KeebMonkey and BYGG

Second-generation EVision firmware: output and input report 4 with 64 bytes, a checksum, the command, a length and an offset. Lighting
is described in OpenRGB. ENDORFY's own programs do more with the same packets; OpenKey offers these on the 62 boards in
[`endorfy-boards.ts`](../../packages/devices/src/endorfy-boards.ts):

| Command    | Meaning                                                         | Boards      |
| ---------- | --------------------------------------------------------------- | ----------- |
| `01`, `02` | begin and end of a change                                       | all         |
| `03`       | number of LEDs and macro space; also the identity check         | all         |
| `05`, `06` | read and write a profile: effect, colour and settings           | all         |
| `07`       | factory code of every place in the key matrix, three bytes each | ENDORFY     |
| `1B`       | LED of every place in the key matrix                            | ENDORFY     |
| `09`       | write the key map; second half is the Mac layer on V2           | ENDORFY     |
| `08`       | read the key map                                                | V2, Celeris |
| `26`, `27` | read and write the two Fn layers                                | V2, Celeris |
| `0A`, `0B` | read and write per-key colours, 512 bytes a set                 | all         |
| `15`       | write all 16 macros                                             | ENDORFY     |
| `1A`, `B3` | battery level, firmware version                                 | wireless V2 |

- OpenKey asks for `07` and `1B` when it connects and finds each key by its factory code. If the keyboard does not answer, only the
  effects are offered (on the Omnis also per-key colours, from OpenRGB's table).
- Settings of a profile, counted from its effect: 18 swaps W A S D with the arrows, 19 rollover, 20 Win lock, 21 polling rate (0 = 1000,
  1 = 500, 2 = 250, 3 = 125 Hz). The two programs for the V2 disagree about the polling numbers, so it is not offered there.
- The wired boards confirm a key map but cannot read it back. OpenKey shows what it wrote and always sends the whole map.
- V2 boards answer without a checksum and may set the error byte in an answer with good data. There OpenKey compares command and offset, and
  reads back what it wrote. The receiver has the product ID after the keyboard's and takes 24 bytes at a time instead of 56.

**Kreo Hive 75** (`320F:5055`): commands `01`, `02`, `03`, `05`, `06`, `0A` and `0B` only, as myaumyauverse/kreoctl (MIT) uses them on a real one.
Speed runs from 0 (fast) to 5, direction 1 is left or up, Space has six lights, and "off" is the effect Normal at brightness 0. The Zuoya GMK87 has the
same USB number and the same report but another protocol, so OpenKey takes the keyboard for a Hive only when its USB name contains "Kreo".

**AJAZZ AK992 RGB** (`320F:50C2` cable, `320F:50C3` 2.4 GHz receiver): commands `01`, `02`, `03`, `05`, `06`, `07`, `09`, `0A`, `0B`, `15`, `1A`, `1B` and
`AA` only, from the official “AK992 RGB Keyboard” driver (facts only) and an owner hardware test on `320F:50C2`
([fixture](../../fixtures/verification/ajazz-ak992-rgb-owner-test-hw.json)). Each profile in config storage is 29 bytes (`0x1D`) and must be written as a
whole block inside `01`..`02` with a 10 ms pause before `02` (`END`), while `05` (`READ_CONFIG`), `0A` (`READ_COLOURS`) and `0B` (`WRITE_COLOURS`) run
outside `01`..`02` (sending `05` inside `01`..`02` stalls the LED engine until replug). Custom per-key RGB is mode `13` with 0..4 speed, a `0x180`-byte
colour-set stride and the colour-set index at offset `0x18` from the mode byte; `1B` swaps Del (slot 101) and Home (slot 102), which OpenKey swaps back
to match the official driver. The receiver (`320F:50C3`) uses 24-byte chunks and has not yet been tested on hardware; all writes stay behind OpenKey's
experimental switch.

Never sent: factory reset (`0D`), firmware update (report 5, `EE EE 00`) and `14`, `17`, `1C`, `21`, `30`, `CC`, which nobody has
explained.

## `winbond-lighting`: magnetic boards

AULA WIN60/68 HE (`2E3C:C365`) and the AJAZZ AK820 MAX by NACODEX (`0416:7372`) set their switches with command `21` on
`FF1B:0091`:

- write `21 00 00 00 18 MODE`, then 22 bytes (one for each column of the 6 × 22 key grid, bit = row) that choose the keys, then
  actuation, actuation, press, release at 28–31 with their high bytes at 32–35. MODE is `00` without Rapid Trigger, `0C` with
  one distance, `0D` with two.
- read `21 00 00 00 18 05 ROW COL`; the answer has the mode at 6, actuation at 7, press at 9 and release at 10.

One step is 0.01 mm on the AULA boards. The AK820 MAX says in its status which unit it uses (0.1 mm on the captured one), and
whether it has per-key colours and polling rates; OpenKey offers only what the status names, and waits for the status to
leave "saving" after a change. Keys that carry several actions are left alone. The packets that reset the keyboard and the
calibration commands are never sent.

The AK820 MAX also takes a base key map (`18`, 132 entries of four bytes) and ten macros. It cannot report either, so OpenKey
writes the whole layer from its factory table with the changed keys put in. Its Fn layer and dynamic keystrokes are not written.

## `semico-lighting`: AJAZZ and AULA with one light colour

One feature packet sets mode, brightness and speed; nothing can be read back. The AK820 (`1A2C:9605`) takes the brightness as
1–4 with 0 for off, and has no mode 2. From the vendors' Windows drivers: AK832 with white light (`1A2C:7701`), wired AULA F75
(`1A2C:9407`) and the wired AK870 with fixed mixed colours (`1A2C:980A`, brightness 1–6, its own effect list).

## `by-tech`: AULA and AJAZZ boards on the cable

The frames are described in [AULA_F99.md](../AULA_F99.md). AULA F75, F87, F87 PRO, F99, F99 Pro, F108
and AJAZZ AK870 V2 (`258A:010C`) add:

- **Key maps.** Factory tables come from the vendors' Windows drivers (`pnpm aula-keys`). One model code can stand for several
  shapes: OpenKey keeps the tables that fit the layer it reads, and asks the owner where ANSI and ISO hold the same keys.
- **Macros.** Read `85`, write `05`: up to 16 entries of offset and size, then records with the name in UTF-16 and four bytes for
  each event (`up << 7 | type << 4 | wait`, wait, wait, code). No record may lie across bytes 126–127, where the firmware keeps
  its own mark.
- **Colours.** Read `8A`, write `0A`, 512 bytes: seven colours for each effect, from byte 21 × effect.

## `royuan`: ROYUAN boards

Akko, MonsGeek, Epomaker, Attack Shark, YUNZII, KiiBOOM, Gamakay, Keydous and about 90 other makers use this firmware. The facts
come from ROYUAN's own web driver ([iotdriver.qmk.top](https://iotdriver.qmk.top), 2.1.105, read as text) and from
[Sharkfin](https://github.com/dniminenn/sharkfin), whose author tested the basic commands on keyboards.

**Which keyboard it is.** Hundreds of models share a USB ID. The identify command `8F` answers with a 32-bit number, and the app
lists every keyboard under that number. `pnpm royuan-app <main_*.js>` turns the list into `boards.json`: 1,221 wired keyboards with
name, key drawing, factory key and Fn tables, light effects, travel and the settings the app shows. A keyboard that is not listed
gets lighting and its key map, with the keys drawn as a grid and labelled by what they type.

**Packets.** 64-byte feature reports on `FFFF:0002`, checksum `FF − sum` over bytes 0–6 at byte 7, or over 0–7 at byte 8 for
lighting. There are two command sets; the list says which one a keyboard has.

| Use               | yc500                                                  | gen2                                                                         |
| ----------------- | ------------------------------------------------------ | ---------------------------------------------------------------------------- |
| active profile    | `85`                                                   | `84`                                                                         |
| key map           | read `89 profile page`, write one key `13 profile key` | read `8A profile FF page 0`, write the layer `0A profile FF page len last 0` |
| Fn layer          | read `90 layer page`, write one key `15 layer key`     | read `90 system layer FF page`, write `10 system layer FF page 38 last`      |
| macros            | read `8B macro page`, write `16 macro page 38 last`    | same read, write `0B`                                                        |
| per-key colours   | read `8C 0 page`, write `0C 0 80 01 page`              | read `8C picture FF page`, write `0C picture FF page len last`               |
| lighting          | `87` / `07`                                            | `87` / `07`                                                                  |
| sleep times       | `92` / `12`                                            | `91` / `11`                                                                  |
| debounce time     | `91` / `11`, byte 2                                    | `86` / `06`, byte 1                                                          |
| magnetic switches | `E5` / `65`, one byte                                  | `E5` / `65`, two bytes                                                       |

- **Fn layers** do not belong to a profile. gen2 keeps separate ones for Windows (system 0) and Mac (1).
- **Lighting** is `mode, 4 − speed, brightness, choice << 4 | flag, R, G, B`. The flag is 7 for the chosen colour and 8 for rainbow
  on most boards, the other way round on 146, and the same for both on 62. Mode 13 shows the per-key colours. Modes 20–22 and 25
  wait for a program on the computer and are never set.
- **Macros** are 256 bytes: how often to play, then `code, down << 7 | wait`, with a longer wait in two more bytes. The repeat count
  belongs to the macro, so two keys cannot play the same macro a different number of times.
- **Sleep** is four times in seconds: lights off on Bluetooth and 2.4 GHz, sleep on both.
- **Magnetic switches** have one array for each value: `0` actuation, `1` where the key lets go, `2` and `3` the Rapid Trigger distances,
  `7` the key's mode (bit 7 = Rapid Trigger, the low bits other functions, which OpenKey keeps). gen2 counts 0.01 mm. yc500 counts
  0.1 mm, and its actuation starts at 0.1 mm for a stored 0. OpenKey used to write one byte of 0.1 mm to gen2 boards, which was wrong.

**Left alone.** 23 listed boards use other key commands and 9 scale their distances by the version of their radio chip. Dynamic
keystrokes, mod-tap and snap keys, the report rate and the 2.4 GHz receivers are not written. Reset, erase and boot commands (`01`,
`02`, `AC`, `2C`, `7F`, `30`) are refused by the packet builder.

## Not supported

SinoWealth-based "AK820 MAX" (`258A:010C`, `3554:FA09`, feature report ID 6) – one community source only.
