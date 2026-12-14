# Spec 6: the experience around the lookup

Status: v3.1, signed off after three review rounds (feasibility, end user, scope). macOS only: on
Windows every new piece is absent, and behaviour stays as it is today.

## Who this is for

A learner reading Japanese on a Mac: visual novels, games, manga, video, chats. They look up words
dozens of times a session and open the YomiDesktop window rarely. Their attention is on what they
are reading.

Two moments decide whether the app feels good: the first successful lookup, and a lookup that
shows nothing. Today the second is silent, so "nothing to look up here" and "the app is broken"
look the same.

## What happens today (verified in code)

- Reasons a lookup shows nothing go only to `status.phase`, which reaches the settings window's
  status line. The window is usually closed. The relevant branches in `main.cjs` are:
  - `dbBusy`: dictionaries installing. Sets `phase.installing` once, and only if it isn't already set.
  - the `unsupported` result: `phase.noDirect` with OCR off, `phase.noText` with OCR on (in
    practice, Screen Recording missing). Deduplicated by `lastUnsupported`, which only a
    successful lookup resets.
  - `phase.failed`: including a 10 s timeout, so it arrives late.
  - Silent with no phase: a `null` OCR result, and text with no dictionary match. These are normal
    outcomes.
- Without Accessibility the native helper never installs its key monitor (`TextProbe.swift`), so no
  key press reaches the main process. Nothing can show at the pointer, and the menu bar is the only
  place left to say it. This is common after a macOS update or a re-signed build.
- `setStatus` rebuilds the menu bar menu on every update, including import progress. The menu has
  Open, Turn off/on and Quit. State appears only in a delayed tooltip.
- `ocr-toggle` updates `status.ocr` only. It leaves a `phase.noDirect` line in place, and leaves
  `lastUnsupported` set.

## J1. First success, in setup

