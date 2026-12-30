# AULA F99 family: research and integration

Status on 2026-12-30. Every claim below names its source. Sections 1–7 were written before any F99 was
tested. Section 8 records the first owner test of an F99 by cable on 2026-12-30: identity and key-map writes
in the Windows table worked on the keyboard, and the Mac-mode key table stayed unchanged after both parameter 4 writes.

## 1. Model-by-model compatibility

The F99, F99 Pro and F99 Max are treated as separate products. The USB ID is the same for every
AULA keyboard on the BY Tech platform (`258A:010C` by cable, `3554:FA09` through the receiver), so the
model is identified by the **model code** the keyboard returns, never by the USB ID or the name.

| Model     | Model code          | Cable `258A:010C`                                                                               | 2.4 GHz receiver `3554:FA09`                          | Bluetooth                | OpenKey adapter            |
| --------- | ------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------ | -------------------------- |
| F99       | `03 00 00 00 00 A4` | Lighting effect, colour, brightness, speed, sleep (read-modify-write, read back). Experimental. | Identification, battery, lighting, key map read-only. | No configuration channel | `by-tech`, `aula-receiver` |
| F99 Pro   | `03 00 00 00 01 58` | Same as F99. Experimental.                                                                      | Same as F99.                                          | No configuration channel | `by-tech`, `aula-receiver` |
| F99 Wired | `03 00 00 00 00 9A` | Same as F99. Experimental.                                                                      | — (wired only)                                        | —                        | `by-tech`                  |
| F99 Max   | unknown             | **Not assumed.** No public source.                                                              | **Not assumed.**                                      | —                        | none; inspect and report   |

Over the cable all three also have key maps (normal and Fn layer), macros, per-key colours and free effect colours, since
December 2026. The key tables come from AULA's Windows drivers; the frames were tested by others on an F75 and an F87 PRO. Through
the receiver OpenKey writes lighting, per-key colours and settings; key maps are read-only there (see §4).

Model codes: leisiji/AulaSofwareLinux model table and vendor profiles; the F99 code is also returned
by the receiver's model query (pradyumnac: response byte 10 = `A4`), and the F99 Pro code by the
receiver identity command (dnviti: PSD `03,00,00,00,01,58`). Two or three independent sources agree on
each code.

## 2. Transports

### Cable (`258A:010C`)

|                |                                                                                                                                  |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Collection     | vendor `FF00:0001` (WebHID: interface 1)                                                                                         |
| Command report | feature report ID 6, 519 bytes after the ID (ID 9 on firmware id ≠ 0x18)                                                         |
| Framing        | `cmd param 0 packages index lenLE payload(≤512)`; a read is SET then GET on the same ID                                          |
| Commands used  | `82 01` identity, settings page `84`/`04`, key maps `83`/`03`, macros `85`/`05`, effect colours `8A`/`0A`, per-key colours       |
| Evidence       | leisiji/AulaSofwareLinux — verified on an AULA F75 (identity, lighting, sleep); aula-keybind — key-map write on an F87 (Windows) |

dnviti/aula-x99-pro-driver-linux states the cable "only supports identification". Its cable code sends a
bare `04` (the settings-page **write** opcode) as a handshake, which explains the failure; leisiji's
framing is the one verified on hardware, and OpenKey uses it.

### 2.4 GHz receiver (`3554:FA09`)

|               |                                                                                                                                   |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Collection    | vendor `FF02:0002`                                                                                                                |
| Reports       | output and input, report ID `0x13`, 19 bytes after the ID                                                                         |
| Request       | `13 cmd 01 00 … checksum`; checksum = sum of bytes 0..18 (the receiver does not check it; OpenKey sends it)                       |
| Reply         | `13 cmd pages page len data(14) checksum`                                                                                         |
| Commands used | `05` identity, `0B` firmware/battery (reply `0A`), `44` settings page (10 pages)                                                  |
| Evidence      | pradyumnac/aula-f99-controller (framing, checksum, `05`; F99); dnviti (multi-page replies, `0B`, `44`; F99 Pro, live USB traffic) |

