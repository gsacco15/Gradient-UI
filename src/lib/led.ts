// LED Lab: map a gradient onto a grid of addressable LEDs (strips laid in rows, or panels)
// behind a diffuser in a frame. Pure maths here; the page draws and streams it.

export type LedShape = 'rect' | 'circle' | 'oval';
export type Wiring = 'serpentine' | 'rows';
/** forward: LEDs face the diffuser. bounce: they face a white back panel. edge: one strip around the inside edge. */
export type Mount = 'forward' | 'bounce' | 'edge';

export interface LedSettings {
  frameW: number; // inside of the frame, mm
  frameH: number;
  shape: LedShape;
  pitch: number; // mm between LEDs, both ways
  margin: number; // mm kept clear inside the frame edge
  wiring: Wiring;
  start: 'top' | 'bottom'; // where the data line comes in (always from the left)
  mount?: Mount;
}

export interface Led {
  i: number; // index along the data line
  col: number;
  row: number;
  x: number; // mm from the frame's top-left
  y: number;
}

export interface LedLayout {
  cols: number;
  rows: number;
  leds: Led[];
  runs: number; // rows that hold at least one LED (= strip pieces to cut)
}

const IN = 25.4;

/** Standard picture frames (inches, as sold) plus a couple of square ones for Turrell-style pieces. */
export const FRAMES = [
  { id: '8x10', label: '8 × 10 in', w: 8 * IN, h: 10 * IN },
  { id: '11x14', label: '11 × 14 in', w: 11 * IN, h: 14 * IN },
  { id: '12x12', label: '12 × 12 in', w: 12 * IN, h: 12 * IN },
  { id: '16x20', label: '16 × 20 in', w: 16 * IN, h: 20 * IN },
  { id: '20x20', label: '20 × 20 in', w: 20 * IN, h: 20 * IN },
  { id: '18x24', label: '18 × 24 in', w: 18 * IN, h: 24 * IN },
  { id: '24x36', label: '24 × 36 in', w: 24 * IN, h: 36 * IN },
];

/** Common addressable LEDs (WS2812B / SK6812 class, 5 V). Pitch is the spacing between LEDs. */
export const LED_TYPES = [
  { id: 's30', label: 'Strip · 30 LEDs/m', pitch: 1000 / 30, kind: 'strip' as const },
  { id: 's60', label: 'Strip · 60 LEDs/m', pitch: 1000 / 60, kind: 'strip' as const },
  { id: 's96', label: 'Strip · 96 LEDs/m', pitch: 1000 / 96, kind: 'strip' as const },
  { id: 's144', label: 'Strip · 144 LEDs/m', pitch: 1000 / 144, kind: 'strip' as const },
  { id: 'p10', label: 'Panel · 10 mm pitch (16×16)', pitch: 10, kind: 'panel' as const },
];

export const DEFAULT_LED: LedSettings = { frameW: 12 * IN, frameH: 12 * IN, shape: 'rect', pitch: 1000 / 30, margin: 15, wiring: 'serpentine', start: 'top', mount: 'forward' };

export const mmToIn = (mm: number) => mm / IN;
export const inToMm = (inch: number) => inch * IN;

/** Is a point (mm, frame space) inside the lit shape? Circles use the largest one that fits. */
export function insideShape(s: LedSettings, x: number, y: number): boolean {
  if (s.shape === 'rect') return x >= s.margin && x <= s.frameW - s.margin && y >= s.margin && y <= s.frameH - s.margin;
  const cx = s.frameW / 2, cy = s.frameH / 2;
  const rx = (s.shape === 'circle' ? Math.min(s.frameW, s.frameH) / 2 : s.frameW / 2) - s.margin;
  const ry = (s.shape === 'circle' ? Math.min(s.frameW, s.frameH) / 2 : s.frameH / 2) - s.margin;
  if (rx <= 0 || ry <= 0) return false;
  return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
}

/** The sampling grid: LED spacing across the frame, centred. Edge layouts sample the sky on it too. */
export function gridFor(s: LedSettings) {
  const pitch = Math.max(2, s.pitch);
  const usableW = Math.max(0, s.frameW - 2 * s.margin), usableH = Math.max(0, s.frameH - 2 * s.margin);
  const cols = Math.max(1, Math.floor(usableW / pitch) + 1);
  const rows = Math.max(1, Math.floor(usableH / pitch) + 1);
  return { pitch, cols, rows, x0: (s.frameW - (cols - 1) * pitch) / 2, y0: (s.frameH - (rows - 1) * pitch) / 2 };
}

