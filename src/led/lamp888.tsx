// 888LIGHT (STUDIO 888, object 001): the lamp's front view, its icon, and the live link to the lamp.
import { useEffect, useRef, useState } from 'react';
import bodySrc from './888light-body.webp';
import { adoptLamp, base64url, isPrivateIPv4, lamp888Layout, LAMP_888, LAMP_HOST_RE, lampHost, lampIdOf, lampTarget, lampUrl, type LampEntry, type LampInvite } from '../lib/led';

export const LAMP_LAYOUT = lamp888Layout();

/** The lamp's measured geometry, in mm from the centre of its 50 mm LED frame. */
const LENS_R = 50.8; // Ø4 in frosted lens
const SPREAD = 13; // how far one LED's light spreads across the frosted lens (gaussian sigma, mm)
const LEDS_MM = LAMP_LAYOUT.leds.map((l) => ({
  x: l.x - LAMP_888.size / 2,
  y: l.y - LAMP_888.size / 2,
}));

// The lens light field: every pixel is the LEDs' colours blended by distance (normalised, so colours stay
// true instead of adding up to white), times a centre-hot falloff like the real frosted lens.
const FIELD = 72;
const fieldW = (() => {
  const w = new Float32Array(FIELD * FIELD * LEDS_MM.length);
  const fall = new Float32Array(FIELD * FIELD);
  for (let py = 0; py < FIELD; py++)
    for (let px = 0; px < FIELD; px++) {
      const x = ((px + 0.5) / FIELD) * 2 * LENS_R - LENS_R,
        y = ((py + 0.5) / FIELD) * 2 * LENS_R - LENS_R;
      const p = py * FIELD + px;
      let sum = 0;
      LEDS_MM.forEach((l, i) => {
        const d2 = (x - l.x) ** 2 + (y - l.y) ** 2;
        const v = Math.exp(-d2 / (2 * SPREAD * SPREAD));
        w[p * LEDS_MM.length + i] = v;
        sum += v;
      });
      for (let i = 0; i < LEDS_MM.length; i++) w[p * LEDS_MM.length + i] /= sum || 1;
      const r = Math.hypot(x, y) / LENS_R;
      // Bright to the rim like the real lens, a little hotter in the middle where the Jewel sits.
      fall[p] = 0.68 + 0.32 * Math.exp(-(r * r) / 0.45);
    }
  return { w, fall };
})();