The same interface carries media-key, NKRO and mouse input reports; WebHID delivers input reports
without their ID, so OpenKey accepts a reply only when it is 19 bytes long, echoes the command and has
a valid checksum.

### Bluetooth

No source exposes a configuration channel over Bluetooth (pradyumnac: "Bluetooth mode presents no USB
device"). Typing works; OpenKey shows the keyboard in the tester only.

## 3. Sources and licences

| Source                                                                                                                                                                                         | Licence           | Target                                                  | Evidence quality                                                                                                  | Used by OpenKey                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| [leisiji/AulaSofwareLinux](https://github.com/leisiji/AulaSofwareLinux)                                                                                                                        | MIT               | F75 (verified), F87, F99, F99 Pro, H108 (same firmware) | Hardware-verified on F75: identity, lighting page offsets (confirmed by pressing Fn+Tab and diffing reads), sleep | Cable framing, identity, settings page layout, model table, F75 page capture (test data) |
| [pradyumnac/aula-f99-controller](https://github.com/pradyumnac/aula-f99-controller)                                                                                                            | MIT               | **F99**                                                 | Receiver commands `05` and `88` on hardware (Windows); 18 unit tests; cable writes fail                           | Receiver framing, checksum, identity request                                             |
| [dnviti/aula-x99-pro-driver-linux](https://github.com/dnviti/aula-x99-pro-driver-linux)                                                                                                        | none (facts only) | **F99 Pro**                                             | Live USB traffic for receiver reads; write offsets unconfirmed and contradict the verified cable layout           | Receiver `0B`, `44`, multi-page format (reads only)                                      |
| [vndarkblue/aula-keybind](https://github.com/vndarkblue/aula-keybind)                                                                                                                          | MIT               | F87 (Windows, wired)                                    | Key-map writes on hardware; read-back unreliable on most firmwares (seeds from a factory template)                | Cross-check of the key-map framing; not implemented (§4)                                 |
| [VitalyArt/Aula-F75-Max-Driver](https://github.com/VitalyArt/Aula-F75-Max-Driver)                                                                                                              | MIT               | F75 **Max** (`0C45:800A`, Sonix)                        | Hardware                                                                                                          | Shows "Max" models can be a different platform; no F99 Max data                          |
| [sgtflixy/AulaControl](https://github.com/sgtflixy/AulaControl)                                                                                                                                | Apache-2.0        | WIN60HE (`2E3C:C365`, Hall effect)                      | Hardware                                                                                                          | Not applicable to the F99 (different protocol family)                                    |
| [cvanelteren/OpenAula](https://github.com/cvanelteren/OpenAula), [veysiemrah/aula-rgb-controller](https://github.com/veysiemrah/aula-rgb-controller)                                           | GPL-3.0           | F75                                                     | Varies                                                                                                            | Not used (GPL; nothing beyond the MIT sources)                                           |
| [cloudglides](https://github.com/cloudglides/aula-f75-linux-drivers), [not-ayan/openaula](https://github.com/not-ayan/openaula), [Le-Maxime](https://github.com/Le-Maxime/Aula-F75-Web-Driver) | none              | F75                                                     | Varies                                                                                                            | Facts cross-checked only                                                                 |
| [Ahorts/aula-f87pro](https://github.com/Ahorts/aula-f87pro)                                                                                                                                    | MIT               | F87 Pro                                                 | Not reviewed in depth                                                                                             | —                                                                                        |

No code was copied. OpenKey's adapters re-implement the facts in TypeScript; MIT sources are credited in
THIRD_PARTY.md and in each adapter's manifest.

## 4. What is deliberately not implemented

| Feature                                   | Why not yet                                                                                                                                                                           |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Key maps and macros through the receiver  | A write that stops half way over the air would leave a broken key map. Plug in the cable to change keys. Commands `01`, `03`, `06`, `07` and `8E` are refused by the request builder. |
| Factory reset (`11` cable, `02` receiver) | Destructive; never sent.                                                                                                                                                              |
| Firmware update                           | Out of scope.                                                                                                                                                                         |

## 5. Adapter design (implemented)

- `by-tech` (cable): match feature report 6/9 of 519 bytes; consent-gated identity read `82 01`;
  model from the code table; lighting/sleep by read → patch → write → read back; anything not in the
  model table stays read-only until the owner teaches the layout with the keyboard's own shortcuts.
- `aula-receiver` (receiver and Bluetooth): match report `0x13` (19 B) in both directions; consent-gated identity `05`;
  firmware/battery `0B`; settings page `44` decoded with the cable layout; lighting, per-key colours and settings are written and
  read back; key maps are read-only.

## 6. Regression tests

`tests/protocol/by-tech.test.ts`, `tests/protocol/aula-receiver.test.ts` and the conformance kit cover:

- identity request bytes match the published packets (`06 82 01 00 01 00 06 00`; `13 05 01 00 … ck`);
- nothing is sent before consent; only declared operations are sent after it;
- a 19-byte reply is accepted only with the right command and checksum, and media-key reports on the
  same interface are skipped;
- model codes `A4` → F99, `01 58` → F99 Pro, `CD` → F75, via one table for both transports;
- the settings page is decoded identically over the cable and through the receiver;
- write, apply and reset opcodes are refused by the builders;
- an F99-shaped device that answers nothing gets no driver.

## 7. Hardware tests still required (owner consent, one at a time)

1. F99 by cable: identity read returns `03 00 00 00 00 A4`; settings page read has the `5A A5` marker.
2. F99 by cable: change the effect with Fn+Tab, read again — only offset `0x0A` / the slot changes
   (confirms the F75 layout on the F99).
3. F99 by cable: one lighting write from OpenKey, read back, visible on the keyboard.
4. F99 Pro: steps 1–3 with code `01 58`.
5. Receiver with F99 and F99 Pro: identity, battery, settings page match the cable read.
6. F99 by cable: one key changed and changed back; then one macro and one painted key.
7. F99 Max: a diagnostic package (descriptors only) to learn its platform.

## 8. Owner test on an F99, 2026-12-30

An owner's AULA F99 by cable (`258A:010C`, product name "Gaming Keyboard"), on macOS in Chrome, run from a
local build of OpenKey with experimental writes on. The fixture is
[`aula-f99-owner-test-hw.json`](../fixtures/verification/aula-f99-owner-test-hw.json).

### What worked

| Step                                   | Result                                                                                                                                                                                              |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Descriptors                            | Four collections in one device: consumer `000C:0001` (input 2); vendor `FF00:0001` with input 3; feature 5 (5 B); feature 6 (519 B) with input 6. Matches §2.                                       |
| Identity `82 01`                       | Answered at once; OpenKey named the board **AULA F99**. On macOS the reply comes back without the report ID (first byte is the command).                                                            |
| Key map, Windows table, base (`03`, 0) | **Verified.** 17 keys changed to Colemak from the Keymap page; read back identical, and the owner typed Colemak in Windows mode.                                                                    |
| Key map, Windows table, base and Fn    | Read back identical; not yet confirmed by typing. F1–F12, Win/Alt and right Alt set to the Mac table's codes (below), Fn+F1–F12 set to plain F1–F12, then Esc and Caps Lock swapped.                |
| Profiles                               | Saved from the keyboard after each step. Not yet tested: whether **Apply** restores the special codes (`08 03 02 00` keyboard light, `00 08 00 2B` Cmd+Tab) that the Keymap page has no picker for. |
| Mode                                   | Reads of the Windows table gave the same bytes in Windows mode and in Mac mode (Fn+E on this F99). Roserrosie's notes say the F87 PRO answers only in Windows mode; the F99 answered reads in both. |

### The Mac table stayed unchanged after both parameter 4 writes

In Mac mode the F99 types from a different table than the Windows one: after the Colemak write, E typed F
in Windows mode and E in Mac mode. That table could be read, but the writes tried here left it unchanged.

- **Parameter `4` and `5` (`layer | 1 << 2`, from RK's web driver) do not select a layer.** Right after any
  read of the Windows table (parameter 0–3), parameter 4 and parameter 5 return the same bytes.
- **Each further read starts 8 bytes earlier than it should.** The first read after a Windows read returns 8
  bytes before the table (`00 00 00 00 00 00 5A A5`, the end of the previous block) and then the first 504
  bytes of the Mac base layer. The next one returns the Mac Fn layer from 16 bytes before it, then 24. The
  keyboard sends 512 bytes per read but moves on by 504, so reads walk through the Mac layers in turn,
  whatever the parameter. Any Windows read starts the walk again.
- **Both writes tried were ignored.** Two writes of one key (E → F) to parameter 4 left every table byte-for-byte as it
  was, and Mac mode still typed E: one with the 512 bytes exactly as read, and one in the Windows block shape
  (504 bytes of keys, zeros, `5A A5` at 510). The Windows tables were unchanged after both.
- None of the five open-source AULA drivers in §3 sends parameter 4; Roserrosie's rejects layers other than 0–3.
  [vndarkblue/aula-keybind](https://github.com/vndarkblue/aula-keybind) also reports reads of report 6 that
  return "flash / status data from an unrelated endpoint". The Mac table is most likely fixed in the firmware,
  and Mac mode (key function `07 00 00 1A`, Fn+E) switches to it. A USB capture of AULA's own software
  changing a key in Mac mode would settle it.

OpenKey therefore does not offer Mac layers for the F99. To use the F99 on a Mac with its own key map, use
Windows mode and give the Windows table the Mac table's codes:

| Slot | Key         | Windows table | Mac table (factory) | Meaning in Mac mode               |
| ---: | ----------- | ------------- | ------------------- | --------------------------------- |
|    6 | F1          | `0000003A`    | `02000070`          | brightness down (consumer `0070`) |
|   12 | F2          | `0000003B`    | `0200006F`          | brightness up (consumer `006F`)   |
|   18 | F3          | `0000003C`    | `0008002B`          | Cmd+Tab                           |
|   24 | F4          | `0000003D`    | `0008000B`          | Cmd+H                             |
|   30 | F5          | `0000003E`    | `08030200`          | keyboard light down               |
|   36 | F6          | `0000003F`    | `08030100`          | keyboard light up                 |
|   42 | F7          | `00000040`    | `020000B6`          | previous track                    |
|   48 | F8          | `00000041`    | `020000CD`          | play/pause                        |
|   54 | F9          | `00000042`    | `020000B5`          | next track                        |
|   60 | F10         | `00000043`    | `020000E2`          | mute                              |
|   66 | F11         | `00000044`    | `020000EA`          | volume down                       |
|   72 | F12         | `00000045`    | `020000E9`          | volume up                         |
|   11 | Win (left)  | `00080000`    | `00040000`          | Option                            |
|   17 | Alt (left)  | `00040000`    | `00080000`          | Cmd                               |
|   53 | Alt (right) | `00400000`    | `00800000`          | right Cmd                         |

Every other key of the Mac base layer equals the Windows one. In the Windows Fn layer, Fn+F1–F12 hold the
media codes above (F3 and F4: `0004002B` Alt+Tab, `00040029` Alt+Esc); the Mac Fn layer was read but not
compared.

### Still to do

- Confirm by typing: the Mac-style F-row and modifiers, plain F1–F12 on Fn, and the Esc/Caps Lock swap.
- Unplug and reconnect, then check the key map is kept.
- Lighting, sleep, macros and per-key colours (§7, steps 2, 3 and 6) were not run.
- A capture of AULA's software writing a Mac-mode key, to know whether the Mac table can be written at all.
