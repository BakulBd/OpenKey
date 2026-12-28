# PhotonLink

The protocol of the **AULA WIN 60 SE** (`38A6:291A`). Read as text from AULA's own web driver, A HUB
([hub.aulacn.com](https://hub.aulacn.com)). Facts only: none of its code is used. OpenKey is tested against a simulated keyboard; no owner
has confirmed it yet.

The WIN60 V2 (`38A6:291B`) and the WIN60 V2 SE (`38A6:2920`) use the same protocol. OpenKey does not offer them: the app does not say what
their keys do from the factory, and a wrong table would show and write the wrong keys.

## Packets

USB interface `FF00:0001`, 64 bytes in both directions, no report ID:

| Byte | What                                                                                                 |
| ---- | ---------------------------------------------------------------------------------------------------- |
| 0    | session: any number from 1 to `FE`; the answer repeats it. `FF` is what the keyboard says by itself  |
| 1    | command                                                                                              |
| 2    | sub-command                                                                                          |
| 3 …  | data; in an answer the values follow the bytes of the question. Numbers are big-endian; no check sum |

| Command | Sub-command | What                                                                                                 |
| ------- | ----------- | ---------------------------------------------------------------------------------------------------- |
| `01`    | `01`        | mode at 43 (0 = waiting for firmware), firmware at 44, then layers, rows, columns and profiles at 48 |
| `03`    | `01`        | layer, row → the 16-bit codes of a row, from byte 5                                                  |
| `03`    | `02`        | shortest distance of the switches in µm                                                              |
| `04`    | `01`        | layer, row, column, read/write, type, data: what one key does                                        |
| `04`    | `02`        | macros: 0 limits, 1 how a macro plays and its length, 2 its steps (14 in a packet)                   |
| `04`    | `03`        | row, column, read/write: switch settings of one key                                                  |
| `05`    | `01`, `02`  | areas of lights; where each key has its lights                                                       |
| `06`    | `01`        | light switches and minutes until the lights go out                                                   |
| `06`    | `02`        | on, effect, direction, brightness and speed (0–100)                                                  |
| `06`    | `03`        | list of colours, one for all effects                                                                 |
| `06`    | `05`        | single lights: row, column, position, colour; nine in a packet                                       |
| `07`    | `01`        | read/write, function, value: 2 Win lock, 6 polling rate, 7 profile, 8 Windows or Mac                 |

## Keys

A plain key (type `40`) is a 16-bit code: `10 uu` HID key, `4u uu` media key, `2x xx` mouse, `F5 nn` macro, `F1 01` Fn, `F3 nn` and `F8 nn`
functions. `10 00` is nothing and `10 01` nothing on this layer.

On the main layer a key can hold a record instead. The maker's app removes it (type `00`) before it writes another, and OpenKey does the
same:

| Type | What              | Data                                                                                                          |
| ---- | ----------------- | ------------------------------------------------------------------------------------------------------------- |
| `C0` | key combination   | number of modifiers, their codes, the key                                                                     |
| `E3` | dynamic keystroke | two depths in µm, then four times key, 0, bits: tap at the four points `08 04 02 01`, down between `80 40 20` |
| `E6` | tap or hold       | key while held, key on a tap, time in ms                                                                      |
| `E7` | on/off key        | key, time in ms                                                                                               |
| `EA` | key pair (SOCD)   | the places of both keys, their codes, mode (0 last key, 1 first, 2 second, 3 neither), wait in ms             |

Other records (`E2`, `E4`, `E8`, `EB`, `F0`–`F3`) are shown and kept as they are. A pair is written once and both keys report it.

## Macros and lights

A macro step is four bytes: down in the top bit, the wait after the step in the other 15, and the code of the key. How often a macro plays
belongs to the macro, not to its key.

Colours of single keys lie on top of the running effect, and black shows the effect again. The keyboard has no question for them.

## Never sent

The firmware updater (command `02`), restart, factory reset and reset of a function (`01`: 2, 3, 4), calibration (`07`: function 1), and the
commands `50` and `FF`. OpenKey refuses everything that is not in the table above. No key can be given restart, factory reset or
calibration (`F3 01`, `F3 00`, `F3 05`).

## Not known yet

- which way the effects run for direction 0 and 1;
- whether colours of single keys stay when the cable is pulled;
- how the second and third Fn layer are reached;
- what the Fn layers hold from the factory: the keyboard has no question for it.
