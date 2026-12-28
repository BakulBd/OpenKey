# Keyboards added at the end of December 2026

Packets of the families that were added together. Numbers are hexadecimal unless they carry a unit. Everything here is
simulator-tested by OpenKey; where another project tried something on a real keyboard, the text says so.

## `mchose`: MCHOSE M HUB keyboards

Ace 68 Air III (`41E4:2132`), Ace 68 V2 III (`3837:3024`) and Mix 87 III (`3837:300D`), over the cable. The facts come from
[OpenMouse's keyboard-protocol notes](https://github.com/OpenMouse-Project/keyboard-protocol) (AGPL-3.0). That project changed and restored
almost every setting on an Ace 68 Air III, brightness and key colours on an Ace 68 V2 III, and only read a Mix 87 III.

64-byte reports without a report ID on `0001:0000`:

```
55  command  00  checksum  size  offset-low  offset-high  00  data (up to 56 bytes)
```

The answer starts with `AA`. The checksum is the low byte of the sum of everything after it.

| What                                       | Read       | Write      | One block                        |
| ------------------------------------------ | ---------- | ---------- | -------------------------------- |
| firmware and controller                    | `03`       |            | 56 bytes                         |
| profiles, profile names                    | `04`, `F1` | `0E`, `F2` | 56 and 280 bytes                 |
| lighting, polling rate, locks              | `05`       | `06`       | 64 bytes for each of 4 profiles  |
| factory keys                               | `07`       |            | 512 bytes for each of 4 layers   |
| key map                                    | `08`       | `09`       | 512 bytes, 4 layers × 4 profiles |
| colours of single keys                     | `0A`       | `0B`       | 512 bytes per profile            |
| macros                                     | `0C`       | `0D`       | 8,192 bytes                      |
| actuation and Rapid Trigger                | `A0`       | `A1`       | 1,024 bytes per profile          |
| dynamic keystroke, tap or hold, on/off key | `A2`–`A6`  | `A3`–`A7`  | 768, 256 and 128 bytes           |

OpenKey draws the keyboard from the factory keys it reads and stops if they do not fit the picture. Functions of type `F0` (Fn, light and
profile shortcuts) are shown by name and never changed. The factory reset, calibration and update commands are not in the list of
commands the adapter can send.

## `m484`: Redragon K721WRB and Wraith W75 V1

Both are `0416:7372`, the number of the AJAZZ × NACODEX AK820 MAX. Command `0D` returns a product text, and that text decides which
keyboard it is. The facts come from OpenMouse's notes, tried by that project on both keyboards.

63-byte reports with ID 1 on `FF1B:0091`. `07` holds the lighting, `21` the switch distances (sub-commands `00`, `05`, `0C`, `0D`), the
polling rate (`09`) and the anti-shake level (`0A`), `18` the key map, `19` the macros and `22` the advanced keys.

- **Key maps and macros cannot be read back.** OpenKey keeps a copy on the computer and always sends the whole map, after you confirm.
- **Only two firmware builds accept changes**: V1_13_00 of the K721WRB and V1.13.12 of the W75. Others are shown, not changed.
- The adapter for the AK820 MAX checks the same text and refuses a keyboard that names itself differently.

## `hhkb-studio`: PFU HHKB Studio

US model `04FE:0016`; the Japanese model `04FE:0015` is recognised only, since its key grid is not known. The facts come from
[yuja/hhkb-studio-tools](https://github.com/yuja/hhkb-studio-tools) (MIT), a tool used on a real US keyboard, and public notes.

32-byte reports without a report ID on `FF60:0061`, close to VIA's: `02 10 05 02 00` returns the model number, `02 11 01` the active
profile, `03 11 01 00 n` selects one, and `12` and `13` read and write the key map, 26 bytes at a time. A profile has 4 layers of
8 × 15 keys with two bytes each. Editing another profile means: select it, read, write the changed parts, read again, compare, and
select the first profile again. A collection on page `FF00` belongs to the firmware updater, so OpenKey does not open a device that has one.

## `by-tech` on `258A:010C`: Kreo, LEOBOG and Redragon K686

The platform of the AULA F75 (see [other-families.md](other-families.md#by-tech-aula-and-ajazz-boards-on-the-cable)) under other names. The
last byte of the model code tells them apart: `BE` Kreo Swarm, `A3` LEOBOG Hi75C Pro, `20` and `05` Redragon K686 Eisa Pro.

- For a model without its own key table, OpenKey reads the keys the keyboard holds and compares them with every table it knows. It offers
  key maps, macros and key colours only when exactly one table fits.
- The Kreo Hive 65 is recognised by its complete key pattern and shown, not changed.
- The K686 is never written to: over the cable, a real one did not take a change of its lighting and then answered with
  errors until it was unplugged (reported by [wfoyt/Redragon-Control](https://github.com/wfoyt/Redragon-Control)).

## `semico-lighting`: AULA F2067

`1A2C:9CF4`, also sold as Aegis 2067usb. The same 7-byte lighting packet as the other SEMICO boards, but sent as an output report, with 20
effects, brightness 0 to 5 and three speeds. The keyboard cannot report its lighting. From
[progzone122/aegis-2067usb-protocol](https://github.com/progzone122/aegis-2067usb-protocol) (GPL-3.0, facts only).

## `sinowealth-pages`: Redragon K617 family and Machenike K500

`258A:0049`, a number that the RK-G68 uses too; the report descriptor tells them apart. The facts come from
Syozik/Redragon-keyboard-linux-app (used on a real K617), AkumaRyujin/K500LEDCONTROLLER and EvanSunde/Sinodragon-cpp (a real K500-B94).

**Redragon** (feature reports 5 and 6 on page `FF00`): report 5 asks for a page and report 6 returns 1,024 bytes of it.

| Page                | Ask with report 5 | Write with report 6 |
| ------------------- | ----------------- | ------------------- |
| settings            | `83 B6 00 00 00`  | `03 B6 00 00 …`     |
| colour table        | `88 B8 00 00 00`  | `08 B8 00 40 …`     |
| colours of the keys | `89 BC 00 40 00`  | `09 BC 00 40 …`     |

The settings page must carry its marker `5A A5` and a table of effects that OpenKey can count, or nothing is written. OpenKey changes the
effect, its speed, brightness and colour, keeps every other byte, and reads each page again. **Report 5 is also the way into the chip's boot
loader.** The adapter can send the three requests above on it and nothing else.

These boards cannot say which model they are. Effects work the same on all of them; colours of single keys need the owner to choose a picture.

**Machenike K500-B94** (feature report 8, 381 bytes): `0A 7A 01` and 126 colours. The picture is live: the keyboard stores nothing, so
OpenKey repeats it every second while it is connected.
