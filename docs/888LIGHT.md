# Atmos ↔ 888LIGHT: contract (protocol v1)

**This file is the contract.** The `/atmos` page built into the lamp firmware is the one that ships;
`docs/888light/atmos.html` is a reference implementation the Lab is tested against. Any change to a link
parameter or a message bumps `v` on both sides, so a mismatch shows up as "update your lamp" instead of
failing silently.

## Contract at a glance

**Links** (top-level navigation from the Lab; everything after `#` stays in the browser):

| Link | Meaning |
|---|---|
| `http://<lamp>/atmos#s=<base64url ATMS>&n=<URL-encoded name>` | Go live: save this scene, stay open, wait for live scenes |
| `…&once=1` appended | Send once: save, post `atmos-ack`, then `window.close()` after ~1 s on success (stay open on error) |

**Messages** (`postMessage`; the lamp page's opener is the Lab):

| From → to | Message | When |
|---|---|---|
| lamp → Lab | `{type:'atmos-ready', v:1, fw:'5.3', leds:23, id:'7C3A', host:'888light-7c3a.local', ip:'192.168.1.107'}` | on load. The Lab stops with "update your lamp" if `v` ≠ 1 or `leds` ≠ 23. `id`, `host` and `ip` (5.3+) may be null, meaning unknown |
| Lab → lamp | `{type:'atmos-scene', v:1, s:<base64url ATMS>, n:<name>}` | each change while live, about 0.5 s after the last edit |
| lamp → Lab | `{type:'atmos-ack', ok, secs, fps, err}` | after every `POST /scene`, including the one from the link |
| Lab → lamp | `{type:'atmos-motion', v:1, run, speed, pan, tilt}` | **planned**, not sent yet. The lamp clamps all values |

**Opening the Lab from the lamp's app** (5.3+):
- Link: `https://gradient-ui.vercel.app/led?lamp=888light-7c3a.local&ip=192.168.1.107&name=888LIGHT%207C3A`
- Valid only if `lamp` matches `^888light-[0-9a-f]{4}\.local$` and `ip`, when given, is a private IPv4
  address (10.x, 172.16–31.x, 192.168.x). Otherwise all three parameters are ignored.
- The Lab finds the lamp by chip ID (the 4 hex digits) or by address. It updates that lamp's address and
  IP, or adds it named `name`.
- It then selects the lamp, switches to 888LIGHT mode, removes the parameters from the URL and shows
  "Added 888LIGHT 7C3A".
- On a first visit, the list starts with just that lamp.

**Lamp identity (Lab):**
- Entries are keyed by chip ID, taken from the address and confirmed by `atmos-ready`.
- If a lamp answers with the selected entry's ID, the Lab saves any new `host` or `ip` it reports. If it was
  reached by IP, it keeps trying the IP first.
- If it answers with a **different** ID, the Lab shows "Connected to 888LIGHT 9F01, not Office".
  - Live scenes are held, so nothing more is sent as if it were Office.
  - The user is offered "Switch to" (if that lamp is listed) or "Add it and switch to" 888LIGHT 9F01. That
    keeps the open window and resumes live.
  - In Send once, the scene from the link was already saved by that lamp, so the message says so.
- If an entry's address is the old `888light.local` and it times out, the message adds: "Lamps on firmware
  5.3+ use their own name, e.g. 888light-7c3a.local. Open Atmos lab from the lamp's app to add it
  automatically."

**Agreed decisions:**
- **Send once doesn't wait for identity.** The lamp saves the scene from `#s=` straight away. If a
  different lamp than the selected one answers, the Lab reports which lamp saved it; it doesn't hold the
  scene until confirmed.
- **Send to all (firmware 6, planned, additive to v1).** The Lab opens one window, to the selected lamp,
  which acts as the hub:
  1. `atmos-ready` adds `relay:true, siblings:[{id, host, ip, fw}]`, the lamps the hub can see.
  2. Scenes add `to:'all'` or `to:['7C3A','9F01']`. For Send once, the link adds `&to=all`.
  3. The hub replies once for all lamps: `{type:'atmos-acks', results:[{id, ok, secs, fps, err}]}`.
  4. Every lamp gets the same ATMS package (all heads have 23 LEDs). A lamp with a different count would
     be listed in `siblings` with its count, so the Lab can skip it or build it its own scene.

**Origins:**
- The lamp page accepts scenes only from `https://gradient-ui.vercel.app` (plus `http://localhost:5173`
  and `http://localhost:4173` in development) and posts replies to that origin.
- The Lab accepts replies only from `http://<the address it opened>` and only from the window it opened.

**Timeouts (Lab):**
- 10 s for the page to answer after opening.
- 6 s for an `atmos-ack` after each scene.
- If the page never answers: "No answer from <address>…", offering the lamp's saved IP when there is one.
  A Send once window is closed.
- If a live page that answered before goes quiet: the Lab says the window isn't answering, which on
  iPhone means Safari paused the tab, and tells the user to switch to it once.

**Lamps (Lab):**
- The Lab keeps a list of lamps, each with a name (e.g. "Office"), an address (`888light-XXXX.local`)
  and an optional IP fallback.
- One lamp is selected, and the list is stored in the browser.
- When the IP answers where the name didn't, the Lab tries that lamp's IP first from then on.

**Output (Lab, 888LIGHT mode):**
- The lamp has its own brightness and gamma, separate from the frame designer. Gamma starts at **2.2**;
  the lamp adds no gamma.
- The scene carries the gamma-corrected `drive` values with brightness applied. The lamp applies its
  450 mA cap itself; the Lab doesn't pre-apply it, so it never gets applied twice.
- The preview applies the same cap (≈20 mA per channel at full drive, all LEDs scaled evenly), so bright
  skies look as bright in the Lab as on the lamp.

---

# Atmos LED Lab → 888LIGHT: "Send to 888LIGHT" (link handoff)

Adds one more output to the LED Lab next to the options in the bridge doc. It needs no backend,
no pairing and no accounts, and it works on iPhone. The phone only has to be on the same Wi-Fi as the lamp.

## How it works

1. The Lab renders the scene for the **888LIGHT layout** below and serialises it with
   `sceneBinary()`. That's the **ATMS v1** package from section 5.1 of the bridge doc, unchanged:
   gamma-corrected `drive` buffer, frame-major, LED-index order, crc32 (zlib/IEEE) of the payload.
2. **Send to 888LIGHT** = a top-level navigation (not a fetch), so mixed-content and
   Private Network Access rules don't apply:

   ```
   http://888light.local/atmos#s=<base64url(ATMS)>&n=<sky name, URL-encoded>
   ```

   - The data goes in the **fragment**, so it's never sent to the server and URL length limits on the
     device don't matter. The lamp's `/atmos` page reads the fragment and POSTs it to the same origin.
   - Use `window.location.href = url` (or `window.open`) on the button click.
   - Fallback when `.local` doesn't resolve: let the user type the lamp's IP (it's shown in its
     Serial log and router). Same path: `http://<ip>/atmos#s=…`.
3. The lamp checks the header and crc, saves the scene to flash, switches to its **Atmos** effect
   and loops it at `fps`. It keeps playing offline and after a restart.

## Limits the lamp checks

| Field | Must be |
|---|---|
| magic / version | `ATMS` / `1` |
| LED count N | **23** |
| fps | 1–60 (20 recommended) |
| total package | ≤ 64 KB (≈ 46 s at 20 fps; a 10 s loop is ~14 KB) |
| colours | gamma-corrected (`drive`), brightness already applied. The lamp adds no gamma; it applies its own 450 mA current limit on top |

Errors come back as JSON `{ok:false, err:"…"}` and show on the lamp's `/atmos` page.

## 888LIGHT layout preset (for `buildLayout` / preview)

Two concentric groups on one data line, behind a Ø4" (101.6 mm) frosted lens. Positions in mm
from the top-left of a 50 × 50 mm frame (centre = 25, 25). **Angles: 0° = 12 o'clock, clockwise as
seen from the front.** Measured on the real lamp (LED order test, 2026-12-11).

| Index | Group | Position |
|---|---|---|
| 0–15 | Ring (16 × WS2812), r ≈ 19 mm | LED *i* at angle **292.5° − *i* × 22.5°**: LED 0 at ~10 o'clock, then **counter-clockwise** |
| 16 | Jewel centre | (25, 25) |
| 17–22 | Jewel outer, r ≈ 8 mm | LED 17 + *k* at angle **15° + *k* × 60°**: LED 17 at ~12:30, then **clockwise** |

`x = 25 + r·sin(θ)`, `y = 25 − r·cos(θ)`.

Suggested sampling: the ring is an edge loop and the Jewel sits in the centre. A circle frame with
the `edge` mount plus a centre cluster matches it. Radial and halo skies map naturally: outer
colours on the ring, inner colours on the Jewel.

## Lamp side (already built, firmware v5)

- `GET  /atmos` → receiver page (reads `#s=`, posts it, shows status, returns to the controls)
- `POST /scene` → body = base64url ATMS text, reply `{ok, secs, fps}` or `{ok:false, err}`
- `GET  /s` → state JSON, includes `scene: {frames, fps, secs}`
- `GET  /leds` → current 23 colours as hex (for previews)

Later, the cloud relay (bridge doc, option C) can deliver the same ATMS package; the lamp's player stays the same.

## Site side (built)

- `lamp888Layout()`, `sceneBinary()`, `crc32()`, `base64url()`, `lampHost()`, `lampUrl()` in
  `src/lib/led.ts`, tested in `src/lib/led.test.ts` (layout order, zlib crc check value,
  header bytes, 64 KB cap, link format).
- LED Lab → **Send to 888LIGHT** group: a live 23-LED preview of the lamp face, an address field
  (default `888light.local`, remembered in the browser) and the send button. It renders the loop at
  20 fps (one frame of the moment on screen for still skies), caps it at the lamp's 64 KB, and opens
  `http://<host>/atmos#s=…&n=…` in a new tab from the click.

## Live sync (Lab → lamp, as you edit)

The LED Lab has a **888LIGHT** button at the top of the stage. Tapping it syncs the Lab to the lamp:
- The stage becomes a live front view of the 888LIGHT's head (the frosted lens with a faint hairline bezel), lit by the same 23 colours the lamp gets. Only the head is shown, so it stands for every version of the lamp.
- The panel swaps the frame-builder controls for the lamp card (address, **Go live**, **Send once**).
- The button's own lens shows the sky.

**Go live** opens the lamp's `/atmos` page once (with the first scene in `#s=`, exactly as above) and
keeps a handle to that tab. From then on, every change in the Lab is posted to the tab with
`postMessage`, about 0.5 s after the user stops moving a control. The lamp's page saves it with a
same-origin `POST /scene`. Messages between tabs aren't subject to mixed-content or Private Network
Access rules, so this works from the HTTPS site.

Messages (all `postMessage`, structured-clone objects):

| Direction | Message | When |
|---|---|---|
| lamp page → Lab | `{type:'atmos-ready', v:1}` | the page has loaded and has an opener |
| Lab → lamp page | `{type:'atmos-scene', v:1, s:<base64url ATMS>, n:<sky name>}` | each change while live |
| lamp page → Lab | `{type:'atmos-ack', ok, secs, fps, err}` | after each `POST /scene` (the first, from `#s=`, included) |

- **The Lab** only accepts messages whose origin is `http://<lamp address>` and that come from the
  tab it opened.
- **The lamp page** only accepts scenes from the origins in its `ALLOW` list
  (`https://gradient-ui.vercel.app`, plus `localhost:5173` and `localhost:4173` for development).
- **Scenes that arrive while a save is in flight** are coalesced: only the newest is saved next.

**Drop-in page for the firmware: [`docs/888light/atmos.html`](888light/atmos.html).**
- It's self-contained, with no external requests, in the STUDIO 888 look (carbon, chalk, spaced caps, the head's hairline bezel).
- It handles both `#s=` and live messages, shows a lens preview of the scene and links back to `/`.
- Serve it at `GET /atmos` with `Content-Type: text/html`, e.g. as a `PROGMEM` raw string literal.
- Older firmware pages still work for **Send once**. **Go live** needs this page, because it's what
  sends `atmos-ready` and listens for scenes.