/** One strip around the inside of the frame, clockwise from the data-in corner, following the shape. */
function edgeLayout(s: LedSettings): LedLayout {
  const { pitch, cols, rows, x0, y0 } = gridFor(s);
  const m = s.margin, W = s.frameW, H = s.frameH;
  // The outline as a dense polyline, starting at the data-in corner and running clockwise.
  const pts: [number, number][] = [];
  if (s.shape === 'rect') {
    const c: [number, number][] = s.start === 'top' ? [[m, m], [W - m, m], [W - m, H - m], [m, H - m], [m, m]] : [[m, H - m], [m, m], [W - m, m], [W - m, H - m], [m, H - m]];
    for (let k = 0; k < 4; k++) for (let j = 0; j < 50; j++) pts.push([c[k][0] + ((c[k + 1][0] - c[k][0]) * j) / 50, c[k][1] + ((c[k + 1][1] - c[k][1]) * j) / 50]);
    pts.push(c[4]);
  } else {
    const rx = (s.shape === 'circle' ? Math.min(W, H) / 2 : W / 2) - m, ry = (s.shape === 'circle' ? Math.min(W, H) / 2 : H / 2) - m;
    const a0 = s.start === 'top' ? (-3 * Math.PI) / 4 : (3 * Math.PI) / 4;
    for (let j = 0; j <= 720; j++) {
      const a = a0 + (j / 720) * Math.PI * 2; // increasing angle is clockwise with y pointing down
      pts.push([W / 2 + Math.max(0, rx) * Math.cos(a), H / 2 + Math.max(0, ry) * Math.sin(a)]);
    }
  }
  const leds: Led[] = [];
  let travelled = 0, next = pitch / 2;
  for (let j = 1; j < pts.length; j++) {
    const [ax, ay] = pts[j - 1], [bx, by] = pts[j];
    const seg = Math.hypot(bx - ax, by - ay);
    while (seg > 0 && next <= travelled + seg) {
      const t = (next - travelled) / seg;
      const x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
      const col = Math.min(cols - 1, Math.max(0, Math.round((x - x0) / pitch)));
      const row = Math.min(rows - 1, Math.max(0, Math.round((y - y0) / pitch)));
      leds.push({ i: leds.length, col, row, x, y });
      next += pitch;
    }
    travelled += seg;
  }
  return { cols, rows, leds, runs: leds.length ? 1 : 0 };
}

/** Lay LEDs on a grid centred in the frame, keep the ones inside the shape, and number them along the wiring. */
export function buildLayout(s: LedSettings): LedLayout {
  if (s.mount === 'edge') return edgeLayout(s);
  const { pitch, cols, rows, x0, y0 } = gridFor(s);
  const leds: Led[] = [];
  let runs = 0;
  for (let k = 0; k < rows; k++) {
    const row = s.start === 'top' ? k : rows - 1 - k;
    const reverse = s.wiring === 'serpentine' && runs % 2 === 1;
    const inRow: Led[] = [];
    for (let c = 0; c < cols; c++) {
      const col = reverse ? cols - 1 - c : c;
      const x = x0 + col * pitch, y = y0 + row * pitch;
      if (insideShape(s, x, y)) inRow.push({ i: 0, col, row, x, y });
    }
    if (!inRow.length) continue;
    runs++;
    for (const l of inRow) leds.push({ ...l, i: leds.length });
  }
  return { cols, rows, leds, runs };
}

export interface LedStats {
  count: number;
  stripMeters: number; // LED strip to buy (strips only)
  maxAmps: number; // every LED full white
  typicalAmps: number; // a gradient at full brightness, roughly
  psu: string;
  maxFps: number; // WS2812 on one data pin
}

