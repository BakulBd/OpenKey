# Roadmap

Status as of 2026-12-23. Phases follow the OpenKey plan; each item is marked by what actually exists.

| Phase             | Scope                                                                                                                                                                                        | State                                                                                           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 0 Audit           | architecture audit, research matrix, evidence inventory, deployment audit                                                                                                                    | done ([ARCHITECTURE_AUDIT.md](ARCHITECTURE_AUDIT.md), [RESEARCH_MATRIX.md](RESEARCH_MATRIX.md)) |
| 1 Foundation      | transport, fingerprint, adapter registry + manifests, capability engine, safety, transactions, history, state machine, mock HID with fault injection                                         | done, tested                                                                                    |
| 2 AK820 migration | flagship on the new model; safety levels; honest polling claim; ack-echo fix; regression tests                                                                                               | done; **writes await hardware verification**                                                    |
| 3 Product UX      | landing, demo, keymap/RGB/per-key/macro/screen studios, backup/restore, profiles, diagnostics, unknown-device mode, tester, latency lab, research lab, compatibility center, command palette | done                                                                                            |
| 4 AULA            | F75, F87, F99 and F108 series on the cable (`by-tech`), WIN60/68 HE, the F87S 8K and the boards of the shared makers' app                                                                    | done in the simulator; an owner has to confirm each model                                       |
| 5 ROYUAN          | 1,221 boards of the maker's app: key maps, Fn layers, macros, lighting, magnetic switches                                                                                                    | done in the simulator; receivers, dynamic keystrokes and the older command set are open         |
| 6 VIA / Vial      | VIA identification exists; Vial planned                                                                                                                                                      | research: needs a Vial board                                                                    |
| 7 Platform        | PWA, i18n (11 languages, ~30% translated beyond English), accessibility, security headers, lazy loading, docs                                                                                | done                                                                                            |
| 8 Vercel          | static deployment, live header verification, browser smoke test against the deployment                                                                                                       | done for the app; **real keyboard in the deployed app not yet tested**                          |

## Upgrade checklist (2026-10-11)

Evidence-platform upgrade ([PROJECT_AUDIT.md](PROJECT_AUDIT.md), [ARCHITECTURE_DECISION.md](ARCHITECTURE_DECISION.md)).

- [x] Phase 0 — audit, baseline, competitive research, architecture decision
- [x] Phase 1 — adapter contract v1, probe plans and consent, identification before drivers,
      verdict engine, write guard for every front end, safety invariant tests
- [x] Phase 2 — unknown-device lab: verdict card, consent-gated identification, diagnostic package
      v2, offline analysis (web + CLI), fixtures A/B regression guards
- [~] Phase 3 — AK820 vertical slice: identification and per-key read verified on hardware (earlier);
  evidence ledger and `openkey verify per-key` ready; **writes still unverified** (no hardware attached)
- [x] Phase 4 — backup/restore: cross-model guard; formats documented
- [x] Phase 5 — contributor platform: conformance kit, template adapter, adapter guide, ledger rules
- [x] Phase 6 — e2e extended (consent flow, offline analysis), docs, deployment ignore list
- [ ] Hardware: per-key write round trip, then the rest of the safe-experiment list

Results on 2026-10-11: `pnpm lint` pass · `pnpm typecheck` pass · `pnpm test` 21 files / 226 tests
pass (baseline 16 / 147) · `pnpm build` pass · `pnpm e2e` pass (headless Chrome: demo, unknown device,
consent-gated identification, offline analysis, offline reload). No hardware was attached.

## UX phase checklist (2026-10-11)

See [UX_AUDIT.md](UX_AUDIT.md), [UX_COMPETITIVE_RESEARCH.md](UX_COMPETITIVE_RESEARCH.md), [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).

- [x] A — audit of the rendered app at five widths, competitor workflows
- [x] B — session epoch, operation lock, status summary, status bar, connection journey
- [x] C — tokens, primitives (change bar, source note, error panel, file button, empty state), accessible navigation
- [x] D — keymap editor, change plan, supported action kinds, lighting workspace
- [x] E — Device Lab: evidence, preview, comparison, notes, issue text
- [x] F — macros, screen, profiles, backup, device settings on the shared patterns
- [x] G — accessibility audit, phone-width checks, physical-session and unplug browser tests, contrast

## Protocol coverage pass (2026-10-17)

- [x] HID LampArray (public standard) with the lamp layout read from the keyboard
- [x] Razer, Wooting, Logitech (HID++ 2.0), SteelSeries Apex, EVision, HyperX, Ducky, A4Tech Bloody
- [x] AULA F87S 8K / AJAZZ AK680 (web-driver protocol), AJAZZ AK992, AJAZZ AJ179 mouse
- [x] AULA F108 Pro profile; screen-size choice for unrecognised AJAZZ-protocol boards; RK M87 clock
- [x] Generic mouse settings page; doctor names vendor apps
- [x] Corsair CUE and Bragi, with the keep-alive they need
- [ ] Hardware runs for every new adapter (all experimental until a `-hw.json` fixture exists); the
      owner's RK R75 is the next candidate on hardware already at hand

## Coverage and first-use pass (December 2026)

- [x] 157 built-in Keychron, Lemokey and NuPhy layouts; 34 Keychron and Lemokey HE variants
- [x] Keyboardio and Dygma over USB serial; HyperX, Cooler Master, XPG and HYTE lighting; AJAZZ AK35i V4
- [x] Every AJAZZ web-driver keyboard; AK820 MAX by NACODEX, AK980 V2, AK650, AK832 Pro; tap-and-hold keys and key pairs
- [x] One keep-alive for every adapter that has to hold its colours
- [x] Keyboard finder on the start page, searchable compatibility and demo lists
- [x] README with generated support table and animated pictures
- [ ] Owner tests for everything above ([what to confirm](HARDWARE_TEST_MATRIX.md))
- [ ] Left out because the source has no reliable LED map or identity: Cooler Master third-generation
      firmware, Skyloong GK104 Pro, Valkyrie, Das Keyboard

## Next, in order of value

1. **Hardware verification of AK820 writes** (owner consent, one operation at a time): start with
   `pnpm openkey verify per-key --experimental` (read-back proves the write), then clock, lighting,
   settings, keymap (resolves the `04 27` conflict), macros, TFT. Each pass moves a ledger entry and a
   capability from OBSERVED to VERIFIED and out of experimental mode.
2. Run the deployed app with the real AK820 over WebHID on Linux, Windows and macOS.
3. Measure report cadence (latency lab and `openkey polling`).
4. 2.4 GHz receiver: detection and battery.
5. Complete translations (studio strings) with native-speaker review.
6. A second verified device family — whichever family a contributor can test on hardware first.
   Candidates: the Epomaker × AULA F75 Max (`0C45:800A`, same `sonix-feature` family: needs its product
   string, layout and a hardware run), VIA/Vial (public protocol with keymap read-back; needs a board),
   any ROYUAN board.
7. Layout confirmation flow for new boards (keys stay read-only until each slot is confirmed).

## Out of scope

Firmware flashing, bootloader access, any server component, accounts, telemetry.