let fieldCanvas: HTMLCanvasElement | null = null;
function lensField(rgb: Uint8Array) {
  fieldCanvas ??= Object.assign(document.createElement('canvas'), {
    width: FIELD,
    height: FIELD,
  });
  const ctx = fieldCanvas.getContext('2d')!;
  const img = ctx.createImageData(FIELD, FIELD);
  const n = LEDS_MM.length;
  for (let p = 0; p < FIELD * FIELD; p++) {
    let r = 0,
      g = 0,
      b = 0;
    for (let i = 0; i < n; i++) {
      const k = fieldW.w[p * n + i];
      r += rgb[i * 3] * k;
      g += rgb[i * 3 + 1] * k;
      b += rgb[i * 3 + 2] * k;
    }
    const f = fieldW.fall[p];
    img.data[p * 4] = r * f;
    img.data[p * 4 + 1] = g * f;
    img.data[p * 4 + 2] = b * f;
    img.data[p * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return fieldCanvas;
}

const avg = (rgb: Uint8Array) => {
  let r = 0,
    g = 0,
    b = 0;
  const n = rgb.length / 3;
  for (let i = 0; i < n; i++) {
    r += rgb[i * 3];
    g += rgb[i * 3 + 1];
    b += rgb[i * 3 + 2];
  }
  return [r / n, g / n, b / n].map(Math.round) as [number, number, number];
};

export type LampModel = 'still' | 'kinetic';
export interface LampLook {
  view: 'diffused' | 'leds' | 'split';
  room: 'dark' | 'light';
  spill?: boolean;
  lampModel?: LampModel;
}

/**
 * How far one row of the stage's controls reaches up from the bottom of the canvas, in CSS px. One row, whatever the
 * lamp model: the kinetic lamp has a single row, and sizing both models the same keeps switching between them still.
 */
const controlsHeight = (c: HTMLCanvasElement, fallback: number) => {
  const bar = c.parentElement?.querySelector('.led-stage-bar');
  const row = bar?.lastElementChild;
  if (!bar || !row) return fallback;
  const h = c.getBoundingClientRect().bottom - row.getBoundingClientRect().top;
  return h > 0 && h < c.clientHeight / 2 ? h : fallback;
};

/** The kinetic 888LIGHT's body: the studio render, front view, in greyscale, with its lens left for the sky. `top`/`bottom`: the lamp's extent in it. */
const BODY = { w: 720, h: 900, lx: 359.7, ly: 390.9, lr: 143.8, top: 195, bottom: 786 };
let body: HTMLImageElement | null = null;
const bodyImage = () => {
  if (!body) {
    body = new Image();
    body.decoding = 'async';
    body.src = bodySrc;
  }
  return body.complete && body.naturalWidth ? body : null;
};

/**
 * The 888LIGHT lit with the sky. STILL: the head from the front, the frosted lens with a faint hairline bezel.
 * KINETIC: the studio render of the whole lamp, with the same lens lit in it.
 */
export function drawLamp(c: HTMLCanvasElement | null, look: LampLook, rgb: Uint8Array) {
  if (!c) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = Math.round(c.clientWidth * dpr),
    H = Math.round(c.clientHeight * dpr);
  if (!W || !H) return;
  if (c.width !== W || c.height !== H) {
    c.width = W;
    c.height = H;
  }
  const ctx = c.getContext('2d')!;
  const dark = look.room === 'dark';
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';

  // Plain studio backdrop: just the head, so it stands for every version of the lamp (desk, wall, head only).
  const bg = ctx.createRadialGradient(W / 2, H * 0.45, 0, W / 2, H * 0.45, Math.hypot(W, H) * 0.6);
  bg.addColorStop(0, dark ? '#18181b' : '#f4f3f0');
  bg.addColorStop(1, dark ? '#0b0b0c' : '#e2e0db');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // The lamp, as large as fits between the stage's top label and its control bar (several rows on a phone).
  const kinetic = look.lampModel === 'kinetic';
  const img = kinetic ? bodyImage() : null;
  if (kinetic && !img) return; // the render is still loading
  const top = 64 * dpr; // below the stage's top label
  // Both models put the lens in the same place and size, sized so the whole kinetic lamp fits on the stage:
  // its rings reach 1.36 lens radii above the lens centre and its base 2.75 below.
  const UP = 1.36,
    DOWN = (BODY.bottom - BODY.ly) / BODY.lr;
  const y0 = top - 6 * dpr,
    y1 = H - (W < 640 * dpr ? controlsHeight(c, 150) + 10 : 6) * dpr; // on a phone the controls span the stage: stop just above them
  const R = Math.max(8, Math.min(W * 0.32, (y1 - y0) / (UP + DOWN), (W * 0.46) / UP));
  const cx = W / 2,
    cy = y0 + UP * R + (y1 - y0 - (UP + DOWN) * R) / 2;
  // Kinetic: the render, scaled and placed so its lens lands exactly there.
  const kb = R / BODY.lr;
  const bx = cx - BODY.lx * kb,
    by = cy - BODY.ly * kb;
  const [ar, ag, ab] = avg(rgb);
  const lit = (a: number) => `rgba(${ar},${ag},${ab},${a})`;

  if (img) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, bx, by, BODY.w * kb, BODY.h * kb);
    // The studio's wall and floor carry on to the stage's edges: the render's outer rows, columns and corners, stretched.
    const iw = BODY.w * kb,
      ih = BODY.h * kb,
      x1 = bx + iw,
      y1 = by + ih;
    const ext = (sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) => {
      if (dw > 0 && dh > 0) ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
    };
    ext(0, 0, BODY.w, 1, bx, 0, iw, by + 1); // above
    ext(0, BODY.h - 1, BODY.w, 1, bx, y1 - 1, iw, H - y1 + 1); // below
    ext(0, 0, 1, BODY.h, 0, by, bx + 1, ih); // left
    ext(BODY.w - 1, 0, 1, BODY.h, x1 - 1, by, W - x1 + 1, ih); // right
    ext(0, 0, 1, 1, 0, 0, bx + 1, by + 1);
    ext(BODY.w - 1, 0, 1, 1, x1 - 1, 0, W - x1 + 1, by + 1);
    ext(0, BODY.h - 1, 1, 1, 0, y1 - 1, bx + 1, H - y1 + 1);
    ext(BODY.w - 1, BODY.h - 1, 1, 1, x1 - 1, y1 - 1, W - x1 + 1, H - y1 + 1);
    // Daylight: the dark studio lifts to a pale room; the metal keeps its shading.
    if (!dark) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = 'rgba(214,211,205,0.5)';
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
    }
    // The lens's light on the metal, kept to where it would really land: a thin rim on the rings…
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const near = ctx.createRadialGradient(cx, cy, R * 0.98, cx, cy, R * 1.4);
    near.addColorStop(0, lit(0.18));
    near.addColorStop(1, lit(0));
    ctx.fillStyle = near;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.4, 0, Math.PI * 2);
    ctx.fill();
    // …and a soft pool on the base.
    const baseY = by + 745 * kb; // the base's top, in the render
    ctx.save();
    ctx.translate(cx, baseY);
    ctx.scale(1, 0.18);
    const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 1.2);
    pool.addColorStop(0, lit(0.22));
    pool.addColorStop(1, lit(0));
    ctx.fillStyle = pool;
    ctx.fillRect(-R * 1.3, -R * 1.3, R * 2.6, R * 2.6);
    ctx.restore();
    ctx.restore();
  }

  // Light thrown onto the wall around the head. On the kinetic lamp it starts outside the rings, so the metal stays clear.
  if (look.spill !== false) {
    // (A radial gradient paints its first colour inside its inner circle too, so the kinetic one fades up from nothing at the rings.)
    const glow = ctx.createRadialGradient(cx, cy, kinetic ? 0 : R * 0.8, cx, cy, R * 3.4);
    if (kinetic) {
      glow.addColorStop(0, lit(0));
      glow.addColorStop(1.3 / 3.4, lit(0));
      glow.addColorStop(1.7 / 3.4, lit(dark ? 0.24 : 0.16));
    } else glow.addColorStop(0, lit(dark ? 0.38 : 0.22));
    glow.addColorStop(1, lit(0));
    ctx.save();
    if (kinetic) ctx.globalCompositeOperation = 'screen'; // over the render: light adds, never covers the metal
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  // The lens.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = '#0a0a0a';
  ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
  const k = R / LENS_R;
  const diffused = () => {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(lensField(rgb), cx - R, cy - R, 2 * R, 2 * R);
  };
  const bare = () => {
    // Each LED as a defined point, to the lamp's real sizes: a 2.5 mm sharp core and a 6 mm halo that fades fast. Halos never overlap (ring 7.5 mm, Jewel 8 mm apart), and
    // nothing is added on top of anything else, so neighbours keep a dark gap.
    ctx.fillStyle = '#1c1c1f';
    ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
    const core = Math.max(1, 1.25 * k),
      halo = 3 * k;
    LEDS_MM.forEach((l, i) => {
      const x = cx + l.x * k,
        y = cy + l.y * k;
      const [r, g, b] = [rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]];
      if (r + g + b < 6) return; // off
      const h = ctx.createRadialGradient(x, y, core, x, y, halo);
      h.addColorStop(0, `rgba(${r},${g},${b},0.5)`);
      h.addColorStop(0.45, `rgba(${r},${g},${b},0.12)`);
      h.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = h;
      ctx.beginPath();
      ctx.arc(x, y, halo, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, core, 0, Math.PI * 2);
      ctx.fillStyle = `rgb(${[r, g, b].map((v) => Math.min(255, Math.round(v * 1.15 + 18))).join(',')})`;
      ctx.fill();
    });
  };
  if (look.view === 'leds') bare();
  else if (look.view === 'diffused') diffused();
  else {
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - R, cy - R, R, 2 * R);
    ctx.clip();
    bare();
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx, cy - R, R, 2 * R);
    ctx.clip();
    diffused();
    ctx.restore();
  }
  // Frosted sheen and the lip's shadow.
  // Centred on the lens: an off-centre highlight drew a visible ring across the glow.
  const sheen = ctx.createRadialGradient(cx, cy, R * 0.55, cx, cy, R);
  sheen.addColorStop(0, 'rgba(0,0,0,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.16)');
  ctx.fillStyle = sheen;
  ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
  ctx.restore();
  // The bezel: a hairline, barely there, so the light is the object.
  ctx.beginPath();
  ctx.arc(cx, cy, R + Math.max(1, R * 0.006), 0, Math.PI * 2);
  ctx.lineWidth = Math.max(1, R * 0.012);
  ctx.strokeStyle = dark ? 'rgba(244,243,240,0.12)' : 'rgba(20,20,22,0.12)';
  ctx.stroke();
  if (look.view === 'split') {
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = Math.max(1, R * 0.008);
    ctx.setLineDash([R * 0.04, R * 0.04]);
    ctx.beginPath();
    ctx.moveTo(cx, cy - R);
    ctx.lineTo(cx, cy + R);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}


