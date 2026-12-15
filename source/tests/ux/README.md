# UI test battery

133 cases (ids 1-2 and 22-153; 3-21 are retired) that run against the real `ui/` pages in a browser, with a
fake `desktopHost` (`stub.js`) that follows `main.cjs`: the same status shape (`phase`, `phaseKey`, `phaseVars`,
`ready`, `error`), the same command results, and IPC-style rejections. It records every command the page sends
in `window.__commands`.

Every case starts from the same state: before each case the stub's status, preferences and flags are copied,
and after it they are put back (the page gets the restored status), menus close, and the language, the chosen
key and the wizard step are reset. Results do not depend on the order cases run in.

## Run

Start the server from `source/` (it serves only `/ui/`, `/extension/images/` and the two injected scripts, and
answers only to `127.0.0.1:PORT` or `localhost:PORT`):

```bash
python3 tests/ux/serve.py "$PWD" 8741
```

Everything, in every default context (each one loads in an iframe of the given size, so the outer window can
be any size):

```js
// open http://127.0.0.1:8741/ui/index.html?mac=1, then in the console
const r = await __sweep();   // [{id,name,pass,detail,ctx,sweep:{page,query,w,h}}]
r.filter(x => !x.pass)
await __sweep([{page:'setup', query:'mac=1&state=perms&lang=it', w:400, h:480}])  // chosen contexts
```

Headless, with the project's Electron (a small main file that opens a hidden window on the URL above, runs
`executeJavaScript('__sweep()')` and prints the JSON): see the command in the final report of the change
that added this, or write one in a few lines.

One page and one context only:

```js
await __runUX()                  // this page's cases for this state, layout excluded
await __runUX(null, {layout:true})
await __runUX([47, 48])          // chosen ids
await __runLayout()              // {ctx:{w,h,state,lang,page,...}, results}
```

## Query parameters

- `state`
  - `ready`: dictionaries loaded, ready to look up
  - `perms`: Accessibility missing (use with `mac=1`; the browser import offer is macOS only)
  - `broken`: a dictionary needs installing again (`repairable: ['JPDB']`) and the last lookup failed
    (`phaseKey: 'phase.failed'`, `error: false`, like `main.cjs` `phase()`)
  - `nodicts`: no dictionaries
  - `loading`: dictionaries still loading (`phase.start`, import 2 of 5)
  - `paused`: lookups switched off
  - `repairing`: a repair is running (`setupProgress` set)
  - `crashed`: startup failed (`error: true`, `phaseKey: null`, `ready: false`, nothing loaded)
- `lang=it`: Italian
- `mac=1`: macOS user agent
- `fail=` (comma separated)
  - `anki`: `anki-test` resolves `{ok:false, message}` and pushes Anki "Not connected"; `anki-prepare` rejects
  - `dict`: every `install-dictionaries` result is `{ok:false, message}`
  - `repair`: `repair-dictionaries` rejects with `err.starting`
  - `info` / `infohang` / `infolate` are not URL flags: cases add them to `__stub.fail` for one case and delete
    them in `finally` (`info`: `setup-info` rejects; `infohang`: it never answers; `infolate`: it answers after
    5 s, past the wizard's 4 s timeout)
- `engine=slow`: `setup-info` says `engineReady:false` for its first two calls (exercises the wizard's wait),
  and reports nothing installed until then (as `main.cjs` does)

Cases that need a `fail=` or `engine=` flag run only with it; flow cases that assume a working host skip
contexts that have one.

## Groups

layout 1-2, keyboard 22-33, accessibility 34-46 and 112 (keycap gradient), panel flows 47-74,
wizard flows 75-89, copy 90-97, visual floors 98-100, persona regressions 101-111, host failures and
states 113-120 (120 is an open app bug: a crashed panel keeps saying it is loading), wizard fixes 124-136,
146, 149-151 (129 accessibility), permission focus 137-141 and 147-148, language follow 142-145.

## What the checks mean

- Focus rings: a headless page never matches `:focus-visible`, so the stylesheet is checked: a 2px+ outline
  rule must cover the element (for a switch, a `:focus-visible+i` rule and the `<i>` must exist) and its colour
  must have 3:1 contrast against what is behind the ring.
- Contrast: text colour and every ancestor's background are alpha-blended (with opacity) over the window
  background; field values count as text.
- Case 115 guards a fixed app bug: the panel used to hide a failed repair (button gone, no message).

## Full sweep, headless

From `source/`:

```bash
python3 tests/ux/serve.py "$PWD" 8741 &
./node_modules/.bin/electron tests/ux/sweep/main.cjs 8741 > /tmp/ux-sweep.json && python3 tests/ux/sweep/report.py /tmp/ux-sweep.json
```

It runs every case in every default context of `__sweep()` (about 5-6 minutes) and prints
the failures by context.