/** Rough build numbers for 5 V WS2812B-class LEDs (60 mA per LED at full white). */
export function ledStats(layout: LedLayout, s: LedSettings, brightness = 1): LedStats {
  const count = layout.leds.length;
  const maxAmps = count * 0.06 * brightness;
  const typicalAmps = maxAmps * 0.4;
  const need = maxAmps * 0.6; // gradients never light every LED full white
  const sizes = [2, 3, 4, 6, 8, 10, 15, 20, 30, 40, 60];
  const pick = sizes.find((a) => a >= need);
  return {
    count,
    stripMeters: Math.ceil(((count * s.pitch) / 1000) * 10) / 10,
    maxAmps,
    typicalAmps,
    psu: pick ? `5 V ${pick} A` : `5 V ${Math.ceil(need)} A (split across supplies)`,
    maxFps: count ? Math.min(60, Math.floor(1e6 / (count * 30 + 300))) : 60,
  };
}

/** Screen colour → LED drive value. LEDs are linear; screens are not, so dim values need gamma. */
export function toLed(v: number, brightness: number, gamma: number): number {
  return Math.round(255 * Math.pow(v / 255, gamma) * brightness);
}

/**
 * Pick each LED's colour out of a cols×rows RGBA image of the gradient, in data-line order.
 * `screen` is what to show on a monitor; `drive` is the gamma-corrected value to send to the LEDs.
 */
export function sampleLeds(layout: LedLayout, rgba: Uint8ClampedArray, brightness: number, gamma: number) {
  const n = layout.leds.length;
  const screen = new Uint8Array(n * 3), drive = new Uint8Array(n * 3);
  for (const l of layout.leds) {
    const p = (l.row * layout.cols + l.col) * 4;
    for (let c = 0; c < 3; c++) {
      screen[l.i * 3 + c] = Math.round(rgba[p + c] * brightness);
      drive[l.i * 3 + c] = toLed(rgba[p + c], brightness, gamma);
    }
  }
  return { screen, drive };
}

/** Adalight frame: "Ada", count-1 (hi, lo), checksum, then RGB. Understood by WLED and most serial LED firmware. */
export function adalight(rgb: Uint8Array): Uint8Array {
  const n = rgb.length / 3 - 1;
  const hi = (n >> 8) & 0xff, lo = n & 0xff;
  const out = new Uint8Array(6 + rgb.length);
  out.set([0x41, 0x64, 0x61, hi, lo, hi ^ lo ^ 0x55]);
  out.set(rgb, 6);
  return out;
}

/** An Arduino / FastLED sketch that plays the frames on a loop. Colours are already gamma-corrected. */
export function fastLedSketch(frames: Uint8Array[], count: number, fps: number, name: string): string {
  const rows = frames.map((f) => '  {' + Array.from(f, (v) => v).join(',') + '}').join(',\n');
  return `// ${name} — exported from Atmos LED Lab
// ${count} LEDs, ${frames.length} frame${frames.length === 1 ? '' : 's'} at ${fps} fps. Colours are RGB and already gamma-corrected.
// Wire: 5 V supply to the strip, GND shared with the board, data through a ~330 Ω resistor.
#include <FastLED.h>

#define DATA_PIN 6        // change to your data pin
#define NUM_LEDS ${count}
#define NUM_FRAMES ${frames.length}
#define FPS ${fps}

CRGB leds[NUM_LEDS];
const uint8_t frames[NUM_FRAMES][NUM_LEDS * 3] PROGMEM = {
${rows}
};

void setup() {
  FastLED.addLeds<WS2812B, DATA_PIN, GRB>(leds, NUM_LEDS); // GRB is the usual order for WS2812B
  FastLED.setMaxPowerInVoltsAndMilliamps(5, ${Math.max(500, Math.round(count * 60 * 0.6))});
}

void loop() {
  for (int f = 0; f < NUM_FRAMES; f++) {
    for (int i = 0; i < NUM_LEDS; i++) {
      leds[i] = CRGB(pgm_read_byte(&frames[f][i * 3]), pgm_read_byte(&frames[f][i * 3 + 1]), pgm_read_byte(&frames[f][i * 3 + 2]));
    }
    FastLED.show();
    delay(1000 / FPS);
  }
}
`;
}

