import type { ProtocolHint, SupportDevice } from '@openkey/core';

/**
 * What is publicly known about the protocol families a device may belong to, for diagnostic
 * packages and support requests. Hints describe; they never select an adapter or unlock a write.
 * Each matches on the report layout (`descriptor`) and, when the USB identity is a model the
 * family's sources name, on the identity too (`identity`).
 */
interface HintRule {
  id: string;
  title: string;
  /** Report layout the family uses: a vendor collection with these reports. */
  channel: {
    usagePage: number;
    usage?: number;
    output?: { reportId: number; size: number };
    input?: { reportId: number; size: number };
    feature?: { reportId: number; size: number };
  };
  vendorIds?: number[];
  /** Models the sources name, by USB identity. */
  models?: { vendorId: number; productId: number; name: string }[];
  facts: string[];
  sources: string[];
}

const RULES: readonly HintRule[] = [
  {
    id: 'winbond-oem',
    title:
      'Winbond / Nuvoton OEM keyboard firmware (FL Esports, Pulsar, AULA WIN60/68 HE, AJAZZ × NACODEX …)',
    channel: {
      usagePage: 0xff1b,
      usage: 0x91,
      output: { reportId: 1, size: 63 },
      input: { reportId: 1, size: 63 },
    },
    vendorIds: [0x0416, 0x2e3c],
    models: [
      { vendorId: 0x0416, productId: 0xc345, name: 'FL Esports MK870 (Nuvoton M252)' },
      { vendorId: 0x0416, productId: 0xb23c, name: 'Pulsar PCMK TKL / KT108 (Nuvoton NUC121)' },
      { vendorId: 0x2e3c, productId: 0xc365, name: 'AULA WIN60 HE / WIN68 HE (Hall-effect)' },
      { vendorId: 0x0416, productId: 0x7372, name: 'AJAZZ AK820 MAX (NACODEX, Hall-effect)' },
    ],
    facts: [
      '64-byte frames on output report 1; byte 1 is the command, the keyboard answers on input report 1',
      'commands from the official driver: 01 handshake, 07 lighting (07 01 reads it), 08 side/logo light, 09 per-key colours, 18 key map, 14 profile reset',
      'LEDs and keys share one 6 × 22 matrix (132 positions); Fn is matrix index 121',
      'magnetic boards: 21 … 18 with mode 00 / 0C / 0D writes actuation and Rapid Trigger to every key marked in a 22-byte column mask, 18 05 row column reads one key',
      'never sent by OpenKey: 0B enters the firmware updater, 16 writes the serial number, 22 LCD firmware',
    ],
    sources: [
      'FL Esports driver V1.06.16 (official; facts only)',
      'Mqlvin/keyboard-colour (MIT)',
      'gist DanielGibson/cd92c5faa6b2e0426351dc44193c6182 (facts only)',
      'sgtflixy/AulaControl (Apache-2.0; facts only) and lawnninja/ajazz820ctl (MIT)',
    ],
  },
  {
    id: 'sonix-ajazz',
    title: 'AJAZZ / AULA Windows-driver protocol (Sonix)',
    channel: { usagePage: 0xff13, feature: { reportId: 0, size: 64 } },
    vendorIds: [0x0c45, 0x05ac],
    facts: [
      '64-byte feature reports on FF13; bulk data on FF68 output reports of 4096 bytes',
      'session commands 04 18 start, 04 02 save, 04 F0 finish; the model is chosen by the USB product string',
    ],
    sources: [
      'Official AJAZZ AK820 MAX driver (facts only)',
      'OpenKey owner test on an AK820 MAX PLUS',
    ],
  },
  {
    id: 'by-tech-v3',
    title:
      'BY Tech v3 Hall-effect protocol (Dareu COOL 68, RK C60 HE, AULA HERO 68 HE and siblings)',
    channel: {
      usagePage: 0xff00,
      output: { reportId: 9, size: 63 },
      input: { reportId: 9, size: 63 },
    },
    vendorIds: [0x372e, 0x093a],
    models: [
      { vendorId: 0x372e, productId: 0x1083, name: 'Dareu COOL 68' },
      { vendorId: 0x372e, productId: 0x10e1, name: 'Dareu COOL 68 Series' },
      { vendorId: 0x372e, productId: 0x1058, name: 'RK C60 / C61 HE' },
      { vendorId: 0x372e, productId: 0x1042, name: 'RK C60 / C61 HE (rev 2)' },
      { vendorId: 0x093a, productId: 0x522c, name: 'RK C60 / C61 HE (PixArt)' },
      { vendorId: 0x372e, productId: 0x103e, name: 'AULA HERO 68 HE' },
    ],
    facts: [
      '63-byte Interrupt OUT/IN reports on report ID 9 with a 1-byte checksum at byte 62',
      'commands: 82 01 UUID, 82 02 firmware, 84/04 lighting & settings (01 RGB, 11 OS mode, 15 Win lock, 17 polling rate 1000–8000 Hz), 86/06 per-key RGB, 83/03 key maps (Base/FN1/FN2), 05 macros, 93/13 actuation, 99/19 Rapid Trigger',
    ],
    sources: [
      'Official Dareu magnetic web driver (driver.dareu.com/magnetic, kb_by_v3_wired; facts only)',
    ],
  },
  {
    id: 'dareu-tg',
    title: 'Dareu TG / HS protocol (COOL 60, EK75, CK75/87/98/100, A98 RT, FLEX …)',
    channel: {
      usagePage: 0x0c,
      usage: 0x01,
      feature: { reportId: 0, size: 64 },
    },
    vendorIds: [0x260d],
    models: [
      { vendorId: 0x260d, productId: 0x0119, name: 'Dareu COOL 60 / EK60 HE' },
      { vendorId: 0x260d, productId: 0x0101, name: 'Dareu EK75' },
      { vendorId: 0x260d, productId: 0x0136, name: 'Dareu A98 RT' },
      { vendorId: 0x260d, productId: 0x0161, name: 'Dareu COOL 98' },
      { vendorId: 0x260d, productId: 0x0170, name: 'Dareu EK815 MAX' },
    ],
    facts: [
      '64-byte Feature reports on 0x0C:0x01 (report ID 0 on TG, report ID 10 on HS/HiSilicon)',
      '6-byte header [target=0, size, class, cmd | 0x80(GET), profileId, 0]; reply status nibble 2 = OK',
      'classes: 0x01 Device (FW version, polling rate, USB type), 0x02 Profile, 0x04 Lighting (regions, attributes, effects), 0x05 Power (battery, sleep timer)',
    ],
    sources: ['Official Dareu All-in-One WEB driver (dr.dareu.com; facts only)'],
  },
  {
    id: 'by-tech',
    title: 'BY Tech OEM protocol (AULA F75/F87/F99/F108, AJAZZ AK870 V2, RK R75)',
    channel: { usagePage: 0xff00, feature: { reportId: 6, size: 519 } },
    vendorIds: [0x258a],
    facts: [
      'one 519-byte feature report: command, parameter, packages, index, length, 512-byte page',
      'the model is told by the six-byte code of command 82 01 (asked first)',
    ],
    sources: [
      'leisiji/AulaSofwareLinux (MIT)',
      'RK driver configuration via vinc3m1/kludgeknight (facts only)',
    ],
  },
  {
    id: 'crs-aa55cc33',
    title: 'CRS keyboard status and lighting',
    channel: {
      usagePage: 0xff02,
      usage: 2,
      input: { reportId: 0, size: 64 },
      output: { reportId: 0, size: 64 },
    },
    vendorIds: [0x1a2c],
    models: [
      {
        vendorId: 0x1a2c,
        productId: 0x8fff,
        name: 'Shared 2.4 GHz receiver (AK820 Max Plus or X98)',
      },
      { vendorId: 0x1a2c, productId: 0xa036, name: 'AJAZZ AK820 Max Plus (CRS)' },
    ],
    facts: [
      'AA 55 CC 33 0E reads battery and active link after consent',
      'Only the AK820 Max Plus profile has an LED map. The receiver cannot report the model.',
    ],
    sources: ['armoredvortex/ajazz-ak820-max-plus', 'BatteryHub semico.cpp'],
  },
  {
    id: 'aula-receiver',
    title: 'AULA / BY Tech wireless protocol (CDev3632: 2.4 GHz & Bluetooth)',
    channel: {
      usagePage: 0xff02,
      usage: 0x0002,
      input: { reportId: 0x13, size: 19 },
      output: { reportId: 0x13, size: 19 },
    },
    vendorIds: [0x3554],
    models: [
      { vendorId: 0x3554, productId: 0xfa07, name: 'AULA F75/F87/F99 (Bluetooth 5.0 LE)' },
      { vendorId: 0x3554, productId: 0xfa08, name: 'AULA F75/F87/F99 (Bluetooth 3.0)' },
      { vendorId: 0x3554, productId: 0xfa09, name: 'AULA F75/F87/F99 (2.4 GHz receiver)' },
    ],
    facts: [
      '20-byte frames on report ID 0x13 (19 B payload + 8-bit sum checksum); reads are write | 0x40',
      '0x05 reads the 6-byte model code (2.4 GHz); 0x4A reads profile/battery (1 packet, works over Bluetooth & 2.4 GHz); 0x44 reads the 128-byte LED/settings block',
      'read-only wirelessly (radio writes risk packet-loss corruption); connect USB cable (258A:010C) to write settings',
    ],
    sources: [
      'bakiakyol/aula-f75-hub (MIT)',
      'whiskey00/lumen75 (MIT)',
      'pradyumnac/aula-f99-controller (MIT)',
    ],
  },
  {
    id: 'evision',
    title: 'EVision keyboard firmware (Redragon, ENDORFY, AJAZZ AK820 / AK992 RGB …)',
    channel: { usagePage: 0xff1c, output: { reportId: 4, size: 63 } },
    vendorIds: [0x0c45, 0x320f, 0x3299, 0x3738],
    facts: [
      'output report 4 of 63 bytes with a 16-bit checksum; 0x06 parameters, 0x11 custom colours',
      'second generation: 0x03 answers AA 55 and the number of LEDs, 0x07 the factory key matrix, 0x09 writes keys, 0x0B colours, 0x15 macros',
    ],
    sources: [
      'OpenRGB EVisionKeyboardController (facts only)',
      'Official AJAZZ AK820 wired RGB and AK992 RGB drivers',
      'ENDORFY’s own programs (facts only)',
    ],
  },
  {
    id: 'corsair-cue',
    title: 'Corsair Legacy CUE protocol (K70, K95, K65, K68, Strafe, K55)',
    channel: { usagePage: 0xffc2, output: { reportId: 0, size: 64 } },
    vendorIds: [0x1b1c],
    models: [
      { vendorId: 0x1b1c, productId: 0x1b49, name: 'Corsair K70 RGB MK.2' },
      { vendorId: 0x1b1c, productId: 0x1b2d, name: 'Corsair K95 RGB Platinum' },
    ],
    facts: [
      '64-byte Output/Input reports on 0xFFC2; 0x0E 0x01 reads firmware info (byte 0x14 == 0xC0 for keyboards)',
      '0x07 0x05 toggles software/hardware lighting control; 0x7F streams R/G/B channels and 0x07 0x28 commits',
    ],
    sources: ['ckb-next and OpenRGB CorsairPeripheralController (facts only)'],
  },
  {
    id: 'corsair-bragi',
    title: 'Corsair Bragi V2 / AXON protocol (K100, K70 Pro/Core/Mini, K65 Mini, K60)',
    channel: { usagePage: 0xff42, output: { reportId: 0, size: 1024 } },
    vendorIds: [0x1b1c],
    models: [
      { vendorId: 0x1b1c, productId: 0x1b7c, name: 'Corsair K100 RGB Optical' },
      { vendorId: 0x1b1c, productId: 0x1bc4, name: 'Corsair K70 RGB PRO' },
      { vendorId: 0x1b1c, productId: 0x1baf, name: 'Corsair K65 RGB Mini' },
    ],
    facts: [
      '64/128/1024-byte Output/Input reports on 0xFF42 prefixed with 0x08 (wired)',
      '0x02 GET register reads layout/PID; 0x01 SET 0x03 switches HW/SW render mode; 0x0D/0x06/0x07/0x05 streams per-key frames',
    ],
    sources: ['OpenRGB CorsairPeripheralV2Controller (facts only)'],
  },
  {
    id: 'asus-rog',
    title: 'ASUS ROG / TUF Aura USB protocol (Azoth, Falchion, Scope, Flare, Claymore, TUF)',
    channel: { usagePage: 0xff00, output: { reportId: 0, size: 64 } },
    vendorIds: [0x0b05],
    models: [
      { vendorId: 0x0b05, productId: 0x1a83, name: 'ASUS ROG Azoth (USB)' },
      { vendorId: 0x0b05, productId: 0x1ab3, name: 'ASUS ROG Strix Scope II' },
      { vendorId: 0x0b05, productId: 0x193c, name: 'ASUS ROG Falchion' },
    ],
    facts: [
      '64-byte Output/Input reports on 0xFF00; 0x12 0x00 reads firmware version',
      '0x51 0x2C sets onboard hardware lighting effect, 0x50 0x55 saves to flash, 0xC0 0x81 writes 15 direct LEDs per packet',
    ],
    sources: ['OpenRGB AsusAuraKeyboardController (facts only)'],
  },
  {
    id: 'mchose',
    title: 'MCHOSE M HUB keyboards (magnetic switches)',
    channel: {
      usagePage: 0x0001,
      usage: 0x0000,
      output: { reportId: 0, size: 64 },
      input: { reportId: 0, size: 64 },
    },
    vendorIds: [0x41e4, 0x3837],
    models: [
      { vendorId: 0x41e4, productId: 0x2132, name: 'MCHOSE Ace 68 Air III' },
      { vendorId: 0x3837, productId: 0x3024, name: 'MCHOSE Ace 68 V2 III' },
      { vendorId: 0x3837, productId: 0x300d, name: 'MCHOSE Mix 87 III' },
      { vendorId: 0x41e4, productId: 0x2101, name: 'MCHOSE Ace 60' },
      { vendorId: 0x41e4, productId: 0x2103, name: 'MCHOSE Ace 60 Pro' },
      { vendorId: 0x3837, productId: 0x3002, name: 'MCHOSE Ace 60 Pro Nordic' },
      { vendorId: 0x41e4, productId: 0x2112, name: 'MCHOSE Ace 60X (Esports)' },
      { vendorId: 0x41e4, productId: 0x2126, name: 'MCHOSE Ace 60X' },
      { vendorId: 0x41e4, productId: 0x2114, name: 'MCHOSE Ace 68' },
      { vendorId: 0x41e4, productId: 0x2116, name: 'MCHOSE Ace 68 Pro' },
      { vendorId: 0x3837, productId: 0x3003, name: 'MCHOSE Ace 68 (Super)' },
      { vendorId: 0x41e4, productId: 0x2120, name: 'MCHOSE Ace 68 Air (Esports)' },
      { vendorId: 0x3837, productId: 0x300a, name: 'MCHOSE Ace 68 Air 2' },
      { vendorId: 0x3837, productId: 0x3007, name: 'MCHOSE Ace 68 GT' },
      { vendorId: 0x3837, productId: 0x3026, name: 'MCHOSE Ace 68 Turbo (16K)' },
      { vendorId: 0x3837, productId: 0x3028, name: 'MCHOSE Ace 68 Turbo (8K)' },
      { vendorId: 0x3837, productId: 0x303c, name: 'MCHOSE Ace 75' },
      { vendorId: 0x3837, productId: 0x2021, name: 'MCHOSE G75 V2 (8K)' },
      { vendorId: 0x3837, productId: 0x2015, name: 'MCHOSE G87 V2 (8K)' },
      { vendorId: 0x41e4, productId: 0x2118, name: 'MCHOSE Jet 75' },
      { vendorId: 0x41e4, productId: 0x211a, name: 'MCHOSE Jet 75 (Esports)' },
      { vendorId: 0x3837, productId: 0x200e, name: 'MCHOSE K87S' },
      { vendorId: 0x3837, productId: 0x2020, name: 'MCHOSE K99 V3' },
      { vendorId: 0x41e4, productId: 0x2122, name: 'MCHOSE Mix 87' },
      { vendorId: 0x41e4, productId: 0x211c, name: 'MCHOSE ZERO 75X' },
    ],
    facts: [
      '64-byte reports without a report ID: 55, command, 0, checksum, size, offset, 0, data; the answer starts with AA',
      'other MCHOSE keyboards on 3837 speak a different protocol with report 4D, which OpenKey does not know',
      'command 07 returns the factory key of every place in the matrix; that ties the picture to the places',
    ],
    sources: [
      'OpenMouse keyboard-protocol, MCHOSE notes (AGPL-3.0; facts only)',
      'open-he-mchose (CC BY-SA 4.0; facts only)',
    ],
  },
  {
    id: 'm484',
    title: 'Redragon K721WRB and Wraith W75 (M484, magnetic switches)',
    channel: {
      usagePage: 0xff1b,
      usage: 0x0091,
      output: { reportId: 1, size: 63 },
      input: { reportId: 1, size: 63 },
    },
    vendorIds: [0x0416],
    models: [
      { vendorId: 0x0416, productId: 0x7372, name: 'Redragon K721WRB' },
      { vendorId: 0x0416, productId: 0x7372, name: 'Wraith W75 V1' },
    ],
    facts: [
      'command 0D returns the product text, which tells the K721WRB, the W75 and other keyboards on 0416:7372 apart',
      'key maps and macros can be written but not read back',
    ],
    sources: ['OpenMouse keyboard-protocol, Redragon and Wraith notes (AGPL-3.0; facts only)'],
  },
  {
    id: 'hhkb-studio',
    title: 'PFU HHKB Studio',
    channel: {
      usagePage: 0xff60,
      usage: 0x0061,
      output: { reportId: 0, size: 32 },
      input: { reportId: 0, size: 32 },
    },
    vendorIds: [0x04fe],
    models: [
      { vendorId: 0x04fe, productId: 0x0016, name: 'HHKB Studio (US layout)' },
      { vendorId: 0x04fe, productId: 0x0015, name: 'HHKB Studio (Japanese layout)' },
    ],
    facts: [
      '32-byte reports like VIA’s: 12 reads and 13 writes the key map of the active profile, 26 bytes at a time',
      'a collection on page FF00 belongs to the firmware updater; OpenKey never talks to it',
    ],
    sources: ['yuja/hhkb-studio-tools (MIT; facts only)'],
  },
  {
    id: 'sinowealth-pages',
    title: 'Redragon K617 family and Machenike K500 (SinoWealth)',
    channel: { usagePage: 0xff00, feature: { reportId: 6, size: 1031 } },
    vendorIds: [0x258a],
    models: [
      { vendorId: 0x258a, productId: 0x0049, name: 'Redragon K617 family' },
      { vendorId: 0x258a, productId: 0x0049, name: 'Machenike K500-B94' },
    ],
    facts: [
      'feature report 5 asks for a page, feature report 6 carries 1,024 bytes of it: settings, colour table, colours of single keys',
      'the K500 has a live colour frame in feature report 8 (381 bytes) instead',
      'report 5 is also the way into the chip’s boot loader, so OpenKey can send four read requests on it and nothing else',
    ],
    sources: [
      'Syozik/Redragon-keyboard-linux-app, AkumaRyujin/K500LEDCONTROLLER, EvanSunde/Sinodragon-cpp (facts only)',
    ],
  },
  {
    id: 'raven68',
    title: 'G-COME Raven68 HE, Raven61 HE, ABT68 and the HE30 keyboards (magnetic switches)',
    channel: {
      usagePage: 0x0001,
      usage: 0x0000,
      output: { reportId: 0, size: 64 },
      input: { reportId: 0, size: 64 },
    },
    vendorIds: [0x19f5],
    models: [
      { vendorId: 0x19f5, productId: 0xfe20, name: 'G-COME Raven68 HE' },
      { vendorId: 0x19f5, productId: 0xfed0, name: 'G-COME Raven61 HE' },
      { vendorId: 0x19f5, productId: 0xfeb1, name: 'ABT68' },
      { vendorId: 0x19f5, productId: 0xfd50, name: 'Zuoya HE30' },
      { vendorId: 0x19f5, productId: 0xfb27, name: 'Epomaker HE30' },
      { vendorId: 0x19f5, productId: 0xfb4c, name: 'Epomaker HE30' },
    ],
    facts: [
      '64-byte reports without a report ID: 55, command, 0, checksum, size, offset, 0, data; the answer starts with AA',
      'one profile with four layers; the HE30 keyboards keep three profiles at other addresses',
    ],
    sources: [
      'italobeckman/openraven (MIT; facts only)',
      'OpenHelity HE30 protocol notes (MIT; facts only)',
    ],
  },
  {
    id: 'topre',
    title: 'HHKB Professional Hybrid and REALFORCE RC1',
    channel: {
      usagePage: 0xff00,
      usage: 0x0001,
      output: { reportId: 0, size: 64 },
      input: { reportId: 0, size: 64 },
    },
    vendorIds: [0x04fe, 0x0853],
    models: [
      { vendorId: 0x04fe, productId: 0x0022, name: 'HHKB Professional Hybrid (Japanese layout)' },
      { vendorId: 0x04fe, productId: 0x0020, name: 'HHKB Professional Hybrid' },
      { vendorId: 0x04fe, productId: 0x0021, name: 'HHKB Professional Hybrid' },
      { vendorId: 0x0853, productId: 0x031a, name: 'REALFORCE RC1 (Japanese layout)' },
      { vendorId: 0x0853, productId: 0x031b, name: 'REALFORCE RC1 (US layout)' },
    ],
    facts: [
      '64-byte reports: AA AA, command, part, size, data; the answer starts with 55 55',
      '87 reads and 86 writes a key map of 128 places in three parts; E0 to E3 belong to the firmware updater and are never sent',
    ],
    sources: ['team-mirae/openhhkb (CC0; facts only)'],
  },
  {
    id: 'wuque',
    title: 'Wuque Studio BABAO / ZOOM and Everglide AE64 (magnetic switches)',
    channel: {
      usagePage: 0xffb0,
      usage: 0x0001,
      output: { reportId: 0, size: 64 },
      input: { reportId: 0, size: 64 },
    },
    vendorIds: [0x1ca6, 0x36b5],
    models: [
      { vendorId: 0x1ca6, productId: 0x1b10, name: 'Wuque Studio BABAO60 HE' },
      { vendorId: 0x36b5, productId: 0x75d4, name: 'Wuque Studio BABAO80 HE' },
      { vendorId: 0x1ca6, productId: 0x1b09, name: 'Wuque Studio ZOOM TIGA HE' },
      { vendorId: 0x1ca6, productId: 0x300d, name: 'Everglide AE64 Max' },
      { vendorId: 0x1ca6, productId: 0x300a, name: 'Everglide AE64 Pro' },
    ],
    facts: [
      '64-byte reports without a report ID: group, command, parameters; the answer repeats the first two bytes, 01 02 returns the board number',
      'group 08 is the firmware updater and 02 01 restores the factory settings; OpenKey cannot send them',
    ],
    sources: [
      'OpenMouse keyboard-protocol, Wuque notes (AGPL-3.0; facts only)',
      'Fried-toofuu/AEcontrol (MIT; facts only)',
    ],
  },
  {
    id: 'xsyd',
    title: 'AJAZZ AK680 V3 and other keyboards of hub.xsyd.top (magnetic switches)',
    channel: {
      usagePage: 0xffb0,
      usage: 0x0001,
      output: { reportId: 0, size: 64 },
      input: { reportId: 0, size: 64 },
    },
    vendorIds: [0x1ca6, 0x38a6, 0x3ca2, 0x3ca3],
    models: [{ vendorId: 0x1ca6, productId: 0x5407, name: 'AJAZZ AK680 V3' }],
    facts: [
      '64-byte reports without a report ID: group, command, address, data; the answer repeats the first bytes',
      '03 05 and 03 06 tell where the keys are and what they do from the factory, so one driver fits many keyboards',
      'group 08 is the firmware updater, 02 01 the factory reset and 02 06 the calibration; OpenKey never sends them',
    ],
    sources: ['The maker’s own web page (hub.xsyd.top; facts only)'],
  },
  {
    id: 'gk6x',
    title: 'GK6X keyboards (GK61, GK64, GK84, SK61 …)',
    channel: {
      usagePage: 0xff00,
      usage: 0x0001,
      output: { reportId: 0, size: 64 },
      input: { reportId: 0, size: 64 },
    },
    vendorIds: [0x1ea7],
    models: [{ vendorId: 0x1ea7, productId: 0x0907, name: 'GK6X keyboard' }],
    facts: [
      'output 64 B, report 0: [command, layer, section, …], CRC-16 (0x1021) at bytes 6–7, data from byte 8; each packet is answered with the same command',
      '01 09 key table size, 01 01 firmware, 01 08 model number; 21 clears a section, 22 keys, 31 Fn keys, 25 macros, 27 lighting, 0B 01 makes the keyboard use them',
      'four bytes for each key, FF FF FF FF for what the firmware does; nothing can be read back',
    ],
    sources: ['GK6X command-line tool (MIT)'],
  },
  {
    id: 'photonlink',
    title: 'AULA WIN 60 SE (PhotonLink, magnetic switches)',
    channel: {
      usagePage: 0xff00,
      usage: 0x0001,
      output: { reportId: 0, size: 64 },
      input: { reportId: 0, size: 64 },
    },
    vendorIds: [0x38a6],
    models: [{ vendorId: 0x38a6, productId: 0x291a, name: 'AULA WIN 60 SE' }],
    facts: [
      '64-byte reports without a report ID: session number, command, sub-command, data; the answer repeats the first three',
      'AULA’s WIN60 V2 (291B) and WIN60 V2 SE (2920) speak it too, but their factory key table is not known, so OpenKey does not offer them',
    ],
    sources: ['AULA’s own web driver (A HUB, hub.aulacn.com; facts only)'],
  },
  {
    id: 'drunkdeer',
    title: 'DrunkDeer 19F5 series and NuPhy HE keyboards (magnetic switches)',
    channel: {
      usagePage: 0x0001,
      usage: 0x0000,
      output: { reportId: 0, size: 64 },
      input: { reportId: 0, size: 64 },
    },
    vendorIds: [0x19f5],
    models: [
      { vendorId: 0x19f5, productId: 0xfb5c, name: 'DrunkDeer A75 Pro' },
      { vendorId: 0x19f5, productId: 0xfb3e, name: 'DrunkDeer A75 Ultra' },
      { vendorId: 0x19f5, productId: 0xfb42, name: 'DrunkDeer X60 HE' },
      { vendorId: 0x19f5, productId: 0xfee0, name: 'NuPhy Air60 HE' },
      { vendorId: 0x19f5, productId: 0x6120, name: 'NuPhy Air75 HE' },
      { vendorId: 0x19f5, productId: 0xfe70, name: 'NuPhy Field75 HE' },
      { vendorId: 0x19f5, productId: 0x6112, name: 'NuPhy Halo65 HE' },
    ],
    facts: [
      '64-byte reports without a report ID: 55 = question, AA = answer, sum in byte 3, up to 56 data bytes',
      'NuPhy’s other keyboards (Kick75, Air V3, Halo Lite, Node) use the same frame with scrambled data (nuphy-u1)',
      'AF12, AF16, AF26, AF3A, AF3C and AF49 are the same keyboards waiting for new firmware: nothing is sent to them',
    ],
    sources: [
      'DrunkDeer’s own web app (drunkdeer-antler.com; facts only)',
      'NuPhy’s own web app (drive.nuphy.io; facts only)',
    ],
  },
  {
    id: 'drunkdeer-classic',
    title: 'DrunkDeer’s first keyboards (A75, A75 Pro, G75, G65, G60)',
    channel: {
      usagePage: 0xff00,
      usage: 0x0000,
      output: { reportId: 4, size: 63 },
      input: { reportId: 4, size: 63 },
    },
    vendorIds: [0x352d, 0x1a81],
    models: [
      { vendorId: 0x352d, productId: 0x2382, name: 'DrunkDeer A75' },
      { vendorId: 0x352d, productId: 0x2384, name: 'DrunkDeer G65' },
      { vendorId: 0x352d, productId: 0x2386, name: 'DrunkDeer G60' },
      { vendorId: 0x352d, productId: 0x238f, name: 'DrunkDeer G75' },
    ],
    facts: ['report 4, 63 bytes both ways; A0 02 asks for model and firmware'],
    sources: ['DrunkDeer’s own web app (drunkdeer-antler.com; facts only)'],
  },
  {
    id: 'royuan',
    title:
      'ROYUAN (RongYuan) protocol (MonsGeek FUN60/M1, Akko 5075S/B, Attack Shark X68 HE, AJAZZ AK680 MAX)',
    channel: {
      usagePage: 0xffff,
      feature: { reportId: 0, size: 64 },
    },
    vendorIds: [0x3151, 0x0461],
    models: [
      {
        vendorId: 0x3151,
        productId: 0x502f,
        name: 'MonsGeek FUN60 PRO / GP75 HE / Epomaker Cypher 81',
      },
      { vendorId: 0x3151, productId: 0x5030, name: 'MonsGeek M1 V5 TMR / Attack Shark X68 Ultra' },
      { vendorId: 0x3151, productId: 0x502d, name: 'Attack Shark X68 MAX / AJAZZ AK980 MAX' },
      { vendorId: 0x3151, productId: 0x502e, name: 'AJAZZ AK680 MAX (ROYUAN HE)' },
      { vendorId: 0x3151, productId: 0x4003, name: 'MonsGeek M1 / Akko 5075B Plus / MOD007' },
      { vendorId: 0x0461, productId: 0x4003, name: 'Akko 5075S / 3068B Plus / 5108B Plus' },
    ],
    facts: [
      '64-byte Feature reports on 0xFFFF:0x0002 (or 0x0001), report ID 0, BIT7 checksum at byte 7',
      'commands: 0x8F identify, 0x87/0x07 lighting, 0x8A/0x0A key map, 0xE5/0x65 Hall-effect actuation & Rapid Trigger (gen2 / RY5088)',
    ],
    sources: [
      'Official MonsGeek / Akko web driver (web.monsgeek.com; facts only)',
      'dniminenn/sharkfin docs/PROTOCOL.md (facts only)',
    ],
  },
  {
    id: 'cherry-rgb',
    title: 'Cherry RGB protocol (MX Board 3.0S / 2.0S / 1.0 / 8.0 / 10.0N, G80-3000N)',
    channel: {
      usagePage: 0xff1c,
      output: { reportId: 4, size: 63 },
    },
    vendorIds: [0x046a],
    models: [
      { vendorId: 0x046a, productId: 0x0079, name: 'Cherry MX Board 3.0S FL RGB' },
      { vendorId: 0x046a, productId: 0x01a6, name: 'Cherry MX Board 2.0S FL RGB (EU ISO)' },
      { vendorId: 0x046a, productId: 0x00dd, name: 'Cherry G80-3000N TKL RGB (EU ISO)' },
    ],
    facts: [
      '63-byte Output/Input reports on report ID 4 with a 16-bit LE checksum at bytes 0..1',
      '0x01 begin / 0x02 end session; 0x06 sets 17 lighting modes and 125–1000 Hz polling rate (param 0x0F); 0x0B writes per-key RGB in 54-byte chunks',
    ],
    sources: ['OpenRGB CherryKeyboardController (facts only)', 'skraus-dev/cherryrgb-rs (MIT)'],
  },
  {
    id: 'roccat-vulcan',
    title:
      'Roccat / Turtle Beach Vulcan protocol (Vulcan 100/120/TKL/Pro/II/Mini/Max, Pyro, Magma)',
    channel: {
      usagePage: 0xff00,
      output: { reportId: 0, size: 64 },
    },
    vendorIds: [0x1e7d, 0x10f5],
    models: [
      { vendorId: 0x1e7d, productId: 0x3098, name: 'Roccat Vulcan 120 AIMO' },
      { vendorId: 0x1e7d, productId: 0x2f4e, name: 'Roccat Vulcan II' },
      { vendorId: 0x10f5, productId: 0x501b, name: 'Turtle Beach Vulcan II' },
    ],
    facts: [
      'Dual HID interface: control feature reports (0x09/0x0F info + layout, 0x0E/0x15 direct toggle, 0x0D/0x11 hardware modes) and 64-byte LED output reports (0xA1)',
    ],
    sources: ['OpenRGB RoccatVulcanKeyboardController (facts only)'],
  },
  {
    id: 'fnatic-streak',
    title: 'Fnatic Streak protocol (Streak, miniSTREAK, Streak65)',
    channel: {
      usagePage: 0xff00,
      output: { reportId: 0, size: 64 },
    },
    vendorIds: [0x2f0e],
    models: [
      { vendorId: 0x2f0e, productId: 0x0101, name: 'Fnatic Streak' },
      { vendorId: 0x2f0e, productId: 0x0102, name: 'Fnatic miniSTREAK' },
      { vendorId: 0x2f0e, productId: 0x0105, name: 'Fnatic Streak65' },
    ],
    facts: [
      '64-byte framed output reports [cmd, totalLen(24-LE), offset(24-LE), 57 B data]',
      '0x05 + 0x13 + 0x04 saves onboard effects; 0x0F 0x03 streams direct per-key RGB',
    ],
    sources: ['OpenRGB FnaticStreakController / leddy (facts only)'],
  },
  {
    id: 'mountain-everest',
    title: 'Mountain Everest protocol (Everest Core/Max & Everest 60 ANSI/ISO)',
    channel: {
      usagePage: 0xff00,
      output: { reportId: 0, size: 64 },
    },
    vendorIds: [0x3282],
    models: [
      { vendorId: 0x3282, productId: 0x0001, name: 'Mountain Everest Core / Max' },
      { vendorId: 0x3282, productId: 0x0005, name: 'Mountain Everest 60 (ANSI)' },
      { vendorId: 0x3282, productId: 0x0006, name: 'Mountain Everest 60 (ISO)' },
    ],
    facts: [
      'Everest Core/Max uses 64-byte output reports on 0xFF00 (0x14/0x13); Everest 60 uses 64-byte feature reports on 0xFFFF with 0x46 0x23 0xEA header',
    ],
    sources: ['OpenRGB MountainKeyboardController & Mountain60KeyboardController (facts only)'],
  },
  {
    id: 'semico',
    title: 'SEMICO keyboard firmware (AJAZZ and AULA single-colour keyboards)',
    channel: { usagePage: 0xff01, feature: { reportId: 7, size: 7 } },
    facts: [
      'feature report 7 of 7 bytes: FF FF mode brightness speed 00 direction; no read command',
    ],
    sources: ['J0hnBloodborne/rea-jazz (MIT)', 'garrythedude/AK820 (MIT)'],
  },
];

