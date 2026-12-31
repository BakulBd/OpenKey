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

### Ace 60, Ace 68, Ace 75, Jet 75, Mix 87 and other models

Twenty-two more keyboards of MCHOSE's own model list speak the same protocol on `0001:0000` or `FF00:0001`. The facts come from
open-he-mchose (CC BY-SA 4.0, facts only), which tried them on a real Jet 75 II; nobody has tried the other models yet.

- The place of each key comes from the factory keys (`07`): `10 00 xx` is the key with that HID usage, `10 mm 00` a modifier, `F0 FF 01` Fn. Other
  entries are left out, and so is a key that appears at two places. If fewer than nine of ten keys of the picture are found, OpenKey only shows information.
- Changes are written one key at a time (3 bytes of the key map or colours, 8 bytes of the switch settings) and read back.
- Switch settings: `A0`–`AF` with the switch type, Rapid Trigger off (0), on (1) or continuous (2), then actuation, press and release distance,
  each stored minus one in steps of 0.01 mm (0.02 mm on the Ace 60). `A0 01 95 00 1D 00 1D 00` is 1.50 mm with Rapid Trigger at 0.30 mm.
- Byte 1 of a profile's settings is its base layer: 4 × profile, plus 2 in Mac mode. Bit 0 may stay set after Fn was held during a save.
- Lighting effects, macros and the polling rate are not offered on these models. The receivers (`19F5:FC30`, `19F5:FC31`, `3837:3033`) are not opened.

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
- On the cable the K686 is never written to (its receiver takes changes, see below): a real one did not take a change of its lighting and then answered with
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

## `raven68`: G-COME Raven68 HE, Raven61 HE, ABT68 and the HE30 keyboards

