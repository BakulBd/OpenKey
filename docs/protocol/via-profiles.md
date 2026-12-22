# Built-in USB layouts for Keychron, Lemokey and NuPhy

OpenKey knows the physical layout of these RGB keyboards, in ANSI, ISO and JIS versions. Select **Connect keyboard** with the keyboard in cable mode.
Search by model or USB ID in **Compatibility** to check the variant or open its demo. With matching
firmware the **Keymap** page opens the physical layout directly. Use **Change layout** if the switches
or firmware differ. A saved layout takes precedence until you remove it.

**Community support.** Every model has simulator coverage. Physical verification is pending.
Writes on hardware require the experimental opt-in. Back up the current configuration first.
The demo starts with ordinary base key legends and transparent upper layers. The live editor reads
assignments from the keyboard. The demo uses separate storage for layout overrides.

## Models and revisions

Counts include the knob press. When both rotation reads succeed the editor adds two turn targets.
The sleep and magnetic columns indicate eligibility for the optional Keychron extensions. The
keyboard must confirm the feature before a control appears. All configuration in this table uses USB.
Models without a suffix are ANSI. Alice boards are drawn with their real key angles.

<!-- via-profiles:start -->

157 keyboards: 137 Keychron, 12 Lemokey and 8 NuPhy. 34 of them have magnetic settings.