- R1.1 The last setup step has a secondary button, **Try a lookup in TextEdit**. It sends a new
  `open-sample` command. Main writes `try.txt` in the app language to the data folder (not inside
  the app, so TextEdit doesn't ask about a locked file), then runs `execFile('open', ['-a',
  'TextEdit', file])` with fixed arguments and no shell. TextEdit is named explicitly because the
  default `.txt` app may be an editor that can't be read directly. The file:
  - line 1: "Point at a word below and press {key}. Esc closes the popup."
  - lines 2-6: plain Japanese sentences of common words, with no readings (they would give the
    answer away)
  - last line: "Nothing appears? Click the YomiDesktop icon in the menu bar."
- R1.2 While Accessibility is off, the button is disabled. The existing Allow row on that step
  explains why.

## J2. A hint at the pointer, only when the user can act on it

| Trigger (branch in `main.cjs`) | Hint (en) | How often |
| --- | --- | --- |
| `unsupported` result while OCR is off | Can't read text here. Turn on OCR in the menu bar. | Once per app (`source` + `pid`) per session |
| `unsupported` with `reason === 'no-screen-permission'` | Allow Screen Recording in the menu bar to read images. | Once per session |
| `dbBusy` at a press | Dictionaries are still installing | Once per install run |

No hint for an ordinary OCR miss (`no-character-provider` with OCR on), a `null` result, no
dictionary match, a stale result, or `phase.failed`. Those stay in the status line, as today.

- R2.1 The decision is a pure `hintFor(event, {ocrEnabled}, seen)` in `core.cjs`. It returns
  `{key, text}` or `null`. `seen` is a `Set` of keys shown this session. `runInstall` clears the
  installing key on entry and in its `finally`, not at each `dbBusy` toggle.
- R2.2 Hints fire from those branches at the press, only after `popupSession.accepts(event)`, never
  from phase changes.
- R2.3 The hint's lifecycle lives in `PopupSession`, the existing tested unit. Main only draws the
  window.
  - `session.hint()` marks a hint as showing and schedules its close through the injected
    `schedule`.
  - `shiftDown` with a hint showing closes the hint (via the injected `close`) and **does not
    suppress the gesture**, so the press goes on to a normal lookup.
  - `escape()` and a new `pointerDown()` close a showing hint.
  - `shown()` (a real lookup displayed) cancels the hint and its pending close, so the hint timer
    can never close the real popup. The timer callback acts only if the hint is still showing.
  - `visible()` keeps meaning "a lookup popup is showing". The hint is separate state.
  - The hint never sets `popupOpen`. Everything above depends on that.
  - The hint has its own timer, separate from `this.timer`. `reset()` clears `hintShowing` and
    cancels that timer.
  - Main wiring: `hidePopup()` reads `hintShowing` **before** it calls `popupSession.reset()`, and
    parks the window if either `popupOpen` or that value is set. The `escape` and
    `pointer-down` cases also run when `session.hintShowing`. Before a lookup shows, it clears the
    hint state.
- R2.4 Drawing: `hidePopup()` first (this clears `lastQueryKey` and bumps `requestId`). Then use
  bounds from a pure `hintBounds(text, pointer, area)` in `core.cjs`:
  - width: text length × 7.5 + 24, between 160 and 420
  - height: 44 for one line, 64 when it wraps
  - position: 12 px right of the pointer and 24 px above it; flips below if it would clip at the top;
    clamped to the work area
  - `setMinimumSize(1,1)` before the bounds are set; the 280×180 minimum is restored after the next
    real lookup's `setBounds`
  - `popupSize` is never written while a hint shows
  - `window.yomiDesktop.hint(text)` in `extension/desktop/popup.js` shows one or two lines and hides
    the results; the normal display path calls `hint(null)` first
- R2.5 The hint closes after `max(2500, 1500 + 60 × length)` ms, capped at 4500. It doesn't take
  focus (the window is a non-focusable panel). It is not a popup for any video-pause logic.
- R2.6 Hints use the app language (en, it). Any exception in the hint path is caught and logged as
  `hint-error`, and the popup is left hidden, never stuck.

## J3. The menu bar: state, and every fix a hint points to

- R3.0 macOS only. Until the native helper first reports permissions, `accessibility` and
  `screenRecording` default to `true`, so the menu doesn't flash a false warning at launch.
- R3.1 The menu comes from a pure `trayModel({enabled, accessibility, screenRecording, ocrEnabled,
  installing, startAtLogin, keyLabel}, t)` in `core.cjs`, which returns `{tooltip, items}`.
  `installing` is `dbBusy || Boolean(setupProgress)`. The first matching row wins:

  | State | First line (disabled, sentence case) | Extra item |
  | --- | --- | --- |
  | Accessibility off | Accessibility is off | **Allow Accessibility…** |
  | OCR on, Screen Recording off | OCR needs Screen Recording | **Allow Screen Recording…** |
  | Paused | Paused | none |
  | Installing | Installing dictionaries… | none |
  | Ready | Press {key} on a word to look up | none |

- R3.2 Items, in order:
  - the state line and any extra item
  - separator
  - **Pause YomiDesktop** / **Resume YomiDesktop**
  - **Read Images (OCR)** (checkbox; sends `ocr-toggle`)
  - **Open at Login** (checkbox; sends `start-at-login`)
  - separator
  - **Settings…** (⌘,; opens the main window, replacing "Open YomiDesktop")
  - separator
  - **Quit YomiDesktop** (⌘Q)

  Menu items use Apple's title case, as the macOS guidelines do. This is a stated exception to the
  sentence-case copy rule, which still applies to the state line. The tooltip is the state line.
- R3.2a Menu items can't send IPC commands (`handleCommand` checks the sender). The bodies of
  `ocr-toggle`, `start-at-login`, `toggle` and `request-permission` move into named functions
  that both the IPC case and the menu call. `start-at-login` and the setup path also call
  `refreshTray()`, so the checkbox never goes stale.
- R3.3 `refreshTray()` rebuilds the menu only when `JSON.stringify(trayModel(...))` changed since
  the last build.
- R3.4 On macOS, the main process sends `{checkPermissions:true, probeScreen:false}` every 60 s.
  The native helper gains that flag, so polling never calls `SCShareableContent`, which can bring
  back the system notice. The helper already reports only on change.

## J4. Fixing a problem from the settings window

- R4.1 `phase.noDirect` becomes "{source}: can't read text directly." and the status line carries
  a **Turn on OCR** button, which sends `ocr-toggle {enabled:true}`.
- R4.2 `ocr-toggle` also resets the phase to ready when it is `noDirect` or `noText`, clears
  `lastUnsupported`, and pushes `ocrEnabled` in the status. The panel's OCR switch and the menu
  checkbox follow that value.
- R4.3 Every other phase has no button, as today.

## Interfaces (fixed, so parallel work fits together)

```js
// core.cjs
hintFor(event, {ocrEnabled}, seen)   // event: {kind:'unsupported', source, pid, reason} | {kind:'busy'}
                                     // returns {key, text} | null; does not mutate seen (caller adds key)
