# Hardware test matrix

What has been run on physical keyboards. Simulator and mock tests are **not** hardware tests and are not
counted here.

Statuses: **VERIFIED** (run on hardware, result observed, read back where possible) · **PASS** (run on
hardware, expected result, no independent read-back) · **FAIL** · **NOT_TESTED** · **NOT_SUPPORTED** ·
**UNKNOWN** · **EXPERIMENTAL** (implemented, waiting for a hardware run).

## AJAZZ AK820 MAX PLUS (TFT) — `0C45:8009`, "AK820 MAX", fw 1.07 (bcdDevice)

Tester: project owner. Host: Linux. Writes run from OpenKey with the experimental opt-in on 2026-10-11 and
confirmed by the owner on the keyboard (`fixtures/verification/ak820-max-plus-owner-test-hw.json`).

| Feature                                   | USB                                           | 2.4 GHz       | Bluetooth     | Notes                                             |
| ----------------------------------------- | --------------------------------------------- | ------------- | ------------- | ------------------------------------------------- |
| Descriptor detection                      | VERIFIED                                      | NOT_TESTED    | NOT_TESTED    | `openak820 detect --verbose`                      |
| Protocol handshake (START)                | VERIFIED                                      | NOT_TESTED    | NOT_SUPPORTED | fixture `ak820-max-plus-start-handshake-hw.json`  |
| Keymap (base)                             | PASS (owner, 2026-10-11)                      | NOT_TESTED    | NOT_SUPPORTED | write-only firmware; cannot be read back          |
| Fn layer                                  | PASS (owner, 2026-10-11)                      | NOT_TESTED    | NOT_SUPPORTED | write-only                                        |
| Macros                                    | PASS (owner, 2026-10-11)                      | NOT_TESTED    | NOT_SUPPORTED | trigger-mode bytes INFERRED                       |
| Lighting effects                          | PASS (owner, 2026-10-11)                      | NOT_TESTED    | NOT_SUPPORTED | write-only                                        |
| Per-key colour read                       | VERIFIED                                      | NOT_TESTED    | NOT_SUPPORTED | fixture `ak820-max-plus-read-per-key-hw.json`     |
| Per-key colour write                      | VERIFIED (owner run + read-back)              | NOT_TESTED    | NOT_SUPPORTED | can be verified by read-back once run             |
| TFT image / GIF                           | PASS (owner, 2026-10-11)                      | NOT_SUPPORTED | NOT_SUPPORTED | official menu: no screen upload over 2.4 GHz      |
| TFT clock                                 | PASS (owner, 2026-10-11)                      | NOT_TESTED    | NOT_SUPPORTED |                                                   |
| Settings (sleep, debounce, Win/Alt locks) | PASS (owner, 2026-10-11)                      | NOT_TESTED    | NOT_SUPPORTED | write-only                                        |
| Live per-key preview                      | EXPERIMENTAL                                  | NOT_TESTED    | NOT_SUPPORTED | not part of the owner test                        |
| Profiles (on-board)                       | UNKNOWN                                       | UNKNOWN       | UNKNOWN       | no evidence either way                            |
| Battery                                   | NOT_SUPPORTED                                 | NOT_TESTED    | UNKNOWN       | readable only via receiver (official driver)      |
| Polling / latency                         | declared 1 ms (bInterval); cadence NOT_TESTED | NOT_TESTED    | NOT_TESTED    | measure with the Latency lab or `openkey polling` |

## Browser × OS

| Browser                          | OS                       | WebHID                         | App shell                         | Demo       | Real keyboard |
| -------------------------------- | ------------------------ | ------------------------------ | --------------------------------- | ---------- | ------------- |
| Chrome 154 (headless, automated) | Linux                    | available                      | PASS                              | PASS       | NOT_TESTED    |
| Chrome, Edge (desktop)           | Windows, macOS, ChromeOS | expected available             | NOT_TESTED                        | NOT_TESTED | NOT_TESTED    |
| Firefox, Safari                  | any                      | not implemented by the browser | NOT_TESTED (no WebHID dependency) | NOT_TESTED | NOT_SUPPORTED |
| Any browser                      | Android, iOS             | not available                  | NOT_TESTED                        | NOT_TESTED | NOT_SUPPORTED |

Automated browser runs: `tools/e2e/smoke.mjs` (CI and against the live deployment).

## Other devices

PASS results become VERIFIED in the capability model because the owner observed each result on the
keyboard (the firmware cannot report these settings back). They apply to `0C45:8009` over USB only.

