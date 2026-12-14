# UI test battery

110 cases that run against the real `ui/` pages in a browser, with a fake `desktopHost`
that keeps state and records every command the page sends.

Start the server from `source/`:

```bash
python3 tests/ux/serve.py "$PWD" 8737
```

Open `http://localhost:8737/ui/index.html?state=ready&mac=1` (or `ui/setup.html`), then in the console:

```js
(await __runUX()).filter(r => !r.pass)   // every case for this page and state
await __runUX([1])                        // one case; layout cases (1-21) only run by id
```

Query parameters: `state` = `ready`, `perms` (Accessibility missing), `broken`, `nodicts`,
`loading`, `paused`; `lang=it`; `mac=1` for the macOS user agent; `fail=anki,dict` to make
those commands fail. Layout cases check one window size each: resize the window to
460x830, 400x480 and 720x900 (setup: 760x640 and 400x480) and run cases 1-21.

Groups: layout 1-21, keyboard 22-33, accessibility 34-46, panel flows 47-74,
wizard flows 75-89, copy 90-97, visual floors 98-100, regressions from persona
walkthroughs 101-110.