/** The physical map: where every LED sits, in data-line order. */
export function layoutJson(layout: LedLayout, s: LedSettings, name: string) {
  return JSON.stringify(
    {
      name,
      units: 'mm',
      frame: { width: +s.frameW.toFixed(1), height: +s.frameH.toFixed(1), shape: s.shape, margin: s.margin },
      pitch: +s.pitch.toFixed(2),
      mount: s.mount ?? 'forward',
      wiring: { mode: s.mount === 'edge' ? 'loop' : s.wiring, start: `${s.start}-left` },
      grid: { cols: layout.cols, rows: layout.rows },
      count: layout.leds.length,
      leds: layout.leds.map((l) => [l.i, l.col, l.row, +l.x.toFixed(1), +l.y.toFixed(1)]),
      ledFormat: ['index', 'col', 'row', 'x', 'y'],
    },
    null,
    1,
  );
}

/**
 * A WLED preset that shows one exact frame: every LED its own colour, in wiring order.
 * Paste into a preset's API command box. Colours are as designed; WLED applies its own gamma.
 */
export function wledStill(rgb: Uint8Array, count: number, brightness: number, name: string): string {
  const hex = (v: number) => v.toString(16).padStart(2, '0').toUpperCase();
  const leds: string[] = [];
  for (let i = 0; i < count; i++) leds.push(hex(rgb[i * 3]) + hex(rgb[i * 3 + 1]) + hex(rgb[i * 3 + 2]));
  return JSON.stringify({ on: true, bri: Math.max(1, Math.round(brightness * 255)), seg: [{ id: 0, start: 0, stop: count, fx: 0, i: leds }], n: `Atmos · ${name}`.slice(0, 32) });
}

// ---------------------------------------------------------------- 888LIGHT lamp + ATMS scene package

/**
 * The 888LIGHT lamp: a 16-LED ring (r ≈ 19 mm) around a 7-LED Jewel (r ≈ 8 mm) on one data line,
 * in a 50 × 50 mm frame. Angles are 0° at 12 o'clock, clockwise from the front, as measured on the lamp.
 * The grid is 1 mm per cell so the sky is sampled at each LED's real position.
 */
export const LAMP_888 = { count: 23, size: 50, maxBytes: 65536, host: '888light.local' };

export function lamp888Layout(): LedLayout {
  const c = LAMP_888.size / 2;
  const at = (deg: number, r: number) => {
    const t = (deg * Math.PI) / 180;
    return { x: c + r * Math.sin(t), y: c - r * Math.cos(t) };
  };
  const pts = [
    ...Array.from({ length: 16 }, (_, i) => at(292.5 - i * 22.5, 19)),
    { x: c, y: c },
    ...Array.from({ length: 6 }, (_, k) => at(15 + k * 60, 8)),
  ];
  const n = LAMP_888.size;
  const leds = pts.map((p, i) => ({ i, x: p.x, y: p.y, col: Math.min(n - 1, Math.floor(p.x)), row: Math.min(n - 1, Math.floor(p.y)) }));
  return { cols: n, rows: n, leds, runs: 2 };
}

/** How many frames of `count` LEDs fit in a package of `maxBytes`. */
export const sceneFrameCap = (count: number, maxBytes: number) => Math.max(1, Math.floor((maxBytes - 16) / Math.max(1, count * 3)));

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** CRC-32 (zlib / IEEE). */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * ATMS v1 scene package (little-endian): "ATMS", version 1, flags (bit0 loop, bit1 gamma-corrected),
 * u16 LED count, u16 frame count, u8 fps, u8 brightness, u32 crc32 of the payload, then RGB frames
 * frame-major in LED-index order. Frames are the `drive` buffers: gamma and brightness already applied.
 */
export function sceneBinary(frames: Uint8Array[], count: number, fps: number, brightness: number): Uint8Array {
  const payload = new Uint8Array(frames.length * count * 3);
  frames.forEach((f, i) => payload.set(f.subarray(0, count * 3), i * count * 3));
  const out = new Uint8Array(16 + payload.length);
  const v = new DataView(out.buffer);
  out.set([0x41, 0x54, 0x4d, 0x53, 1, (frames.length > 1 ? 1 : 0) | 2]);
  v.setUint16(6, count, true);
  v.setUint16(8, frames.length, true);
  out[10] = Math.max(1, Math.min(60, Math.round(fps)));
  out[11] = Math.max(0, Math.min(255, Math.round(brightness * 255)));
  v.setUint32(12, crc32(payload), true);
  out.set(payload, 16);
  return out;
}

