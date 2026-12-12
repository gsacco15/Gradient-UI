# Atmos LED Lab → ESP32 bridge: engineering handoff

This doc is for an engineer (human or coding agent) connecting the Atmos LED Lab
(https://gradient-ui.vercel.app/led) to a physical LED piece driven by an ESP32.
It covers how the Lab makes LED colours today, what it can already output, and
the options for a bridge that runs from the same site.

## 1. Stack in one paragraph

Vite + React 19 + TypeScript static site on Vercel. A single WebGL2 fragment
shader (`src/render/`) draws every gradient. Supabase handles accounts and the
community wall; the browser only has the public anon key. Serverless functions
live in `api/` (Vercel). The LED Lab is `src/led/LedLab.tsx`. All LED maths is
pure, unit-tested TypeScript in `src/lib/led.ts`, with tests in
`src/lib/led.test.ts`.

## 2. How a sky becomes LED colours

The pipeline runs every animation frame in `useLedEngine` (`src/led/LedLab.tsx`):

1. **Layout.** `buildLayout(settings)` (`src/lib/led.ts`) turns the frame size
   (mm), shape (rect/circle/oval), pitch (mm between LEDs), margin, wiring
   (`serpentine` | `rows`), start corner and mount
   (`forward` | `bounce` | `edge`) into an ordered list of LEDs:
   `{ i, col, row, x, y }`. `i` is the index along the data line, so the
   order matches the physical wiring. Positions are in mm from the top-left
   corner inside the frame. For `edge` mounts the LEDs form a single loop
   around the rim instead of a grid.
2. **Render tiny.** The same WebGL renderer the studio uses draws the
   gradient at **cols × rows pixels: one pixel per LED grid cell**. Motion is
   a `phase` from 0 to 1 that loops over `gradient.motion.duration` seconds.
3. **Sample.** `sampleLeds(layout, rgba, brightness, gamma)` reads each LED's
   pixel in data-line order and returns two buffers:
   - `screen`: sRGB × brightness, used for the on-screen preview.
   - `drive`: `255 · (v/255)^gamma · brightness`, i.e. linearised for LEDs.
     Default gamma is 2.2.
   Both are `Uint8Array(count * 3)`, RGB, in LED-index order.
4. **Out.** `drive` is handed to the active output (section 3). The preview
   canvas also simulates diffusion, wall spill and the bezel. That part is
   cosmetic and never sent to hardware.

**The contract for any device is a flat RGB byte array, `count * 3` long,
indexed by wiring order, already gamma-corrected.** The device must not apply
gamma again (WLED is the exception: see below).

## 3. Outputs that already exist

| Output | Where | What it is |
|---|---|---|
| **USB stream (Adalight)** | `useSerial()` in `LedLab.tsx`, `adalight()` in `led.ts` | Web Serial at 115200 baud. Every frame is `'A' 'd' 'a' hi lo (hi^lo^0x55)` followed by RGB×N, where `hi lo` = N−1. Throttled to what the baud rate can carry. Works with WLED (it accepts Adalight over serial) or any Adalight receiver sketch. Chrome or Edge on desktop only. |
| **Arduino sketch** | `fastLedSketch()` in `led.ts` | A self-contained `.ino` with FastLED. All frames are baked into PROGMEM (≤ ~1.5 MB so it fits ESP32 flash) and played at `FPS`. No computer needed. Defaults to `DATA_PIN 6`; change it for the ESP32. |
| **WLED still** | `wledStill()` in `led.ts` | A WLED JSON state command: `{on, bri, seg:[{start:0, stop:N, fx:0, i:["RRGGBB",…]}]}`. It sends **un-gamma'd** colours because WLED applies its own gamma. Pasted into a WLED preset by hand. |
| **LED map JSON** | `layoutJson()` in `led.ts` | Frame, pitch, mount, wiring, grid and per-LED `[index, col, row, x_mm, y_mm]`. Use it to drive LEDs from your own renderer. |
| **Build sheet / cut template** | `src/lib/blueprint.ts` | Printable HTML blueprint and 1:1 template. Not data for the device. |

A sky can also be passed in the URL: `/led#g=<encoded gradient>`. See
`gradientFromHash` in `src/lib/share.ts`.

## 4. The constraint that shapes the bridge

The site is served over **HTTPS**. A browser on an HTTPS page **cannot** call
`http://192.168.x.x` on the local network: mixed content is blocked, and
Chrome's Private Network Access rules block it too. Browsers also cannot send
UDP (DDP, E1.31, WLED realtime). So "the website talks to the ESP32 over home
Wi-Fi" is not possible directly. The options are:

| Path | Works from | Pros | Cons |
|---|---|---|---|
| **A. USB, Web Serial** (exists) | Chrome/Edge desktop | Zero setup, live 60 fps-ish, already built | Cable to a computer; no iPhone |
| **B. Bluetooth LE, Web Bluetooth** | Chrome desktop + Android | Wireless, no server | No iOS Safari; small packets (~200–500 B), so send scenes, not live frames |
| **C. Cloud relay, Wi-Fi** (recommended) | Any browser, incl. iPhone, from anywhere | "Send to my frame" button on the real site; the device keeps playing offline | Needs pairing + a small backend (Supabase is already there) |
| D. ESP32 hosts its own page | Phone on same Wi-Fi | No cloud | Not "on the same site"; duplicates the UI |

## 5. Recommended design: device plays scenes, site sends them

Don't stream every frame over the network. Have the **ESP32 own playback**
(like the exported sketch does), and the site **sends a scene package** when
the user hits "Send to frame". The package holds every frame of the loop, so
it plays smoothly, survives Wi-Fi drops and keeps going when the browser
closes.

### 5.1 Scene package v1 (binary, little-endian)

```
offset size  field
0      4     magic "ATMS"
4      1     version = 1
5      1     flags (bit0: loop; bit1: colours are gamma-corrected = always 1 from the site)
6      2     led count N (u16)
8      2     frame count F (u16)
10     1     fps (u8)
11     1     brightness 0–255 (u8; already applied in the RGB, informational for the device's cap)
12     4     crc32 of the payload below
16     N*3*F RGB frames, frame-major, LED-index order
```

The site already makes these frames: reuse the body of `exportSketch` in
`useLedEngine`, which samples `F` frames over one motion loop at ~20 fps and
caps the total at ~1.5 MB. Serialise to the header above instead of a `.ino`.
Add `sceneBinary(frames, count, fps, brightness)` to `src/lib/led.ts` with a
unit test, next to `adalight()`.

### 5.2 Transport (option C) on the existing Supabase

- **Table `devices`**: `id uuid`, `owner uuid → auth.users`, `name`,
  `pair_code`, `led_count`, `last_seen`, `scene_path`, `scene_version int`.
  RLS: the owner can read and update their rows. The device authenticates
  with its own per-device secret (see pairing), never the service-role key.
- **Storage bucket `scenes`** (private): `scenes/<device_id>/<version>.atms`.
- **Send:** the site uploads the package, then bumps `scene_version` on the
  device row.
- **Receive:** the ESP32 either (a) polls `GET /api/device/scene` every few
  seconds with its device token, which returns 304 or a signed URL, or (b)
  subscribes to Supabase Realtime over WSS for `scene_version` changes.
  Polling an HTTPS Vercel endpoint is the simplest firmware.
- **Pairing:** the ESP32 joins Wi-Fi with a captive portal (WiFiManager),
  calls `POST /api/device/register`, gets `{device_id, device_token}`, stores
  the token in NVS and shows a 6-digit code (serial log, or blink it). The
  user enters the code on `/led` and the server binds the device to their
  account. Store only a hash of the device token in the database.
- **New serverless functions** (`api/device/*.ts`) use the Supabase
  service-role key **server-side only**, as a Vercel secret. It must never be
  in client code or prefixed `VITE_`.

### 5.3 ESP32 firmware sketch

- Arduino-ESP32 + FastLED (or NeoPixelBus/I2S for 1000+ LEDs). For large
  scenes, prefer an ESP32-S3 with PSRAM.
- Boot: play the last scene from LittleFS. Loop: every 5 s, check for a new
  version → download to a temp file → verify the CRC → swap → play.
- Playback: `memcpy` frame `f` into `leds[]`, `FastLED.show()`, then
  `f = (f+1) % F` at `fps`. Do **not** gamma-correct; it is baked in.
  Optionally crossfade 1 s between scenes.
- Power: `FastLED.setMaxPowerInVoltsAndMilliamps(5, <psu mA>)`. The Lab's
  `ledStats()` gives the supply size to use.
- Keep the Adalight serial receiver in the same firmware, so the USB live
  stream (option A) still works for designing at the desk.

### 5.4 Site work

1. `sceneBinary()` + tests in `src/lib/led.ts`.
2. "Send to frame" button in the Lab's output group (next to "Stream over
   USB"), behind `withAccount` (`src/lib/supabase.ts`), like other gated
   actions.
3. "Pair a frame" dialog (enter the code) plus a device list with
   online/offline status from `last_seen`.
4. `api/device/register.ts`, `api/device/pair.ts`, `api/device/scene.ts` +
   the migration for `devices` / the `scenes` bucket.

## 6. Shortcuts if the hardware is WLED

If the ESP32 runs stock WLED instead of custom firmware:

- **Live wired:** option A works today (WLED reads Adalight on its serial
  port at 115200).
- **Stills over Wi-Fi:** the WLED JSON from `wledStill()` can be `POST`ed to
  `http://<wled-ip>/json/state`. The browser can't do that from HTTPS, but
  the ESP32-side bridge or a phone Shortcut can. Note that WLED gamma: send
  `screen` colours, not `drive`.
- **Animated:** WLED has no "play my frames" effect, so animation needs either
  live streaming or custom firmware (section 5). That is the main reason to
  go custom.

## 7. Things to keep consistent

- LED order = `layout.leds[i].i` = the physical data line. Serpentine reverses
  every other row that contains LEDs, starting from the configured top/bottom
  edge, and always entering from the left.
- One source of truth for colour: the WebGL renderer. Don't reimplement
  gradients on the device; ship pixels.
- Tests: `npm test` (vitest). Type check: `npx tsc -b`. Build: `npm run build`.
- Never commit keys. `ANTHROPIC_API_KEY` and any Supabase service-role key
  are Vercel secrets only.
