# DrunkDeer and NuPhy

Three protocols, all read as text from the makers' own web apps ([drunkdeer-antler.com](https://drunkdeer-antler.com) and
[drive.nuphy.io](https://drive.nuphy.io)). Facts only: no code of either app is used. Everything is tested against
simulated keyboards; no owner has confirmed it yet.

| Adapter             | Keyboards                                                     | Channel                     |
| ------------------- | ------------------------------------------------------------- | --------------------------- |
| `drunkdeer`         | DrunkDeer `19F5:FBxx`, NuPhy with magnetic switches           | `0001:0000`, report 0, 64 B |
| `drunkdeer-classic` | DrunkDeer `352D:23xx` and `1A81:2094`                         | `FF00:0000`, report 4, 63 B |
| `nuphy-u1`          | NuPhy Kick75, Air V3, Halo Lite, Halo V2 ISO, Node75, Node100 | `0001:0000`, report 0, 64 B |

## `drunkdeer`: the 19F5 series and NuPhy HE

Requests start with `55`, answers with `AA`; blocks are read and written in packets of 56 bytes.

| Read | Write | What                                                    |
| ---- | ----- | ------------------------------------------------------- |
| `03` |       | firmware                                                |
| `04` |       | active profile, number of keys                          |
| `05` | `06`  | 64 bytes for each profile: rate, sleep, locks, lighting |
| `07` |       | key map from the factory                                |
| `08` | `09`  | key map, four layers for each profile                   |
| `0A` | `0B`  | colours of single keys                                  |
| `0C` | `0D`  | macros, 2 KB together                                   |
| `A0` | `A1`  | switches, eight bytes for each key                      |
| `A2` | `A3`  | several actions at different depths of one press        |
| `A4` | `A5`  | tap or hold                                             |
| `A6` | `A7`  | on/off keys                                             |

A switch record holds the switch type, the key's priority in a pair, the Rapid Trigger mode, the actuation point in 0.01 mm, the two
Rapid Trigger distances and the two dead zones. The Rapid Trigger distances have their own unit (0.01, 0.005 or 0.001 mm). The two makers
keep the bits for that unit in opposite order.

OpenKey changes the profile the keyboard is on. It sends only the packets that differ, then reads the block again and
compares.

**Never sent:** calibration (`A8`, `A9`), reset (`EE`), the start of the firmware updater (`5F`) and everything that touches the
program memory (`80`–`84`). Keyboards waiting for new firmware have other USB numbers; OpenKey does not list or open those.

## `drunkdeer-classic`: A75, G75, G65, G60 of the first series

Several models share a USB number. The answer to `A0 02` names the model, its firmware and its switches, and OpenKey picks the key drawing from
it.

- **Actuation and Rapid Trigger**: `B6` in steps of 0.1 mm, or `FD` in steps of 0.01 mm where the firmware has it. `FD 07` reads them
  back; keyboards with only `B6` cannot report them.
- **Rapid Trigger** is one switch for the whole keyboard (`B5`). Keys left without it get the longest distance.
- **Key map**: `A0 02 04`, nine keys in a packet, three layers. It cannot be read, so OpenKey writes the whole layer from what it wrote
  last or from the factory table, and shows it that way.
- **Lighting**: `AE 01`; colours of single keys go in packets of 13 keys. The strip of the X60 is `C2 20`.

**Never sent:** `AA` (reset), `AB` (deletes a profile) and `A2` (changes how many profiles there are). No key can be given the
reset function.

## `nuphy-u1`: NuPhy keyboards that VIA does not know

The packets look like the ones above, but the length, address, mode and data are XORed with one byte. The computer sends 56 random
bytes with command `EE`, and the 21st is that byte. OpenKey agrees on a new one before each change, because another program may have
picked its own in between.

Mac and Windows mode have separate key maps, macros and lighting. OpenKey changes the mode the switch on the keyboard is in.

The adapter has a list of the commands it may send. Everything else is refused in code, among it `B4` (restores the layers), `F1`
(clears the keyboard) and `EF` (starts the firmware updater).

Colours for single keys depend on the firmware: Air75 V3 from 1.0.16.6, Kick75 from 5.0.3.8. The knob can be changed on every layer.
The receiver has no settings channel, so the cable is needed.
