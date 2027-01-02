# Changelog

## Unreleased — AULA HERO 68 HE, Lofree Flow Lite, be quiet! Light Mount, SDCX macro pads, Glorious GMMK, NiZ, Anne Pro 2, NZXT Function, Arbiter Studio and key maps for Redragon

Simulator-tested by OpenKey and behind the experimental switch. Packets: [docs/protocol/more-families.md](docs/protocol/more-families.md).

**New keyboards**

- **AJAZZ AK992 RGB** (`320F:50C2` cable, `320F:50C3` 2.4 GHz receiver; experimental): 19 lighting effects, per-key colours across all 99 keys,
  polling rate, NKRO, Win lock, arrow swap, battery, single-layer key map and macros. Wired lighting, per-key colours, settings and battery were
  owner-tested on hardware with read-back; writes stay behind the experimental switch ([#35](https://github.com/BakulBd/OpenKey/issues/35)).
- **AULA HERO 68 HE**: actuation and Rapid Trigger for each key, key maps on three layers, macros, lighting, side light colour and polling rates
  from 125 to 8000 Hz.
- **Lofree Flow Lite 84** (firmware v1.66): Windows and Mac key maps with shortcuts and macros on any key, white lighting and settings.
- **be quiet! Light Mount**: a colour for each key, the strips and the knob, and a solid colour that the keyboard keeps.
- **SDCX macro pads** (HCY-K006, K009, SD014-K007, SD-K4 and G-LRA k6_n1, sold without a brand in many shops): every key and knob on all
  layers, 16 macros, lighting, a colour for each key and the sleep time.
- **Glorious GMMK Pro, GMMK 2, GMMK Numpad, GMMK 3, 3 Pro, 3 Pro Wireless, GMBK 75% and GMMK Eternal 96%** with the original firmware: key maps
  on three layers, macros, and the polling rate on most of them. Nobody has tried these commands on a real keyboard yet.
- **NiZ Atom66, Atom68, Micro82 and Micro84**: key maps on three layers with key combinations, a macro on any key, press counters, and per-key
  colours on the RGB versions.
- **Obinslab Anne Pro 2** with the stock firmware: a colour for each key.
- **NZXT Function, Function TKL and Function MiniTKL**: a colour for each zone.
- **Arbiter Studio Polar 65, 65+, 65 PRO, 75 PRO and Nimbus 65**: key maps, actuation, Rapid Trigger distance and lighting effects.

**More for keyboards that already worked**

- **AJAZZ AK680 V3** shows separate side lighting under **Lighting → Light zones** when the keyboard reports six modes for Decorative1.
  Tested in the simulator ([#32](https://github.com/BakulBd/OpenKey/issues/32)).
- **Redragon K550, K552, K556, K582, K587, K589, Tecware Phantom and Glorious GMMK** with the ANSI layout: key maps of three profiles and the polling
  rate, next to the effects and per-key colours.
- **Everglide AE64 Max and Pro**: Rapid Trigger can be switched on and off for each key.
- **Dareu COOL 68, Royal Kludge C60 HE and DrunkDeer**: Windows or Mac mode is now on the Device settings page.
- **Glorious GMMK 3 HE and Pro HE** have a page in the model guide: they use ROYUAN-type commands, so OpenKey can try to identify them. Not tested
  on a real one yet.

**Fixed**

- **AJAZZ AK680 V3** now offers 0.01 mm steps for actuation and Rapid Trigger on switches that report that precision and 1–4 mm of travel.
  Existing profiles keep their distances. Tested in the simulator ([#32](https://github.com/BakulBd/OpenKey/issues/32)).
- **The key list shows only what your keyboard can store.** Many keyboards take only some media, mouse, shortcut or rare keys. OpenKey offered all
  of them, and saving then failed. Ctrl, Shift, Alt and Win boxes that a key cannot have are now off too.
- **Royal Kludge C87 HE and its relatives**: a shortcut like Ctrl + C was saved as plain C. It is refused now. Keys with a function that OpenKey does
  not know, such as Fn, stay as they are when you change another key.
- **HMK firmware and the AJAZZ AJ179 mouse** no longer offer functions that they cannot store.
- **A macro on a key no longer ends in “different values”** on AULA F75, F87 Pro, F99, F108 and WIN 60 SE, DrunkDeer, NuPhy Air60 HE,
  Akko, MonsGeek, Epomaker RT100 and others. The keyboard had saved it correctly.
- **An empty macro on ROYUAN boards** cannot keep how often it plays. OpenKey now says so instead of reporting a difference.
- **Macros**: the button for a mouse click is gone on keyboards whose macros hold only keys (DrunkDeer, Raven68, NiZ, Redragon with the M484 chip).
- **Lighting is checked the way the keyboard stores it.** Rainbow mode, bright colours on ROYUAN boards (Akko, Epomaker, MonsGeek and others) and
  every colour on QMK and VIA boards could end in "different values" although all was well.
- **Switch sliders end where your keyboard ends**, on Royal Kludge C87 HE, DrunkDeer G65, MonsGeek FUN60, MCHOSE and SteelSeries Apex. The far ends
  could not be saved before.
- **Lighting** no longer shows an empty “Make it yours” box for effects without options.
- **The chosen key is marked in the list** on every keyboard, and saving a named keyboard function no longer reports a difference that is only its name.

## Unreleased — AJAZZ AK680 V3

Simulator-tested by OpenKey and behind the experimental switch. Packets: [docs/protocol/more-families.md](docs/protocol/more-families.md).

**New keyboards**

- **AJAZZ AK680 V3** (`1CA6:5407`): key maps on four layers with key combinations, macros, dynamic keystroke, tap or hold, on/off keys, key pairs
  (SOCD), 19 lighting effects, per-key colours, actuation, Rapid Trigger, dead zones and polling rate.
- **221 more USB numbers** of magnetic keyboards that use the web page hub.xsyd.top open with the same driver. They describe their own keys, so OpenKey
  draws what the keyboard says and shows the name it gives over USB.

**Changed**

- **Saving shows which keys changed**: after Apply, the keys that were written go down once and come back with a green edge, on the key map, the
  per-key colours and the switch settings.
- **Switch settings** start with a moving drawing of how a key works now and two buttons, all keys or only WASD. Before, the page looked empty until
  you clicked a key.
- **Overview**: every row says what its page does, and on a phone the whole keyboard is visible.
- **Phones**: the list of macros stays short, so the editor is in reach, and the brands above the demo keyboards are one row to swipe through.
- **Menu**: it fits a low window without scrolling.

## Unreleased — Skyloong and GK6X, Razer Huntsman V3 Pro switches, Chilkey Slice75 HE, HE30

Simulator-tested by OpenKey and behind the experimental switch. Packets: [docs/protocol/more-families.md](docs/protocol/more-families.md).

**New keyboards**

- **Skyloong GK61, GK64, GK68, GK84, GK87, SK61** and every other keyboard for the GK6X program, 283 models in all, with the Dierya DK61 and
  DK66: key maps on the base layer and three more, Fn keys, two macros and a colour for each key.
- **Razer Huntsman V3 Pro**, Pro TKL, Pro Mini, 8KHz and the new **TKL 8KHz**: actuation and Rapid Trigger for each key and one Snap Tap pair,
  until you unplug the keyboard. Saved Synapse profiles stay as they are. The keys now have their names and places on the lighting page too.
- **Chilkey Slice75 HE**: key maps on four layers, tap or hold, on/off keys, 20 effects, per-key colours, actuation, Rapid Trigger, dead zones,
  polling rate and four profiles.
- **Zuoya HE30** and **Epomaker HE30**, one-handed: key maps, macros, lighting, per-key colours, actuation and Rapid Trigger.

**Changed and fixed**

- **Switch settings**: a value that the keyboard cannot report is shown as sent, no longer as checked. If the settings are lost on unplugging, the page
  says so.
- **Key map**: keys that the maker fixed, such as Fn, are marked and cannot be chosen.
- **Macros**: a macro that OpenKey cannot read is marked as not readable, and it is not replaced by an empty one.
- **SparkLink** keyboards: a new steady colour shows at once, also when the moving colours were on.

## Unreleased — MCHOSE Ace, Jet and Mix, Raven68 HE, HHKB Hybrid, AE64 and Apex Pro Mini

Simulator-tested by OpenKey and behind the experimental switch. Packets: [docs/protocol/more-families.md](docs/protocol/more-families.md).

**New keyboards**

- **MCHOSE Ace 60, Ace 68, Ace 75, Jet 75, Mix 87, G75 V2, G87 V2, K87S, K99 V3, ZERO 75X** and their variants, 22 models in all: key maps,
  actuation, Rapid Trigger and per-key colours. OpenKey finds the keys in the factory key list of the keyboard itself.
- **Kreo Hive 75**: 19 lighting effects and per-key colours. It was taken for a Zuoya GMK87, which has the same USB number.
- **G-COME Raven68 HE, Raven61 HE and ABT68**: key maps on four layers, macros, dynamic keystroke, tap or hold, on/off keys, key pairs (SOCD),
  lighting, per-key colours, actuation, Rapid Trigger and polling rate.
- **HHKB Professional Hybrid**, Japanese layout: key maps of the normal and Fn layers. The other layouts and the **REALFORCE RC1** show their
  model, firmware and DIP switches; their key grids are not known yet.
- **Everglide AE64 Max and AE64 Pro**: key maps on four layers, actuation, Rapid Trigger distances, dead zones and lighting effects.
- **Wuque Studio BABAO60 HE**: the same, with the polling rate and without a choice of effects. The **BABAO80 HE** and **ZOOM TIGA HE** are shown,
  not changed, until their board numbers are known.
- **SteelSeries Apex Pro Mini**: per-key colours, and on the wired Mini actuation and Rapid Trigger for each key. The wired **Apex Pro TKL** of 2023
  and Gen 3 get the same switch settings until they are unplugged.
- **Redragon K686 Eisa Pro** through its 2.4 GHz receiver: 17 effects, a steady colour, brightness and speed. On the cable it stays read only.

**Tested on a keyboard**

- **AULA F99** by cable on macOS: an owner confirmed identification and key changes in the Windows key table. The Mac table on this F99
  stayed unchanged after both parameter 4 writes; another write sequence may still exist. [docs/AULA_F99.md](docs/AULA_F99.md) §8 lists
  its codes so that Windows mode can be set up to act like Mac mode.

**Fixed**

- **MCHOSE** keyboards whose factory key table has more entries than the keyboard has keys were refused. They open now, also after a save with Fn held.
- Unplugging another keyboard with the same USB number closed the open keyboard. A keyboard connected over USB serial stayed on the screen after
  it was unplugged.
- A backup is checked against the keyboard that is connected at the moment of restoring.
- A macro that releases a key before it presses it could leave the key held down. It is refused now.
- With browser storage blocked, unsaved edits changed the saved copies.
- Comparing two diagnostics files could say "identical" when one part was missing.
- **MADLIONS MAD60 HE and MAD68 HE**: every key now sits at the position that the keyboard itself uses. Enter, Space and the lower rows were
  read and written one to seven places off. The effects carry their real names, the speed goes up to 255, dead zones and Rapid Trigger distances
  use the keyboard's own steps, and the Windows key lock no longer resets the other switches. The facts come from the
  [madlions-control](https://github.com/NasirA1991/madlions-control) project, which measured a MAD68 HE.
- **MAD Smart** (`373B:107D`) was opened as a MAD68, though its key grid is not known. It is listed as not supported for now.
- **Switch settings**: the dead zones have a place in the bar with unsaved changes, and one Apply writes the keys and then the dead zones.
  Changes made while Apply is running are kept.
- **SparkLink** keyboards: the distance for the whole keyboard is written only when every key has that distance.
- Key maps and macros: changes made during a save are kept. A key map is read again after you choose another shape for the keys.
- **Screen pictures**: Cancel is obeyed up to the moment of saving, the last picture you chose wins, and a GIF too large for the memory of the
  browser is refused with a message that says so.
- **Typing**: accents and Bangla vowel signs count as one letter, input methods and phone keyboards work, and Enter starts the next test.
- Ctrl+K no longer opens the command list while an input method is composing.
- The Linux setup page offers the ready-made rule only for a keyboard that it covers. For any other it gives the command with that keyboard's number.
- An answer that arrives cut short (AK820 MAX HE, ROYUAN and Vial keyboards) is refused. Its missing bytes were taken as zeroes before.
- On the Italian **ENDORFY Thock 75% Wireless** (`3299:009E`, [issue #26](https://github.com/BakulBd/OpenKey/issues/26)), the Launch preview
  now lights only the row of the pressed key.
- Switching lighting effects and back no longer leaves an unsaved change for a setting the effect ignores.

## Unreleased — more keyboards

Everything new here is simulator-tested by OpenKey and stays behind the experimental switch. Where another project tried the same commands
on a real keyboard, the model guide says so. Packets: [docs/protocol/more-families.md](docs/protocol/more-families.md).

**New keyboards**

- **MCHOSE Ace 68 Air III, Ace 68 V2 III and Mix 87 III**: key maps, macros, advanced keys, key pairs (SOCD), lighting, per-key colours,
  actuation, Rapid Trigger, polling rate and the keyboard's profiles.
- **Redragon K721WRB** and **Wraith W75**: actuation, Rapid Trigger, lighting, polling rate, and a whole new key map with macros.
- **Redragon K617, K614, K618, K530 Pro, K633, K641, K652 Pro and KS82-B**: 21 effects with exact colours. For colours on single keys, choose
  the picture of your keyboard (K617 and KS82-B so far).
- **Machenike K500-B94**: live colours for the whole keyboard and for single keys while OpenKey is open.
- **HHKB Studio**, US layout: key maps on four layers and four profiles. The Japanese layout is recognised, not changed.
- **Kreo Swarm** and **LEOBOG Hi75C Pro**: key maps, macros and per-key colours. **Kreo Hive 65**: its keys are shown.
- **Redragon K686 Eisa Pro**: read only, because a real one stopped answering after a change over the cable.
- **AULA F2067** (Aegis 2067usb): 20 lighting effects.

**Fixed**

- The **AJAZZ × NACODEX AK820 MAX**, the Redragon K721WRB and the Wraith W75 have the same USB number. OpenKey now asks the keyboard for its
  name, so none of them gets the key grid of another.
- On narrow phones the home page was wider than the screen until its font had loaded, and a table of the Device Lab ran off the edge.
- Small text buttons are easier to press.

## Unreleased — AULA WIN 60 SE

Everything new here is simulator-tested and has not run on real hardware. It stays behind the experimental switch.

**New keyboard**

- **AULA WIN 60 SE** (`38A6:291A`, [issue #27](https://github.com/BakulBd/OpenKey/issues/27)), on the cable: key maps on the normal and Fn
  layers, macros, dynamic keystroke, tap or hold, on/off keys, key pairs (SOCD), 20 lighting effects with two colours, colours for single
  keys, actuation, Rapid Trigger, dead zones, polling rate up to 8000 Hz, sleep and Win lock. OpenKey took it for another AULA family
  before and stopped with a probe error. The protocol was read from AULA's own web driver: [docs/protocol/photonlink.md](docs/protocol/photonlink.md).

The WIN60 V2 and WIN60 V2 SE speak the same protocol but are not offered yet: what their keys do from the factory is not known.

**Fixed**

- **Macros on DrunkDeer, NuPhy, Akko, MonsGeek and other ROYUAN keyboards**: a macro whose last key had no wait was saved correctly, but the
  page said that the keyboard holds something else. The page now shows the short wait these keyboards keep after each key.
- A keyboard OpenKey knows by its USB number is no longer offered to the generic AJAZZ and AULA family when its own adapter gets no answer.

## Unreleased — tested by owners

Two owners tried OpenKey on keyboards that had only been tested with a simulator, and told us what they saw.

**Confirmed on real keyboards**

- **ENDORFY Thock 75% Wireless**, Italian (`3299:009E`, [issue #26](https://github.com/BakulBd/OpenKey/issues/26)): changing keys and
  the lighting effects.
- **DrunkDeer A75 Pro** (`19F5:FB5C`, [issue #25](https://github.com/BakulBd/OpenKey/issues/25)): changing keys and lighting. Changes
  stay after unplugging.

On these two keyboards these changes no longer need the experimental switch. Everything else does until an owner has tried it.

**Fixed**

- **Lighting direction**: "left" moved to the right and "right" to the left on ENDORFY Thock Wireless, AJAZZ, AULA, Epomaker and other
  boards with the same Windows driver, and on their 2.4 GHz receivers. A profile or backup saved with left or right before this fix now
  runs the other way than it did; choose the direction once more.
- **ENDORFY Thock Wireless**: "Scrolling" sent a direction the keyboard does not know. The effects ENDORFY calls Explode, Launch and
  Ripples now have the names of what the keys do, and "Rotating" turns the right way in the drawing.
- **Key tester, typing and the lighting drawing**: the key beside a tall Enter (ù on an Italian keyboard, # on a German one) lights up
  and has its own name. It was called Backslash before.

**New**

- **ENDORFY Thock 75% Wireless and Thock Wireless**: the Lighting page says that the keyboard turns the Caps Lock key white while Caps
  Lock is on, and that white lighting hides it.

## Unreleased — ENDORFY keyboards

Everything new here is simulator-tested and has not run on real hardware. It stays behind the experimental switch.
Sources: docs/SOURCES_REVIEW.md ("ENDORFY keyboards, December 2026").

**More keyboards**

- **ENDORFY Thock 75%, TKL, Compact and full size Wireless** (`3299`, 26 boards,
  [issue #26](https://github.com/BakulBd/OpenKey/issues/26)): key map, macros, lighting, per-key colours, polling rate, Win lock,
  N-key rollover and swapping W A S D with the arrows. On the cable.
- **ENDORFY Thock V2 and Celeris 1800** (`3738`, on the cable and through their receivers): four key layers (Windows, Mac and an Fn
  layer for each), macros, lighting, per-key colours, Win lock, rollover, battery. Key maps are read back from the keyboard.
- **ENDORFY wired Thock, Thock TKL, Thock 75%, Thock Compact and Omnis, and SPC Gear GK630K Tournament** (`3299`, 36 boards): key map,
  macros, lighting, per-key colours, polling rate and the same settings. The Omnis had lighting only before.
- Key pictures for the American, German, Italian, Czech, Hungarian, Nordic, British and French versions.

**Movement that explains**

- **Lighting**: your keyboard plays the chosen effect as a drawing, with your colour, speed, brightness and direction. Effects that
  follow typing answer to the keys you press. It is an example, and says so; effects whose name says nothing get no drawing.
- **Magnetic switches**: a key seen from the side shows when a press counts, and what Rapid Trigger changes, while you move the
  sliders.
- **Macros**: "Show the timing" plays the steps in the editor without sending them.
- **Start page**: the lighting view plays effects, and new key names appear one after another.
- Pages, dialogs, notices, tabs, the change bar and folded help open with a short movement. The pictures of the cable guide act out
  their step. Everything stands still when your system asks for less motion, and every longer animation has a pause button.

**Fixed**

- **Backup**: settings of keyboards without a sleep timer were missing from the backup file.
- **Restore**: the keyboard showed the per-key colours instead of the effect it had when the backup was made.
- **Macros**: the key picker offered ways to play a macro that VIA, NuPhy, DrunkDeer and other keyboards do not have, and never
  offered "while the key is held" where it exists. It now lists what the connected keyboard can do.

## Unreleased — DrunkDeer A75 Pro, NuPhy, and lighting for 45 more keyboards

Everything new here is simulator-tested and has not run on real hardware. It stays behind the experimental switch.
Sources: docs/SOURCES_REVIEW.md ("DrunkDeer, NuPhy and more lighting keyboards, December 2026").

**Keyboards with every setting of the maker's app**

- **DrunkDeer A75 Pro, A75 Ultra, A75 Master, A75 Air, X60** (`19F5`,
  [issue #25](https://github.com/BakulBd/OpenKey/issues/25)): the actuation point, both Rapid Trigger distances and the dead zones of
  each key, key maps on four layers, macros, key pairs (SOCD), tap-or-hold and on/off keys, several actions at different depths of
  one press, lighting, per-key colours, polling rate, sleep and key locks. All of it is saved in the keyboard and read back.
- **DrunkDeer A75, G75, G65 and G60 of the first series** (`352D`, `1A81`): the keyboard says which model it is. Actuation, Rapid
  Trigger, key maps, lighting, per-key colours, Turbo, and key pairs on the A75 Ultra, A75 Master and X60.
- **NuPhy keyboards with magnetic switches**: the same settings as the A75 Pro, plus side lights.
- **NuPhy Kick75, Air65, Air75 and Air100 V3, Halo Lite, Halo V2 ISO, Node75 and Node100**: key maps for Mac and Windows mode, macros,
  key pairs, tap-or-hold and on/off keys, the knob, lighting and sleep. These are the models VIA does not know.

**Lighting**

- **15 more Razer keyboards** (67 now), among them Huntsman V3 Pro 8KHz, BlackWidow V4 Mini HyperSpeed and Joro.
- **Cooler Master** MK721, CK721, CK721 LINE, CK351 and MasterKeys Pro L White; **Corsair** K55 RGB PRO XT; **HyperX** Alloy Elite RGB;
  **SteelSeries** Apex 3, Apex 3 TKL, Apex 350, Apex OG and Apex M750.
- New makers: **EVGA** Z15 and Z20, **MSI** Vigor GK30, **Das Keyboard** 4Q, 5Q and 5QS, **Lenovo Legion** K500 and K510 Mini Pro,
  **AOC** GK500, **Cougar** 700K EVO, **Skyloong** GK104 Pro, **Red Square** Keyrox TKL, **ASUS** Sagaris GK1100 and **GaiZhongGai**
  keyboards and keypads.
- These offer the effects that run in the keyboard itself, not only colours sent by the computer. Browsers block the channel of the
  Das Keyboard 4Q, so that one needs the OpenKey command line.

**Typing course**

- New hands. They lie on your keyboard, each finger reaches for its key and presses it, and the rest of the hand follows. They also
  fit split and angled boards, and stand still when your system asks for less motion.

**Clearer pages**

- Pages about protocol research are no longer in the menu.
- "Vial features" is now called "Advanced keys".
- Keyboards that light up in zones say "Light zones" instead of "Per-key colour", and no longer offer patterns for single keys.
- 12 more demo keyboards.

**Fixed**

- **DrunkDeer's first series** was handled with the commands of the newer keyboards, which it does not understand. It now has its own.
- **DrunkDeer and NuPhy HE**: the Rapid Trigger distances ignored the unit each key uses, so they could be read and written ten times
  too large or too small.
- DrunkDeer and NuPhy HE keyboards that wait for new firmware are no longer listed or opened.

## Unreleased — AJAZZ, AULA, Akko, MonsGeek and many more

Everything new here is simulator-tested and has not run on real hardware. It stays behind the experimental switch.
Sources: docs/SOURCES_REVIEW.md ("AJAZZ keyboards, December 2026").

**More keyboards**

- **ROYUAN boards**: 1,221 boards (924 models) of Akko, MonsGeek, Epomaker, Attack Shark, YUNZII, KiiBOOM, Gamakay, Keydous and
  about 90 other makers. OpenKey asks the keyboard for its device number and shows the right keys. They have lighting, per-key
  colours, key maps with Fn layers, macros, sleep and debounce times; magnetic boards also actuation point and Rapid Trigger.
- **The app AULA, Epomaker, LEOBOG, EWEADN, GANSS, Womier and about 28 other makers share**: 404 boards, on the cable and through their
  receivers.
- **Every keyboard of AJAZZ's web driver**: 72 boards and 46 receiver entries instead of a handful, among them AK820, AK820 MAX,
  AK680 MAX, AK870MC, AK980 Pro, AK980 MAX, AK980 V2 Pro, AK029, AK039, ALUX75 Pro, SK98, MK87 and QS87. Each has its own key
  drawing, effects, screen size and polling rates.
- **24 more boards of the AK820 MAX kind**: AJAZZ AKS075 and AK870 V2; AULA F75 Max and EA75 MAX; Epomaker EA75, EK68, G84 Pro, HE75
  Tri, TH99 and TH108; Feker Alice60 and Galaxy70, 80 and 100; INFI75; Vibe75 and Vibe99; RECCAZR KW75. Key maps, macros,
  lighting, per-key colours and screens, some also with an ISO version.
- **AK980 V2, AK650 and AK832 Pro**: key maps, macros, lighting, per-key colours, clock and screen, on the cable. The AK832 Pro
  also has its sleep time, key response and key locks.
- **AK820 MAX by NACODEX (magnetic)**: lighting, actuation point, Rapid Trigger, base key map, macros and the Win, Alt+Tab and
  Alt+F4 locks.
- **AULA F75, F87, F87 PRO, F99, F99 Pro, F108 and AJAZZ AK870 V2 on the cable**: key maps with the Fn layer, macros, free colours for
  each effect and the Win lock.
- **Keyboards with one light colour**: AJAZZ AK820 and AK832, AK870 with mixed colours, wired AULA F75.
- More demos, among them AK980 V2 PRO, the magnetic AK820 MAX, Attack Shark X68 HE, Akko 5075B Plus and Epomaker RT100.

**New in the editors**

- Keys with two jobs (one when tapped, one when held) and on/off keys, in the key map editor and the command line.
- Dynamic keystrokes on magnetic boards of the AJAZZ web driver and the makers' app: up to four keys at four depths of one press.
- Pairs of opposite keys (SOCD, Snap Tap) from any two keys, not only A + D and W + S. Existing pairs are listed and can be
  removed. Keyboards without magnetic switches have them on the Keymap page.
- The Fn layer shows what each key does from the factory, and offers the keyboard's own functions such as Bluetooth 1.
- The three functions of a knob can be changed like keys.
- Where one model is sold as ANSI and ISO, you pick your Enter key on the Keymap page.

**Magnetic switches**

- The sliders move in the steps the keyboard really has, and show millimetres without asking for the switch type.
- Continuous Rapid Trigger is offered only where the firmware has it.

**Fixed**

- **MonsGeek, Akko and other newer ROYUAN boards**: the actuation point and Rapid Trigger were written in the wrong unit. They are
  now written in 0.01 mm, as ROYUAN's own web driver does.
- ROYUAN boards: Fn layer commands carried the profile number, and speed and the rainbow setting were wrong on some boards.
- **AULA WIN60 HE and WIN68 HE**: the actuation point was written to the wrong key. It now goes to the keys you chose, in
  the packet the web driver sends, and Rapid Trigger is read and written too.
- AULA keyboards through their wireless adapter painted the wrong keys.
- AJAZZ web-driver boards: some keyboards without magnetic switches were shown with them; Rapid Trigger was shown as off
  while on; light directions were swapped; 8000 Hz, sleep time and Game mode were offered where the keyboard has none;
  the macro space was wrong; pictures were always sent as 128 × 128.
- "Default" in the key map editor now puts back what the key does from the factory.
- Painting a few keys no longer clears the colours of the others, and switches the keyboard to its per-key effect.
- An unlisted keyboard of this family no longer gets the AK820 Pro's key drawing.
- An AK650 on its cable was taken for a 2.4 GHz receiver, and some receivers for a cable.
- Dead zones and key pairs now follow the same write rules as everything else, and dead zones are read back.
- The Linux rules file covers all keyboards of the catalogue again.
- Files whose names differ only in upper and lower case broke the build on Windows and macOS.

## Unreleased — December 2026: more keyboards, lighting that stays on, easier start

Everything new here is simulator-tested and has not run on real hardware. It stays behind the
experimental switch. Sources: docs/SOURCES_REVIEW.md ("OpenRGB, Kaleidoscope and the AK35i V4 captures").

**More keyboards**

- **Keychron, Lemokey, NuPhy**: 157 built-in USB layouts instead of 42, now with ISO and JIS versions.
  34 Keychron and Lemokey HE variants get actuation point and Rapid Trigger, not only the K8 HE.
- **Keyboardio and Dygma** (Model 01, Model 100, Atreus, Raise, Defy): key maps over USB serial.
- **HyperX**: Alloy Elite 2, Alloy Origins 60 and 65, Alloy Origins Core, Alloy FPS RGB and Origins 2 65.
- **Cooler Master**: 15 MasterKeys, MK, SK and CK models. **XPG Summoner** and **HYTE Keeb TKL**.
  All of these set solid and per-key colours.
- **Endorfy Omnis, KeebMonkey WK870, BYGG CSB-ICL01** (second-generation EVision firmware): 19 effects and
  per-key colours, stored by the keyboard and read back.
- **Logitech G813** and one more EVision board (`0C45:8513`) on adapters OpenKey already had.
- **AJAZZ AK35i V4 (German ISO)**: lighting, per-key colours and their read-back, from captures published
  by an owner in the [Delcado19/OpenKey](https://github.com/Delcado19/OpenKey) fork.

**Fixed**

- **AULA WIN60 HE and WIN68 HE** used the MK870's key numbers. They now have their own table, taken from
  AULA's web driver. OpenKey offers lighting, per-key colours and the actuation point for them. The key map, Fn
  layer, macros, sleep time and factory defaults are gone, because they could write to the wrong key.
- HyperX Alloy Origins and Fnatic Streak dropped OpenKey's colours after a moment, because the keyboards
  expect a repeated signal. OpenKey now sends it while its colours are on.
- Disconnecting while a colour change was still being sent could leave the keyboard on OpenKey's colours, or
  take the lighting away without giving it back. Giving the lighting back is now always the last thing sent,
  and happens only if OpenKey had taken it.
- File buttons (restore a backup, load a definition, import settings or images) could not be reached with the
  keyboard. Screen readers now hear which keys are selected on the actuation page and read keyboards row by
  row, and Tab stays inside the open phone menu.
- Importing actuation settings checks every value, and a file with the same settings no longer counts as
  changes. The presets show the distance for the switch you chose.
- Keys drawn wrong: the RK61's rows had gaps, three AJAZZ boards had no Esc, and the backslash key was
  printed twice. Japanese and Korean keys (Ro, Yen, Henkan, Kana, Hangul and others) show names, not codes.
- Keyboards without printed key names (ZMK, libhmk, Keyboardio, Dygma) show the key's action as its name,
  so the tester and "Select WASD" work on them.
- The continuous-integration setup failed before running any test because two versions of pnpm were named.

**New design**

- OpenKey now looks like the thing it configures: a matte case, two-tone keycaps, buttons that press down
  like keys, and colour only where it means something. New logo, icons, preview images and fonts (National
  Park and Atkinson Hyperlegible, both free and served by OpenKey itself). docs/DESIGN_SYSTEM.md has the rules.
- The start page shows a working AK820 MAX: it follows your typing, its keys can be painted, and it shows a
  key map and key travel.
- Many texts are shorter. The actuation page can be translated like the others and has a Bangla version.
- Counts read "1 change" or "2 changes" instead of "change(s)".

**Learn to type**

- A new Typing page, for any keyboard. 18 short lessons go from the home row to all ten fingers. A drawing of your
  keyboard shows the next key, and two hands show which finger to use.
- The speed test runs for 15 seconds to 2 minutes, with words in six languages, whole sentences, your own text, or a
  practice text made from the keys you miss. Results and a chart stay in this browser.
- It knows US, UK, German, French, Spanish, Russian, Dvorak and Colemak layouts, and says so when Caps Lock, another
  alphabet or another layout is the reason a letter is wrong.

**A better animation gallery**

- One gallery for everything: 64 animations drawn by OpenKey (seven of them new, among them a typing cat, a koi pond and
  an hourglass) and the public-domain GIFs, with categories, search and favourites.
- The chosen picture plays on a drawing of the keyboard's screen at once. Speed, there and back, and fit are next to it.
- Save any animation, name card or picture of your own as a GIF, or keep it for later in this browser.
- The gallery also opens without a keyboard. Thumbnails are drawn in the background, so scrolling stays smooth.

**Clearer pages**

- Every page now says in one plain sentence what it is for. Backup shows its three steps, device settings start with the
  settings, and the settings page is one tidy list.
- The key tester names keys that fire twice from one press, and says when every key works.
- The latency lab draws each gap as you type and shows the three numbers that matter first.
- A link to a page the connected keyboard has nothing for used to ask you to connect a keyboard. It now says so and lists
  the pages that keyboard does have.
- A selected chip could not be read while the pointer was on it.

**Connecting made clear**

- A keyboard on Bluetooth can type but not change settings. OpenKey now says so and shows the way to the cable in
  three drawn steps. It notices when the keyboard leaves Bluetooth, opens it once the cable is in, and says
  so when the wireless entry was chosen again.
- The start page has one main button. A keyboard you used before opens with one click, without the browser's list.
  If the list did not show your keyboard, help appears under the button.
- Phones, browsers without keyboard access and http addresses each get their own short explanation.
- Identifying a keyboard is one plain question with one button. A keyboard that resembles two families used to
  be asked in turns for ever. Now each question comes once, and OpenKey says when there was no known answer.
- Changes that wait for permission can be allowed with a button next to the message.
- A wired Endorfy Omnis was taken for a 2.4 GHz keyboard because of the letters "omni" in its name.
- New guide: [Bluetooth or cable?](https://openkey-alpha.vercel.app/guides/bluetooth-or-cable/) Titles and
  descriptions of all pages are shorter, so search results show them whole.
- Fixed at 320 to 390 px: the key tester, settings, latency lab, screen clock and protocol list were wider than
  the phone.

**Easier to use**

- The start page answers "is my keyboard supported?" by name, brand or USB ID.
- The Compatibility page is searchable, and grouped by what works.
- The demo list is searchable. There are 199 demo keyboards.
- Keys drawn at an angle, readable labels on small keys, and no sideways scrolling on phones.
- The README is new, with animated artwork and a short film of the app. Its support table is generated from
  the device data and checked by a test.

## Unreleased — Dynamic Lighting, Razer, Wooting, Logitech, SteelSeries, AULA F87S/F108 Pro, AJ179 and more

Twelve new protocol adapters, two new keyboard profiles and fixes for limitations found while
researching them. Every new write is experimental (simulator-tested, not yet run on hardware) and stays
behind the experimental opt-in. Sources and what was taken from each: docs/SOURCES_REVIEW.md
("Review of 2026-10-17").

- **HID LampArray (Windows Dynamic Lighting)**: any keyboard implementing the public standard. The
  lamp positions and the key under each lamp are read from the keyboard, so the per-key studio shows
  the real board; per-key and solid colours, and giving the lighting back. The HID layer now keeps
  nested collections (WebHID and the Linux descriptor parser), which the standard needs.
- **Razer** (52 keyboards from OpenRGB’s table: BlackWidow, Huntsman, Ornata, Cynosa, DeathStalker):
  stored effects (static, breathing, spectrum, wave, reactive, starlight), brightness read back,
  per-key colours on the LED matrix, firmware version.
- **Wooting** (One, Two, 60HE, 80HE, UwU RGB) through Wooting’s own RGB SDK protocol: per-key and solid
  colours, back to the profile lighting.
- **Logitech G915 / G915 TKL / G815** over HID++ 2.0: features found through the root feature (no
  hard-coded indices), name, battery, per-key and solid colours, back to the on-board profile.
- **SteelSeries Apex 5/7/9/Pro**: direct per-key colours for all three firmware generations (picked
  from the firmware version), back to the keyboard’s lighting.
- **EVision firmware boards** (Redragon K552/K556 and other Sonix boards): 18 named effects,
  brightness, speed, direction and per-key colours on a full-size map.
- **A4Tech Bloody B820R, HyperX Alloy Origins, Ducky One 2 RGB**: direct per-key and solid colours.
  Where no command gives the lighting back, OpenKey says to unplug instead of inventing one.
- **FL Esports MK870** (and the Pulsar PCMK TKL), from the official FL Esports driver, keyboard-colour
  (MIT) and the PCMK notes. **Verified by an MK870 owner** (issue #13): every lighting effect,
  per-key colours, the base and FN1 key maps, all 10 macro slots and restore defaults, so these no
  longer need the experimental switch on the MK870. Sleep time stays experimental until tested.
  - **Fixed:** the lights went dark when the app connected. OpenKey asked the keyboard for its
    lighting (`07 01`) and model (`15`) on connection; it now sends nothing until you change
    something. The lighting query is gone, and the model query runs only from Device Lab;
  - lighting with two colours, rainbow and eight directions;
  - per-key colours on the driver's own LED matrix;
  - the default layer's key map: keys, keys with up to two modifiers, nine media keys, disabled
    keys and restore defaults;
  - sleep time.
  - macros stored on the keyboard (10 slots; play once, several times, toggle or while held),
    decoded from the official driver's macro uploader;
  - the FN1 layer (the second layout, Fn+Tab) is written like the base layer: the keyboard's manual
    shows the Fn shortcuts are built into the firmware, so writing FN1 cannot erase them; a third
    "FN" layer (three-layer models) waits for its confirmed factory table;
  - drivers can name their layers ("FN1 layer (Fn+Tab)") and give a reason wherever a write is
    blocked;
  - a clearer notice wherever a write is blocked, with the reason and what to do;
  - a read-only model check with a "Run all checks" button and a link to the tester guide;
  - lighting matched byte for byte against 45 USB captures from an MK870 owner (issue #13), with
    the Music response effect added;
  - the sleep setting explains what it does (lights off and keyboard asleep after the idle time).

  Lighting now supports rotating and radial directions and a second colour.

- **Key maps from vendor web drivers:**
  - **AULA F87S 8K and AJAZZ AK680 V2 / MAX:** key maps and the Fn layer (keys, media keys, mouse
    buttons and wheel), from AJAZZ's own web driver, read from the keyboard and read back; restore
    defaults returns every key to its factory function. The AK680 gets its own 65 % picture.
  - **ROYUAN gen2 boards:** key maps are now written (the whole layer, as RK's web driver does) with
    key combinations, and read back.
- **RK keyboards on the BY Tech protocol (R75, M87, M75 and 31 more):** reverse-engineered from RK's
  own web driver. Key maps on the normal, FN1 and FN2 layers (keys, combinations, media keys, mouse
  buttons, lighting keys, Win lock), with RK's factory functions for "default", and per-key colours,
  all read from the keyboard and read back after every write. Lighting now works on the R75 and M87
  without teaching, with named effects. Fn keys are never changed.
  - **Fixed:** two editors loading at once could take each other's replies on BY Tech boards; reads
    and writes now run one after another.
  - **Fixed:** USB ID `258A:01AF` was treated as an M87; RK's web driver lists it as the RK S98.
  - **Fixed:** the AULA receiver adapter sends its `0x0B` read only when the keyboard's model code is
    an AULA model; RK boards share the receiver's USB ID.
  - When a board uses its global brightness and speed (page byte `0x05`), those are written too.
- **RK keyboards (classic protocol, 78 models):** key maps and per-key colours, each on the model's
  own layout generated from RK's key table (positions, key codes and table indices from RK's own
  software). Every write sends RK's factory table with your changes, Fn stays as it is, and restore
  defaults writes the factory table. A demo RK61 shows it.
- **RK M87 2.4 GHz receiver:** sets the screen clock through the receiver, and shows whether the
  keyboard is awake. **Fixed:** the AULA receiver adapter no longer claims RK receivers, where its
  `0x0B` read would have reset the screen clock, and it reads version and battery only from AULA's
  own receiver.
- **AULA F87S 8K:** colours of the knob ring and the side light bars (Lighting → Light zones), each
  read, changed alone and read back.
- **AJAZZ AJ179 mouse:** button mapping (mouse buttons, wheel, scroll tilt, DPI, keys with modifiers,
  media keys) and macros played once, N times, while held or until the next click. The left button
  stays a left click.
- The per-key page no longer says "Read from the keyboard" on boards that cannot report colours.
- **Diagnostics:** packages now carry a descriptor fingerprint, a vendor-channel map, protocol-family
  hints, why each adapter matched or not, evidence per feature, and the answer shapes of read-only
  protocol checks. They still carry no payloads or serial numbers. Device Lab → Report runs the
  MK870's check, and the demo has an MK870.
- **RK R75 RGB**: its own 80-key keyboard and knob, and its own effect list with the controls RK's
  configuration gives each, instead of a generic picture and 20 unnamed effects.
- **AJAZZ AK820 wired RGB (Moon switches)**, identified as `320F:505B` from the official AJAZZ
  driver's firmware updater. It runs on the EVision firmware: 18 effects, brightness, speed and
  per-key colours on its own 82-key map with the knob. Before this it fell back to the full-size
  map, where Enter, right Shift, Fn and the arrows got the wrong colours.
- **AULA NOVA75**, from the official driver's configuration files.
  - **Cable:** identified automatically, with the 80-key layout and knob, the 240 × 135 screen
    (107 frames at most) and lighting levels 0–6.
  - **Receiver:** the NOVA75's name, layout and lighting levels, plus battery, sleep, key response
    and game mode.
  - On macOS, where the browser may not see the receiver's configuration channel, detection and
    the Connection doctor say so and give the fix.
  - The 240 × 135 screen choice for unrecognised boards now stops at 107 frames.
- **AULA F87S 8K** (cable and receiver) and **AJAZZ AK680 V2 / AK680 MAX** (AULA/AJAZZ web-driver
  protocol): firmware, battery, effect, colour, brightness and speed read and read back; per-key
  colours on the F87S with the whole 128-slot table kept; through the receiver, nothing is changed
  unless it relays an F87S.
- **AJAZZ AJ179 mouse**: polling rate, DPI levels, lift-off, Motion Sync, Angle Snap, sleep, wake,
  debounce (0–20 ms) and lighting, all read back; works through the receiver (asleep mice explained).
- **AJAZZ AK992** (SEMICO firmware): effects, brightness and speed, at most one change a second; the
  firmware-update command is refused.
- **AULA F108 Pro** on the verified AJAZZ protocol: 104-key layout and the 240 × 135 screen, capped at
  the vendor’s 141 frames (more overwrites the keyboard’s own screens).
- **Screen size choice** (fix): an unrecognised keyboard on the AJAZZ protocol (AK35i V3 MAX “USB
  KEYBOARD”, AKS075 …) used to get the AK820 MAX’s 128 × 128 geometry. It now has to choose its
  screen size in the screen studio before any upload.
- **RK M87**: identified as a BY Tech board by its model code; sets the screen clock (the keyboard has
  no clock of its own). RK model codes are trusted only on their published USB IDs.
- **Mouse settings page** now renders from each mouse’s own schema (rates, DPI range, sleep options,
  toggles), so the AJ139 and AJ179 share it.
- **Connection doctor**: names the vendor app that holds a keyboard (Synapse, G HUB, SteelSeries GG,
  Wootility …); recognises LampArray and Razer’s control interface.
- Catalogue, model guide, research inventory and udev rules cover every new identity; licence facts
  corrected (dantje/ajazz-ak35i-v3-max is MIT, AuRoN89’s F108 work is CC-BY-4.0).
- Demo: AJAZZ AJ179 mouse and a Dynamic Lighting keyboard.
- Researched, not implemented, with the reason recorded: Corsair (software lighting needs a
  keep-alive), RK M75 live colour streaming, RK M87 picture upload, AULA receiver writes (sources
  disagree), AJAZZ AK33 (identity unknown).

## Unreleased — ZMK Studio, libhmk, Vial extras, VIA menus and knobs, wireless-aware guidance

- **ZMK Studio** (ZMK firmware over USB serial, Chrome/Edge): reads the keyboard's physical layout and
  keymap and writes changed keys, then saves them and reads them back. It waits for the board's own
  Studio unlock key and never unlocks the board itself. Behaviours OpenKey does not model are kept as
  they are; Bootloader, Reset and Soft Off are never assigned. The protobuf codec was checked against
  protobufjs and the official `.proto` files. A ZMK split demo is included. The Permissions-Policy now
  allows `serial` for OpenKey's own origin only.
- **libhmk** (Hall-effect keyboards): new adapter with keymaps on every layer and per-key actuation
  point and Rapid Trigger (press and release sensitivity, continuous mode). The layout is read from
  the keyboard's gzip metadata. A new **Actuation** page and a magnetic demo are added. Reboot,
  bootloader, reset and calibration commands are refused.
- **Vial extras**: a new Vial page for QMK settings, tap dance, combos and key overrides, read back
  after every write. Tap dances appear in the key picker. The Vial demo has a knob and a menu.
- **VIA**:
  - Knobs (↺ / press / ↻ on every layer).
  - Layout options stored in the keyboard are applied.
  - New **Keyboard menus** page for the definition's own controls (sliders, dropdowns, toggles,
    colours, buttons). Conditions are evaluated by a small parser, never `eval`.
  - **Fix:** VIA source definitions put the layout option on line 4 and the encoder on line 10
    (alignment 0); OpenKey read the option from line 9, so it missed every option in real VIA
    files. Parses now match VIA's compiled output exactly (checked on the GMMK Pro and the Keychron
    Q2 knob).
- **Wireless and limited access**:
  - On a 2.4 GHz receiver or Bluetooth, the overview and every device page say what the link allows
    (read-only, or some settings) and that the cable is needed for the rest.
  - Timeouts and transport errors on those links are explained as "asleep, out of range or not
    paired" with "press a key to wake it".
  - Read-only keyboards and writes waiting for the experimental switch get their own notice.
  - On Linux, read-only hidraw access is told apart from no access.
- **Teach → model profile**: a learned BY Tech layout can be saved as a small JSON file and sent with
  a device-support request, so a new model can be added as data.
- CLI (hidapi/hidraw): numbered input reports no longer carry their report-ID byte, which matches
  WebHID; the AULA receiver depends on this.
- CI runs the browser smoke test on Windows and macOS as well as Linux. OS-specific guidance (udev,
  vendor apps) is emulated, so it is tested the same everywhere.
- Keycode search knows everyday words: escape, windows, command, return, print screen …
- Model guide: ZMK, libhmk and Vial boards added; docs regenerated.
- **AJAZZ AJ139 V2 MC mouse**: new adapter and **Mouse settings** page.
  - Covers debounce (1–20 ms), polling rate (125–2000 Hz), six DPI levels and the active one, sleep,
    wake-up and scroll direction, plus a battery read. Works over the cable (`A8A4:2255`) and the
    receiver (`A8A5:2255`).
  - Settings are written as a read-modify-write of the block just read, checked against the mouse's
    reply and a fresh read, so fields OpenKey does not know are kept.
  - Built from Ripariav/Ajazz-AJ139V2MC-Linux-Driver (MIT). Includes a mouse demo and udev rules for
    both IDs.
  - The AJ179 (another AJAZZ mouse protocol) is listed for later.
- **AULA NOVA75** (user report, with the F75 Max sources it pointed to). `05AC:024F` is a receiver
  identity several brands share:
  - Receivers are named by product string.
  - The AJAZZ receiver ping is automatic only for AJAZZ names; an AULA receiver is asked first.
  - On macOS, the Connection doctor explains a receiver that shows only typing and media keys (its
    configuration channel may be hidden until the browser is allowed under Input Monitoring).
  - The F75 Max cable (`0C45:800A`) and receiver protocols were checked against OpenKey's AJAZZ
    adapters, and the receiver lighting packet is byte-identical. The NOVA75 is not assumed to be an
    F75 Max: the keyboard's own answer decides.

## Unreleased — Connection doctor, Vial, 2,000+ VIA boards, AK820 Pro screen, gallery v2

- **Connection doctor** (Tools → Connection doctor, and `openkey doctor` in the CLI) explains why a
  keyboard does not connect and gives the fix. It checks:
  - the browser (Firefox/Safari, phones, insecure pages, embedded frames);
  - Linux permissions (exact `--device` udev command), Windows/macOS vendor apps holding the device, and
    the macOS accessory prompt;
  - typing-only grants, 2.4 GHz/Bluetooth links, and USB identities shared by several models.

  Checking opens and closes the keyboard and sends nothing. The checks are shared pure functions in
  `packages/core/src/doctor.ts`.

- The VIA identification query now waits for consent on identities the catalogue assigns to vendor
  firmware: the AK820 receiver reuses VIA's FF60:61 page, and a QMK-flashed board keeps its USB ID.
- **One model, many chips**: guide entries list every hardware revision (chip, USB IDs, status, how to
  tell it apart). Detection still asks the keyboard, and the sidebar names the chip of the connected
  revision. Tests check revisions against the catalogue and resolve the AK820 MAX Plus revisions through
  their simulators.
- **Research inventory** (`docs/RESEARCH_INVENTORY.md`, generated with `pnpm docs:guide`): every model of
  the owner's list with revisions, open-source sources and licences (facts only), and what is needed to
  verify it. The AKS068 (VIA), AK680, AK992, AK870/873/966, AK35i V3 MAX, AK33, AULA F87, F108 Pro, F65,
  L99/S75, RK R65, M87/S98 and Akko 5075S are added to the model guide.
- **VIA index**: 2,021 VIA boards by USB ID and name (`pnpm via-index`, facts only from
  the-via/keyboards). The model finder searches them by name, maker or ID, and the doctor names them.
- VIA **layout options** (ISO Enter, split keys, bottom rows …) can be chosen when loading a definition.
  Compiled usevia.app definitions now include their option keys; before, boards such as the GMMK Pro
  lost Enter and left Shift.
- **Vial**: the layout is read from the keyboard itself, using Vial's three read-only commands and a new
  dependency-free XZ/LZMA2 decoder. Other Vial commands are refused. New Vial demo board.
- **AK820 Pro screen framing**: still images use the Pro framing two community tools report working on
  Pro hardware (OBSERVED), and animations use sub-command 03 (INFERRED). Both stay behind the
  experimental opt-in; the verified AK820 MAX path is unchanged.
- **Screen gallery v2**:
  - categories, search and favourites (kept in this browser), plus "fits this screen / trimmed to N
    frames" for the connected screen;
  - seven new animations: Eid crescent, Alpona, Synthwave, Rainy window, Floating hearts, Comet ring,
    Pixel ghost;
  - a test checks every bundled GIF's licence, credit and frame budget.
- Footer **contributor wall** (inspired by gucc.green.edu.bd): GitHub contributors with self-hosted
  avatars (`pnpm contributors`) and a "Become a contributor" link; no request reaches GitHub.
- Free Vercel (Hobby) plan: a test keeps the deployment static (no functions, middleware or crons) and
  the bundled media small.
- CLI: `list` finds every catalogued vendor and any VIA board, not only AK820 vendor IDs.

## Unreleased — AK820 verified, AULA and RK keyboards, easier Linux, GIF gallery

- AJAZZ AK820 MAX / MAX PLUS (`0C45:8009`, USB): keymap, Fn layer, macros, lighting, per-key colours,
  screen image and GIF, clock and settings writes are now **verified on hardware** (owner test,
  `fixtures/verification/ak820-max-plus-owner-test-hw.json`) and no longer need the experimental switch.
  Other AK820 variants and links keep their previous status. Write policy: a hardware-verified write of
  any assessed risk class is offered after a confirmation (every time for HIGH_RISK).
- New **BY Tech** adapter for AULA F75/F87/F99/H108 and RK R75 RGB: identifies the model by its own model
  code (one read, asked first except on `258A:010C`), reads the 128-byte settings page and writes back only
  changed bytes with a read-back check. Lighting and sleep are experimental. Unknown models (the R75) can
  be **taught** their layout from two key presses on the keyboard itself, reads only.
- Demo picker: AJAZZ AK820 MAX (screen), AULA F75 and RK R75 simulators.
- Linux: the rule is now `70-openkey.rules` (systemd applies `uaccess` only to rules sorted before
  `73-seat-late.rules`; the old `99-` name granted only the `plugdev` group) and the installer replaces
  OpenKey's old file. New `--device VVVV:PPPP` adds any keyboard. The setup panel gives one command to
  paste, prefilled with the failing keyboard's ID, and the app checks whether the OS lets it open the
  keyboard before asking for identification.
- Screen gallery: two original pixel-art cats (Kitty, Cat walk) and a new tab of nine public-domain /
  CC0 GIFs from Wikimedia Commons (cats, heart, Muybridge animals, Earth, globe, Newton's cradle,
  zoetrope), credited in THIRD_PARTY.md.
- Repository: https://github.com/BakulBd/openkey.
- **VIA adapter** for QMK/VIA and Vial keyboards: keymaps on any number of layers (layer and special
  keys in the picker), macros, QMK lighting channels, read-back after every write; VIA definition and
  QMK `info.json` import (KLE parser) or a matrix grid; reset and bootloader commands never sent.
- **Name Studio** on the Screen page: type a name ("Bakul" by default) and pick one of ten animated
  styles (Neon Pulse, Rainbow Wave, Galaxy Dream, Typewriter, Blaze, LED Marquee, Love Beat, Cyber
  Glitch, Royal Gold, Matrix Code), with a list of keyboards whose screen accepts uploads.
- SEO and sharing: descriptive title, canonical URL, Open Graph and Twitter cards with a 1200×630 image,
  JSON-LD, robots.txt and sitemap.xml (`OPENKEY_SITE_URL` sets the public URL), crawlable static text.
- **ROYUAN adapter** (sharkfin's hardware-tested notes, facts only): identify `0x8F`, command-set
  detection via `0x80`, lighting read/write `0x87`/`0x07` with read-back; reset, erase and boot opcodes
  refused by the packet builder. The magnetic AJAZZ AK820 (`3151:4015`) and the AJAZZ "BY edition"
  (`258A:010C`, BY Tech adapter) are now community-supported.
- **VIA layouts from usevia.app**: one click downloads a VIA keyboard's published definition (about
  2,000 boards; compiled v2/v3 format parsed), so Keychron, GMMK, IDOBAO, KBDfans, MelGeek and other
  VIA keyboards need no file. Opt-in only; documented in PRIVACY.md; `connect-src` allows usevia.app.
- Model guide: Lingbao MK75, AULA F75 Max / F2088, AJAZZ AKS075, RK M75, more Fantech models and the VIA
  catalogue families; AK820 Pro still-image framing difference recorded (Beattrey) with a warning.
- **AULA F99 family** (docs/AULA_F99.md): F99, F99 Pro and F99 Wired identified by model code over
  the cable; new read-only **AULA receiver** adapter (`3554:FA09`: model, firmware/battery, lighting
  page; write, apply and reset opcodes refused). The F99 Max is not assumed compatible.
- **ROYUAN key maps**: read on yc500 and gen2 boards (slots labelled by the base layer), written key by
  key with read-back on yc500; firmware that drops single-key writes is reported, not assumed.
- Codebase: Prettier across the repository with a CI check; issue forms, PR template, CODEOWNERS,
  Dependabot, code of conduct; switch-style toggles and collapsed source notes on device settings.
- **Classic RK adapter** (rangoli / kludgeknight facts): 78 Royal Kludge models from RK's own model list
  (RK61, RK68, RK84, RK87, RK100 …), lighting and sleep; write-only, identified from the vendor model list
  (`identifiedBy: 'vendor-model-list'`, documented in the adapter contract), nothing sent while detecting.
- **"Is my keyboard supported?"** guide for 40 popular keyboards by name (Bangladesh, Asia, gaming,
  enthusiast) in the Compatibility page and docs/MODEL_GUIDE.md.
- Screen: eight new animations (Fireworks, Snowfall, Ocean Sunset, Sakura, Bangladesh Flag, Fish Tank,
  Lava Lamp, Spiral Galaxy), two more public-domain GIFs (tesseract, hurricane from space), speed and loop
  (reverse, boomerang) controls, and photo slideshows with crossfades.
- Card-based Compatibility center (status cards as filters, brand chips, device cards, "not compatible
  yet" with reasons, VIA-for-any-brand callout), landing hero with a live keyboard screen, feature cards,
  per-page titles, and error boundaries so a failing page never blanks the app.
- Source review of the community projects with licences and findings: docs/SOURCES_REVIEW.md.

## Unreleased — platforms, deployment, screen gallery

- Linux: the app detects "listed but cannot be opened", shows **Linux setup required** with a
  downloadable installer (`udev/install-openkey-udev.sh`: embedded rule, explicit `sudo`, dry-run,
  uninstall, backup) and the rule file, then retries the same device; per-OS setup guide for Windows,
  macOS, Linux and ChromeOS.
- Screen studio: gallery of ten original, seamlessly looping animations (`@openkey/tft` gallery),
  frame timing collapsed with an "all frames" control.
- CLI on macOS and Windows through node-hid enumeration (`enumerateNodeHid`); Linux keeps sysfs.
- Deployment: `_headers` for Netlify/Cloudflare generated from `vercel.json`; Dockerfile with
  unprivileged nginx and a generated header snippet; CI on Ubuntu, Windows and macOS plus a container
  job; `.gitattributes` for LF; deployment guide with Chrome/Edge enterprise policies.

## Unreleased — UX phase

### Web app

- Status bar, device home with capability-driven tasks, verdict with detection evidence, collapsible
  capabilities and technical details.
- Change bar with precise configuration states on every editor; persistent outcomes for screen upload and
  clock; unsaved-change guard on navigation, disconnect and unload.
- Keymap editor: assigned actions on keycaps, key inspector (revert, reset, changed-from), only
  encodable action kinds offered, full-layer validation, change plan before writing, physical controls
  from capabilities, phone scroll hint.
- Lighting workspace (effects + per-key tabs); profiles review dialog; styled, validated file inputs.
- Connection journey: environment checks, devices already allowed, progress, last failure.
- Device Lab: identification evidence, import preview, diagnostic comparison, sanitized re-download,
  research notes (excluded unless chosen), issue text.
- Design tokens (spacing, type, controls, layers, motion), coarse-pointer targets, AA contrast, accessible
  off-canvas navigation.

### State and safety

- Session epoch, single-flight operation lock, structured errors (`BUSY`), write revision for editors
  affected by another editor's write.
- Drivers declare key-action kinds; the flagship no longer offers system actions it cannot encode.

### Tests

- Operation lock, configuration status, status summary, capability presentation, key-action kinds,
  diagnostic comparison; browser test for physical-session writes, unplug mid-write, accessibility audit,
  phone width.

## Unreleased — evidence platform

### Safety

- Handshakes run automatically only for identities where they are known to be harmless (the vendor's
  own software targets them, or a public-specification read); other devices need the user's consent
  after seeing the exact bytes (`ProbePlan`, `detect({ consent })`, CLI `--allow-probe`).
- No driver without family identification (`ProbeResult.identified`, `openDriver`). The CRS family is
  identification-only.
- AA/55 matcher requires unnumbered reports (a numbered 31-byte collection was eligible before).
- `guardWrites`: the CLI now enforces the same write policy as the web app (`--experimental` for
  unverified writes).
- Backups from another model skip keymaps and per-key colours unless explicitly allowed.
- Simulators are never shown with a hardware-verified badge.

### Platform

- Adapter contract v1 (`ADAPTER_API_VERSION`): probe plans, verified identities, licence,
  limitations, fixtures; the registry rejects other versions.
- Detection verdicts with reasons, conflicts, unobserved signals and the next safe action.
- Diagnostic package v2 (structured reports) with a bounded, sanitizing importer; offline analysis in
  the research lab and `openkey analyze`.
- Conformance kit, template adapter, `sonix-feature` evidence ledger with enforcement tests.
- `openkey verify per-key`: guided hardware verification with an evidence record.
- Fixtures A (`258A:015E`) and B (`3151:6000`) as unknown-device regression guards; AK820 descriptor
  diagnostic.
- Docs: project audit, competitive research, architecture decision, AK820 investigation, safety
  invariants, adapter guide, formats, third-party record.

## 0.2.0 — 2026-10-08 — OpenAK820 becomes OpenKey

### Architecture

- Renamed to OpenKey; packages under `@openkey/*`; device definitions moved to `devices/`
  (`@openkey/devices`). Old names kept where persisted: the `openak820` CLI alias, `~/.config/openak820`,
  `OPENAK820_DEBUG`, OpenAK820 v1 backups, browser mirrors in `localStorage`.
- One evidence vocabulary: VERIFIED, OBSERVED, INFERRED, HYPOTHESIS, UNKNOWN, NOT_TESTED.
- Capability states extended (SUPPORTED, WRITE_ONLY, TRANSPORT_LIMITED, FIRMWARE_LIMITED, UNVERIFIED …);
  `knob` became the generic `encoder` capability; new generic capabilities (profiles, debounce, actuation,
  rapid trigger, SOCD, DKS, calibration, analog, firmware) default to UNKNOWN.
- Safety level per operation and `writeDecision()`; transactions with device read-back verification;
  undo/redo history; connection state machine; explainable device fingerprints; adapter manifests;
  planned AULA, ROYUAN and Vial adapters (signature only, no I/O); sanitized support bundles; cadence
  statistics; searchable keycode catalogue; backup format v2.
- MockHidDevice fault injection (timeout, corruption, disconnect, reset).

### Fixes

- `sonix-feature` accepted an acknowledgement that did not echo its command (could be a stale echo).
- Web typecheck/build was broken by a removed capability id.
- The polling capability no longer presents bInterval as a "1000 Hz" rate.
- The catalogue no longer calls AK820 models "supported" before any write is verified.

### Web app

- New shell, landing page, demo, unknown-device mode, keymap/lighting/per-key/macro/screen studios,
  backup/restore, profiles, keyboard tester, latency lab, research lab, compatibility center, settings,
  command palette, 11 languages, PWA with offline shell, IndexedDB storage, light/dark/high contrast.
- AK820 writes are experimental (per-session opt-in) until verified on hardware.

### Platform

- `vercel.json` with strict CSP and Permissions-Policy `hid=(self)`; deployed and verified live.
- CI: lint, typecheck, tests, build, browser smoke test.

## 0.1.0 — 2026-10-07 — OpenAK820

Initial AK820 configurator: descriptor-based detection, five protocol families, firmware simulators,
CLI, web app, hardware-verified START handshake and per-key colour read on the AK820 MAX PLUS.
