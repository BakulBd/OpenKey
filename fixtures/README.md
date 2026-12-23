# fixtures/

Evidence-backed byte sequences used by the tests. Every file records the device, firmware, transport,
interface, report ID, raw bytes, the expected parsing, its source and a confidence level.

* `*-hw.json` – captured from real hardware (VERIFIED); replayed by `tests/device/hardware-replay.test.ts`.
* `sonix-feature-*.json` – golden values reproduced from the official driver's code paths (OBSERVED).
* `rgb/mk870-lighting-captures-issue13.json` – the 45 lighting writes an FL Esports MK870 owner
  captured on Linux (issue #13), each with what the owner set; replayed byte for byte by
  `tests/protocol/winbond.test.ts` (OBSERVED: captured on hardware, not by OpenKey's own write).
* `rgb/ak35i-v4-owner-rgb-captures.json` – the vendor driver's lighting traffic to an AJAZZ AK35i V4 and
  its 105-entry LED map, captured and published by the keyboard's owner in
  [Delcado19/OpenKey](https://github.com/Delcado19/OpenKey) (MIT); replayed byte for byte by
  `tests/integration/ak35i-v4.test.ts` (OBSERVED: captured on hardware, not by OpenKey's own write).
* `keymap/aula-f75-stock.json` – the factory key maps (normal and Fn layer) of a stock AULA F75, read by the
  author of [bakiakyol/aula-f75-hub](https://github.com/bakiakyol/aula-f75-hub) (MIT) before any change;
  `tests/protocol/by-tech.test.ts` holds OpenKey's key table against it (OBSERVED: read from hardware, not
  by OpenKey itself).
* `device-info/ak820-max-plus-usb-1.07.json` – USB identity and raw report descriptors of the test unit.
* `diagnostics/*.json` – sanitized diagnostic packages (support bundle v2): identity and HID
  descriptors only, never packets, typing, keymaps or serial numbers. Each carries a `fixture` block
  with its source, what it does **not** record, and the expected detection outcome. Fixtures A and B
  are regression guards: neither may ever become a supported or write-capable device through
  descriptor similarity (`tests/safety/invariants.test.ts`). They can also be loaded in the web app
  (Research lab → Offline analysis).
