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
2. Allow **crs-aa55cc33 identification** to read link status and battery. If it times out, check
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
Keychron command ledger](via-profiles.md) for the 42 manufacturer profiles. Other keyboards can use
a VIA definition, a QMK layout, a matrix grid or an on-device Vial definition.

## Not supported

SinoWealth-based "AK820 MAX" (`258A:010C`, `3554:FA09`, feature report ID 6) – one community source only.
