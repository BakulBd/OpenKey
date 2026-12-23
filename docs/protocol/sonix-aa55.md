# `sonix-aa55`: Sonix online-driver protocol

Reimplemented from the official web driver at https://ajazz.driveall.cn (bundles
`layout-classic-CcyMQaqB.js` and `layout-classic-DRD28tSm.js`, read as text). Function names refer to the first one.
Used by every keyboard of that web driver (72 boards and 46 receiver entries), and by the keyboards of the app that AULA, Epomaker,
LEOBOG, EWEADN, GANSS, Womier and about 30 other makers ship under their own names: 404 more boards on the cable and 183 receiver
entries, read from AULA's "F99 MAX" driver.
**Not hardware-verified by OpenKey** (the test unit belongs to `sonix-feature`); everything here is
OBSERVED from official code unless marked INFERRED.

## Selection

The official driver keeps one configuration per `vid-pid-productName` and accepts collections with
usage page FF68, FF80, FF60, FF00, FF01 or FF1B (`B()`). Packet size is
`collections[0].outputReports[0].reportCount` (default 32). OpenKey additionally requires an output
report ≤ 64 bytes and excludes FF60:0061, so QMK raw HID and 4096-byte data pipes (AK820 MAX) are
never treated as AA/55 command pipes.

`pnpm ajazz-web <bundle>` turns those configurations into `web-boards.json` (keys, effects, polling rates, screen, travel,
advanced keys) and the catalogue's `ajazz-web.json`. A keyboard gets the features of its own entry and nothing else.
`pnpm maker-app <folder>` does the same for the makers' app (`maker-boards.json`, `maker-app.json`). An unlisted keyboard of the
family gets what the device information proves, and no key drawing.

**Receivers.** They share one USB identity (`0C45:FEFE` and others) and a general name. Bytes 12–15 of the device
information name the keyboard behind the receiver; the web driver keeps one entry for each pair of numbers.

## Frames (`ht`, `hd`)

```
out: AA cmd len addrLo addrHi opt0 opt1|last opt2 payload…   (packetSize bytes, report ID 0)
in:  55 cmd len addrLo addrHi …      payload from byte 8
```

`ya` splits `contentSize` into `packetSize − 8` byte chunks; chunk _i_ uses `addr = addrStart + i·(packetSize−8)`;
byte 6 = 1 on the last chunk unless `isNeedLastPacketFlag` is false. Each chunk waits for the response
with the same command (500 ms, 3 retries).

## Commands used by OpenKey

| cmd         | Name                                               | Size                |
| ----------- | -------------------------------------------------- | ------------------- |
| 0x10        | GET_DEVICE_INFO                                    | 48                  |
| 0x11 / 0x21 | GET/SET_GAME_MODE                                  | 56                  |
| 0x12 / 0x22 | GET/SET_KEY                                        | 512 (128 slots × 4) |
| 0x16 / 0x26 | GET/SET_FN_KEY                                     | 512                 |
| 0x1C / 0x1F | GET_DEFAULT_FN_KEY_MATRIX / GET_DEFAULT_KEY_MATRIX | 512                 |
| 0x13 / 0x23 | GET/SET_LED_EFFECT                                 | 16                  |
| 0x14 / 0x24 | GET/SET_CUSTOM_LED_DATA                            | 512                 |
| 0x15 / 0x25 | GET/SET_MACRO                                      | index 400 + data    |
| 0x17 / 0x27 | GET/SET_MAGNETIC_AXIS_RT                           | 1024 (128 × 8)      |
| 0x18 / 0x28 | GET/SET dynamic keystrokes                         | records of 16 bytes |
| 0x1B / 0x2B | GET/SET_LIGHT_BOX                                  | 24                  |
| 0x34        | SET_TEMPORARY_COMMAND_DATA (TFT clock)             | 10                  |
| 0x50        | SET_TFT_USER_ANIMATION (FF67 pipe, ack 0x41)       | chunked             |

**Blocked by OpenKey:** 0x0F factory reset, 0x4F flash download, 0x64–0x6A calibration and
simulation tests, 0x80–0x86 and 0x88 OTA (including `OTA_DEVICE_ENTER_BOOT`). The transfer layer throws
`SafetyBlockedError` before anything is sent.

## Device info (`_n`)

`0 romSize · 1 macro space valid · 2–3 macroSpaceSize · 4–5 vid · 6–7 pid ·
8–9 version ((b8 & 15) + (b8 >> 4)·10 + b9·100)/100 · 10–11 sensor (FFFE mouse, FFFD hub) · 12–13 manufacturer ·
14–15 product · 16 workMode · 17 battery % · 18 charging · 19 profile · 20–21 axisInfo · 22–23 tftMaxFrames ·
24–25 gifMaxFrames · 26–27 ledMaxFrames · 28 tftDirection (1 = on its side, FF = no screen) · 29 rtPrecision ·
30 frameVersion · 31 lightingVersion · 32 firmwareStatus (1 = waits for an update) · 35 screen byte order`