hintBounds(text, pointer, area)      // returns {x, y, width, height}
trayModel(input, t)                  // input: {enabled, accessibility, screenRecording, ocrEnabled,
                                     //   installing, startAtLogin, keyLabel}
                                     // returns {tooltip, items:[{id?, label?, type?, enabled?, checked?, accelerator?}]}
                                     // item ids: state, allow-accessibility, allow-screen, pause, ocr,
                                     //   login, settings, quit; separators are {type:'separator'}
// popup-session.cjs (PopupSession)
hint(ms)          // hint showing; schedules its own close after ms via injected schedule
hintShowing       // boolean getter
escape()          // closes a showing hint; returns true if it did
pointerDown()     // same
// shiftDown(gesture) with a hint showing: closes the hint, does NOT suppress
// shown(anchor): clears the hint and cancels its timer
// reset(): clears the hint and cancels its timer
// extension/desktop/popup.js
window.yomiDesktop.hint(text|null)
// strings: new i18n keys hint.noDirect, hint.screen, hint.installing, tray.state.*, tray.allowAx,
//   tray.allowScreen, tray.pause, tray.resume, tray.ocr, tray.login, tray.settings, tray.quitApp,
//   setup.trySample, sample.intro, sample.lines (array as one string joined by \n), sample.fallback
```

## Tests first

These must be written and seen failing before the code exists.

`source/tests/core.test.cjs` (already in `npm test`):
- `hintFor`: each row gives its key and text. These give `null`: `no-character-provider` with OCR
  on, `null`, `count:0`, stale, failed. The same `source`+`pid` twice gives `null` the second time.
  A different app gives a hint. Installing shows once until its key is cleared. Italian text.
- `hintBounds`: the longest `it` hint fits within 420 px on two lines; a short hint is at least
  160 px wide; the hint goes above the pointer, flips below at the top edge, and stays inside the
  work area at the corners.
- `trayModel`: the five states in priority order; the item order and separators; each extra item
  appears only in its state; the checkboxes follow their inputs; the tooltip equals the first
  line; en and it labels; identical inputs give identical JSON.

`source/tests/popup-session.test.cjs`, using the existing fakes:
- A press while a hint shows closes the hint, and the same gesture is accepted (not suppressed).
- `escape()` and `pointerDown()` close a hint.
- The hint's scheduled close does nothing after `shown()` has displayed a real popup.
- A hint followed by an empty lookup leaves nothing showing.

The native `probeScreen:false` flag gets a Swift unit test only if the existing Swift test
setup covers message handling; otherwise it is checked by hand in the log.

UI battery (`source/tests/ux/ux.js`):
- Setup with `mac=1`: the Try button is on the last step; it sends `open-sample`; it is disabled with
  `state=perms`; it is absent without `mac=1`.
- Panel: `phase.noDirect` shows Turn on OCR, which sends `ocr-toggle {enabled:true}`; no other phase
  shows a button; `ocrEnabled:false` in the status unchecks the switch.
- The copy cases (90-97) pass on every new UI string.

By hand, in the dev build, with screenshots: the hint over an unreadable app with OCR off; a press
on text right after a hint gives a lookup on the first press; Esc and a click close a hint; the
menu in each state.

## Out of scope (recorded for later)

- The popup's own design (Yomitan's).
- Reminding people of the key in the first few popups, and IME/Shift conflicts.
- Warming the database before the first press after a login start.
- Checking that hints show over native-fullscreen Spaces. The popup is already
  `setVisibleOnAllWorkspaces(...visibleOnFullScreen)`, so hints inherit that. Check by hand.

## Done means

All tests pass. A fresh critic panel signs off on the code. The dev build shows the hint and the
menu as specified. `git diff --ignore-cr-at-eol` touches no Windows-only path.
