# Third-party software, sources and licensing

Detailed provenance and licensing record. The short notice for distributions is
[`/THIRD_PARTY.md`](../THIRD_PARTY.md); the policy summary is [LICENSE_NOTES.md](LICENSE_NOTES.md).
Checked 2026-10-11 against `pnpm-lock.yaml` and the installed packages.

## 1. Dependencies

| Package                                                                                                            | Version (installed) | Licence          | Shipped in                    | Use                                              |
| ------------------------------------------------------------------------------------------------------------------ | ------------------- | ---------------- | ----------------------------- | ------------------------------------------------ |
| react, react-dom (+ scheduler)                                                                                     | 19.3.0              | MIT              | web app                       | UI                                               |
| gifuct-js                                                                                                          | 2.1.2               | MIT              | web app (screen studio chunk) | GIF decoding                                     |
| js-binary-schema-parser                                                                                            | 2.0.3               | MIT              | web app (via gifuct-js)       | GIF parsing                                      |
| node-hid                                                                                                           | 3.4.0               | MIT OR X11       | CLI only                      | Linux hidraw                                     |
| pngjs                                                                                                              | 7.0.0               | MIT              | CLI only                      | image input                                      |
| jpeg-js                                                                                                            | 0.4.4               | BSD-3-Clause     | CLI only                      | image input (notice required when redistributed) |
| vite, @vitejs/plugin-react, TypeScript, Vitest, ESLint, typescript-eslint, Prettier, tsx, esbuild, playwright-core | lockfile            | MIT / Apache-2.0 | development only              | build and tests (not distributed)                |

No dependency was added in this upgrade. The web app ships three fonts under the SIL Open Font License 1.1
(National Park, Atkinson Hyperlegible Next and Mono); see [`/THIRD_PARTY.md`](../THIRD_PARTY.md).

## 2. Code provenance

All code in this repository was written for OpenKey/OpenAK820 under MIT. **No source code or documentation text
from another keyboard project is included.** One test fixture holds captures published under MIT in a fork of OpenKey
(AK35i V4, below). Where an implementation follows another
project's findings, the finding is cited as a fact in `manifest.provenance`, the protocol ledger or the
docs, and expressed independently.

