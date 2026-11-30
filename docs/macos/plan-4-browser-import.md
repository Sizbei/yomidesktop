# Plan 4: copy Yomitan from the browser during onboarding (macOS), and the lookup delay

## Finding (tested 2026-11-30 on a copy, hidden instance, separate data folder)

Chrome's Yomitan (Web Store ID `likgccmbimhjbgkjambclfkhldnlhbnn`) and YomiDesktop's engine have the **same extension
ID**, so their storage folders have identical names:

- dictionaries: `<profile>/IndexedDB/chrome-extension_<ID>_0.indexeddb.leveldb` (+ `.indexeddb.blob`)
- settings: `<profile>/Local Extension Settings/<ID>` (chrome.storage.local, Yomitan's `options`)

Copying those three folders from Chrome 158 "Profile 1" into a fresh YomiDesktop data folder (Electron 45 /
Chromium 156) worked: 12 dictionaries, 2,395,004 terms, the Chrome profile's enabled/disabled dictionary choices,
and `判断` found in 3 dictionaries. The copy was taken while Chrome was running.

## Feature

### Detection (`browser-import.cjs`, pure Node, unit-tested)
- Roots under `~/Library/Application Support`: Google/Chrome, Google/Chrome Beta, Google/Chrome Canary, Chromium,
  BraveSoftware/Brave-Browser, Microsoft Edge, Vivaldi, Arc/User Data.
- Profiles: names from `Local State` → `profile.info_cache` (fallback: `Default`, `Profile N` folders).
- A profile is a candidate when the IndexedDB leveldb folder for the ID exists. Report browser, profile display
  name, dictionary size (sum of file sizes) and whether settings exist.
- macOS only (`process.platform==='darwin'`); Windows keeps its own Firefox migration.

### Copy (two phases, because the engine holds YomiDesktop's database open)
1. **Stage** (app running): copy the three folders from the browser profile into `<data>/browser-import/staging/`,
   skipping `LOCK`. Validate: leveldb folder has `CURRENT` and a `MANIFEST-*`. Write
   `<data>/browser-import/pending.json` `{browser, profile, source, stagedAt}` last, then `app.relaunch(); app.exit(0)`.
2. **Apply** (next start, synchronously at the top of main.cjs right after `app.setPath('userData')`, before the
   extension or any session storage is opened): if `pending.json` exists and staging is complete, move YomiDesktop's
   current three folders to `<data>/browser-import/backup/` (replacing an older backup), move the staged folders
   into `<data>/profile/...`, delete `pending.json`, record `{browser, profile, appliedAt}` in `last.json`.
   Any failure: put the backup back, log `browser-import-error`, keep running with the old data.
- Same volume → `renameSync`, no second copy. Disk: staging ≈ size of the browser data; one backup kept.
- After apply, `preferences.setupDone=true`; the main window shows "Copied from Chrome · Profile 1: N dictionaries".

### UI
- Setup wizard, step 0 (welcome), macOS: when candidates exist, a box "Use Yomitan from your browser" with the
  candidate (a select when there are several), size, and **Copy dictionaries and settings**. Progress text while
  staging, then "Restarting…". The normal steps stay available for people without browser Yomitan.
- Main window, Dictionaries section: the same direct copy replaces the manual export guide when a candidate exists;
  the manual guide stays as the fallback.

### Commands
- `browser-import-list` → candidates.
- `browser-import` `{id}` → stage, then relaunch. Refused while a dictionary install runs (`installing`) or another
  copy is in progress.

## The delay
- Instrument (debug only): helper adds `ms` (key-down/scan → result) to each result; main logs scan→popup-shown.
- Ship builds without `YOMIDESKTOP_DEBUG` (the user's current run has it on: every scan writes several log lines
  synchronously).
- Decide fixes from the numbers (likely candidates: OCR fallback taking 300–1500 ms when direct text fails; Chrome
  character-box search; Yomitan render of many dictionaries).

## Verification (no interaction with the user's screen)
1. Unit tests for detection (fake folder tree, `Local State` names, missing settings) and for apply/rollback
   (temp folders: success, missing staging, failure mid-move restores the backup).
2. End to end on a scratch data folder with a hidden, disabled instance: `browser-import` → relaunch → counts show
   12 dictionaries and `terms 判断` resolves. The user's real data is untouched until they press the button.

## Review round 1: resolutions (all findings accepted)

1. **Browser must be closed.** Staging is refused while `<browser user data>/SingletonLock` exists; the UI says
   "Quit Chrome, then copy" and re-checks when the window regains focus. After staging, file names and sizes of the
   source are listed again; any difference → staging is discarded and the user is asked to retry.
2. **Verify before committing.** Apply records step `verifying` and keeps the backup. After `startEngine()` the app
   checks: the database opened, `counts.terms > 0`, the dictionary list is non-empty and has as many titles as
   `counts.dictionaries`, and the options version is not newer than the bundled `OptionsUtil` version. Pass → the
   journal is cleared and the summary shown. Fail → step `restore`, relaunch, and the backup is moved back before
   anything opens.
3. **Journal, idempotent steps.** `pending.json.step`: 1 = current folders moved to `backup.new`, 2 = staged
   folders moved in, 3 = `backup.new` swapped for `backup`, 4 = verifying. Each start resumes from the recorded step;
   a backup is never taken at step ≥ 2. Unit tests stop after every step and resume.
4. **Version skew.** The engine opens the database with `indexedDB.open('dict',60)`: a newer Yomitan schema fails
   the open → verification fails → restore. Options newer than the bundled version → verification fails → restore,
   with the message "Your browser's Yomitan is newer than YomiDesktop's". (Today: Chrome Yomitan 26.11.10 vs bundled
   26.10.22 opened fine in the scratch test, so a strict version refusal would block this user for no reason.)
5. **Lock first.** Apply runs only in the process that holds the single-instance lock; `requestSingleInstanceLock`
   moves above the apply. The relaunch passes `--apply-browser-import` and retries the lock for up to 5 s.
6. **YomiDesktop normalisation after copy.** Same as the Windows migration: `showGuide`, `enableYomitanApi`,
   clipboard monitors off. The browser's Anki settings are kept (that is what the user asked for);
   `preferences.ankiPrepared` stays as is and the Anki mapping is not re-applied over them.
7. **No settings in the browser profile.** Missing dictionary entries are added to every profile, like `importUrl`.
8. **Onboarding continues.** A copy started from the wizard returns to the wizard at the key step (permissions panel
   stays on the first step); from the main window it returns to the main window with a summary.
9. **Disk space.** `fs.statfsSync` must show free space ≥ 1.2 × the browser data before staging; partial staging is
   deleted on failure and at startup without `pending.json`. One backup kept; the main window offers "Delete backup".
10. Only the Web Store ID is supported (Edge Add-ons builds use another ID and are not offered).
11. Refused while `installing`, `dbBusy` or another copy runs.
12. Only the three data folders are touched; a test asserts nothing else in the profile changes.
13. The relaunch drops `--background`.
14. From `Local State` only the profile display name is read and nothing else is logged. The UI notes that the
    browser's Anki settings (including an AnkiConnect key) come along.
