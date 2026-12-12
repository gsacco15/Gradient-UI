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

- **No live window open:** Send once opens `…/atmos#s=…&n=…&c=1`. With `c=1` the page saves the scene,
  posts `atmos-ack` to the Lab, shows "Saved. Back to Atmos…" and calls `window.close()` after ~1 s.
  It doesn't send `atmos-ready` in this mode.
- **A live window already open:** Send once goes through that window with `postMessage`, so nothing new
  opens.
- **Why a page at all:** a website served over HTTPS can't contact a device on the local network in the
  background. The lamp's own page is the only route until the cloud relay (bridge doc, option C) exists.