/** The lamp's head from the front: the frosted lens with a faint hairline bezel. It shows the live sky. */
export function LampIcon({ lens }: { lens: React.RefObject<SVGSVGElement | null> }) {
  return (
    <svg ref={lens} className="lamp-icon" viewBox="0 0 40 40" aria-hidden>
      <defs>
        <radialGradient id="lamp-icon-lens" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#ff2a2a" />
          <stop offset="0.6" stopColor="#d70d18" />
          <stop offset="1" stopColor="#8f0a12" />
        </radialGradient>
      </defs>
      <circle cx="20" cy="20" r="18.6" fill="url(#lamp-icon-lens)" />
      <circle cx="20" cy="20" r="19.2" fill="none" stroke="rgba(244,243,240,0.22)" strokeWidth="0.8" />
    </svg>
  );
}

/** Tint the icon's lens with the lamp's live colours: the Jewel in the middle, the ring at the edge. */
export function paintLampIcon(svg: SVGSVGElement, rgb: Uint8Array) {
  const stops = svg.querySelectorAll('stop');
  if (stops.length < 3) return;
  const mix = (from: number, to: number) => {
    let r = 0,
      g = 0,
      b = 0;
    for (let i = from; i < to; i++) {
      r += rgb[i * 3];
      g += rgb[i * 3 + 1];
      b += rgb[i * 3 + 2];
    }
    const n = to - from;
    return [r / n, g / n, b / n];
  };
  const centre = mix(16, 23),
    ring = mix(0, 16);
  const css = (c: number[], k = 1) => `rgb(${c.map((v) => Math.round(Math.min(255, v * k))).join(',')})`;
  stops[0].setAttribute('stop-color', css(centre, 1.08));
  stops[1].setAttribute('stop-color', css(centre.map((v, i) => (v + ring[i]) / 2)));
  stops[2].setAttribute('stop-color', css(ring, 0.8));
}