The probe confirms the family when the VID/PID fields equal the USB identity.

## Settings (`wn`, `bd`)

`1 gameMode · 2 fnSwitch · 3 sleepTime · 4 keyDelay · 5 reportRate (3 = 1000, 4 = 2000, 5 = 4000, 6 = 8000 Hz) ·
6 systemMode · 7 tftDisplayTime · 8 top dead zone · 9 bottom dead zone (1/100 mm) · 11 stabilityMode · 14 autoCalibration ·
15 singleKeyWakeup · 16 pushButtonMode · 17 nkroSwitch · 18–19 wirelessReportRate`

Byte 1 locks the Win key; "game mode" is only the bundle's name for it. OpenKey writes back every byte it does not edit.

## LED effect (`Fn`, `zd`)

`0 mode · 1–3 RGB · 4 FF · 5–7 secondary RGB · 8 colorMode · 9 brightness · 10 speed · 11 direction · 12 effectModeType · 14 AA · 15 55`.
Directions: right 0, left 1, up 2, down 3. Effect 128 shows the per-key colours. Brightness and speed ranges, extra effects and
missing effects come from the board's entry. The light box block has the same first eleven bytes in 24 bytes.

## Key map

A key is `page p1 p2 p3`. Pages 1 (mouse), 2 (keyboard), 3 (consumer) and 6 (macro) are shared with `sonix-feature`, see
[`families/common/key-slot.ts`](../../packages/protocols/src/families/common/key-slot.ts). Slot indices are the online
driver's `keyList.value` numbers (Esc = 0, F1 = 1 …).

| Page  | Meaning                    | p1, p2, p3                                                          | OpenKey            |
| ----- | -------------------------- | ------------------------------------------------------------------- | ------------------ |
| 7     | combination (CB)           | modifier, modifier, key                                             | edits              |
| 8     | dynamic keystroke (DKS)    | record number                                                       | edits              |
| 15    | multi-point trigger (MPT)  | record number                                                       | shows, never edits |
| 9     | tap and hold (MT)          | held key, tapped key, time ÷ 10 ms                                  | edits              |
| 10    | on/off (TGL)               | key                                                                 | edits              |
| 11    | opposite keys (SOCD)       | 1 first wins, 2 second wins, 3 last wins, 4 neither; then both keys | edits              |
| 12    | opposite keys (RS)         | then both keys; the deeper one wins                                 | shows, can remove  |
| 13    | keyboard function          | 24-bit number                                                       | offers known ones  |
| ≥ 128 | function, `frameVersion` 1 | two numbers: one for holding, one for tapping                       | offers known ones  |

Both keys of a pair hold the same four bytes, so OpenKey changes or removes them together. A reset function is never offered
and never written. An entry equal to the factory table, all zero, or naming the key's own function counts as unchanged.

## Magnetic switches

128 entries of 8 bytes: `axisType · flags · actuation u16 · press u16 · release u16`. Flag bit 0 = Rapid Trigger over the
whole travel (continuous), bit 1 = "rampage" mode; other bits are written back unchanged. The actuation point counts 1/100 mm
(1/1000 when `rtPrecision` is 2), the two Rapid Trigger distances 1/100 mm (1/1000 when it is 1 or 2). Rapid Trigger is on when
either distance is set.

## Dynamic keystrokes

The key's entry holds only a record number. The record, 16 bytes, says what happens at the four depths of a press:

| Bytes       | Meaning                                                                                            |
| ----------- | -------------------------------------------------------------------------------------------------- |
| 0–3         | depths in 0.1 mm: first and second on the way down, first and second on the way up; all 0 = unused |
| 5, 7, 9, 11 | HID usage of each of up to four keys; the byte before each stays 0                                 |
| 12–15       | one byte for each depth: low half = keys that tap, high half = keys held until the next depth      |

OpenKey edits a record only when it holds nothing but this. A record that holds more is kept as it is and shown.

## Macros (`Rn`, `ek`)

Index: 100 × u32 offsets (0 = empty) written with the last-packet flag cleared; data from offset 400:
header `[u16 entries×2, 0, 0]`, entries `[delay lo, delay hi, keyCode, flags]` with flags
keyboard `B0`/`30`, mouse `90`/`10`. The space is 512 bytes unless byte 1 of the device information or the board's entry says
that `macroSpaceSize` is real.

## TFT (`ik`)

Payload: 256-byte header (`0xFF` filled, `[0]` = frames, `[1+i]` = UI delay × 5 for i < N−1,
`[N]` = 0) + RGB565 frames in the byte order of device information byte 35. Chunk header `AA 50 idxLo idxHi totLo totHi 50 06`,
payload `reportCount − 8` (4096) bytes, response command 0x41. OpenKey converts milliseconds to 2 ms units
(INFERRED) and keeps the upload behind experimental mode until verified.