| Keyboard               | VID:PID   | Keys | Matrix | Layers | Knob | Wireless sleep | Magnetic settings |
| ---------------------- | --------- | ---- | ------ | ------ | ---- | -------------- | ----------------- |
| Keychron K1 Max        | 3434:0A10 | 87   | 6 × 17 | 4      | —    | Yes            | —                 |
| Keychron K1 Max JIS    | 3434:0A12 | 91   | 6 × 17 | 4      | —    | Yes            | —                 |
| Keychron K1 Pro        | 3434:0210 | 87   | 6 × 17 | 4      | —    | —              | —                 |
| Keychron K1 Pro ISO    | 3434:0211 | 88   | 6 × 17 | 4      | —    | —              | —                 |
| Keychron K2 HE         | 3434:0E20 | 84   | 6 × 16 | 4      | —    | —              | Yes               |
| Keychron K2 HE ISO     | 3434:0E21 | 85   | 6 × 16 | 4      | —    | —              | Yes               |
| Keychron K2 HE JIS     | 3434:0E22 | 87   | 6 × 16 | 4      | —    | —              | Yes               |
| Keychron K2 Max        | 3434:0A20 | 84   | 6 × 16 | 4      | —    | Yes            | —                 |
| Keychron K2 Max ISO    | 3434:0A21 | 85   | 6 × 16 | 4      | —    | Yes            | —                 |
| Keychron K2 Max JIS    | 3434:0A22 | 87   | 6 × 16 | 4      | —    | Yes            | —                 |
| Keychron K2 Pro        | 3434:0220 | 84   | 6 × 16 | 4      | —    | —              | —                 |
| Keychron K2 Pro ISO    | 3434:0221 | 85   | 6 × 16 | 4      | —    | —              | —                 |
| Keychron K3 Max        | 3434:0A30 | 84   | 6 × 16 | 4      | —    | Yes            | —                 |
| Keychron K3 Max ISO    | 3434:0A31 | 85   | 6 × 16 | 4      | —    | Yes            | —                 |
| Keychron K3 Max JIS    | 3434:0A32 | 87   | 6 × 16 | 4      | —    | Yes            | —                 |
| Keychron K3 Pro        | 3434:0230 | 84   | 6 × 16 | 4      | —    | —              | —                 |
| Keychron K3 Pro JIS    | 3434:0232 | 87   | 6 × 16 | 4      | —    | —              | —                 |
| Keychron K4 HE         | 3434:0E40 | 100  | 6 × 19 | 4      | —    | —              | Yes               |
| Keychron K4 HE ISO     | 3434:0E41 | 101  | 6 × 19 | 4      | —    | —              | Yes               |
| Keychron K4 HE JIS     | 3434:0E42 | 103  | 6 × 19 | 4      | —    | —              | Yes               |
| Keychron K4 Pro        | 3434:0240 | 100  | 6 × 18 | 4      | —    | —              | —                 |
| Keychron K4 Pro ISO    | 3434:0241 | 101  | 6 × 18 | 4      | —    | —              | —                 |
| Keychron K5 Max        | 3434:0A50 | 108  | 6 × 21 | 4      | —    | Yes            | —                 |
| Keychron K5 Pro        | 3434:0250 | 108  | 6 × 21 | 4      | —    | —              | —                 |
| Keychron K5 Pro ISO    | 3434:0251 | 109  | 6 × 21 | 4      | —    | —              | —                 |
| Keychron K5 Pro JIS    | 3434:0252 | 112  | 6 × 21 | 4      | —    | —              | —                 |
| Keychron K6 HE         | 3434:0E60 | 68   | 5 × 15 | 5      | —    | —              | Yes               |
| Keychron K6 Pro        | 3434:0260 | 68   | 5 × 15 | 5      | —    | —              | —                 |
| Keychron K6 Pro ISO    | 3434:0261 | 69   | 5 × 15 | 5      | —    | —              | —                 |
| Keychron K6 Pro JIS    | 3434:0262 | 71   | 5 × 15 | 5      | —    | —              | —                 |
| Keychron K7 Max        | 3434:0A70 | 68   | 5 × 16 | 5      | —    | Yes            | —                 |
| Keychron K7 Max ISO    | 3434:0A71 | 69   | 5 × 16 | 5      | —    | Yes            | —                 |
| Keychron K7 Max JIS    | 3434:0A72 | 71   | 5 × 16 | 5      | —    | Yes            | —                 |
| Keychron K7 Pro        | 3434:0270 | 68   | 5 × 16 | 5      | —    | —              | —                 |
| Keychron K7 Pro ISO    | 3434:0271 | 69   | 5 × 16 | 5      | —    | —              | —                 |
| Keychron K8 HE         | 3434:0E80 | 87   | 6 × 16 | 4      | —    | —              | Yes               |
| Keychron K8 HE ISO     | 3434:0E81 | 88   | 6 × 16 | 4      | —    | —              | Yes               |
| Keychron K8 HE JIS     | 3434:0E82 | 91   | 6 × 16 | 4      | —    | —              | Yes               |
| Keychron K8 Max        | 3434:0A80 | 87   | 6 × 17 | 4      | —    | Yes            | —                 |
| Keychron K8 Max ISO    | 3434:0A81 | 88   | 6 × 17 | 4      | —    | Yes            | —                 |
| Keychron K8 Max JIS    | 3434:0A82 | 91   | 6 × 17 | 4      | —    | Yes            | —                 |
| Keychron K8 Pro        | 3434:0280 | 87   | 6 × 17 | 4      | —    | —              | —                 |
| Keychron K8 Pro ISO    | 3434:0281 | 88   | 6 × 17 | 4      | —    | —              | —                 |
| Keychron K8 Pro JIS    | 3434:0282 | 91   | 6 × 17 | 4      | —    | —              | —                 |
| Keychron K10 HE        | 3434:0EA0 | 104  | 6 × 21 | 4      | —    | —              | Yes               |
| Keychron K10 HE ISO    | 3434:0EA1 | 105  | 6 × 21 | 4      | —    | —              | Yes               |
| Keychron K10 Max       | 3434:0AA0 | 108  | 6 × 20 | 4      | —    | Yes            | —                 |
| Keychron K10 Max ISO   | 3434:0AA1 | 109  | 6 × 20 | 4      | —    | Yes            | —                 |
| Keychron K10 Pro       | 3434:02A0 | 108  | 6 × 21 | 4      | —    | —              | —                 |
| Keychron K10 Pro ISO   | 3434:02A1 | 109  | 6 × 21 | 4      | —    | —              | —                 |
| Keychron K10 Pro JIS   | 3434:02A2 | 112  | 6 × 21 | 4      | —    | —              | —                 |
| Keychron K11 Max       | 3434:0AB3 | 69   | 5 × 16 | 5      | Yes  | Yes            | —                 |
| Keychron K11 Max ISO   | 3434:0AB4 | 70   | 5 × 16 | 5      | Yes  | Yes            | —                 |
| Keychron K11 Max JIS   | 3434:0AB5 | 73   | 5 × 16 | 5      | Yes  | Yes            | —                 |
| Keychron K11 Pro       | 3434:02B0 | 69   | 5 × 16 | 5      | —    | —              | —                 |
| Keychron K11 Pro Knob  | 3434:02B6 | 69   | 5 × 16 | 5      | Yes  | —              | —                 |
| Keychron K12 Pro       | 3434:02C0 | 61   | 5 × 14 | 5      | —    | —              | —                 |
| Keychron K13 Max       | 3434:0AD0 | 90   | 6 × 17 | 4      | —    | Yes            | —                 |
| Keychron K13 Max ISO   | 3434:0AD1 | 91   | 6 × 17 | 4      | —    | Yes            | —                 |
| Keychron K13 Pro ISO   | 3434:02D1 | 91   | 6 × 17 | 4      | —    | —              | —                 |
| Keychron K14 Pro       | 3434:02E0 | 72   | 5 × 16 | 5      | —    | —              | —                 |
| Keychron K15 Max       | 3434:0AF0 | 90   | 6 × 16 | 4      | Yes  | Yes            | —                 |
| Keychron K15 Max ISO   | 3434:0AF1 | 91   | 6 × 16 | 4      | Yes  | Yes            | —                 |
| Keychron K15 Pro       | 3434:02F6 | 90   | 6 × 16 | 4      | Yes  | —              | —                 |
| Keychron K17 Max       | 3434:0A00 | 104  | 6 × 20 | 4      | Yes  | Yes            | —                 |
| Keychron K17 Max ISO   | 3434:0A01 | 105  | 6 × 20 | 4      | Yes  | Yes            | —                 |
| Keychron K17 Max JIS   | 3434:0A02 | 108  | 6 × 20 | 4      | Yes  | Yes            | —                 |
| Keychron K17 Pro ISO   | 3434:0207 | 105  | 6 × 20 | 4      | Yes  | —              | —                 |
| Keychron Q0 HE         | 3434:0B00 | 27   | 6 × 5  | 4      | Yes  | —              | Yes               |
| Keychron Q0 Max        | 3434:0800 | 27   | 6 × 5  | 4      | Yes  | Yes            | —                 |
| Keychron Q1 HE         | 3434:0B10 | 82   | 6 × 15 | 4      | Yes  | —              | Yes               |
| Keychron Q1 HE ISO     | 3434:0B11 | 83   | 6 × 15 | 4      | Yes  | —              | Yes               |
| Keychron Q1 HE JIS     | 3434:0B12 | 86   | 6 × 15 | 4      | Yes  | —              | Yes               |
| Keychron Q1 Max        | 3434:0810 | 82   | 6 × 15 | 4      | Yes  | Yes            | —                 |
| Keychron Q1 Max ISO    | 3434:0811 | 83   | 6 × 15 | 4      | Yes  | Yes            | —                 |
| Keychron Q1 Max JIS    | 3434:0812 | 86   | 6 × 15 | 4      | Yes  | Yes            | —                 |
| Keychron Q1 Pro        | 3434:0610 | 82   | 6 × 16 | 4      | Yes  | —              | —                 |
| Keychron Q1 Pro ISO    | 3434:0611 | 83   | 6 × 16 | 4      | Yes  | —              | —                 |
| Keychron Q2 HE         | 3434:0B20 | 67   | 5 × 15 | 5      | Yes  | —              | Yes               |
| Keychron Q2 Max        | 3434:0820 | 67   | 5 × 15 | 5      | Yes  | Yes            | —                 |
| Keychron Q2 Pro        | 3434:0620 | 67   | 5 × 16 | 5      | Yes  | —              | —                 |
| Keychron Q2 Pro ISO    | 3434:0621 | 68   | 5 × 16 | 5      | Yes  | —              | —                 |
| Keychron Q3 HE         | 3434:0B30 | 88   | 6 × 16 | 4      | Yes  | —              | Yes               |
| Keychron Q3 HE ISO     | 3434:0B31 | 89   | 6 × 16 | 4      | Yes  | —              | Yes               |
| Keychron Q3 HE JIS     | 3434:0B32 | 92   | 6 × 16 | 4      | Yes  | —              | Yes               |
| Keychron Q3 Max        | 3434:0830 | 88   | 6 × 17 | 4      | Yes  | Yes            | —                 |
| Keychron Q3 Max ISO    | 3434:0831 | 89   | 6 × 17 | 4      | Yes  | Yes            | —                 |
| Keychron Q3 Pro        | 3434:0633 | 88   | 6 × 16 | 4      | Yes  | —              | —                 |
| Keychron Q3 Pro SE     | 3434:0630 | 92   | 6 × 18 | 4      | Yes  | —              | —                 |
| Keychron Q3 Pro SE ISO | 3434:0631 | 93   | 6 × 18 | 4      | Yes  | —              | —                 |
| Keychron Q4 HE         | 3434:0B40 | 61   | 5 × 14 | 5      | —    | —              | Yes               |
| Keychron Q4 Pro        | 3434:0640 | 61   | 5 × 14 | 5      | —    | —              | —                 |
| Keychron Q4 Pro ISO    | 3434:0641 | 62   | 5 × 14 | 5      | —    | —              | —                 |
| Keychron Q5 HE         | 3434:0B50 | 102  | 6 × 19 | 4      | Yes  | —              | Yes               |
| Keychron Q5 HE ISO     | 3434:0B51 | 103  | 6 × 19 | 4      | Yes  | —              | Yes               |
| Keychron Q5 HE JIS     | 3434:0B52 | 106  | 6 × 19 | 4      | Yes  | —              | Yes               |
| Keychron Q5 Max        | 3434:0850 | 102  | 6 × 19 | 4      | Yes  | Yes            | —                 |
| Keychron Q5 Max ISO    | 3434:0851 | 103  | 6 × 19 | 4      | Yes  | Yes            | —                 |
| Keychron Q5 Pro        | 3434:0650 | 102  | 6 × 20 | 4      | Yes  | —              | —                 |
| Keychron Q5 Pro ISO    | 3434:0651 | 103  | 6 × 20 | 4      | Yes  | —              | —                 |
| Keychron Q6 HE         | 3434:0B60 | 109  | 6 × 21 | 4      | Yes  | —              | Yes               |
| Keychron Q6 HE ISO     | 3434:0B61 | 110  | 6 × 21 | 4      | Yes  | —              | Yes               |
| Keychron Q6 HE JIS     | 3434:0B62 | 113  | 6 × 21 | 4      | Yes  | —              | Yes               |
| Keychron Q6 Max        | 3434:0860 | 109  | 6 × 20 | 4      | Yes  | Yes            | —                 |
| Keychron Q6 Pro        | 3434:0660 | 109  | 6 × 21 | 4      | Yes  | —              | —                 |
| Keychron Q6 Pro ISO    | 3434:0661 | 110  | 6 × 21 | 4      | Yes  | —              | —                 |
| Keychron Q8 Max        | 3434:0880 | 69   | 5 × 15 | 5      | Yes  | Yes            | —                 |
| Keychron Q8 Pro        | 3434:0680 | 69   | 5 × 15 | 5      | Yes  | —              | —                 |
| Keychron Q8 Pro ISO    | 3434:0681 | 70   | 5 × 15 | 5      | Yes  | —              | —                 |
| Keychron Q10 Max       | 3434:08A0 | 90   | 6 × 16 | 4      | Yes  | Yes            | —                 |
| Keychron Q10 Max ISO   | 3434:08A1 | 91   | 6 × 16 | 4      | Yes  | Yes            | —                 |
| Keychron Q10 Pro       | 3434:06A0 | 90   | 6 × 16 | 4      | Yes  | —              | —                 |
| Keychron Q10 Pro ISO   | 3434:06A1 | 91   | 6 × 16 | 4      | Yes  | —              | —                 |
| Keychron Q12 HE        | 3434:0BC0 | 103  | 6 × 19 | 4      | Yes  | —              | Yes               |
| Keychron Q12 HE ISO    | 3434:0BC1 | 104  | 6 × 19 | 4      | Yes  | —              | Yes               |
| Keychron Q12 Max       | 3434:08C3 | 103  | 6 × 19 | 4      | Yes  | Yes            | —                 |
| Keychron Q13 Max       | 3434:08D0 | 107  | 6 × 21 | 4      | Yes  | Yes            | —                 |
| Keychron Q13 Pro       | 3434:06D0 | 107  | 6 × 19 | 4      | Yes  | —              | —                 |
| Keychron Q13 Pro ISO   | 3434:06D1 | 108  | 6 × 19 | 4      | Yes  | —              | —                 |
| Keychron Q14 Max       | 3434:08E0 | 105  | 6 × 21 | 4      | Yes  | Yes            | —                 |
| Keychron Q14 Pro       | 3434:06E0 | 105  | 6 × 19 | 4      | Yes  | —              | —                 |
| Keychron Q14 Pro ISO   | 3434:06E1 | 106  | 6 × 19 | 4      | Yes  | —              | —                 |
| Keychron Q15 Max       | 3434:08F0 | 66   | 5 × 14 | 5      | Yes  | Yes            | —                 |
| Keychron Q60 Max       | 3434:08C0 | 60   | 5 × 15 | 6      | —    | Yes            | —                 |
| Keychron Q65 Max       | 3434:08B0 | 73   | 5 × 16 | 5      | Yes  | Yes            | —                 |
| Keychron V1 Max        | 3434:0913 | 82   | 6 × 16 | 4      | Yes  | Yes            | —                 |
| Keychron V1 Max JIS    | 3434:0915 | 86   | 6 × 16 | 4      | Yes  | Yes            | —                 |
| Keychron V2 Max        | 3434:0920 | 67   | 5 × 16 | 5      | Yes  | Yes            | —                 |
| Keychron V2 Max ISO    | 3434:0921 | 68   | 5 × 16 | 5      | Yes  | Yes            | —                 |
| Keychron V3 Max        | 3434:0933 | 88   | 6 × 17 | 4      | Yes  | Yes            | —                 |
| Keychron V3 Max ISO    | 3434:0934 | 89   | 6 × 17 | 4      | Yes  | Yes            | —                 |
| Keychron V3 Max JIS    | 3434:0935 | 92   | 6 × 18 | 4      | Yes  | Yes            | —                 |
| Keychron V4 Max        | 3434:0940 | 61   | 5 × 14 | 5      | —    | Yes            | —                 |
| Keychron V5 Max        | 3434:0950 | 98   | 6 × 19 | 4      | Yes  | Yes            | —                 |
| Keychron V5 Max ISO    | 3434:0951 | 99   | 6 × 19 | 4      | Yes  | Yes            | —                 |
| Keychron V8 Max        | 3434:0980 | 69   | 5 × 17 | 5      | Yes  | Yes            | —                 |
| Keychron V10 Max       | 3434:09A0 | 89   | 6 × 18 | 4      | Yes  | Yes            | —                 |
| Lemokey L1             | 362D:0110 | 86   | 6 × 16 | 4      | Yes  | —              | —                 |
| Lemokey L1 HE          | 362D:0510 | 86   | 6 × 16 | 4      | Yes  | —              | Yes               |
| Lemokey L1 ISO         | 362D:0111 | 87   | 6 × 16 | 4      | Yes  | —              | —                 |
| Lemokey L3             | 362D:0130 | 92   | 6 × 18 | 4      | Yes  | —              | —                 |
| Lemokey L3 ISO         | 362D:0131 | 93   | 6 × 18 | 4      | Yes  | —              | —                 |
| Lemokey P1 HE          | 362D:0610 | 82   | 6 × 15 | 4      | Yes  | —              | Yes               |
| Lemokey P1 HE ISO      | 362D:0611 | 83   | 6 × 15 | 4      | Yes  | —              | Yes               |
| Lemokey P1 HE JIS      | 362D:0612 | 86   | 6 × 15 | 4      | Yes  | —              | Yes               |
| Lemokey P1 Pro         | 362D:0303 | 82   | 6 × 15 | 4      | Yes  | —              | —                 |
| Lemokey P1 Pro ISO     | 362D:0304 | 83   | 6 × 15 | 4      | Yes  | —              | —                 |
| Lemokey P2 HE          | 362D:0620 | 66   | 5 × 15 | 4      | Yes  | —              | Yes               |
| Lemokey P3 HE          | 362D:0630 | 87   | 6 × 16 | 4      | —    | —              | —                 |
| NuPhy Air60 V2         | 19F5:3255 | 64   | 6 × 17 | 8      | —    | —              | —                 |
| NuPhy Air75 V2         | 19F5:3246 | 84   | 6 × 17 | 8      | —    | —              | —                 |
| NuPhy Air96 V2         | 19F5:3266 | 100  | 6 × 21 | 8      | —    | —              | —                 |
| NuPhy Gem80            | 19F5:3275 | 88   | 6 × 17 | 8      | —    | —              | —                 |
| NuPhy Halo65 V2        | 19F5:3315 | 67   | 5 × 17 | 8      | —    | —              | —                 |
| NuPhy Halo75 V2        | 19F5:32F5 | 83   | 6 × 17 | 8      | —    | —              | —                 |
| NuPhy Halo96 V2        | 19F5:3302 | 99   | 6 × 21 | 8      | —    | —              | —                 |
| NuPhy Kick75           | 19F5:32D5 | 81   | 6 × 17 | 8      | Yes  | —              | —                 |