const num = (h: string | null | undefined) => (h ? parseInt(h, 16) : NaN);

function hasChannel(device: SupportDevice, ch: HintRule['channel']): boolean {
  const has = (
    list: { reportId: number; size: number }[],
    want?: { reportId: number; size: number },
  ) => !want || list.some((r) => r.reportId === want.reportId && r.size === want.size);
  return device.interfaces.some((i) =>
    i.collections.some(
      (c) =>
        num(c.usagePage) === ch.usagePage &&
        (ch.usage === undefined || num(c.usage) === ch.usage) &&
        has(c.outputReports, ch.output) &&
        has(c.inputReports, ch.input) &&
        has(c.featureReports, ch.feature),
    ),
  );
}

/** Families whose report layout this device shows, most specific first. */
export function protocolHints(device: SupportDevice): ProtocolHint[] {
  const vid = num(device.vendorId);
  const pid = num(device.productId);
  const out: ProtocolHint[] = [];
  for (const r of RULES) {
    const layout = hasChannel(device, r.channel);
    const model = r.models?.find((m) => m.vendorId === vid && m.productId === pid);
    // Same vendor, but the channel is missing: say what to look for (e.g. a hidden interface).
    const vendorOnly = !layout && !!r.vendorIds?.includes(vid) && !!model;
    if (!layout && !vendorOnly) continue;
    out.push({
      id: r.id,
      title: model ? `${r.title}: ${model.name}` : r.title,
      basis: model ? 'identity' : 'descriptor',
      facts: vendorOnly
        ? [
            `the ${r.channel.usagePage.toString(16).toUpperCase()} vendor collection this family uses is not visible on this connection`,
            ...r.facts,
          ]
        : r.facts,
      sources: r.sources,
    });
  }
  return out.sort((a, b) => (a.basis === b.basis ? 0 : a.basis === 'identity' ? -1 : 1));
}
