# Plan 5: hardening after the adversarial review (macOS)

Source: four independent reviews of `main...macos-port` (Swift helper, Electron side, browser copy, build/tests/docs), 2026-12-01, then two reviews of this plan (feasibility, safety/scope). No blockers were found; this plan fixes the majors that hold up and the cheap minors. Nothing here changes the look of the app.

Constraints: no new repeating timers (the existing 1 s watchdog `setInterval` in `main.cjs` stays; one-off timeouts are fine); no test may drive the screen, post input or media events, or need a permission prompt; Windows behaviour does not change except where an item says so.

## A. Browser copy ("Use Yomitan from your browser")

A1. **A failed swap must not start the app on a half-swapped profile** (import M2). New `recover(profileDir, importRoot)` in `browser-import.cjs`: when `applyPending` throws, it calls `markRestore` and `applyPending` once more. In `main.cjs`, if `recover` also throws (or `markRestore` throws), show `dialog.showErrorBox` (safe before `ready`): "YomiDesktop could not finish copying from the browser. Your data is kept in <importRoot>. Check that the disk has free space, then start YomiDesktop again." and `app.exit(1)` before the engine starts.
Check: unit test that throws at each `hooks.op` during the forward swap, runs `recover`, and asserts the profile equals the original.

A2. **Restore uses `backup` only when this copy set data aside** (safety S5, import m1, round 2 R2-1/R2-2/R2-3). Today restore treats a missing `backup.new` as "swap done" and puts `backup` back, which brings back an older copy's backup when step 0 failed before `backup.new` was made. Changes:
- At step 0, create `backup.new` first, then write `journal.setAside=true`. `markRestore` keeps every journal field and records `failedStep` (the step it replaced).
- At the start of a restore, before any move, the decision is computed once and written into the journal as `useBackup`, so an interrupted restore resumes with the same decision:
  - journal has `setAside` or `failedStep` (new code): `useBackup = setAside && !exists(backup.new)`;
  - readable journal with neither field (written by the old code, always after the swap): `useBackup = !exists(backup.new)` (today's rule);
  - unreadable journal: `useBackup = false`.
- Restore puts a folder back from `backup` only when `useBackup` is true.
Check: unit tests with an older `backup` present: throw at `mkdirSync(backup.new)`, at the `setAside` write, and at every operation of the restore itself followed by another `recover`; old-code journal at `restore` after a swap: the original comes back from `backup`. In every case the profile equals the original and the older backup is untouched when it is not used.

A3. **Only set aside what the copy replaces** (import M4). Restore keeps checking `backup.new` per folder; `useBackup` never replaces that check. At step 0, move into `backup.new` only folders for which `staging` has a replacement. A browser profile without settings keeps YomiDesktop's settings. `bimport.done` names settings only when they were copied (`hasSettings`; add a second string). Verified crash-safe with the existing restore by the safety review.
Check: unit test: YomiDesktop profile with settings + candidate without settings: after apply, the settings folder is the original.

A4. **Real verification** (import M1). Replace `counts.dictionaries!==dictionaries.length` (both sides read the same store) with `countsMatch(info, live)` in `browser-import.cjs`, compared the way Yomitan's own `dictionary-controller.js` does:
- only dictionaries with `importSuccess!==false`, whose title is unique, and that have `counts`;
- per field (`terms, termMeta, kanji, kanjiMeta, tagMeta, media`) only when `counts[field]?.total` is a number: it must equal the live count.
Live counts come from a new bridge method `dictionaryCounts` (both copies of `bridge.js`): `database.getDictionaryCounts(names,false).counts`, in the order of `names`. At least one term is still required. A mismatch fails the check, which already marks restore and relaunches; the log names the dictionary and field.
Check: unit tests of `countsMatch`: equal; lower live terms; missing field skipped; `importSuccess:false` skipped; duplicate title skipped.

A5. **The restore relaunch keeps `--apply-browser-import`** (import m2), so the new process waits for the lock instead of quitting.

A6. **No copy while dictionaries install, and no install while a copy is staged** (import m3, electron E7). `install-dictionaries` returns `{ok:false,code:'busy'}` while `browserCopying` or a journal is pending (`browser-import` already refuses during installs).

A7. **Listing cannot throw on a database that changes underneath** (import m5, electron E8). `folderBytes` ignores entries that vanish (ENOENT); `findYomitanProfiles` catches per profile instead of losing every browser.

## B. Video pause

Removed later (2026-12-01): browsers keep their sound output running while a video is paused, so the helper could not tell paused from playing and started videos the user had paused; Stremio did not work either. The feature, its setting and `video-pause.cjs` are gone; B4's helper stop (`helper-process.cjs`) stays.

B1. **A media-key pause that was not confirmed is still undone on resume** (swift M1, safety S2). Browsers play every tab through one audio process, so "still plays after the key" can mean another tab was toggled, a page keeps an AudioContext running, or the output stops slowly. In `Media.pause`, when the method is `mediaKey` and the target still plays after the wait, record `paused` with `confirmed:false` (sent in `media-paused` too) instead of recording nothing. In `resume`, an unconfirmed media-key pause presses play/pause without requiring the target to be silent (the other-apps check and `mediaKeyMissed` still apply). This puts back whatever the first press toggled. A confirmed pause keeps today's rules. Known limit (R2-5): if the user restarts the video themselves during an unconfirmed pause, the resume pauses it; this needs the user to press play while the popup is open on a page that never goes silent, and is accepted.

B2. **A pause that ends in nothing clears the request** (electron E3, safety S1, R2-4). When `media-paused` arrives with `paused:null` while the popup is closed and the key is not held, `main.cjs` clears `videoPauseAsked` (while a popup is open, a pause for it may still be queued, so the request stays). No second resume is sent when the popup closed during the wait: the helper's queued `resume` already uses `paused ?? known`.

B3. **`mediaKeyMissed`** (swift m4). As built: the media key is only used when no other app plays, so the only miss is another app starting (a paused player woken by the key) within 0.6 s; that is pressed again. An app stopping is not counted. (The first draft counted only apps that stopped, which turned the check off.)

B4. **The helper flushes before exit, and a stuck helper is killed** (swift M4, electron E5, R2-6, R2-7). The helper drains `outQueue` after `Media.queue.sync {}` on stdin EOF and SIGTERM. In `main.cjs`:
- `stopNative(child)` closes stdin (the helper finishes queued commands, including a just-sent `resume`, then exits); if that child object has not exited 3 s later it gets SIGKILL. One-off timeout bound to that child, cleared on its exit; nothing is done when `child.exitCode!==null`.
- The watchdog (helper stuck) sends SIGTERM as today and SIGKILL to that same child 3 s later if it is still alive.
- `before-quit`: only when a resume was just sent and the helper is still running, `preventDefault` once (a module flag so the second `before-quit` from `app.quit()` passes), `stopNative`, and call `app.quit()` when the child exits or is killed. Otherwise quit as today (stdin closed, then `kill`). Listed for a manual check: logging out with a video paused by the popup.

B5. **`relaunch()` stops the helper first** (electron E4): send the pending resume, then `stopNative` and relaunch when the child has exited (at most the 3 s limit). No SIGTERM right after the resume.

B6. **Manual lookups do not pass an unchecked pid** (electron E6): `pauseVideo` only accepts a positive integer pid.

B7. **The pause/resume rules get unit tests** (electron E10, build T1). Move the state (`videoPauseAsked`, `videoPaused`) into `source/video-pause.cjs`: `create({send, enabled})` where `send(cmd)` returns whether it was written and `enabled()` covers `isMac` and the preference. Methods: `popupShown(pid)`, `popupHidden()`, `keyDown()`, `keyUp()`, `helperEvent(e)`, `helperReady()`, `helperExited()`, `quitting()` (returns whether a resume was sent). It receives `popupOpen`/`scanKeyHeld` via the calls; `main.cjs` keeps its own copies for other uses. Tests: show then hide resumes once; show, hide, show, `paused:null` arrives, hide: a resume is still sent (R2-4); hide while key held resumes on key up; `paused:null` clears the request (B2) and nothing more is sent; helper restart resumes with `known`; a failed `send` keeps the request; disabled sends nothing; quitting resumes once; bad pid ignored (B6).

## C. Input and OCR (helper)

C1. **Caps Lock as the scan key** (swift M3). `.maskAlphaShift` is the lock state, not "held". For keycode 57 (`kVK_CapsLock`), each `flagsChanged` counts as one press: emit `shift-down`, one `cursor` at the pointer with the same `pid` a normal scan-key `cursor` carries (not `debugScan`'s `pid:0`, which B6 ignores) and a lookup submitted, then `shift-up`. A press is counted only when the lock bit differs from the last seen value, so one toggle never gives two lookups. `isHeld()` returns false for Caps Lock, so pointer moves never scan while the lock is on.

C2. **Reused OCR lines are checked for a cut** (swift M2). On a cache hit, run `cutAtEdge(hit, region: cache.region, at: p)`; if cut, fall through to a new capture.

C3. **Settings pushes do not drop a held key** (swift m6). `keyChanged()` only resets the held state when the scan key actually changed.

## D. App, packaging, docs

D1. **"Open at login" starts in the background on macOS** (electron E1). `setLoginItemSettings` ignores `path`/`args` on macOS (verified in Electron 45 typings). On macOS, start hidden when `app.getLoginItemSettings().wasOpenedAtLogin` is true, in addition to `--background`. Whether macOS 13+ reports it cannot be tested automatically; it is logged at startup (`opened-at-login`) and listed for a manual check. No LaunchAgent unless that check fails.

D2. **"Close setup" stays macOS-only** (electron E2). On Windows the button is hidden.

D3. **Signing covers the nested code** (build B1). `package.sh` signs inside-out with the same identity, found with `find` (dylibs and executables in frameworks, helper apps, frameworks, `TextProbe-mac`, then the app), then runs `codesign --verify --deep --strict` and fails if it fails. Same identity and bundle ids, so the designated requirements and granted permissions do not change (verified).

D4. **Docs match the code** (build D1). Fix `spec.md` ("keeps polling every 2 s", "ad-hoc `codesign --deep -s -`", the Accessibility prompt timing) and link this plan.

D5. **A crashed window only clears the install flag if it is the engine** (electron E11).

## Not in this plan (with reason)

- Undo a finished copy (import M3): the review showed it needs its own design (`had` saved with the backup, refusing during staging, a confirmation that post-copy changes are lost). Separate plan.
- Waiting for the old pid before the swap (import M5): `app.relaunch` starts the new instance when the current one exits, and the new one also waits for the single-instance lock; the extra wait would add a path that starts with a pending journal.
- Splitting `TextProbe.swift` / `readOcr`: refactor risk without a screen test.
- Electron's default camera/microphone usage strings; universal x86_64 build; Cmd+H and the popup (E12, not reproduced); Firefox and Chrome Canary audio matching (swift m3); swift m1, m2, m5, m7, m8, m9 and import m4, m6, m7: minor, each needs a run in the app or a real browser to check, listed for a later pass.
- `node --test tests/` on Node 24 (E9): `npm test` works; not a code fault.

## Implementation plan

Units with disjoint files, so they can run in parallel; each commits on its own after `npm test` passes.

| Unit | Items | Files |
|---|---|---|
| U1 browser copy | A1–A7 | `browser-import.cjs`, `tests/browser-import.test.cjs`, `engine/bridge.js`, `extension/desktop/bridge.js`, `ui/i18n.js` and `ui/browser-import.js` (done string), the browser-copy parts of `main.cjs` |
| U2 helper | B1 (helper side), B3, B4 (helper side), C1–C3 | `native/mac/TextProbe.swift` |
| U3 packaging and docs (done, 88df468) | D2, D3, D4 | `native/mac/package.sh`, `ui/setup.js`, `docs/macos/spec.md` |
| U4 app (after U1) | B1 (main side), B2, B4–B7, D1, D5 | `video-pause.cjs` (new), `tests/video-pause.test.cjs` (new, added to the `test` script in `package.json`), `main.cjs` |

U1, U2, U3 run at once; U4 starts after U1 commits because both edit `main.cjs` (CRLF line endings, kept). Then: rebuild (`npm run package:mac`), full `npm test`, and a final adversarial review of the diff. The app is not launched on the user's screen for tests.