// ---------------------------------------------------------------- Live link

/** The protocol version both sides speak; see docs/888LIGHT.md. Bump it on any message change. */
export const PROTOCOL_V = 1;
const READY_MS = 10000; // the lamp's page loads over the local network and saves its first scene
const ACK_MS = 6000; // a saved scene comes back as atmos-ack

export type LinkState = 'off' | 'opening' | 'live' | 'closed';

export interface LampStatus {
  state: LinkState;
  note: string | null;
  error?: boolean;
  tryIp?: boolean; // the name didn't answer and an IP is saved: offer it
  other?: { lampId: string; host: string | null; ip: string | null; known: boolean }; // a different lamp answered
}

interface LampBook {
  lamps: LampEntry[];
  selected: string;
}

const newId = () => Math.random().toString(36).slice(2, 8);

function loadBook(): LampBook {
  try {
    const v = JSON.parse(localStorage.getItem(BOOK_KEY) ?? 'null') as LampBook | null;
    if (v?.lamps?.length) return { lamps: v.lamps, selected: v.lamps.some((l) => l.id === v.selected) ? v.selected : v.lamps[0].id };
  } catch {
    /* fall through */
  }
  // First visit, or the single address saved before lamps had names.
  let host = LAMP_888.host;
  try {
    host = lampHost(localStorage.getItem(OLD_KEY) ?? '') ?? host;
  } catch {
    /* private mode */
  }
  const id = newId();
  return { lamps: [{ id, name: '888LIGHT', host }], selected: id };
}

/**
 * Talks to a lamp through its own /atmos page (the only way an HTTPS site can reach a device on the local network).
 * Go live keeps that page open and posts each new scene to it; Send once opens it with `once=1`, and the page saves,
 * reports back and closes itself. Every send expects an answer, and says plainly when none comes.
 */