### AJAZZ AK820 Max Plus (CRS) — `1A2C:8FFF` (receiver), `1A2C:A036` (USB)

**EXPERIMENTAL** for battery, effects and live per-key RGB. The [issue #20](https://github.com/BakulBd/OpenKey/issues/20)
report contains a Linux descriptor summary only. The shared receiver needs a confirmed model before
lighting. Physical checks are still pending for both links, including the layout, frame timing and
whether a selected effect survives a power cycle. No flash-save command is implemented.

### RK R75 RGB — `258A:015E`, "BY Tech Gaming Keyboard"

Attached to the development machine on 2026-10-11. Only its report descriptors were read (sysfs); nothing
was sent to it. Descriptor: vendor collection `FF00:0001` with feature reports 5 (5 B) and 6 (519 B), the
BY Tech command channel. Identification, settings read and the layout-teaching flow wait for the owner
to run them in the browser.

| Feature                  | USB        | Notes                                                             |
| ------------------------ | ---------- | ----------------------------------------------------------------- |
| Descriptor detection     | VERIFIED   | BY Tech candidate; consent asked before the identity read         |
| Identity read (GET_INFO) | NOT_TESTED | expected model code `0a 00 00 00 00 00` (RK driver configuration) |
| Settings page read       | NOT_TESTED |                                                                   |
| Lighting writes          | NOT_TESTED | blocked until the layout is taught or confirmed                   |

Every other catalogue entry is community, research or unsupported — see the Compatibility page.

## Next hardware runs (need the owner's consent; one at a time, backup first)

1. RK R75 RGB: install the Linux rule (`sudo sh udev/install-openkey-udev.sh`), replug, connect in the
   browser, allow identification, then Lighting → Teach OpenKey (reads only).
2. AK820: live per-key preview; 2.4 GHz receiver detection and battery.
3. AULA F75/F99 owners: identification and lighting writes with read-back.
4. Latency lab: vendor input reports and key-event cadence.

## Adapters added in December 2026

Implemented from the sources in [SOURCES_REVIEW.md](SOURCES_REVIEW.md) and tested against simulators only. Two exceptions, both
reported on 2026-12-28:

- **ENDORFY Thock 75% Wireless** (`3299:009E`): an owner confirmed key changes and lighting effects
  ([`endorfy-thock-75-owner-test-issue26-hw.json`](../fixtures/verification/endorfy-thock-75-owner-test-issue26-hw.json)).
- **DrunkDeer A75 Pro** (`19F5:FB5C`): an owner confirmed key changes and lighting, also after unplugging
  ([`drunkdeer-a75-pro-owner-test-issue25-hw.json`](../fixtures/verification/drunkdeer-a75-pro-owner-test-issue25-hw.json)).

| Adapter                                                                                                            | Keyboards                                                                                                             | Implemented                                                                                                                                                                       | Read-back                       | An owner can confirm                                                                  |
| ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------- |
| kaleidoscope-focus                                                                                                 | Keyboardio Model 01, Model 100, Atreus; Dygma Raise, Defy                                                             | custom key-map layers over USB serial                                                                                                                                             | yes, the whole map              | one key changed, then changed back                                                    |
| hyperx-alloy-elite-2, hyperx-alloy-origins-60, hyperx-origins-2-65, hyperx-alloy-fps, hyperx-alloy-origins-core    | the HyperX models of the same names                                                                                   | per-key and solid colours, refreshed while on                                                                                                                                     | no                              | colours stay on for a minute; the keyboard's own lighting returns after disconnecting |
| cooler-master                                                                                                      | 15 MasterKeys, MK, SK and CK models                                                                                   | per-key and solid colours, give back                                                                                                                                              | no                              | each key lights where the picture shows it                                            |
| xpg-summoner, hyte-keeb-tkl                                                                                        | XPG Summoner, HYTE Keeb TKL                                                                                           | per-key and solid colours                                                                                                                                                         | no                              | each key lights where the picture shows it                                            |
| evision-v2                                                                                                         | KeebMonkey WK870, BYGG CSB-ICL01                                                                                      | 19 effects, per-key colours                                                                                                                                                       | yes                             | an effect, then one painted key                                                       |
| evision-v2 (ENDORFY wired)                                                                                         | wired Thock, Thock TKL, 75% and Compact, Omnis; SPC Gear GK630K                                                       | 19 effects, per-key colours, key map, macros, polling rate, Win lock, rollover, arrow swap                                                                                        | yes, except key map and macros  | an effect, one painted key, then one key changed and changed back                     |
| evision-v2 (ENDORFY V2)                                                                                            | Thock V2 and Celeris 1800, cable and receiver                                                                         | 20 effects, per-key colours, four key layers, macros, Win lock, rollover, arrow swap, battery                                                                                     | yes, except macros              | an effect, one painted key, then one key changed and changed back                     |
| sonix-feature (ENDORFY)                                                                                            | Thock 75%, TKL, Compact and full size Wireless on the cable (issue #26)                                               | lighting, per-key colours, key map, macros, polling rate, Win lock, rollover, arrow swap                                                                                          | per-key                         | connects, an effect, then one key changed and changed back                            |
| sonix-feature (AK35i V4)                                                                                           | AJAZZ AK35i V4, German ISO                                                                                            | lighting, per-key colours                                                                                                                                                         | per-key yes, global lighting no | an effect and a painted key                                                           |
| qmk-via (magnetic)                                                                                                 | 34 Keychron and Lemokey HE variants                                                                                   | actuation point, Rapid Trigger                                                                                                                                                    | yes                             | one key's actuation point                                                             |
| fnatic-streak (change)                                                                                             | Fnatic Streak, miniSTREAK                                                                                             | colours now kept on                                                                                                                                                               | no                              | colours stay on for a minute                                                          |
| sonix-aa55                                                                                                         | 72 AJAZZ web-driver boards, 404 boards of the app AULA, Epomaker and about 32 other makers share, and their receivers | lighting, per-key colours, key map with tap-and-hold, on/off keys and key pairs, Fn layer, macros, polling rate, dead zones, actuation, Rapid Trigger, dynamic keystrokes, screen | yes, except the screen          | an effect with a direction, one key changed and changed back                          |
| winbond-lighting (magnetic)                                                                                        | AJAZZ AK820 MAX by NACODEX; AULA WIN60/68 HE                                                                          | lighting, actuation point, Rapid Trigger; AK820 MAX also key locks, base key map, macros                                                                                          | yes, except key map and macros  | the actuation point of one key; one key changed on the AK820 MAX                      |
| sonix-feature (models)                                                                                             | AJAZZ AK980 V2, AK650, AK832 Pro; 24 boards from the makers' Windows drivers                                          | as the AK820 MAX path; AK650 without settings                                                                                                                                     | as the AK820 MAX path           | a picture that fills the screen, one key changed and changed back                     |
| semico-lighting (models)                                                                                           | AJAZZ AK820, AK832 white, AK870 mixed colours; AULA F75 wired with one light colour                                   | effects, brightness, speed                                                                                                                                                        | no                              | lowest and highest brightness                                                         |
| royuan                                                                                                             | 1,221 boards (924 models) of ROYUAN's app, by device number                                                           | lighting, per-key colours, key maps with Fn layers, macros, sleep and debounce times, actuation, Rapid Trigger                                                                    | yes                             | one key changed and changed back; on magnetic boards the actuation point of one key   |
| by-tech (AULA, AJAZZ)                                                                                              | AULA F75, F87, F87 PRO, F99, F99 Pro, F108; AJAZZ AK870 V2                                                            | key maps with Fn layer, macros, per-key and effect colours, Win lock                                                                                                              | yes                             | one key changed and changed back                                                      |
| drunkdeer (rewritten)                                                                                              | DrunkDeer A75 Pro, Ultra, Master, Air, X60 (`19F5`); NuPhy HE                                                         | per-key actuation, Rapid Trigger and dead zones, key maps, macros, advanced keys, lighting, per-key colours, rate, sleep, locks                                                   | yes                             |
| drunkdeer-classic                                                                                                  | DrunkDeer A75, G75, G65, G60 (`352D`, `1A81`)                                                                         | actuation, Rapid Trigger, key maps, lighting, per-key colours, key pairs                                                                                                          | distances on newer firmware     |
| nuphy-u1                                                                                                           | NuPhy Kick75, Air V3, Halo Lite, Halo V2 ISO, Node75, Node100                                                         | key maps, macros, advanced keys, knob, lighting, sleep                                                                                                                            | yes                             |
| cooler-master-v3                                                                                                   | MK721, CK721, CK721 LINE, CK351                                                                                       | 16 effects, per-key colours                                                                                                                                                       | no                              |
| steelseries-apex3, -apex3-tkl, -apex-og, -m750; hyperx-elite-rgb; corsair-k55-xt; msi-gk30; aoc-gk500; cougar-700k | the models of the same names                                                                                          | effects of the keyboard, zones or per-key colours                                                                                                                                 | no                              |
| evga-z; das-keyboard-rgb; red-square-keyrox; lenovo-k500, -k510; skyloong-gk104; asus-sagaris; gaizhonggai         | the models of the same names                                                                                          | effects of the keyboard and per-key colours where it has them                                                                                                                     | no                              |

## Adapters added on 2026-10-17 (no hardware run yet)

Every feature below is **EXPERIMENTAL**: implemented from the cited sources and tested against
simulators only. Writes stay behind the experimental opt-in until an owner test produces a `-hw.json`
fixture. Exception: on the **FL Esports MK870** an owner verified the lighting, per-key colours,
base and FN1 key maps, macros and restore defaults
([`fixtures/verification/mk870-owner-test-issue13.json`](../fixtures/verification/mk870-owner-test-issue13.json));
its sleep time is still experimental.

| Adapter                                       | Keyboards                                                                                                                             | Implemented                                                                                                                     | Read-back                                            |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| hid-lamparray                                 | any HID LampArray (Windows Dynamic Lighting) keyboard                                                                                 | lamp layout read from the keyboard, per-key and solid colours, give back to the keyboard                                        | layout yes; colours no (standard has no colour read) |
| aj179-mouse                                   | AJAZZ AJ179 (cable, receiver)                                                                                                         | rate, DPI levels, lift-off, Motion Sync, Angle Snap, sleep, wake, debounce, lighting, battery; button mapping and macros        | settings yes; buttons and macros no                  |
| semico-lighting                               | AJAZZ AK992 wired                                                                                                                     | effects, brightness, speed                                                                                                      | no (write-only firmware)                             |
| hub-aa55                                      | AULA F87S 8K (cable, receiver)                                                                                                        | device info, battery, effect, colour, brightness, speed, key maps and Fn layer; per-key and knob-ring / side-light zones (F87S) | yes                                                  |
| sonix-feature (profiles)                      | AULA F108 Pro; AK35i V3 MAX and AKS075 via the screen-size choice                                                                     | everything the AK820 MAX path does, with each board's screen limits                                                             | as the AK820 MAX path                                |
| sonix-feature + sonix-dongle (NOVA75)         | AULA NOVA75 cable (0C45:800A) and receiver (05AC:024F)                                                                                | cable: as the AK820 MAX path, 107 frames; receiver: lighting, battery, sleep, response, game                                    | cable: as the AK820 MAX path; receiver: battery only |
| by-tech (models)                              | RK R75, M87, M75 and 31 more RK boards from RK's web driver                                                                           | lighting, key maps (normal, FN1, FN2), per-key colours; M87 screen clock                                                        | yes, except the clock                                |
| razer-chroma                                  | 67 Razer keyboards                                                                                                                    | effects, brightness, per-key matrix                                                                                             | brightness yes                                       |
| wooting-rgb                                   | Wooting One, Two, 60HE, 80HE, UwU RGB                                                                                                 | per-key, solid, give back to the profile                                                                                        | no                                                   |
| evision                                       | EVision firmware boards (Redragon …, AJAZZ AK820 wired RGB)                                                                           | 18 effects, brightness, speed, direction, per-key                                                                               | no                                                   |
| winbond-lighting                              | FL Esports MK870 (0416:C345), Pulsar PCMK TKL (0416:B23C), AULA WIN60 HE / WIN68 HE (2E3C:C365, lighting, per-key and actuation only) | lighting, per-key, base and FN1 key maps (keys, combos, media, macros), macros, sleep, model check                              | no                                                   |
| rk-classic                                    | 78 Royal Kludge models on RK’s list (RK61, RK68, RK84, RK87, RK100 …)                                                                 | lighting, sleep, key map and per-key colours on RK’s own key table                                                              | no                                                   |
| rk-m87-receiver                               | RK M87 2.4 GHz receiver (258A:0150)                                                                                                   | screen clock, link state                                                                                                        | link state yes                                       |
| bloody-b820r, hyperx-alloy-origins, ducky-rgb | A4Tech Bloody B820R, HyperX Alloy Origins, Ducky One 2 RGB                                                                            | direct per-key and solid colours                                                                                                | no                                                   |
| steelseries-apex                              | SteelSeries Apex 5/7/9/Pro                                                                                                            | direct per-key and solid colours, give back                                                                                     | no                                                   |
| logitech-hidpp                                | Logitech G915, G915 TKL, G815 (cable, Lightspeed)                                                                                     | name, battery, per-key and solid colours, give back                                                                             | battery yes                                          |