<!-- via-profiles:end -->

## How a layout is chosen

1. Find the QMK raw HID collection FF60:0061. Where descriptors include sizes, require 32-byte
   input and output reports, both unnumbered. Start with VIA command 01. Only the HE boards have the fallback below.
2. Require an exact USB identity from the table, VIA version 000C, a matching number of dynamic
   layers and no saved definition or Vial serial marker.
3. Compare single-key reads against the same absolute offsets in the bulk keymap on two layers.
   This catches common matrix stride mismatches. Two samples cannot rule out every custom build.
   A mismatch leaves the generic VIA definition loader available.
4. Ask for both directions of encoder zero on applicable boards. A missing encoder map leaves
   the press available. Read macro capacity and lighting channels from firmware.
5. Use the manufacturer's RGB matrix effect list on channel 3. Different builds can have different
   compiled effects. The driver rejects unknown effect indices and checks the selected effect after saving.

The assignment picker includes selected manufacturer functions such as battery display, macOS shortcuts
and NuPhy side lighting. These are actions triggered by pressing a key. They do not measure battery
level in the browser. OpenKey checks the firmware offset against the matching definition and skips
disagreements such as the K5 Pro custom key table. Existing factory bindings remain readable.
The picker excludes firmware updates, pairing, radio selection, factory tests and reset.