export function useLampLink(scene: () => { bytes: Uint8Array; secs: number } | null, name: string, invite: LampInvite | null = null) {
  // Opened from the lamp's app ("Open Atmos lab"): add that lamp, or update it if it's already here, and select it.
  const [first] = useState(() => {
    const b = loadBook();
    if (!invite) return { book: b, note: null };
    // A first visit straight from the lamp's app starts the list with that lamp, not a placeholder.
    const fresh = (() => {
      try {
        return !localStorage.getItem(BOOK_KEY);
      } catch {
        return true;
      }
    })();
    const r = adoptLamp(fresh ? [] : b.lamps, invite, newId);
    const entry = r.lamps.find((l) => l.id === r.id)!;
    return { book: { lamps: r.lamps, selected: r.id }, note: r.added ? `Added ${entry.name}.` : `${entry.name} is ready: its address is up to date.` };
  });
  const [book, setBook] = useState<LampBook>(first.book);
  const lamp = book.lamps.find((l) => l.id === book.selected) ?? book.lamps[0];
  const [status, setStatus] = useState<LampStatus>({ state: 'off', note: first.note });
  // The lamp page this tab opened: `live` stays linked for every change; otherwise it saves one sky and closes itself.
  // `hold` stops live scenes while a different lamp than the selected one is on the other end.
  const link = useRef<{ win: Window | null; origin: string; live: boolean; lampId: string; viaIp: boolean; hold?: boolean; savedTo?: string } | null>(null);
  const bookRef = useRef(book);
  bookRef.current = book;
  // The lamp's page is up and listening; changes made before that are sent once it says so.
  const ready = useRef(false);
  const dirty = useRef(false);
  const timer = useRef(0);

  useEffect(() => {
    try {
      localStorage.setItem(BOOK_KEY, JSON.stringify(book));
    } catch {
      /* private mode */
    }
  }, [book]);

  const saveLamp = (l: LampEntry) => setBook((b) => ({ lamps: b.lamps.some((x) => x.id === l.id) ? b.lamps.map((x) => (x.id === l.id ? l : x)) : [...b.lamps, l], selected: l.id }));
  const removeLamp = (id: string) =>
    setBook((b) => {
      const lamps = b.lamps.filter((x) => x.id !== id);
      if (!lamps.length) return b;
      return { lamps, selected: b.selected === id ? lamps[0].id : b.selected };
    });
  const select = (id: string) => {
    if (link.current) close(false);
    setBook((b) => ({ ...b, selected: id }));
    setStatus({ state: 'off', note: null });
  };

  const describe = (s: { bytes: Uint8Array; secs: number }) => (s.secs ? `${s.secs.toFixed(1)} s loop` : 'still');
  const clearTimer = () => window.clearTimeout(timer.current);
  const close = (shut: boolean) => {
    clearTimer();
    if (shut) link.current?.win?.close();
    link.current = null;
  };

  /** Nothing came back from the lamp's page in time. */
  const noAnswer = () => {
    const l = link.current;
    if (!l) return;
    const lamp = lampLatest.current;
    const where = l.viaIp ? lamp.ip : lamp.host;
    // Firmware 5.3 lamps stopped answering at the shared name.
    const legacy = !l.viaIp && lamp.host === LAMP_888.host ? ' Lamps on firmware 5.3+ use their own name, e.g. 888light-7c3a.local. Open Atmos lab from the lamp’s app to add it automatically.' : '';
    if (l.live && ready.current) {
      // The page loaded before, so it's there but not answering: on iPhone, Safari pauses background tabs.
      setStatus({ state: 'live', error: true, note: 'The lamp window isn’t answering. On iPhone, Safari pauses background tabs: switch to the lamp tab once, then come back.' });
      return;
    }
    close(true);
    setStatus({
      state: 'off',
      error: true,
      tryIp: !l.viaIp && !!lamp.ip,
      note: `No answer from ${where}. Check the lamp is on and on the same Wi-Fi${!l.viaIp && !lamp.ip ? ', or add its IP address' : ''}.${legacy}`,
    });
  };
  const expect = (ms: number) => {
    clearTimer();
    timer.current = window.setTimeout(noAnswer, ms);
  };

  /**
   * Send this scene to the selected lamp. `live` keeps its page open for every change. `viaIp` uses the saved IP.
   * If a live page is already open, Send once goes through it and nothing new opens.
   */
  const open = (live: boolean, viaIp = false) => {
    const target = viaIp ? lamp.ip : lampTarget(lamp);
    const host = lampHost(target ?? '');
    if (!host) {
      setStatus({ state: 'off', error: true, note: 'That address doesn’t look right. Use the lamp’s name, like 888light-7c3a.local, or its IP, like 192.168.1.40.' });
      return;
    }
    const l = link.current;
    if (!live && l?.live && ready.current && l.win && !l.win.closed && l.lampId === lamp.id) {
      push();
      return;
    }
    const s = scene();
    if (!s) return;
    const url = lampUrl(host, s.bytes, name) + (live ? '' : '&once=1');
    const win = window.open(url, 'atmos-888light', 'popup,width=420,height=640');
    if (!win) {
      location.href = url;
      return;
    }
    link.current = { win, origin: `http://${host}`, live, lampId: lamp.id, viaIp: host === lampHost(lamp.ip ?? '') };
    ready.current = false;
    dirty.current = false;
    expect(READY_MS);
    setStatus(live ? { state: 'opening', note: `Opening ${lamp.name} at ${host}… keep that window open while you work.` } : { state: 'off', note: `Sending a ${describe(s)} to ${lamp.name}…` });
  };

  const stop = () => {
    close(false);
    setStatus({ state: 'off', note: 'Live sync off. The lamp keeps playing the last sky.' });
  };

  /** Push the current scene to the linked lamp page. */
  const push = () => {
    const l = link.current;
    if (!l?.win) return;
    if (l.win.closed) {
      close(false);
      setStatus({ state: 'closed', note: 'The lamp window was closed. Go live again to reconnect.' });
      return;
    }
    if (!ready.current || l.hold) return void (dirty.current = true);
    const s = scene();
    if (!s) return;
    l.win.postMessage({ type: 'atmos-scene', v: PROTOCOL_V, s: base64url(s.bytes), n: name }, l.origin);
    expect(ACK_MS);
  };

  const pushLatest = useRef(push);
  pushLatest.current = push;
  const lampLatest = useRef(lamp);
  lampLatest.current = lamp;

  // Replies from the lamp's page.
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const l = link.current;
      if (!l || e.origin !== l.origin || e.source !== l.win) return;
      const d = e.data as { type?: string; v?: number; fw?: string; leds?: number; id?: unknown; host?: unknown; ip?: unknown; ok?: boolean; secs?: number; err?: string };
      if (!d || typeof d !== 'object') return;
      const saved = (ack: typeof d) => `${ack.secs ? `a ${Number(ack.secs).toFixed(1)} s loop` : 'a still'}`;
      // The IP answered where the name didn't: try it first from now on.
      if (l.viaIp && !lampLatest.current.preferIp) saveLamp({ ...lampLatest.current, preferIp: true });

      if (d.type === 'atmos-ready') {
        if ((d.v !== undefined && d.v !== PROTOCOL_V) || (d.leds !== undefined && d.leds !== LAMP_888.count)) {
          close(true);
          setStatus({
            state: 'off',
            error: true,
            note: `Update your lamp: it speaks Atmos v${d.v ?? '?'} with ${d.leds ?? '?'} LEDs${d.fw ? ` (firmware ${d.fw})` : ''}; the Lab sends v${PROTOCOL_V} for ${LAMP_888.count} LEDs.`,
          });
          return;
        }
        // Which lamp is this? Firmware 5.3+ says; older ones don't, and fields can be null when the lamp can't tell.
        const id = typeof d.id === 'string' && /^[0-9a-f]{4}$/i.test(d.id) ? d.id.toUpperCase() : null;
        const host = typeof d.host === 'string' && LAMP_HOST_RE.test(d.host.toLowerCase()) ? d.host.toLowerCase() : null;
        const ip = typeof d.ip === 'string' && isPrivateIPv4(d.ip) ? d.ip : null;
        const entry = bookRef.current.lamps.find((x) => x.id === l.lampId);
        const mine = entry && (entry.lampId ?? lampIdOf(entry.host));
        if (id && entry && mine && mine !== id) {
          // A different lamp than the selected one answered (say, the other lamp's IP was typed in). Don't send
          // anything more to it as if it were this one; let the person switch to it or add it.
          const known = bookRef.current.lamps.some((x) => (x.lampId ?? lampIdOf(x.host)) === id);
          l.hold = true;
          l.savedTo = `888LIGHT ${id}`;
          clearTimer();
          setStatus({
            state: l.live ? 'live' : 'off',
            error: true,
            other: { lampId: id, host, ip, known },
            note: `Connected to 888LIGHT ${id}, not ${entry.name}.${l.live ? ' Live updates are paused.' : ' It saved the sky.'}`,
          });
          return;
        }
        if (id && entry) {
          // Same lamp (or one we hadn't identified yet): learn its ID, and follow its address if the router moved it.
          const next: LampEntry = { ...entry, lampId: id, host: host ?? entry.host, ip: ip ?? entry.ip };
          // Reached by IP and the IP is now saved: keep opening the IP first (the name may not resolve here).
          if (next.ip && new URL(l.origin).hostname === next.ip) next.preferIp = true;
          if (next.host !== entry.host || next.ip !== entry.ip || next.lampId !== entry.lampId) saveLamp(next);
        }
        if (!l.live) return void expect(ACK_MS); // Send once: its ack follows
        clearTimer();
        ready.current = true;
        setStatus({ state: 'live', note: `Live${d.fw ? ` · firmware ${d.fw}` : ''}. Changes here play on the lamp.` });
        if (dirty.current) pushLatest.current();
        dirty.current = false;
        return;
      }
      if (d.type !== 'atmos-ack') return;
      clearTimer();
      if (!l.live) {
        // Send once: the page closes itself after this.
        link.current = null;
        if (l.hold) return; // a different lamp; the switch/add choice stays on screen
        setStatus(d.ok ? { state: 'off', note: `Saved to ${lampLatest.current.name} · ${saved(d)}.` } : { state: 'off', error: true, note: `The lamp said: ${d.err ?? 'something went wrong'}` });
        return;
      }
      ready.current = true;
      if (l.hold) return;
      setStatus(
        d.ok
          ? { state: 'live', note: `Live · ${lampLatest.current.name} playing ${saved(d)} · synced ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}` }
          : { state: 'live', error: true, note: `The lamp said: ${d.err ?? 'something went wrong'}` },
      );
    };
    window.addEventListener('message', onMsg);
    const watch = setInterval(() => {
      const l = link.current;
      if (!l?.win?.closed) return;
      const wasLive = l.live;
      close(false);
      setStatus((st) =>
        wasLive
          ? { state: 'closed', note: 'The lamp window was closed. Go live again to reconnect.' }
          : st.note?.startsWith('Saved') || st.error
            ? st
            : { state: 'off', error: true, note: 'The lamp window closed before the lamp confirmed. If it didn’t change, check the address and that you’re on its Wi-Fi.' },
      );
    }, 1500);
    return () => {
      window.removeEventListener('message', onMsg);
      clearInterval(watch);
      clearTimer();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** A different lamp answered: switch to its entry (or add it), keep the open window, and carry on with it. */
  const adoptOther = () => {
    const o = status.other;
    if (!o) return;
    // The lamp may not know its own address yet; the one that just reached it works.
    const reached = link.current ? new URL(link.current.origin).host : null;
    const r = adoptLamp(bookRef.current.lamps, { lampId: o.lampId, host: o.host ?? reached, ip: o.ip, name: `888LIGHT ${o.lampId}` }, newId, false);
    setBook({ lamps: r.lamps, selected: r.id });
    const entry = r.lamps.find((x) => x.id === r.id)!;
    const l = link.current;
    if (l && !l.win?.closed) {
      l.lampId = r.id;
      l.hold = false;
      if (l.live) {
        ready.current = true;
        setStatus({ state: 'live', note: `Live with ${entry.name}.` });
        if (dirty.current) {
          dirty.current = false;
          setTimeout(() => pushLatest.current(), 0);
        }
        return;
      }
    }
    setStatus({ state: 'off', note: `${r.added ? 'Added' : 'Switched to'} ${entry.name}.` });
  };

  return { lamps: book.lamps, lamp, select, saveLamp, removeLamp, newId, status, open, stop, push, adoptOther, linked: () => !!link.current?.live };
}

