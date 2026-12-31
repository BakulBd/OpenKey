# Design system

OpenKey looks like the thing it configures: a matte case, two-tone keycaps with engraved lettering, and
buttons that travel when pressed. Colour is kept for state. Everything lives in `apps/web/src/styles.css`
(tokens at the top) and a small set of React primitives. No component library is used: the primitives below
cover the app, and adding one would cost bundle size without solving a measured problem.

## Tokens (`:root`)

| Group       | Tokens                                                                                                                    | Notes                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Surfaces    | `--bg`, `--bg-raised`, `--bg-sunken`, `--bg-hover`, `--border`, `--border-strong`                                         | light, dark (system or explicit) and high-contrast variants                           |
| Text        | `--text`, `--text-2`, `--text-3`                                                                                          | every pair meets WCAG AA 4.5:1 for small text in both themes (checked 2026-12-23)     |
| Semantic    | `--accent`, `--ok`, `--warn`, `--danger`, `--info` and their `-soft` backgrounds                                          | status is never colour alone: a square lamp stands next to a word                     |
| Keyboard    | `--key-case`, `--key-cap`, `--key-top`, `--key-mod*`, `--key-esc*`, `--key-text`, `--staged`, `--staged-line`, `--tested` | letters light, modifiers grey, one vermilion Esc; keyboard drawings and the logo only |
| Fonts       | `--legend` National Park · `--font` Atkinson Hyperlegible Next · `--mono`                                                 | self-hosted (SIL OFL 1.1); National Park for headings, buttons and key names          |
| Spacing     | `--sp-1` … `--sp-8` (4 px base)                                                                                           |                                                                                       |
| Type        | `--fs-xs` 11.5 · `--fs-sm` 12.5 · `--fs-md` 14 · `--fs-lg` 16 · `--fs-xl` 20 · `--fs-2xl` 24                              | nothing functional below 11.5 px                                                      |
| Controls    | `--control-h` 32 / `--control-h-sm` 28 px; 40 / 36 px on coarse pointers                                                  | touch targets grow automatically                                                      |
| Shape       | `--radius-sm` 5 · `--radius` 8 · `--radius-lg` 10                                                                         |                                                                                       |
| Elevation   | `--shadow`, `--shadow-lg`                                                                                                 | `--shadow` is none; `--shadow-lg` for the change bar, notices and dialogs only        |
| Layers      | `--z-sticky` 20 · `--z-nav` 40 · `--z-toast` 50 · `--z-banner` 60                                                         | dialogs use the native top layer                                                      |
| Motion      | `--dur-fast` 120 ms · `--dur` 180 ms · `--ease`                                                                           | all animation is disabled under `prefers-reduced-motion`                              |
| Breakpoints | 600 phone · 860 off-canvas navigation · 1080 editors stack · 1440 wide                                                    | documented in the stylesheet; CSS cannot use variables in media queries               |

## Primitives

