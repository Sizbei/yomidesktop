# YomiDesktop for macOS: port spec

## Goal

The same experience as on Windows: point at Japanese text in any macOS app, press the scan key, and get the real Yomitan popup. It must not take focus away from the app you're in, and it must work offline.

## What already runs on macOS without changes

- The Electron shell (`main.cjs`), the Yomitan engine (`extension/`, `engine/`), the popup, settings, the setup wizard, Anki (`anki.cjs`), dictionary import (`setup.cjs`), `popup-session.cjs` and `core.cjs`. These are plain Electron and Node code.
- The unit tests: `tests/core.test.cjs` and `tests/popup-session.test.cjs`.

## The seam

`main.cjs` starts a native helper and talks to it in JSON lines over stdio (`startNative`, protocol 1). On Windows the helper is `native/TextProbe.exe` (C#, UI Automation, low-level hooks, OCR through an embedded Python worker). On macOS a new Swift helper, `native/mac/TextProbe.swift`, built to `native/TextProbe-mac`, speaks **the same protocol**. Most of the port lives in this helper. `main.cjs` only gets small changes gated on `process.platform==='darwin'`.

### Protocol (copied from the Windows helper)

The helper writes these events to stdout, one JSON object per line:

| kind | fields | when |
|---|---|---|
| `ready` | `protocol:1` | at startup |
| `shortcut-hook` | `ok` | after the event tap is installed (or fails) |
| `ocr-ready` | `available`, `language` | at startup, after checking that Vision supports `ja-JP` |
| `permissions` (new) | `accessibility`, `screen`, `inputMonitoring` | at startup, when YomiDesktop's window gets focus (`checkPermissions`), after a `requestPermission`, and when a capture shows the Screen Recording grant changed. No polling. |
| `shift-down` | `gesture`, `x`, `y` | scan key pressed |
| `shift-up` | `gesture` | scan key released |
| `cursor` | `x,y,pid,hwnd,shift:true,sequence,gesture,delegated:false` | the scan key is held and the pointer moves to a new point (also right after `shift-down`) |
| `result` | `sequence,gesture,data` | after each `cursor`; `data` is `{kind:'text',...}`, `{kind:'unsupported',source,pid,reason}` or `null` |
| `pointer-move` | `x,y` | the pointer moves (throttled to at most once every 16 ms) |
| `pointer-down` | `x,y` | left mouse button pressed |
| `escape` | | Esc pressed |
| `foreground` | `pid`, `hwnd:0` | the frontmost app changes |
| `heartbeat` | `busy` | when a lookup starts and ends (no timer) |
| `provider-error` | `error` | a lookup throws |
| `raise-app` | `result` | reply to `raiseApp` |
| `owner-attached` | `window`, `ok:false` | reply to `ownerWindow` (VLC is not ported) |

`data` for text has this shape: `{kind:'text',text,offset,query,x,y,rect:{x,y,width,height},source,title,url,pid,hwnd:0,provider}`. OCR results also carry `approximate:true`, `confidence` and `capture:'screen'`, and their title ends in ` · OCR`, the same as on Windows.

The helper reads these commands from stdin: `{pids,enabled,extent,ocr,scanKey}`, `{enabled}`, `{ocrPoint:{x,y,sequence,gesture,window}}`, `{raiseApp:'anki'}`, `{ownerWindow,owner}`.

**Coordinates:** the helper sends global *points* (top-left origin of the primary display), which is also what Electron uses on macOS. `screen.screenToDipPoint`/`screenToDipRect` exist only on Windows and Linux, so `main.cjs` wraps them in `toDip(p)`/`toDipRect(r)` helpers that pass values through unchanged on darwin.

## Native helper design (Swift, single file, AppKit + ApplicationServices + Vision + ScreenCaptureKit)

1. **Permissions.** At startup it only checks `AXIsProcessTrusted()` and `CGPreflightScreenCaptureAccess()`, with no prompt. The Accessibility prompt (`AXIsProcessTrustedWithOptions` with the prompt option) is shown only when the app sends `{requestPermission:'accessibility'}` from the setup wizard. Without Accessibility it cannot read text or use the event tap. It emits `permissions` at startup, on window focus, after a request, and when a capture shows the grant changed; there is no timer. Once Accessibility is granted it installs the tap with no restart. Screen Recording is requested with `CGRequestScreenCaptureAccess()` the first time OCR runs, not at startup.
2. **Input.** An `NSEvent` global monitor (`addGlobalMonitorForEvents`) on `flagsChanged`, `keyDown`, `keyUp`, mouse buttons and mouse moves/drags. It never modifies or swallows an event, and it records nothing typed: only the scan key and Esc are matched. Scan key mapping from the Windows VK codes `main.cjs` already sends:
   - `0x10` Shift → `.maskShift`, `0x11` Ctrl → `.maskControl`, `0x12` Alt → `.maskAlternate` (shown to the user as Option).
   - `0x04` middle → mouse button 2, `0x05`/`0x06` side buttons → mouse buttons 3/4.
   - Other VK codes (F1–F12, letters, digits) go through a fixed VK→macOS keycode table. An unknown code never scans. `0x14` Caps Lock counts one press per lock toggle (one lookup at the pointer; it is never "held").
   - A modifier counts as "pressed" only on a clean edge (modifier goes down while no other key is held), so Shift+typing does not trigger a lookup. This matches the Windows "tap" semantics.
3. **Lookup (direct text).** On the scan-key edge, and on each new pointer point while the key is held:
   - `AXUIElementCopyElementAtPosition(systemWide, x, y)`, with a 150 ms messaging timeout (`AXUIElementSetMessagingTimeout`).
   - Walk from that element up through at most 4 parents. On each, try `AXRangeForPosition` (parameterized) → a range at the pointer. Then `AXStringForRange` reads up to `extent` UTF-16 units before and after, which gives `text`/`offset`/`query`, and `AXBoundsForRange` on the 1-char range gives `rect` (converted from AX's top-left global coordinates, so no flip is needed).
   - Fallback when the parameterized attributes are missing but `AXValue` is a string and the element is small (≤ 1 line): estimate the offset from the horizontal position. This result is `approximate:true`.
   - Chromium/Electron apps (Chrome, VS Code, Slack, Discord…) only build their accessibility tree after `AXManualAccessibility` (Electron) or `AXEnhancedUserInterface` (Chrome) is set on the app element. The helper sets `AXManualAccessibility=true` once per pid, the first time it scans that app, and retries the lookup once.
   - The pid comes from `AXUIElementGetPid`. Our own pids (from `pids`) are skipped: no lookup inside the popup itself.
   - Lookups run on a serial background queue. A newer `cursor` supersedes queued older ones, and `busy` in the heartbeat reflects this queue.
4. **Lookup (OCR fallback).** When direct text returns nothing and `ocr` is on:
   - Capture a region of 1000×480 pt around the pointer, clamped to that display, with `SCScreenshotManager.captureImage(contentFilter:configuration:)`. The filter excludes every window owned by our pids, so the popup is never captured. Capture happens at the display's backing scale.
   - `VNRecognizeTextRequest` with `recognitionLanguages=["ja-JP","en-US"]`, `.accurate`, `usesLanguageCorrection=false`, `automaticallyDetectsLanguage=false`.
   - Pick the observation whose box contains the pointer (or the nearest one within 24 pt). Inside it, find the character whose `boundingBox(for:)` contains or is nearest the pointer. That gives `offset`, and `rect` is that character's box mapped back to global points.
   - Vertical text: Vision's support is weak. If the chosen box is much taller than wide (h/w > 3) and the text is short, the result is still emitted, with `confidence` lowered.
   - The `ocrPoint` command runs this same path directly.
   - Without Screen Recording permission it returns `unsupported` with `reason:'no-screen-permission'`.
5. **Foreground.** `NSWorkspace.didActivateApplicationNotification` → `foreground{pid}`.
6. **`raiseApp:'anki'`.** Activates the running app with bundle id `net.ankiweb.dtop` (falling back to the localized name "Anki"), then replies `raise-app`.
7. **Debug CLI.** `TextProbe-mac --point X Y` prints one lookup result. `--ocr-image FILE X Y` runs the OCR picker on an image file, so OCR can be tested without permissions.

## main.cjs changes (darwin only, minimal)

- Pick the helper path per platform: `TextProbe-mac` vs `TextProbe.exe`.
- Add `toDip`/`toDipRect` and use them in place of the five `screen.screenToDip*` call sites.
- Popup window: `type:'panel'` and `focusable:false` (a non-activating NSPanel), `setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true})`, plus the existing `setAlwaysOnTop(true,'screen-saver')`. The park-off-screen trick stays.
- `Menu.setApplicationMenu(null)` breaks Cmd+C/V/A in the settings page on macOS, so darwin gets a minimal app menu (App + Edit roles) instead.
- Tray: a 16 pt template PNG generated from `icon32.png`, plus the existing gray "off" variant.
- VLC: `VlcBridge` does not start on darwin. The "Open video" button is hidden, and subtitles are read by OCR.
- Self-install: `canInstall` is false on darwin. You install by dragging the `.app` to Applications.
- Scan key labels on darwin are Shift / Control / Option (UI text only, codes unchanged).
- The `permissions` event: when either permission is missing, the status line says so and gives a button that opens the right System Settings pane (`x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility` / `?Privacy_ScreenCapture`).

## Packaging

- `source/package.json` gets `devDependencies: electron@45.2.3` (the version the Windows build pins) and `@electron/packager`, plus these scripts:
  - `build:mac-native`: `swiftc -O` for arm64 and x86_64, then `lipo` into a universal `native/TextProbe-mac`.
  - `start`: `electron .`
  - `package:mac`: packager → `YomiDesktop.app`, with the helper copied into `Contents/Resources/app/native/`, then inside-out signing with a stable identity (`YomiDesktop Local`, ad-hoc `-` only if it is missing): the Mach-O files in `Contents/Frameworks`, the helper `.app` bundles, the `.framework` bundles, `TextProbe-mac`, then the app, followed by `codesign --verify --deep --strict`, which fails the build if it does not pass. See [plan-5-hardening.md](plan-5-hardening.md).
- The macOS TCC permission is attributed to the responsible app, which is `YomiDesktop.app` (or the terminal or Electron in dev runs), not the helper. Grant both permissions to YomiDesktop.

## Out of scope for this port (possible follow-ups)

- The VLC subtitle text plugin (it needs a macOS `.dylib` build and VLC.app plugin paths).
- The neural manga OCR pipeline (Python + ONNX). Vision is the v1 OCR, and the neural worker could later run with the CoreML execution provider.
- Notarization, a DMG and an auto-updater.
- Windows code paths: these stay untouched and keep working.

## Acceptance

1. `node --test tests/core.test.cjs tests/popup-session.test.cjs` passes on macOS.
2. `TextProbe-mac --ocr-image tests/fixtures/keiei-regression.png X Y` returns the expected Japanese text at a known point.
3. With both permissions granted, in the running app:
   - TextEdit, Safari and Chrome: hover Japanese text and press Shift to get the popup with correct entries.
   - Preview (an image of Japanese text): the popup appears via OCR, with the OCR label shown.
   - The popup does not steal focus: the frontmost app stays frontmost, and typing still goes to it.
   - Esc, clicking outside, or switching apps closes the popup.
4. Without permissions, the main window says which permission is missing and opens the right Settings pane.

## Review round 1: resolutions

- **B1 data folder.** On darwin `data` is `~/Library/Application Support/YomiDesktop` (`app.getPath('appData')`), never inside the bundle.
- **B2 web content.** Inside web views the helper uses the text-marker API (`AXTextMarkerForPosition`, then `AXPreviousTextMarkerForTextMarker`/`AXNextTextMarkerForTextMarker` to widen the context, `AXTextMarkerRangeForUnorderedTextMarkers`, `AXStringForTextMarkerRange` and `AXBoundsForTextMarkerRange`). It tries this path first, then range-based attributes for native text views.
- **B3.** All 7 `screenToDip*` call sites in main.cjs go through `toDip`/`toDipRect`. vlc.cjs keeps its own calls, which is safe because VLC never starts on darwin.
- **M1.** Esc is read both from a global key monitor and by polling `CGEventSource.keyState`. The `permissions` event also reports `inputMonitoring` (informational only, since modifiers and mouse buttons are polled and need no grant).
- **M2.** OCR does not gate on `CGPreflightScreenCaptureAccess`, which caches its answer until relaunch. It tries the ScreenCaptureKit capture, and on a permission failure returns `no-screen-permission` and asks for permission once.
- **M3.** The packager sets bundle id `io.github.yomidesktop.mac`. BUILD-mac.md documents `tccutil reset Accessibility io.github.yomidesktop.mac` for rebuilt ad-hoc copies.
- **M4.** `setVisibleOnAllWorkspaces(true,{visibleOnFullScreen:true,skipTransformProcessType:true})`.
- **M5.** Clicking the popup buttons, scrolling and hover are checked in the running app. If parking off-screen misbehaves, darwin uses `hide()`/`showInactive()`.
- **M6.** If Vision returns a degenerate character box (one that covers most of a multi-character line), the offset is interpolated along the line instead. The fixture test asserts `offset`, not just `text`.
- **M7.** The "clean edge" filter is dropped. Every press of the scan key starts a gesture, the same as on Windows.
- **M8.** Swallowing the mouse scan button is out of scope for v1 (documented).
- **m1.** A `result` or `ocrPoint` is dropped unless its sequence is still the newest.
- **m2.** `AXManualAccessibility` is set once per pid, followed by a single retry 250 ms later. Chromium browsers ignore it, so for them `AXEnhancedUserInterface` is set instead and switched back off when the helper exits (`restoreApps`).
- **m3.** The packager runs with `asar:false`. `app.on('activate')` reopens the main window. Using Ctrl as the scan key turns clicks into right-clicks; this is documented.
- **m4.** `selfInstall.target()` is not called on darwin.

## Change after the first live run: no timers

The helper is event-driven: an `NSEvent` global monitor (flagsChanged, key and mouse events) replaces the 25 ms polling
loop, and permissions are checked only at startup, on window focus and after a request. When the user is idle the
helper does nothing. Permissions are requested from the UI (setup wizard and main window "macOS permissions" panel)
through `{requestPermission:'accessibility'|'screen'}`, which also adds YomiDesktop to the Screen Recording list.

## Pause video while looking up (macOS)

Setting `pauseVideo` (on by default). When the popup opens over an app that is playing sound (Core Audio's process
list, macOS 14.4+) and the user has not pressed a key (other than the scan key and Esc), clicked or pressed a media key
in the last 6 s, the helper pauses it. (A browser keeps its output open about 5 s after a pause, so a video the user
just paused still counts as playing; pressing play/pause then would start it.) Pausing: Space sent to that app for known players (Stremio, IINA, VLC, QuickTime,
mpv, Infuse, Movist). Other apps, browsers included, are left alone: Chrome keeps its output running while a video is
paused (seen in the log well after a pause), so the play/pause key would start a paused video. The media-key path below
is kept but no longer chosen: otherwise the play/pause media key, used only when that app is the only one playing (so
background music is never toggled) and pressed again if another app started within 0.6 s (the key reached a paused player). If the app still plays after
the media key (browsers play every tab through one process), the pause is kept as unconfirmed. It resumes when the
popup is closed and the scan key is up, only what it paused: a confirmed pause only while that app is still silent, an
unconfirmed one with a second press that puts back whatever the first one toggled. main.cjs keeps what is paused
(`media-paused`), so a restarted helper or quitting the app still resumes it. Electron's own media-key handling is off,
so pronunciation audio in the popup never takes the play/pause key. Nothing runs while idle: the 100 ms checks only
follow a key the helper sent, for at most ~2 s.