const BOOK_KEY = 'atmos.888lamps';
const OLD_KEY = 'atmos.888light';

type LampLink = ReturnType<typeof useLampLink>;

/** The 888LIGHT card at the top of the Lab's panel: which lamp, Go live / Send once, and what the lamp said. */
export function LampCard({ link, model, onModel, onExit }: { link: LampLink; model: LampModel; onModel: (m: LampModel) => void; onExit: () => void }) {
  const [edit, setEdit] = useState<LampEntry | null>(null);
  const { lamp, lamps, status } = link;
  const live = status.state === 'live' || status.state === 'opening';
  const hostOk = edit ? !!lampHost(edit.host) : true;
  const ipOk = edit ? !edit.ip || !!lampHost(edit.ip) : true;

  return (
    <section className="led-group lamp-card">
      <div className="lamp-card-head">
        <h3>{model === 'kinetic' ? '888LIGHT' : '888LIGHT STILL'}</h3>
        <button className="lamp-card-x" onClick={onExit}>
          Design a frame
        </button>
      </div>
      <div className="lamp-models" role="group" aria-label="Lamp">
        {(
          [
            ['still', 'STILL'],
            ['kinetic', 'KINETIC'],
          ] as const
        ).map(([m, label]) => (
          <button key={m} className={model === m ? 'on' : ''} aria-pressed={model === m} onClick={() => onModel(m)}>
            {label}
          </button>
        ))}
      </div>
      <p className="lamp-card-spec">
        {model === 'kinetic' ? 'The same head in two aluminium rings, two axes of slow motion · 16-LED ring + 7-LED Jewel · Ø4 in frosted lens' : 'The head on its own · 16-LED ring + 7-LED Jewel · Ø4 in frosted lens · 450 mA'}
      </p>

      {model === 'kinetic' ? (
        <p className="led-hint">
          <strong>Preview only for now.</strong> The kinetic 888LIGHT can't take a sky from Atmos yet. Its head is the same as the STILL's, so what you see here is what it will show. To send this sky to a lamp, switch to STILL.
        </p>
      ) : edit ? (
        <div className="lamp-edit">
          <label className="led-lamp-addr">
            <span>Name</span>
            <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Office" maxLength={24} />
          </label>
          <label className="led-lamp-addr">
            <span>Address</span>
            <input value={edit.host} onChange={(e) => setEdit({ ...edit, host: e.target.value })} placeholder="888light-7c3a.local" spellCheck={false} autoCapitalize="off" autoCorrect="off" inputMode="url" />
          </label>
          <label className="led-lamp-addr">
            <span>IP fallback (optional)</span>
            <input value={edit.ip ?? ''} onChange={(e) => setEdit({ ...edit, ip: e.target.value, preferIp: false })} placeholder="192.168.1.40" spellCheck={false} autoCapitalize="off" autoCorrect="off" inputMode="url" />
          </label>
          <p className="lamp-card-spec">Easiest: tap Open Atmos lab in the lamp's app and it adds itself. Otherwise the address is in the app and the lamp's serial log. The IP is for networks or Android phones where the .local name won't open; it's in your router's device list.</p>
          <div className="lamp-card-btns">
            <button
              className="l-pill dark"
              disabled={!hostOk || !ipOk}
              onClick={() => {
                link.saveLamp({ ...edit, name: edit.name.trim() || '888LIGHT', host: lampHost(edit.host)!, ip: edit.ip ? lampHost(edit.ip)! : undefined });
                setEdit(null);
              }}
            >
              Save
            </button>
            <button className="l-pill ghost" onClick={() => setEdit(null)}>
              Cancel
            </button>
          </div>
          {lamps.some((l) => l.id === edit.id) && lamps.length > 1 && (
            <button
              className="lamp-card-x lamp-remove"
              onClick={() => {
                link.removeLamp(edit.id);
                setEdit(null);
              }}
            >
              Remove this lamp
            </button>
          )}
          {(!hostOk || !ipOk) && <p className="led-hint strong lamp-err">{!hostOk ? 'The address should look like 888light-7c3a.local.' : 'The IP should look like 192.168.1.40.'}</p>}
        </div>
      ) : (
        <>
          <div className="lamp-pick">
            <label className="led-lamp-addr">
              <span>Lamp</span>
              <select value={lamp.id} onChange={(e) => link.select(e.target.value)} aria-label="Lamp">
                {lamps.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} · {lampTarget(l)}
                  </option>
                ))}
              </select>
            </label>
            <button className="lamp-card-x" onClick={() => setEdit({ ...lamp })}>
              Edit
            </button>
            <button className="lamp-card-x" onClick={() => setEdit({ id: link.newId(), name: '', host: '' })}>
              + Add
            </button>
          </div>
          <div className="lamp-card-btns">
            {live ? (
              <button className="l-pill ghost" onClick={link.stop}>
                Stop live
              </button>
            ) : (
              <button className="l-pill dark" onClick={() => link.open(true)}>
                Go live
              </button>
            )}
            <button className="l-pill ghost" onClick={() => link.open(false)}>
              Send once
            </button>
          </div>
          {status.note && (
            <p className={`led-hint strong ${status.state === 'live' && !status.error ? 'lamp-live' : ''} ${status.error ? 'lamp-err' : ''}`}>
              {status.note}
              {status.other && (
                <button className="lamp-card-x lamp-tryip" onClick={link.adoptOther}>
                  {status.other.known ? 'Switch' : 'Add it and switch'} to 888LIGHT {status.other.lampId}
                </button>
              )}
              {status.tryIp && (
                <button className="lamp-card-x lamp-tryip" onClick={() => link.open(status.state === 'opening', true)}>
                  Try {lamp.ip}
                </button>
              )}
            </p>
          )}
          <p className="led-hint">
            <strong>Go live</strong> opens the lamp's page in a small window; keep it open and every change here plays on the lamp a moment later. <strong>Send once</strong> saves this sky: the lamp's page flashes up, saves it and closes itself (a website can only reach the lamp through the lamp's own page). Be on the same Wi-Fi as the lamp. Outer colours land on the ring, inner colours on the Jewel.
          </p>
        </>
      )}
    </section>
  );
}