export function base64url(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Clean what someone typed for the lamp's address down to a host (name or IP, optional port), or null. */
export function lampHost(input: string): string | null {
  const h = input.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase();
  return /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?(:\d{1,5})?$/.test(h) ? h : null;
}

/** A top-level link to the lamp's receiver page; the scene rides in the fragment so it never hits the URL limit. */
export function lampUrl(host: string, scene: Uint8Array, name: string): string {
  return `http://${host}/atmos#s=${base64url(scene)}&n=${encodeURIComponent(name)}`;
}

/**
 * The lamp's own current limit: it estimates ~20 mA per colour channel at full drive and dims everything evenly to
 * stay under its cap. Returns the factor it will scale the drive values by (1 when under the cap).
 */
export function lampCurrentScale(drive: Uint8Array, capMa = 450, maPerChannel = 20): number {
  let ma = 0;
  for (let i = 0; i < drive.length; i++) ma += (drive[i] / 255) * maPerChannel;
  return ma > capMa ? capMa / ma : 1;
}

export interface LampEntry {
  id: string; // this list's own key
  lampId?: string; // the lamp's chip ID, 4 hex digits in capitals (from 888light-xxxx.local or atmos-ready)
  name: string;
  host: string; // 888light-XXXX.local
  ip?: string; // fallback where .local doesn't resolve (some Android phones, some routers)
  preferIp?: boolean; // the IP answered when the name didn't, so try it first
}

/** Which address to open for a lamp. */
export const lampTarget = (l: LampEntry) => (l.preferIp && l.ip ? l.ip : l.host);

/** Firmware 5.3+ names each lamp from its chip: 888light-xxxx.local. */
export const LAMP_HOST_RE = /^888light-([0-9a-f]{4})\.local$/;

/** The lamp's chip ID ("7C3A") from its address, or null for anything else (an IP, the old 888light.local). */
export const lampIdOf = (host?: string | null) => host?.toLowerCase().match(LAMP_HOST_RE)?.[1].toUpperCase() ?? null;

/** A home-network IPv4 address: 10.x, 172.16–31.x or 192.168.x. */
export function isPrivateIPv4(s: string): boolean {
  const m = s.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export interface LampInvite {
  lampId: string;
  host: string;
  ip?: string;
  name: string;
}

/**
 * The lamp app's "Open Atmos lab" link: /led?lamp=888light-7c3a.local&ip=192.168.1.107&name=888LIGHT%207C3A.
 * Anything that doesn't validate is ignored, all of it, so a bad link can't add a lamp.
 */
export function parseLampInvite(search: string): LampInvite | null {
  const q = new URLSearchParams(search);
  const host = q.get('lamp')?.trim().toLowerCase() ?? '';
  const lampId = lampIdOf(host);
  if (!lampId) return null;
  const ip = q.get('ip')?.trim() || undefined;
  if (ip && !isPrivateIPv4(ip)) return null;
  const name = (q.get('name') ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 24) || `888LIGHT ${lampId}`;
  return { lampId, host, ip, name };
}

/**
 * Add a lamp to the list, or update the one it already is (same chip ID, or same address unless that entry is a
 * different known lamp): its address and IP follow the lamp; the name stays whatever the person called it.
 * Returns the list and the entry's key.
 */
export function adoptLamp(lamps: LampEntry[], inv: { lampId: string; host?: string | null; ip?: string | null; name: string }, newId: () => string, byAddress = true) {
  const known =
    lamps.find((l) => (l.lampId ?? lampIdOf(l.host)) === inv.lampId) ??
    (byAddress && inv.host ? lamps.find((l) => l.host === inv.host && !(l.lampId && l.lampId !== inv.lampId)) : undefined);
  if (known) {
    const next: LampEntry = { ...known, lampId: inv.lampId, host: inv.host || known.host, ip: inv.ip || known.ip };
    if (next.ip !== known.ip || next.host !== known.host) next.preferIp = false; // re-learn which address answers
    return { lamps: lamps.map((l) => (l.id === known.id ? next : l)), id: known.id, added: false };
  }
  const entry: LampEntry = { id: newId(), lampId: inv.lampId, name: inv.name, host: inv.host || (inv.ip as string), ip: inv.ip || undefined };
  return { lamps: [...lamps, entry], id: entry.id, added: true };
}