| Area                                                                                                                | Facts learned from                                                                                                                                                   | Their licence                     | What OpenKey took                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `sonix-feature`                                                                                                     | AJAZZ official Windows driver V1.0.0.5 (static analysis)                                                                                                             | proprietary                       | interoperability facts (command codes, layouts, timing); no binary, asset, config file or text                                          |
| `sonix-feature`, `sonix-dongle` cross-check                                                                         | VitalyArt/Aula-F75-Max-Driver                                                                                                                                        | MIT                               | facts only (identity, page usage, command sequence); cited in the ledger. MIT would permit code reuse with attribution; none was needed |
| `sonix-aa55`                                                                                                        | AJAZZ online driver; the app in AULA's "F99 MAX" driver; wsclx/ak820pro-modder, w32394045-dotcom/ajazz-mk87, fraustiz/freejazz; somenever/not-ajazz-ak680-max-webhid | proprietary; MIT; GPL-3.0         | facts only (key numbers and positions, effects, limits, commands)                                                                       |
| `crs-aa55cc33`                                                                                                      | armoredvortex/ajazz-ak820-max-plus, arafatamim/OpenRGBAK820Plugin                                                                                                    | see public-research.md            | facts only                                                                                                                              |
| `royuan`                                                                                                            | ROYUAN's web driver (`iotdriver.qmk.top`); Sharkfin `docs/PROTOCOL.md` & USB ID table                                                                                | proprietary; GPL-3.0-or-later     | facts only (commands, checksums, USB IDs, key numbers and positions, limits); independently written                                     |
| `by-tech` AULA and AJAZZ boards                                                                                     | AULA's and AJAZZ's Windows drivers; Roserrosie/f87pro-web-driver, bakiakyol/aula-f75-hub, leisiji/AulaSofwareLinux                                                   | proprietary; MIT                  | facts only (key tables, packets); the factory key maps read by aula-f75-hub's author are a test fixture                                 |
| `sparklink`                                                                                                         | Royal Kludge web drivers (`drive.rkgaming.com`, `drive2.rkgaming.com`)                                                                                               | proprietary                       | interoperability facts only (packet framing, command IDs, 27 USB PIDs, micron scaling)                                                  |
| `madlions`                                                                                                          | `NasirA1991/madlions-control`                                                                                                                                        | MIT                               | protocol specification facts & 26 VID `373B` PIDs; independently implemented under MIT                                                  |
| `gmk87`                                                                                                             | `misaid/gmk87-tauri-app`                                                                                                                                             | MIT                               | 240×135 RGB565BE screen framing, BCD clock offsets & safety notes; independently implemented under MIT                                  |
| `logitech-gled`                                                                                                     | `MatMoul/g810-led`                                                                                                                                                   | GPL-3.0-or-later                  | facts only (12 wired USB PIDs, report `0x11`/`0x12` command framing & commit bytes); clean-room MIT implementation                      |
| `alienware-rgb`                                                                                                     | `BusyBeaverSoftware/k-rgb`                                                                                                                                           | GPL-2.0                           | facts only (AW410K/AW510K USB IDs, 64B effect & LED matrix framing); clean-room MIT implementation                                      |
| `kaleidoscope-focus`                                                                                                | Kaleidoscope, Chrysalis, Bazecor                                                                                                                                     | GPL-3.0                           | facts only (Focus commands, key codes, matrix sizes, key coordinates)                                                                   |
| `hyperx-*`, `cooler-master`, `xpg-summoner`, `hyte-keeb-tkl`, `evision-v2`, `fnatic-streak`                         | OpenRGB                                                                                                                                                              | GPL-2.0                           | facts only (USB IDs, report layouts, LED orders, refresh intervals)                                                                     |
| `sonix-feature` AK35i V4 profile                                                                                    | Delcado19/OpenKey (fork of OpenKey)                                                                                                                                  | MIT                               | the owner's driver captures and LED map, stored as a test fixture                                                                       |
| `sonix-feature` AK980 V2, AK650, AK832 Pro and 24 more boards                                                       | the makers' Windows drivers; donglover69/sonix-keyboard-studio, leonardofundora's AK832 Pro app; Wint3rNight/ak650-linux                                             | proprietary; MIT; none            | facts only (key and LED numbers, packet fields, screen sizes)                                                                           |
| `winbond-lighting` magnetic boards                                                                                  | lawnninja/ajazz820ctl; sgtflixy/AulaControl                                                                                                                          | MIT; Apache-2.0                   | facts only (command 21, status fields, key grid, one captured packet)                                                                   |
| `semico-lighting`                                                                                                   | garrythedude/AK820; AJAZZ's and AULA's Windows drivers                                                                                                               | MIT; proprietary                  | facts only (modes, brightness range)                                                                                                    |
| `qmk-via` built-in layouts and HE settings                                                                          | Keychron/qmk_firmware, nuphy-src/qmk_firmware                                                                                                                        | GPL-2.0                           | facts only (matrix and key positions, layer order, lighting and analog commands)                                                        |
| planned `aula-sinowealth`                                                                                           | cloudglides, not-ayan                                                                                                                                                | **no licence**                    | facts only (signature)                                                                                                                  |
| planned `vial`, `qmk-via`                                                                                           | QMK raw HID / VIA documentation                                                                                                                                      | GPL-2.0+ (QMK), GPL-3.0 (VIA app) | facts only                                                                                                                              |
| design ideas (identification before writes, evidence marks, read-only contribution bundles, read-back verification) | Sharkfin, Micro 2 configurator, Vial                                                                                                                                 | GPL-3.0, none, GPL-2.0            | ideas, independently designed (ideas are not copyrightable)                                                                             |

## 3. GPL and unlicensed sources

- **GPL-2.0 (Vial, Vialite, QMK) and GPL-3.0-or-later (Sharkfin, VIA, ReConf, W910 WebDriver, cvanelteren/OpenAula):**
  copying or translating their code into OpenKey would make that part a derivative work under the GPL,
  incompatible with distributing OpenKey as MIT-only. Protocol facts (command numbers, report layouts,
  checksums) are not protected expression and are re-implemented from scratch. Do not port functions,
  keycode tables or definition files.
- **No licence (OpenAula by not-ayan, cloudglides, Micro 2 configurator):** all rights reserved by
  default; nothing may be reused except facts.
- **VIA keyboard definitions (GPL-3.0):** importing a user's own definition file at runtime is data the
  user supplies; bundling definitions from that repository in OpenKey would not be acceptable.

If GPL code is ever needed it must live in a separately licensed, separately distributed component,
never inside the MIT packages. None exists.

## 4. Adapter licensing

Every adapter declares the licence of its own code in `manifest.license` (all `MIT` today); the
conformance kit rejects an adapter without one. A community adapter under another licence would have to
be distributed separately; it cannot be merged into the MIT packages. A permissively licensed main
application does not make an adapter's _sources_ permissively licensed: their status is recorded per
adapter in `manifest.provenance`.

## 5. Vendor material

Vendor binaries, installers, firmware and bundles are never committed (`vendor/` is git-ignored except
its README, and excluded from deployments). Brand names appear only to identify hardware; no logos or
product artwork are included. The app icons are original.

## 6. Open questions

- Whether the sanitized descriptor summaries for fixtures A and B came from devices owned by the
  project owner (assumed, as stated in the brief); they contain no personal data either way.
- jpeg-js (BSD-3-Clause) notice: the CLI bundle `tools/cli/dist/openkey.mjs` includes it; a release
  that distributes the bundle must carry its copyright notice (add to release notes).