Limits:
- **iPhone:** Safari has no pop-up windows, so the lamp page opens as a tab. iOS may pause a
  background tab. If live updates stall, switch to the lamp tab once and back.
- **Desktop:** Chrome and Safari open it as a small window and stay live.
- **Closing the lamp tab:** the Lab notices and offers to go live again. The lamp keeps playing
  the last sky.

Where the Lab side lives: `src/led/lamp888.tsx`.
- `drawLamp`: the stage view. The lens light is the 23 LEDs blended by distance across the frosted lens.
- `LampIcon` and `paintLampIcon`: the button.
- `useLampLink`: the live link.

Verified end to end against a stand-in lamp server that validates ATMS like the firmware. Results:
- Still: 85 B.
- 10 s loop: 13,816 B, 200 frames at 20 fps.
- A brightness change was re-sent live.
- Closing the tab was detected.

### Send once without a lingering tab

- **No live window open:** Send once opens `…/atmos#s=…&n=…&once=1`. With `once=1` the page saves the scene,
  posts `atmos-ack` to the Lab, shows "Saved. Back to Atmos…" and calls `window.close()` after ~1 s.
  It still sends `atmos-ready` (the Lab only uses it for the version check here).
- **A live window already open:** Send once goes through that window with `postMessage`, so nothing new
  opens.
- **Why a page at all:** a website served over HTTPS can't contact a device on the local network in the
  background. The lamp's own page is the only route until the cloud relay (bridge doc, option C) exists.