## Keychron and Lemokey HE

Every HE board in the table runs the same analog matrix code. Only the matrix size differs, and the
keyboard reports the profile size that follows from it. A different size stops the connection.

Set the switch to **Cable**, wake the keyboard, close other Launcher or VIA sessions and select
**Connect keyboard**. The K8 HE is the only one with an owner report so far. Its [macOS diagnostic excerpt](../../fixtures/diagnostics/keychron-k8-he-3434-0e80.json)
has fingerprint `0b8be206`. The joystick and consumer-control interfaces carry no configuration
traffic. The original export records a failed VIA probe without a reply payload. Its descriptors
cannot establish the firmware version or verify a working connection.

OpenKey retries a timed-out VIA version read once on these boards. A second timeout or an
explicit unhandled reply allows a read-only Keychron Launcher handshake. Malformed VIA replies
and transport failures stop identification. If neither handshake succeeds, reconnect and export
fresh diagnostics. The new export distinguishes timeouts, wrong echoes, lengths and versions.

- A successful VIA connection with matching matrix checks provides the named layers. Macro and RGB controls depend on firmware responses. The two
  extra RGB effects require the Keychron RGB feature bit.
- Launcher v2 and analog matrix v4 can independently confirm magnetic controls. The driver checks
  the OS switch and all profile dimensions on each connection. A Launcher-only session offers
  **Actuation** and **Rapid Trigger**. It never sends VIA keymap, lighting or macro commands.
