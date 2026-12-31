# Third-party software

OpenKey is MIT-licensed ([LICENSE](LICENSE)). It includes or depends on the following software. Versions
are pinned in `pnpm-lock.yaml`.

## Bundled into the web app

| Package                            | License | Use                                |
| ---------------------------------- | ------- | ---------------------------------- |
| react, react-dom, scheduler        | MIT     | user interface                     |
| gifuct-js, js-binary-schema-parser | MIT     | GIF decoding for the screen studio |

## Fonts in the web app

Self-hosted, unmodified WOFF2 subsets, all under the SIL Open Font License 1.1. The licence text with the
copyright notices is [apps/web/src/fonts/OFL.txt](apps/web/src/fonts/OFL.txt) and is published with the
site at `/fonts/OFL.txt`.

| Font                       | Source                                                                                                        | Use                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------- |
| National Park              | [benhoepner/National-Park](https://github.com/benhoepner/National-Park)                                       | headings, buttons, key names |
| Atkinson Hyperlegible Next | [googlefonts/atkinson-hyperlegible-next](https://github.com/googlefonts/atkinson-hyperlegible-next)           | text                         |
| Atkinson Hyperlegible Mono | [googlefonts/atkinson-hyperlegible-next-mono](https://github.com/googlefonts/atkinson-hyperlegible-next-mono) | IDs, code                    |

The preview images (`apps/web/public/og.png`, `apps/web/public/og/brands/*`) and the README artwork are drawn
by `tools/og-gen` and `tools/readme-art` with the same fonts.

## Media in the web app

`apps/web/public/gallery/*.gif` are animated GIFs from Wikimedia Commons whose licence metadata says
**public domain** or **CC0** (checked when added, 2026-10-11). They were cropped or letterboxed to 128×128
and reduced to at most 48 frames. No conditions apply; credit is given anyway:

| File           | Original                                                                                                                                                             | Author                                     | Licence       |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ------------- |
| cat-tail.gif   | [Cat tail ani.gif](https://commons.wikimedia.org/wiki/File:Cat_tail_ani.gif)                                                                                         | GeeAlice                                   | Public domain |
| cat-1919.gif   | [Animated GIF from the 1919 Feline folies by Pat Sullivan.gif](https://commons.wikimedia.org/wiki/File:Animated_GIF_from_the_1919_Feline_folies_by_Pat_Sullivan.gif) | Pat Sullivan                               | Public domain |
| heart.gif      | [Animated heart5.gif](https://commons.wikimedia.org/wiki/File:Animated_heart5.gif)                                                                                   | Filthy cat                                 | Public domain |
| dog.gif        | [Dog galloping.gif](https://commons.wikimedia.org/wiki/File:Dog_galloping.gif)                                                                                       | Eadweard Muybridge; animation by Waugsberg | Public domain |
| race-horse.gif | [Muybridge race horse animated.gif](https://commons.wikimedia.org/wiki/File:Muybridge_race_horse_animated.gif)                                                       | Eadweard Muybridge                         | Public domain |
| earth.gif      | [Earth-EpicDay260-20150917 (cropped).gif](<https://commons.wikimedia.org/wiki/File:Earth-EpicDay260-20150917_(cropped).gif>)                                         | NASA / DSCOVR EPIC                         | Public domain |
| globe.gif      | [Rotating globe s.gif](https://commons.wikimedia.org/wiki/File:Rotating_globe_s.gif)                                                                                 | NOAA NCEI base data                        | Public domain |
| newton.gif     | [Klassische Physik (Newtonpendel).gif](<https://commons.wikimedia.org/wiki/File:Klassische_Physik_(Newtonpendel).gif>)                                               | Rhetos                                     | CC0           |
| tesseract.gif  | [8-cell-simple.gif](https://commons.wikimedia.org/wiki/File:8-cell-simple.gif)                                                                                       | Jason Hise                                 | Public domain |
| hurricane.gif  | [Harvey Rainbow 20170825 2345 UTC.gif](https://commons.wikimedia.org/wiki/File:Harvey_Rainbow_20170825_2345_UTC.gif)                                                 | NOAA                                       | Public domain |
| zoetrope.gif   | [Optical illusion disc … (Corrected).gif](https://commons.wikimedia.org/wiki/File:Optical_illusion_disc_with_birds,_butterflies,_and_a_man_jumping-Corrected.gif)    | Library of Congress                        | Public domain |

The animations in the "Made by OpenKey" gallery (including the pixel-art cats) are generated by
`packages/tft/src/gallery.ts` and are MIT like the rest of OpenKey.

## CLI only (not in the web app)

| Package                                    | License          | Use                            |
| ------------------------------------------ | ---------------- | ------------------------------ |
| node-hid (+ node-addon-api, pkg-prebuilds) | MIT OR X11 / MIT | hidraw access on Linux         |
| pngjs                                      | MIT              | image input for screen uploads |
| jpeg-js                                    | BSD-3-Clause     | image input for screen uploads |

## Development only

TypeScript, Vite, Vitest, ESLint, typescript-eslint, Prettier, tsx, esbuild, playwright-core (browser smoke
test using the system Chrome) — not distributed.

## Not included

No source code from other keyboard projects is included. Protocol facts learned from public projects are
re-implemented independently and credited in [docs/PROTOCOL_SOURCES.md](docs/PROTOCOL_SOURCES.md) and
[docs/RESEARCH_MATRIX.md](docs/RESEARCH_MATRIX.md). See [docs/LICENSE_NOTES.md](docs/LICENSE_NOTES.md).

Vendor software (AJAZZ drivers) was analysed locally for interoperability and is never redistributed.

The BY Tech adapter (`packages/protocols/src/families/by-tech/`, AULA and RK keyboards) re-implements
the protocol documented by [leisiji/AulaSofwareLinux](https://github.com/leisiji/AulaSofwareLinux)
(MIT, Copyright (c) 2026 aula contributors); the AULA F75 settings page used by its simulator and tests
is that project's published hardware capture. RK model facts (the R75's model code and firmware
generation) come from RK's driver configuration as published by
[vinc3m1/kludgeknight](https://github.com/vinc3m1/kludgeknight) (GPL-3.0); only the facts are used, no
code or files. Its key matrix, colour table, effect numbers and the per-board factory key tables
(`packages/protocols/src/families/by-tech/rk-web.json`, built by `pnpm rk-web`) are facts read from
RK's own web driver (drive.rkgaming.com); none of its code is used or redistributed.

The VIA, Vial, ZMK Studio and libhmk adapters are written from public specifications and firmware
sources, facts only: VIA (the-via/app, the-via/reader, GPL-3.0: command layouts, layout-option bit
packing, custom-menu value encoding, KLE legend positions), Vial (vial-kb/vial-qmk and vial-gui,
GPL-2.0: Vial commands, QMK-setting ids and sizes; the setting labels are OpenKey's own), ZMK Studio
(zmkfirmware/zmk-studio-messages and zmk-studio-ts-client, MIT; zmk-studio, Apache-2.0: messages,
framing, parameter encoding) and libhmk (peppapighs/libhmk and hmkconf, GPL-3.0: commands, keycodes,
metadata and layout placement). The XZ/LZMA2 decoder and the protobuf wire codec are OpenKey's own
code written from the public format specifications; no runtime library is used for either. The VIA
board index (`packages/devices/src/via-index.json`) holds only USB IDs and names from
the-via/keyboards (GPL-3.0), facts with no definition content.

The adapters added on 2026-10-17 follow the same rule (own code, facts from the sources below):

- **hid-lamparray**: the public HID Usage Tables (Lighting And Illumination page); OpenRGB's
  HIDLampArrayController (GPL-2.0) as a cross-check.
- **wooting-rgb**: WootingKb/wooting-rgb-sdk (MPL-2.0, Copyright 2018 Wooting Technologies B.V.).
  No SDK file is included or modified; MPL-2.0 obligations apply only to distributed copies of those
  files.
- **aj179-mouse**: Rockeyxx/aj179-linux (MIT, Copyright (c) 2026 Omar), including button mapping and macro upload.
- **semico-lighting** (AJAZZ AK992): J0hnBloodborne/rea-jazz (MIT, Copyright (c) 2026 J0hnBloodborne).
- **winbond-lighting** (FL Esports MK870 and other Winbond 0416 boards): Mqlvin/keyboard-colour (MIT, Copyright (c) 2025 Mqlvin): lighting packet, effect and direction codes.
- **hub-aa55** (AULA F87S 8K, AJAZZ AK680): Dylan-1107/aula-f87s-hid (MIT, Copyright (c) 2026
  Dylan-1107), including its 87-key LED map; 10ishk/ak680-studio (Apache-2.0); somenever/not-ajazz-ak680-max-webhid
  (GPL-3.0, facts only).
- **AULA F108 Pro profile and layout**: parsiya/f108-pro (MIT, Copyright (c) 2026 Parsia Hakimian), key
  and LED indices from its published key table.
- **AJAZZ AK35i V3 MAX profile**: dantje/ajazz-ak35i-v3-max (MIT, Copyright (c) 2026 Daniel van Gerpen).
- **RK M87 screen clock** (BY Tech cable and the `rk-m87-receiver` adapter for its 2.4 GHz receiver): ElXreno/rk-m87-sync (MIT, Copyright (c) 2026 ElXreno); RK M75:
  Lightning-13/rk-m75 (MIT, Copyright (c) 2026 Ravi Sankannavar).
- **hub-aa55** key maps and **royuan** gen2 key maps: facts read from AJAZZ's web driver
  (ajazz.driveall.cn), MonsGeek's web driver (web.monsgeek.com) and RK's web driver; none of their
  code is used or redistributed.
- **rk-classic** key maps and per-key colours: rnayabed/rangoli and vinc3m1/kludgeknight (both GPL-3.0),
  facts only (report layouts, firmware key codes, custom effect number). The per-model key tables
  (`packages/protocols/src/families/rk-classic/keys.json`, built by `pnpm rk-keys`) are facts taken
  from the KB.ini files of RK's own Windows software as kludgeknight publishes them: key rectangles,
  Windows key codes and table indices.
- **razer-chroma**: openrazer (GPL-2.0) and OpenRGB (GPL-2.0), facts only; the model table (USB IDs,
  command set, transaction ids, matrix sizes) is data.
- **evision**, **bloody-b820r**, **hyperx-alloy-origins**, **ducky-rgb**, **steelseries-apex**:
  OpenRGB (GPL-2.0), facts only (USB IDs, report layouts, LED orders).
- **logitech-hidpp**: Solaar (GPL-2.0) and OpenRGB (GPL-2.0), facts only.

Added in December 2026, under the same rule:

- **AJAZZ AK35i V4 profile**: [Delcado19/OpenKey](https://github.com/Delcado19/OpenKey), a fork of this
  project (MIT, Copyright (c) 2026 Bakul Ahmed and OpenKey contributors). Its owner published captures of the
  vendor driver; `fixtures/rgb/ak35i-v4-owner-rgb-captures.json` holds selected payloads and the LED map
  from them.
- **kaleidoscope-focus**: Kaleidoscope, Chrysalis and Bazecor (all GPL-3.0), facts only (Focus commands,
  key codes, matrix sizes, key coordinates).
- **hyperx-\***, **cooler-master**, **xpg-summoner**, **hyte-keeb-tkl**, **evision-v2** and the **fnatic-streak** keep-alive:
  OpenRGB (GPL-2.0), facts only (USB IDs, report layouts, LED orders, refresh intervals).
- **drunkdeer**, **drunkdeer-classic** and **nuphy-u1**: facts read from the makers' own web apps (drunkdeer-antler.com and
  drive.nuphy.io); none of their code is used or redistributed.
- **photonlink**: facts read from AULA's own web driver (A HUB, hub.aulacn.com); none of its code is used or redistributed.
- **glorious**: OpenMouse’s Glorious notes and Wheelguard (MIT), facts only (USB numbers, packets, factory key tables, key order).
- **sdcx-keypad**: parsaj-dev/sdcx-keypad (MIT), facts only (packets, layouts, key codes, macro storage).
- **bequiet**: bbossa/keyboard_bequiet_lightmount_rgb (GPL-2.0-or-later), facts only (packets, light numbers, positions); no code used.
- **by-tech-v3** AULA HERO 68: OpenMouse’s notes and an open HERO 68 program, facts only (USB numbers, packets, key positions).
- **lofree-flow-lite**: aaditagrawal/flow-control (MIT), facts only (packets, storage map, key codes).
- **arbiter**: OpenMouse’s Arbiter notes, facts only (USB numbers, packets, key codes).
- **niz**: cbingb666/niz-web (MIT), facts only (packets, key codes, key positions, firmware names).
- **nzxt-function**: the NZXT Function lighting plugins for SignalRGB, facts only (packets, zone offsets).
- **annepro2**: OpenRGB (GPL-2.0), facts only (USB numbers, packets, LED positions).
- **evision** key maps: dokutan/rgb_keyboard (GPL-3.0), facts only (packets, key places, key codes).
- **xsyd** (AJAZZ AK680 V3): the maker’s own web page hub.xsyd.top, facts only (commands, key codes, distances, USB numbers).
- **sparklink** (Slice75 HE): mMobiusStrip/slice75he-native (MIT), facts only (packets, key fields, light codes).
- **razer-chroma** (Huntsman V3 Pro switches): huntsman-v3-linux and huntsman-for-mac (GPL-3.0), facts only (command numbers, key numbers, light positions).
- **gk6x**: GK6X command-line tool (MIT, pixeltris/GK6X), facts only (packets, model numbers, key positions and shapes).
- **raven68**, HE30: OpenHelity HE30 (MIT), facts only (packets, memory addresses, key picture).
- **mchose**, more models: open-he-mchose (CC BY-SA 4.0), facts only (packets, factory key list and trigger entry of a real Jet 75 II, model list).
- **evision-v2**, Kreo Hive 75: myaumyauverse/kreoctl (MIT), facts only (effects, order of the lights).
- **wuque**: OpenMouse keyboard-protocol (AGPL-3.0) and Fried-toofuu/AEcontrol (MIT), facts only (packets, recorded replies, key places, effect names).
- **steelseries-apex**, Apex Pro Mini: bobcodeemail/OpenKeyboard and the public SignalRGB plug-ins, facts only (profile layout, order of the lights).
- **raven68**: italobeckman/openraven (MIT), facts only (packets, key places, key picture).
- **topre**: team-mirae/openhhkb (CC0), facts only (packets, key order of the Japanese HHKB).
- **sinowealth-pages**: Syozik/Redragon-keyboard-linux-app, AkumaRyujin/K500LEDCONTROLLER and EvanSunde/Sinodragon-cpp (no licence), facts only (report layout, effect order, LED numbers).
- **hhkb-studio**: yuja/hhkb-studio-tools (MIT) and team-mirae/openhhkb, facts only (packets, key grid, profile numbers).
- **by-tech**, Kreo, LEOBOG and Redragon K686 rebrands: OpenRGB (GPL-2.0), wfoyt/Redragon-Control (MIT), yashsinghcodes/kreo-backlight and PushkarDesai-06/Kreo-Hive65-Rgb-Linux, facts only (model codes, LED positions, what a real keyboard accepted).
- **mchose** and **m484**: OpenMouse keyboard-protocol (AGPL-3.0), facts only: packets, limits and what that project tried on real keyboards.
- **semico-lighting**, AULA F2067: progzone122/aegis-2067usb-protocol (GPL-3.0), facts only (one lighting report and the effect names).
- **cooler-master-v3**, **steelseries-apex3**, **steelseries-apex3-tkl**, **steelseries-apex-og**, **steelseries-m750**, **hyperx-elite-rgb**,
  **msi-gk30**, **corsair-k55-xt**, **aoc-gk500**, **cougar-700k**, **evga-z**, **das-keyboard-rgb**, **red-square-keyrox**,
  **lenovo-k500**, **lenovo-k510**, **skyloong-gk104**, **asus-sagaris** and **gaizhonggai**: OpenRGB (GPL-2.0), facts only (USB IDs,
  report layouts, effect numbers, LED orders).
- **ENDORFY keyboards** (**sonix-feature** and **evision-v2**): facts read from ENDORFY's own programs and web app; none of their code is
  used or redistributed. Cross-checked with [qMvhmoud/ENDORFY-macOS](https://github.com/qMvhmoud/ENDORFY-macOS) and
  [cocoKoniQ/signalrgb-spc-gear](https://github.com/cocoKoniQ/signalrgb-spc-gear) (both MIT), facts only.
- **Keychron, Lemokey and NuPhy layouts**: the manufacturers' QMK firmware (GPL-2.0), facts only (matrix
  positions, key positions, layer order, lighting and analog commands).

The MIT notices above are reproduced as those licences ask for substantial portions; OpenKey copies no
source file from these projects, so the notices are given as credit.

Full provenance, per-adapter licensing and the GPL analysis: [docs/THIRD_PARTY.md](docs/THIRD_PARTY.md).
The CLI bundle includes jpeg-js (BSD-3-Clause, Copyright (c) 2014, Eugene Ware);
its licence notice must accompany any redistribution of `tools/cli/dist/`.
