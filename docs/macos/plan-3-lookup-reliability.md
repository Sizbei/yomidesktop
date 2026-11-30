# Plan 3: lookup reliability (macOS)

## What the logs show (2026-11-30, 11:10–11:27 UTC)

1. Jitendex was in the database twice (9 dictionary rows, terms = JMnedict + 2 × Jitendex). Fixed in fa6c2ae;
   the user's "Install again" ran 11:25:2x–11:26:41 and the database is now clean: 8 rows,
   terms 1,105,404 = 668,037 (JMnedict) + 437,367 (Jitendex), Jitendex enabled.
2. 11:25:29–11:25:35: 25 Chrome scans read text (`AXBoundsForRange`, accepted) but **no lookup outcome was logged at
   all** (no success, empty, skip or error). The repair's delete of ~875k rows was holding the database
   (it logs only when done, 11:25:38), so `termsFind` in the popup waited behind it. Lookups during an
   install hang silently.
3. 11:10–11:25: **no scans at all.** `preferences.scanKey` is now `ctrl`; when it changed is not logged. The user
   reports Control does not open the popup. The logs cannot tell whether the helper missed Control or the user
   was elsewhere (setup pages).
4. Silent exits in `lookup()` hide what happens: same text as the previous lookup while the popup is hidden
   (`key===lastQueryKey`), and stale popup results.

## Changes

### A. Lookups never hang silently
- `main.cjs` `lookup()`: race the popup lookup against a 10 s timeout. On timeout, log `lookup-timeout` and set
  the status phase to the existing failure text.
- While `installDictionaries` runs (`installing` set), `lookup()` does not start a dictionary query: it sets
  status `phase.installing` ("Installing dictionaries… lookups resume when it's done") and returns.
- `key===lastQueryKey` with the popup **not** visible and no lookup in flight: treat as a new lookup instead of
  returning (today it returns and nothing ever shows if the earlier lookup was dropped).

### B. Scan-key path is observable (debug only, `YOMIDESKTOP_DEBUG=1`)
- Helper: on every `scanKey` command log `key: vk 0x11 -> modifier control`; on each held/released transition
  log `key: down`/`key: up` (no other keys, no typed text).
- Main: log `shift-down`/`shift-up` and every `lookup()` exit reason (stale, same-key, busy, timeout).

### C. Scan-key correctness (Control and Option)
- Review: for `.modifier`, `isHeld()` reads `CGEventSource.flagsState(.combinedSessionState)`; the global monitor
  delivers `flagsChanged` for Control/Option with Accessibility. Check the `scanKey` command handling end to end
  (`set-key` → `sendOwnPids` → helper `state.scanKey` → `probe.keyChanged()`), including the setup wizard path
  (`setup-key`/wizard radio) which may not call `sendOwnPids`.
- Known macOS behaviour to document in the UI: Control+click is a right-click.

### D. Invisible end-to-end dictionary check (debug only)
- Debug command `terms <text>`: runs `bridge('terms', text)` in the engine and logs the first headwords. Lets us
  confirm 判断 resolves to the word without showing anything on screen.

## Verification (no screen interaction)
1. `npm test` (21+ tests) and new tests for any pure logic changed.
2. Rebuild once; debug `terms 判断` must log 判断 as the first headword.
3. Debug `counts` must show 8 dictionaries and terms 1,105,404.
4. Then ask the user for one test (Control in TextEdit), and read the new key/lookup log lines.
