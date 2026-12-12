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
