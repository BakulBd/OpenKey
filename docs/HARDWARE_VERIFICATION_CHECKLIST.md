# OpenKey Real Hardware Verification Checklist

OpenKey maintains strict honesty about what is **physically verified on real hardware** versus
**community-verified**, **protocol-validated in tests**, **experimental**, or **detection-only**.
A keyboard revision is only promoted to `verified` after an owner completes this checklist on a real
physical unit and submits a sanitized diagnostic bundle.

---

## 1. Pre-Flight Safety Checks

- [ ] **Close vendor software** (AJAZZ / RK / AULA / Synapse / iCUE / G HUB / Armoury Crate / SteelSeries GG) so the HID interface is not locked.
- [ ] **Use a direct USB data cable** (avoid passive USB hubs for initial verification).
- [ ] **Linux only**: Install OpenKey's scoped `hidraw` udev rules (`curl -fsSL https://openkey-alpha.vercel.app/linux/install-openkey-udev.sh | sudo sh`) and replug the keyboard.
- [ ] **Confirm zero speculative writes**: Open **Device Lab → Inspect** first if your model revision is unlisted.

---

## 2. Identification & Read-Only Validation

- [ ] Connect keyboard in OpenKey and open **Overview**.
- [ ] Record exact **USB VID:PID**, **Product String**, **Firmware Version**, and **Selected Protocol Adapter**.
- [ ] Verify the **Capabilities** matrix matches the hardware (no missing tabs, no bogus features claimed).
- [ ] Export a sanitized diagnostic bundle (**Device Lab → Export sanitized bundle**) — confirm it contains zero personal data or typed keystrokes.

---

## 3. Feature & Read-Back Verification

Check every capability supported by your keyboard:

- [ ] **Hardware RGB effects**: Change effect, brightness, speed, and color → verify diff confirmation → confirm read-back reports `VERIFIED` and physical LEDs match.
- [ ] **Per-Key RGB**: Paint at least 3 distinct keys → apply → confirm physical LEDs match the exact key positions on the layout map.
- [ ] **Keymap & Fn layer**: Remap 1 safe non-essential key (e.g. `Scroll Lock` or `Pause`) → apply → confirm in **Keyboard Tester**, then restore default.
- [ ] **Hall-Effect Actuation & Rapid Trigger** (if magnetic): Adjust actuation distance on `W/A/S/D`, try the keys in the **Keyboard tester**, and confirm no accidental chatter or 10× sensitivity scaling bug.
- [ ] **SOCD / Deadzones / Polling Rate** (if supported): Apply top/bottom deadzones or polling rate change → verify in **Latency Lab**.
- [ ] **TFT LCD Screen & Clock** (if screen-equipped): Sync clock and upload a 1-frame still + animated GIF → verify aspect ratio, orientation, and colors (no red/blue channel swap).

---

## 4. Persistence Check (Disconnect, Reconnect & Power Cycle)

- [ ] Click **Disconnect** in OpenKey, then **unplug the USB cable completely for 5 seconds**.
- [ ] Plug the keyboard back in (power cycle) and reconnect in OpenKey.
- [ ] Confirm every written setting (lighting, keymap, actuation/RT, deadzones, polling rate, screen) **persisted in onboard flash** and reads back identically.

---

## 5. Promoting a Device to `verified`

Open an issue or PR on [BakulBd/openkey](https://github.com/BakulBd/openkey/issues/new) with:

1. Your sanitized diagnostic JSON (`-hw.json` fixture)
2. Your OS, browser version, firmware version, and completed checklist above
3. Any quirks, layout mismatches, or unsupported firmware revisions observed