`19F5:FE20`, `19F5:FED0` and `19F5:FEB1`, over the cable. The facts come from [italobeckman/openraven](https://github.com/italobeckman/openraven)
(MIT), whose author captured the maker's "Raven Driver" and read changes back on a real Raven68 HE. The driver handles the other two with the
same code, but nobody has tried them.

64-byte reports without a report ID on `0001:0000`: `55`, command, 0, checksum, size, offset (2 bytes), 0 and up to 56 bytes of data. The
answer starts with `AA`. The packets are close to those of the `mchose` family, but this keyboard has one profile with four layers.

| What                                     | Read             | Write            |
| ---------------------------------------- | ---------------- | ---------------- |
| firmware name                            | `03`             |                  |
| lighting, polling rate                   | `05`             | `06`             |
| factory keys                             | `07`             |                  |
| key map                                  | `08`             | `09`             |
| colours of single keys                   | `0A`             | `0B`             |
| macros                                   | `0C`             | `0D`             |
| actuation and Rapid Trigger              | `A0`             | `A1`             |
| dynamic keystroke, key pairs, on/off key | `A2`, `A4`, `A6` | `A3`, `A5`, `A7` |

`55 01` opens a session and `55 02` closes it. The factory key table says where in the matrix each key is. A real Raven68 HE has one more
entry there than it has keys; OpenKey ignores it and never changes it. The reset, calibration and update commands are not in the list of
commands the adapter can send.

**Zuoya HE30** (`19F5:FD50`) and **Epomaker HE30** (`19F5:FB27`, `19F5:FB4C`) use the same commands, with three profiles at their own addresses
and other sizes: 32 macros and 32 records for each kind of advanced key. `55 04` tells the active profile. OpenKey reads it before and after
each change and stops when it has moved. The facts come from the OpenHelity HE30 notes (MIT), whose author measured a real Zuoya HE30; nobody has
tried the Epomaker boards. Key pairs are kept as they are and cannot be edited. The EPOMAKER GT60 (`19F5:FB79`) has no published key picture and is refused.

## `gk6x`: Skyloong GK61, GK64, SK61 and the other GK6X keyboards

`1EA7:0907`, over the cable. All of them have the same USB number; the keyboard tells its model. The facts come from
[pixeltris/GK6X](https://github.com/pixeltris/GK6X) (MIT), a tool people used on real GK6X keyboards: its commands, the numbers of 283 models and
where their keys and lights are.

64-byte reports without a report ID, both ways: command, layer, section, …, a CRC-16 at bytes 6 and 7 and up to 56 bytes of data. The keyboard
answers each packet with the same command.

| What                                                    | Command                                     |
| ------------------------------------------------------- | ------------------------------------------- |
| size of the key table, firmware, model                  | `01 09`, `01 01`, `01 08`                   |
| clear one kind of data of a layer, before it is stored  | `21` layer, 1 keys, 4 macros, 6 light, 7 Fn |
| keys, keys with Fn held                                 | `22`, `31`                                  |
| macros, light                                           | `25`, `27`                                  |
| go to the base layer; the keyboard then uses the change | `0B 01`                                     |

A key takes four bytes. `FF FF FF FF` leaves the key to the firmware, so a layer holds the changed keys only. Nothing can be read back: OpenKey
remembers what it stored, and the first change of a layer replaces what another program put there. A change that was cut off is
stored again together with the next one. The Fn key and the Fn keys of the base
layer are fixed. The adapter cannot send the restart, driver-mode and firmware commands.

The Skyloong GK104 Pro has the same USB number but other reports, and stays with its own adapter (`skyloong-gk104`).

## `topre`: HHKB Professional Hybrid and REALFORCE RC1

HHKB `04FE:0022` (Japanese layout), `04FE:0020` and `04FE:0021`; REALFORCE RC1 `0853:031A` and `0853:031B`. The facts come from
[team-mirae/openhhkb](https://github.com/team-mirae/openhhkb) (CC0), whose author read and wrote both layers of a real Japanese HHKB.

64-byte reports without a report ID on `FF00:0001`: `AA AA`, command, part, size, data. The answer starts with `55 55`. `02` returns the model
and firmware, `05` the DIP switches, `06` the active profile, `09` the sleep setting, `87` a key map of 128 places in three parts.

- **Japanese HHKB**: a change writes all four maps (normal, Fn and the two shortcut maps) with `86`, then `08`, `04` and `07`, in the order of
  PFU's own tool. OpenKey reads everything back and compares it. The left Fn key and the shortcuts are kept as they are.
- **Other HHKB numbers and the RC1**: the key grid is not known, so OpenKey shows the model, firmware and DIP switches and changes nothing.
- `E0` to `E3` belong to the firmware updater. The adapter cannot send them.

## `wuque`: Wuque Studio BABAO60 HE and Everglide AE64

`1CA6:1B10` BABAO60 HE, `36B5:75D4` BABAO80 HE, `1CA6:1B09` ZOOM TIGA HE, `1CA6:300D` AE64 Max and `1CA6:300A` AE64 Pro, over the cable. The
facts come from OpenMouse's notes, which hold the answers of a real BABAO60 HE, and from
[Fried-toofuu/AEcontrol](https://github.com/Fried-toofuu/AEcontrol) (MIT), whose author uses it on a real AE64 Max and Pro.

64-byte reports without a report ID on `FFB0:0001`: group, command, parameters. The answer repeats the first two bytes; `FF` as second byte
means that the keyboard does not know the command.

| What                              | Read             | Write      |
| --------------------------------- | ---------------- | ---------- |
| protocol, board number, functions | `01 01`–`01 03`  |            |
| save a group (AE64)               |                  | `02 02`    |
| polling rate                      | `02 05 01`       | `02 05 02` |
| key map                           | `03 01`, `03 03` | `03 04`    |
| distances of a key                | `04 01`          | `04 02`    |
| lighting                          | `05 01`          | `05 02`    |

- OpenKey writes only when the board number of `01 02` is the one of the model. The numbers of the BABAO80 HE and ZOOM TIGA HE are not known,
  so these two are read only.
- **The AE64 stores the press point as release point too**, whatever it is sent. OpenKey accepts that when it reads a change back.
- **Byte 4 of a distance record is the trigger mode of the AE64**: `0` Rapid Trigger off, `1` on until the key is fully released, `2` on. Mode 2
  needs protocol 1.3, which `01 01` reports. The two modes with Rapid Trigger use the "first touch" distance as actuation point. What the byte
  means on the BABAO60 HE is not known, so it stays as it is there.
- Only effects whose look was recorded on a real AE64 Max have a name. The effects of the BABAO60 HE have none, so OpenKey changes the
  brightness and speed of the current one.
- `02 01` (factory settings), `02 06` (calibration) and group `08` (firmware) are not in the list of commands the adapter can send.

## `xsyd`: AJAZZ AK680 V3 and other keyboards of hub.xsyd.top

`1CA6:5407` AJAZZ AK680 V3 (issue #32), over the cable. The same driver opens 221 more USB numbers that the maker's web page opens with this
command set. That list has no names, so OpenKey shows the name the keyboard gives over USB. The facts come from the maker's own web page
(`hub.xsyd.top`). An [AK680 V3 owner](https://github.com/BakulBd/OpenKey/issues/32#issuecomment-8255818354) confirmed remapping and main
lighting. The owner also reported a 0.01 mm minimum for actuation and Rapid Trigger in the maker's app.

OpenKey offers 0.01 mm steps only for `1CA6:5407` when `02 0C` returns 10 and the switch reports 1–4 mm of travel. This keeps the previous
0.02 mm scale for integer codes in saved profiles. Adding 0.5 to a code selects the next 0.01 mm step. Older versions of OpenKey reject
profiles with these fractional codes. The new distances have been tested in the simulator only.

64-byte reports without a report ID on `FFB0:0001` or `FF80:0001`: group, command, address, data. Numbers have the low byte first, distances are
thousandths of a millimetre. The answer repeats group, command and address; `FF` as second byte means that the keyboard does not know the
command. The commands are those of `wuque`, but here the keyboard describes itself, so no table for each model is needed.

| What                                           | Read                                | Write            |
| ---------------------------------------------- | ----------------------------------- | ---------------- |
| version, board, functions                      | `01 01`–`01 03`                     |                  |
| keep what a group changed                      |                                     | `02 02`          |
| profile, Windows or Mac                        | `02 03 01`, `02 04 01`              |                  |
| polling rates, current one                     | `02 05 00`, `02 05 01`              | `02 05 02`       |
| number of effects, lights below Space          | `02 08`, `02 0B`                    |                  |
| finest distance, room for macros               | `02 0C`, `02 0E`                    |                  |
| key map: a row, a key                          | `03 01`, `03 03`                    | `03 04`          |
| places and sizes of the keys, factory key map  | `03 05`, `03 06`                    |                  |
| distances of a key                             | `04 01`                             | `04 02`          |
| effect, eight colours, colours of single keys  | `05 01 … 00`, `05 01 … 01`, `05 03` | `05 02`, `05 04` |
| what stands before a key (tap or hold, pair …) | `06 01`                             | `06 02`          |
| macro: repeats, steps                          | `07 01`, `07 03`                    | `07 02`, `07 04` |

- **Places of the keys** (`03 05`): a word for each of the 21 columns of a row. Bits 11–15 are the row and bits 4–10 the column in quarters of a
  key; bits 0–3 say the size (1 = 1u, 2 = 1.25u … 9 = 6.25u, 11 = tall Enter, 12 = knob, 13 and up = screen).
- **Key codes**: HID usages as they are; `1m kk` is a key with the left Ctrl (1), Shift (2), Alt (4) and Win (8) held; `2000` plus a media usage;
  `41 00` to `45 00` mouse buttons; `F1 0n` layers; `F2 0n` profiles; `F3 0n` lighting; `F5 nn` macros; `0001` the key of the layer below.
- **Single key colours** are blue, green, red and `FF` for "own colour"; with `00` the key shows the effect.
- **Side lighting on the AK680 V3**. The [owner’s screenshot](https://github.com/BakulBd/OpenKey/issues/32#issuecomment-8263856529)
  shows six modes in **Decorative1** on firmware v0.2.0.0. The [maker’s keyboard editor](https://hub.xsyd.top/keyboard/) reads `02 08 00`.
  Byte 3 gives the number of areas. Each four-byte record gives the area number, mode count, rows and columns.
  The main area is `00`. The first decorative area is `01`. For this area, `05 01 01 00` reads power, mode, brightness, speed, direction and
  palette index. `05 01 01 01` reads eight colours. `05 02` writes the corresponding table with the same area and table numbers.
  OpenKey keeps the direction and the fourth byte of each colour. The side controls are simulator-tested only.
- **All macros share one store** of steps. A step is a key code and a wait in milliseconds, with the top bit for a press.
- OpenKey never sends group `08` (firmware), `02 01` (factory reset) or `02 06` (calibration), and never puts such a function on a key.
- The unit of the lighting sleep time (`02 0D`) is not known, so it is not offered. Which way an effect runs has not been seen on a keyboard.

## `aula-receiver`: Redragon K686 through its receiver

The receiver `3554:FA09` of the AULA boards, with the model code `03 00 00 00 01 20`. The facts come from a tool that proved every effect on a
real K686. `44` reads 128 bytes of settings in ten parts, `04` writes them back, `0A` saves. OpenKey changes three bytes (effect, brightness,
speed and colour number) and sends the rest as it was read, then reads everything again.

## `steelseries-apex`: Apex Pro Mini and the switches of the Apex Pro TKL

`1038:161E` (wired Mini) and `1038:1626` (wireless Mini on its cable). The facts come from OpenKeyboard, which captured a real wired Mini, and
from SignalRGB's public plug-ins.

- **Wired Mini**: the switch settings are part of a profile of 11,500 bytes with a checksum. `83` reads it, 500 bytes at a time. A change means:
  `02` empties the profile, `03` writes it, `B1`, `B2`, `34` and `90` finish, then everything is read and compared. If a step fails, OpenKey
  writes the old profile back and says so. This needs your confirmation first.
- **Wired Apex Pro TKL (2023, Gen 3)**: `38 61`, `38 62` and `38 65` set the switches until the keyboard is unplugged. They cannot be read back,
  and nobody has tried them on a real TKL.

## `razer-chroma`: the switches of the Huntsman V3 Pro

`1532:02A6` V3 Pro, `02A7` TKL, `02B0` Mini, `02CF` 8KHz and `02D0` TKL 8KHz. The facts come from
[huntsman-for-mac](https://github.com/samir777-eng/huntsman-for-mac), used on a real `02A6`, and
[huntsman-v3-linux](https://github.com/matusdru-ai/huntsman-v3-linux), used on a real `02D0` (both GPL-3.0, facts only).

The commands travel in the same 90-byte report as the lighting, with transaction number `1F` and class `02`. OpenKey names profile 0 in each of
them: the working copy that the keyboard uses until it is unplugged. It never writes the saved profiles 1 to 5.

| What           | Read    | Write   | Data                                                                                        |
| -------------- | ------- | ------- | ------------------------------------------------------------------------------------------- |
| depth of a key | `02 92` | `02 12` | the whole record of the key as it was read, with a new press depth and release depth        |
| Rapid Trigger  |         | `02 1A` | six bytes for each key: number, on, release, press; the first entry `FF` is the main switch |
| Snap Tap       |         | `02 21` | on, first key, second key                                                                   |

- Depth 255 is 3.985 mm. The release point lies 6 steps above the press point, as in Synapse. Rapid Trigger counts 16380 for 1 mm.
- Every depth is read back. Rapid Trigger and Snap Tap cannot be read, so OpenKey shows what it sent since you connected and says so.
- A change of Rapid Trigger sends all keys, so no key stays on unseen from a saved profile.
- The TKL 8KHz keeps Insert, Delete, Home, End, Page Up and Page Down at 2.0 mm. They are locked.
- The light positions were checked on the full-size board only. Those of the TKL and the Mini follow from it.

## `sparklink`: Chilkey Slice75 HE

`1CA3:0701`, `1CA3:0703`, `1CA3:0D01` and `1CA5:0701`. The facts come from
[slice75he-native](https://github.com/mMobiusStrip/slice75he-native) (MIT), used on a real Slice75 HE with firmware 1.1.7.

The packets are those of the Royal Kludge magnetic boards, with these differences:

- Unused places of a packet hold `FF`, and the answer to a write starts with 1. That is not an error.
- The keyboard gives its key grid itself, and there are four key maps, each a field of the key: 0 to 3.
- Distances are micrometres, from 0.10 to 4.00 mm in steps of 0.02 mm.
- Other makers use the same USB numbers. OpenKey sends the harmless greeting first and opens the keyboard only when it answers with layout 31.
- Keys with a dynamic keystroke or in a key pair are shown and stay as they are. Factory reset, calibration and the update commands cannot be sent.

## `niz`: NiZ Atom and Micro

`0483:502A` and 14 more numbers, usage page `008C`, reports of 64 bytes without a report ID. The facts come from
[niz-web](https://github.com/cbingb666/niz-web) (MIT), used on a real Atom66. Byte 1 is the command.

| Command | What                                                                                               |
| ------- | -------------------------------------------------------------------------------------------------- |
| `F9`    | firmware name, for example `66EC(RGB)BLe;V1.5.1;V1.0;`: it says the number of keys and whether RGB |
| `F2`    | reads the key map: one `F0` packet for each key and layer, macros in several, then a packet `F6`   |
| `F1`    | starts a write; then the same `F0` packets and one `F6`                                            |
| `E2`    | reads the colours in `E0` packets, ended by `E6`; `E1` starts a write of the same                  |
| `E3`    | press counters, four bytes for each key, ended by `E6`                                             |

- A write always carries the whole table. OpenKey keeps every record it does not understand, compares the table with the one it loaded, and stops
  if something else changed it.
- Fn keys must be the same on all three layers, and one of them must stay. OpenKey refuses a map without Fn.
- Calibration, actuation and the update commands are not known to the driver and cannot be sent.

## `evision`: key maps of the first generation

`0C45:5004`, `5104`, `5204` and `652F` with the ANSI layout (Redragon K550, K552, K556, K582, K587, K589, Tecware Phantom, Glorious GMMK). The facts
come from [rgb_keyboard](https://github.com/dokutan/rgb_keyboard) (GPL-3.0, facts only), used on those keyboards.

- A write goes `01`, `0A`, seven packets `08` with the 119 records of a profile, `02`. Every packet is answered.
- A record is three bytes: `02 02` and the key code, `02 01` and a modifier bit, or `03` and a media code.
- The polling rate lies in the settings of the active profile: `03` and `05` read it, `06` writes it, and it is read back.
- The keyboard cannot report its key map. OpenKey keeps the last map it sent for each serial number and forgets it if a write stops halfway.
- ISO boards, macros and key combinations are left out: the places of the keys are not certain there.

## `nzxt-function` and `annepro2`: lighting only

- **NZXT Function** (`1E71:2103` to `2108`), report `43`: two short packets take the lighting over, then four packets carry a colour for each of
  ten places. The TKL and MiniTKL use eight of them.
- **Anne Pro 2**, stock firmware (`04D9:8008`, `A292`, `A293`, `3311:A297`), interface 1: five packets of 63 bytes with 70 colours, 50 ms apart.
- Neither can report its colours, and no command that gives the lighting back is known. Unplugging does it.

## `arbiter`: Arbiter Studio Polar and Nimbus

`1A81:2072`, `208E`, `2077` and `371C:A001`, `A003`, `A005`, `A006`, `A009`. The facts come from OpenMouse's notes on the maker's web app; no
keyboard was used for them. Vendor number `1A81` is shared with DrunkDeer, so OpenKey also compares the usage page (`FF01` or `FF02`).

64-byte reports without a report ID: `00`, command, `00`, length, up to 59 bytes, and a checksum that brings the sum of all bytes to 85.

| What                        | Read | Write | Data                                                              |
| --------------------------- | ---- | ----- | ----------------------------------------------------------------- |
| firmware                    | `02` |       |                                                                   |
| actuation and Rapid Trigger | `41` | `40`  | two bytes for each key, in tenths of a millimetre                 |
| key map, one layer or two   | `5B` | `5A`  | a code (as Windows numbers its keys) and a parameter for each key |
| lighting                    | `19` | `18`  | on, effect, brightness, speed, colour number, seven colours       |

- Long tables come in pages of 58 bytes; the first byte of a page holds the number of pages and its place.
- What the colour number selects is not known, so the colours stay as they are.
- The notes disagree about the length of the SuperTap request. OpenKey leaves SuperTap out.
- Escape on the Fn layer resets the keyboard when it is held. It is locked in the key map.

## `by-tech-v3`: AULA HERO 68 HE

`372E:103E`, model ID `12 00 00 00 00 10` (`82 01`), report 9 on usage page `FF60`, usage `61`. Packets, key positions and
key codes are those of the Dareu COOL 68. Differences:

- Polling rate (`04 17`): the register also takes 3, 2 and 1 for 125, 250 and 500 Hz. The keyboard restarts its USB connection
  after every write, even of the rate it already has, and does not answer it. OpenKey sends the write once, and not at all when
  the rate is already set.
- Side light (`84 06` / `04 06`): `mode, 7 or 0 (rainbow), r, g, b, brightness 0–4, speed 0–4`; modes 0 off, 1 flow, 2 neon,
  3 steady, 4 breathing, 5 racing. OpenKey sets the colour; it picks "steady" when the light is off or in neon.
- Lighting mode 19 (own key colours) reads back with speed 0.
- Information replies can carry the length 0 although their bytes are there.
- The receiver `372E:106C` splits every packet into 14-byte pieces with acknowledgements. OpenKey does not speak that yet.

Never sent: calibration (`94`), factory reset (`11` without a layer).

## `bequiet`: be quiet! Light Mount

`373F:0002`, interface 2, usage `FF00:0001`, 64 bytes each way without a report number; the LampArray collection must be there too. Each
packet: `last used byte, fragment (80 = more follow), session, data …, CRC-16/MODBUS`. The first fragment starts with `00, request number,
command (2 bytes)`.

| Command | Content                                                                                                    |
| ------- | ---------------------------------------------------------------------------------------------------------- |
| `03 01` | version, session 0; only `02 00 01 01 00 00 03 02` is accepted                                             |
| `10 01` | lighting mode: 1 = the keyboard's own effect, 3 = colours for single lights                                |
| `10 02` | sets the mode, no reply; changing to 3 clears all lights                                                   |
| `10 06` | stored effect: `0, effect, 0, brightness (0–100), 50, 0, R, G, B`; OpenKey sends effect 0 (solid) only     |
| `10 0D` | `count, count × (3, light, 0, R, G, B)`, 40 lights per message; the last message adds 1 to the count and 0 |

Lights `00–2C` are the top strip, `2D` the knob, `2E–9D` the keys, `9E–A7` the side strips. Colours for single lights are gone after
unplugging. After a write that broke off, OpenKey changes the mode to 1 and back and sends all colours again. The keyboard also reports key
presses on this interface; OpenKey skips them and does not log them.

## `glorious`: Glorious keyboards with Glorious CORE firmware

Read from Glorious CORE 2.1.23 by the Wheelguard project and not tried on a keyboard by anyone yet. The keyboards report nothing, so OpenKey
keeps what it sent. Recognised by USB number and collection only; nothing is sent to find out.

| Models                                 | Report                                            | Commands OpenKey sends                                                       |
| -------------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------- |
| GMMK Pro, GMMK 2, Numpad (`320F`)      | feature 7 on `FF01:0001`, padded to its full size | `01` select, `03` layer, `04` macro modes, `05` macro, `08` polling rate     |
| GMMK 3, 3 Pro, 3 Pro Wireless (`342D`) | the same                                          | `03`, `04`, `05`                                                             |
| GMBK 75% (`3794:B000`, `B001`)         | the same, 256 bytes                               | `03`                                                                         |
| GMMK Eternal 96% (`3794:B010`, `B011`) | output 9 on `FF60:0061`, 64 bytes with checksum   | `03` one key, `04` with `17` polling rate, `1E` debounce, `23` light timeout |

A `03` packet carries a whole layer of profile 1: the types of all keys, then their codes. OpenKey fills it with the factory keys and your
changes. The GMMK Pro and the Numpad take a layer when it is selected twice, which also switches to it; OpenKey then selects layer 1 again.
`07` and `11` are never sent, because they reset the lighting. The magnetic GMMK 3 HE and Pro HE belong to `royuan`.

## `sdcx-keypad`: SDCX macro pads

HCY-K006 `0816:246F`, K009 `0816:2471`, SD014-K007 `0816:2473`, SD-K4 `7DFA:DCFD` and G-LRA k6_n1 `36AE:246F`; 64 bytes each way without a
report number on usage page `FF00`, usage 2. Reads are `06, sub, …`; replies start with `AA`. The maker's web page accepts 191 more USB
numbers. OpenKey takes only the pads whose keys are known.

| Content         | How                                                                                                                  |
| --------------- | -------------------------------------------------------------------------------------------------------------------- |
| Configuration   | `06 05`: product number (checked against USB), firmware, layers, profiles, sleep time in seconds                     |
| Keys            | 4 bytes for each slot and layer; knobs are slots too: turn left, press, turn right                                   |
| Key record      | `32 modifiers key` · `48` media · `64` system · `16` mouse · `31` lighting functions · `96 slot 1` macro · `19` off  |
| Macros          | 4096 bytes: 32 pointers, then lists of `delay (2), flags, code`; `40` = press, `80` = last step                      |
| Lighting        | 11 bytes: effect, brightness and speed (0–4; speed 0–2 on the k6_n1), direction, colour mode, hue, saturation, value |
| Per-key colours | 3 bytes for each slot, shown by the “Custom” effect                                                                  |

OpenKey reads everything back after a write. Macros it cannot read stay as they are, and so do keys with a function it does not know. The
commands for a factory reset, the boot loader and firmware are never sent.

## `lofree-flow-lite`: Lofree Flow Lite 84

`05AC:024F` with the product name `Air84@Lofree`, report 8 (16 bytes each way) on usage page `FF02`, usage 2. Many keyboards
share this USB number, so OpenKey needs the name, the collection and the user's consent before it asks for model and firmware;
only v1.66 is accepted. Each packet: `op, 0, address (2, high first), 80 | length, up to 10 bytes, …, checksum`. The sum of
report number, packet and checksum is `55`.

| Address               | Content                                                      |
| --------------------- | ------------------------------------------------------------ |
| `0`, `512`            | Windows keys, Windows Fn keys: 128 records of 4 bytes        |
| `1536`, `2048`        | Mac keys, Mac Fn keys                                        |
| `8496`                | effect, light on or off                                      |
| `8500`                | backlight timeout                                            |
| `8544 + 32 × effect`  | speed and brightness of an effect                            |
| `9408`, `9416`–`9420` | polling rate (1000 / Hz), Windows or Mac, Fn lock, full lock |
| `10064 + 384 × slot`  | macro: name, number of events, up to 70 events of 5 bytes    |

A key record is `kind, value (2, low first), checksum`: 0 off, 1 modifier, 2 key, 3 media, 5 keyboard function, 6 Fn,
7 shortcut (`modifiers, key`), 8 macro (`slot, times`), 10 mouse. OpenKey writes macros that play once and leaves records it
does not know as they are.