- Use **Actuation → Export settings** to keep a copy of the effective settings for the active profile.
  This is separate from a standard VIA backup. Importing requires the same model and profile.
  The [published actuation range](https://www.keychron.com/products/keychron-k8-he-wireless-magnetic-switch-custom-keyboard)
  is 0.2–3.8 mm in 0.1 mm steps. The [K10 HE](https://www.keychron.com/products/keychron-k10-he-wireless-magnetic-switch-keyboard)
  is also sold with a Lime switch rated to 3.3 mm. The firmware divides each switch's calibrated travel
  into 40 steps, so the shown distances are nominal there. Each edited key gets an explicit override. Switch profiles on the keyboard and reconnect to edit
  another profile. Calibration, profile switching, advanced bindings and global defaults stay with
  the firmware. Advanced keys are locked in the editor.
- The [Lemokey P3 HE](https://www.keychron.com/products/lemokey-p3-he-wireless-magnetic-switch-custom-gaming-keyboard)
  is sold with 0.01 mm steps up to 3.35 mm, while the published firmware counts in 0.1 mm. OpenKey opens
  its layout and VIA features and sends it no magnetic commands until an owner settles the units.

## Command ledger

These commands have **OBSERVED** evidence from the pinned firmware sources below. Persistent
actions are experimental and use the existing write guard. Each packet is a 32-byte report with
zero padding. Numbers in this table are hexadecimal.

| Command                  | Capability                       | Effect and validation                                                                                                                                                                                                          |
| ------------------------ | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 01, 02, 11               | Identification, firmware, layers | Read version, firmware value and layer count. Require a complete reply and a valid version.                                                                                                                                    |
| 04, 12, 14               | Keymap and knob                  | Read keycodes, absolute keymap ranges and encoder turns. Check echoed addresses and lengths.                                                                                                                                   |
| 05, 15                   | Keymap and knob                  | Persist only changed slots in the layout. Read the layer and knob back.                                                                                                                                                        |
| 0C, 0D, 0E, 0F           | Macros                           | Read count, size and contents. The last command changes macro storage. Compare the full buffer after a write.                                                                                                                  |
| 08, 07, 09               | Lighting                         | Read channel values, set values, then save. Read the configuration again.                                                                                                                                                      |
| A0, A2, A3               | Keychron Max identification      | Require Launcher v2, QMK command set 2, wireless feature bits and a valid Mac or Windows base layer.                                                                                                                           |
| A0, A2, A3, A9 01, A9 10 | HE identification                | Require Launcher 2, legacy or QMK command set 2, feature bits 0–3, a Mac or Windows base layer, analog version 4 and three profiles of 4 × (rows × columns + 1) + 472 bytes, with 20 advanced bindings and 20 SOCD pairs each. |
| A9 12                    | HE profile read                  | Check profile index, little-endian offset and count on every reply. Read only the defaults and the matrix positions, at most 26 bytes per report.                                                                              |
| A9 14, A9 1F             | HE travel and save               | Validate the entire batch before staging. Send one 24-bit mask per row for each group of equal settings. Check status, compare all travel records, save once and read back again.                                              |
| A7 01                    | Keychron power capabilities      | Require status zero, misc protocol 2 and feature bit 0x10.                                                                                                                                                                     |
| A7 0B                    | Wireless sleep                   | Read status at byte 2 and two little-endian 16-bit timers in seconds at offsets 3 and 5.                                                                                                                                       |
| A7 0C                    | Wireless sleep                   | Persist the freshly read backlight timer at offset 2 and selected idle timer at offset 4. Require success and compare both timers with a new A7 0B. No automatic retries.                                                      |
| 06, 0A, 0B, 10, AA, AB   | None                             | Blocked. No keymap or EEPROM reset, bootloader, macro reset, radio firmware update or factory test.                                                                                                                            |

The wireless sleep extension runs only on eligible USB sessions after ordinary VIA identification and matrix checks.
Missing or inconsistent replies keep the extension disabled. The backlight timer must be at least
5 seconds. The idle timer must be at least 60 seconds. OpenKey offers 1, 2, 5, 10, 15, 30 and 60 minutes
and displays an existing custom value without rounding it.

## Evidence and regeneration

- [Keychron HE firmware](https://github.com/Keychron/qmk_firmware/tree/57e682caa0a821e6de1b589e6f983f266151ab02/keyboards) (`keychron/*_he`, `lemokey/*_he`) and the [analog matrix implementation](https://github.com/Keychron/qmk_firmware/tree/57e682caa0a821e6de1b589e6f983f266151ab02/keyboards/keychron/common/analog_matrix) supply the HE variants and packet facts. The [earlier raw HID handler](https://github.com/Keychron/qmk_firmware/blob/bc56b3c611dcc1a8ed9a2acb8bdc4da5e1a80c27/keyboards/keychron/common/keychron_raw_hid.c) leaves the command-set byte at zero.
- [Keychron and Lemokey QMK firmware](https://github.com/Keychron/qmk_firmware/tree/666862cb8123b64a6b96718d739c6203ad99031f/keyboards) supplies variant matrices, VIA JSON, keymap layers and vendor keycode offsets.
- [Keychron raw HID handler](https://github.com/Keychron/qmk_firmware/blob/666862cb8123b64a6b96718d739c6203ad99031f/keyboards/keychron/common/keychron_raw_hid.c) identifies the protocol and feature flags.
- [Keychron wireless handler](https://github.com/Keychron/qmk_firmware/blob/666862cb8123b64a6b96718d739c6203ad99031f/keyboards/keychron/common/wireless/wireless.c) defines timer units, byte order, persistence and result status.
- [NuPhy firmware](https://github.com/nuphy-src/qmk_firmware/tree/f1856912d603800eaca227ae2e1c5c8548fdf261/keyboards/nuphy) supplies the corresponding layout, lighting, keycode and layer facts for non-HE models.

Use clean local checkouts at those revisions. Python 3.9 or newer and Git are sufficient.
The generator reads files as data. It considers every RGB variant with a VIA keymap and accepts one
only when the firmware layout, VIA JSON and factory keymap agree on the USB ID, matrix size, occupied
positions, knob and key count, and no keys overlap. It writes compact tables and synchronizes the exact
USB IDs in both Linux rule files. No downloads run at connection time.

    python3 tools/via-profiles/generate.py /path/to/keychron-qmk /path/to/nuphy-qmk /path/to/keychron-he
    pnpm docs:guide
    pnpm exec vitest run tests/protocol/via-profiles.test.ts tests/protocol/keychron-he.test.ts tests/platform/udev-installer.test.ts

Other variants remain available through generic VIA where supported by their firmware. The generator
lists each one it leaves out with the reason. The K17 Pro ANSI, V6 Max ANSI and V1 Max ISO definitions
disagree with their firmware on switch locations. Sixteen variants, such as the K9 Pro and Q6 Max ISO,
have no VIA JSON at the pinned revision. White-backlight versions have no RGB controls to offer.