| Primitive                         | File                                                     | Use it for                                                                                                                                                                       |
| --------------------------------- | -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `StatusBar`                       | `app/StatusBar.tsx`                                      | the one persistent answer to "what is connected, how sure, what is running"; a polite live region                                                                                |
| `ChangeBar` + `useChangeTracking` | `components/ChangeBar.tsx`                               | every editor that writes: modified → saving → verifying → verified / saved without verification / mismatch / failed / reverted; registers unsaved edits for the navigation guard |
| `SourceNote`                      | `components/ui.tsx`                                      | where the values on screen come from: read from the keyboard, OpenKey's last write, or a local preview                                                                           |
| `WriteGateNote`                   | `features/shared/WriteGateNote.tsx`                      | what the safety policy will do with Apply (experimental, blocked)                                                                                                                |
| `ConnectPanel`, `PickHelp`        | `features/connect/ConnectPanel.tsx`                      | the one way to start: open a known keyboard or connect, and help right there when the browser's list did not have it                                                             |
| `CableGuide`, `CableSteps`        | `features/connect/CableGuide.tsx`                        | a link that carries typing only: three drawn steps to the cable, what happened to the last try, what is known about the model                                                    |
| `ConnectionLimits`                | `features/shared/ConnectionLimits.tsx`                   | what this connection allows, each limit with its way out; `compact` above an editor                                                                                              |
| `ProbeConsent`                    | `features/shared/VerdictCard.tsx`                        | one plain question and one button before anything is sent; the exact reports one click away                                                                                      |
| `VerdictCard`                     | `features/shared/VerdictCard.tsx`                        | how OpenKey recognised a device: reasons, conflicts, unobserved signals; closed except in the Device Lab                                                                         |
| `ErrorPanel` / notices            | `components/ui.tsx`, `app/Notices.tsx`                   | errors as _what happened · what it means · next step_, technical detail collapsed                                                                                                |
| `EmptyState`                      | `components/ui.tsx`                                      | why an area is empty and what to do                                                                                                                                              |
| `FileButton`                      | `components/ui.tsx`                                      | every file picker: styled, and reachable by keyboard                                                                                                                             |
| `Spinner`                         | `components/ui.tsx`                                      | only while an operation is actually running                                                                                                                                      |
| `Dialog`                          | `components/Dialog.tsx`                                  | native `<dialog>` (focus containment, Escape, inert background); reserved for decisions: writes, discarding edits                                                                |
| `KeyboardView`                    | `components/KeyboardView.tsx`                            | any layout from key-unit geometry; roving tabindex, arrow keys, Enter; legends show assigned actions; with `saved`, written keys confirm it once                                 |
| `Tabs`                            | `components/Tabs.tsx`                                    | two to four views of one page                                                                                                                                                    |
| `Tile`                            | `features/tft/Tile.tsx`                                  | one animated picture to choose; a still comes first and it moves only while visible                                                                                              |
| `LineChart`                       | `features/typing/LineChart.tsx`                          | one value over time, always with a table of the same numbers next to it                                                                                                          |
| `EffectPreview`                   | `features/rgb/EffectPreview.tsx`                         | the connected keyboard playing a lighting effect; `useLights` paints any `KeyboardView` inside a `.lit` box                                                                      |
| `PressDemo`                       | `features/actuation/PressDemo.tsx`                       | one key press from the side with the moments that count, for the switch settings                                                                                                 |
| `NotOnThisKeyboard`               | `features/connect/ConnectPrompt.tsx`                     | an old link to a page the connected keyboard has nothing for                                                                                                                     |
| Settings rows                     | `.settings > .setting`                                   | what a group of settings is on the left, its controls on the right, a rule between                                                                                               |
| Plain disclosure                  | `details.plain-details`                                  | help that belongs to the control above it, without a box                                                                                                                         |
| Link list                         | `ul.link-list`                                           | small alternatives below a primary button, each with one line that says what it does                                                                                             |
| Disclosure cards                  | `details.card.disclosure`                                | secondary detail (capability table, technical data) collapsed by default                                                                                                         |
| Pills                             | `.pill` + `ev-*`, `st-*`, `ui-*`, `vd-*`, `wd-*`, `cs-*` | one vocabulary per concept: evidence, feature status, user-facing state, verdict, write decision, adapter status                                                                 |

## Look

- **Buttons are keycaps.** Flat top, a thicker lower edge, and they move down when pressed. One primary
  button (petrol) per view.
- **One accent.** Petrol for primary buttons, links and the current choice. Vermilion belongs to the Esc key
  and amber to unsaved changes.
- **Finger colours are the one exception.** The typing page gives each finger a colour, because the colour is
  the lesson. The two sets (light and dark) are checked for colour blindness, and the finger is also named and
  drawn, so colour never carries it alone.
- **Rows before boxes.** Lists are ruled rows. A card holds one tool, and cards never sit inside cards.
- **Left out on purpose:** gradients, glows, glass, icons in tinted squares, uppercase labels above
  headings, coloured stripes along the edge of a box, and decorative badges.
- **Pictures come from data.** The start page, logo, README artwork and preview images use the same drawing
  of real boards (`tools/art/src/board.ts`).
- **Movement explains.** A finger taps the next key, a bar grows with each press, a picture shows what will run
  on the screen. Nothing moves only to decorate, and with "reduce motion" everything stands still and still works.
- **Two kinds of movement.** Something that changed (a page, a dialog, a new key name) moves once and within `--dur`. Something that
  shows how a feature works (an effect, a key press) may repeat, stands still out of sight, and has a pause button.
- **Drawings are honest.** An effect is drawn from its name, so the page says that the keyboard may show it differently, and a name that
  says nothing gets no drawing.
- **Every dead end has a way out.** A page that cannot do something says why in one sentence and offers the
  next step as its main button. A question is never repeated without saying what came of the last one.
- **Plain words.** Say what a control does in a short sentence. Counts use `{n:change|changes}` in
  `i18n/locales/en.ts`.

## Rules

- **State before decoration.** Every surface that shows device data says where it came from and whether
  it is local, written or verified.
- **One place for actions.** Editors put Discard / Apply in the change bar; page headers carry titles and
  purpose, not buttons.
- **Modals for decisions only.** Writing to a keyboard and discarding edits are decisions; navigation and
  routine edits are not.
- **Nothing hover-only.** Every tooltip duplicates an accessible name or visible text.
- **No invented geometry.** Knobs and screens are drawn only when a layout declares them; otherwise the
  capability list names them.
- **Simulation is labelled everywhere** and never carries a hardware-verification badge.
