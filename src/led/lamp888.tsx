// 888LIGHT (STUDIO 888, object 001): the lamp's front view, its icon, and the live link to the lamp.
import { useEffect, useRef, useState } from 'react';
import { base64url, lamp888Layout, LAMP_888, lampHost, lampUrl } from '../lib/led';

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
      fall[p] = Math.max(0, 0.42 + 0.58 * Math.exp(-(r * r) / 0.55)) * Math.min(1, sum * 1.6 + 0.35);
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

export interface LampLook {
  view: 'diffused' | 'leds' | 'split';
  room: 'dark' | 'light';
  spill?: boolean;
}

/** The 888LIGHT from the front, lit with the sky: silver rings, chalk cup, frosted lens, stem and base. */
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

  // Studio backdrop: carbon falling to a lit floor, like the product shots.
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  if (dark) {
    bg.addColorStop(0, '#0b0b0c');
    bg.addColorStop(0.62, '#141416');
    bg.addColorStop(1, '#2a2b2e');
  } else {
    bg.addColorStop(0, '#f4f3f0');
    bg.addColorStop(0.62, '#e9e7e2');
    bg.addColorStop(1, '#d5d4d0');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Fit the whole lamp (outer ring to base, about 4.3 lens radii tall) between the stage's top label and its
  // control bar, which wraps to several rows on a phone.
  const top = 64 * dpr,
    bottom = H - (W < 640 * dpr ? 170 : 76) * dpr;
  const R = Math.max(8, Math.min(W * 0.2, (bottom - top) / 4.3)); // lens radius on screen
  const cx = W / 2,
    cy = top + 1.5 * R + Math.max(0, (bottom - top - 4.3 * R) / 2);
  const [ar, ag, ab] = avg(rgb);
  const lit = (a: number) => `rgba(${ar},${ag},${ab},${a})`;

  // Light thrown onto the backdrop and the table.
  if (look.spill !== false) {
    const glow = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 4.2);
    glow.addColorStop(0, lit(dark ? 0.32 : 0.2));
    glow.addColorStop(1, lit(0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
    const fy = cy + R * 2.55;
    ctx.save();
    ctx.translate(cx, fy);
    ctx.scale(1, 0.18);
    const floor = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 3.2);
    floor.addColorStop(0, lit(dark ? 0.35 : 0.2));
    floor.addColorStop(1, lit(0));
    ctx.fillStyle = floor;
    ctx.beginPath();
    ctx.arc(0, 0, R * 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const metal = (y0: number, y1: number) => {
    const m = ctx.createLinearGradient(cx - R, y0, cx + R, y1);
    m.addColorStop(0, dark ? '#e4e6e8' : '#f6f7f8');
    m.addColorStop(0.45, dark ? '#8d9196' : '#a7abb0');
    m.addColorStop(1, dark ? '#c9ccd0' : '#7f8388');
    return m;
  };

  // Base (a brushed disc with a visible edge) and stem.
  const baseY = cy + R * 2.45;
  const bw = R * 1.05, bh = R * 0.17;
  const disc = (y: number, fill: string | CanvasGradient) => {
    ctx.beginPath();
    ctx.ellipse(cx, y, bw, bh, 0, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  disc(baseY + R * 0.05, dark ? '#2b2d30' : '#8a8e93');
  const face = ctx.createLinearGradient(cx - bw, 0, cx + bw, 0);
  face.addColorStop(0, dark ? '#55595e' : '#9a9ea3');
  face.addColorStop(0.5, dark ? '#b9bcc0' : '#eef0f1');
  face.addColorStop(1, dark ? '#46494d' : '#868a8f');
  disc(baseY, face);
  const sw = R * 0.12;
  const stem = ctx.createLinearGradient(cx - sw, 0, cx + sw, 0);
  stem.addColorStop(0, dark ? '#5d6166' : '#8a8e93');
  stem.addColorStop(0.5, dark ? '#c9ccd0' : '#e6e8ea');
  stem.addColorStop(1, dark ? '#4a4d51' : '#7b7f84');
  ctx.fillStyle = stem;
  ctx.fillRect(cx - sw / 2, cy + R * 1.4, sw, baseY - (cy + R * 1.4));

  // Gimbal rings.
  const ring = (r: number, w: number) => {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.lineWidth = w;
    ctx.strokeStyle = metal(cy - r, cy + r);
    ctx.stroke();
  };
  ring(R * 1.44, R * 0.085);
  ring(R * 1.27, R * 0.035);
  // Pivots where the cup meets the inner ring.
  ctx.fillStyle = dark ? '#c9ccd0' : '#8d9196';
  for (const s of [-1, 1]) ctx.fillRect(cx + s * R * 1.22 - R * 0.05, cy - R * 0.02, R * 0.1, R * 0.04);

  // The chalk cup rim around the lens.
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.1, 0, Math.PI * 2);
  const cup = ctx.createLinearGradient(cx, cy - R, cx, cy + R);
  cup.addColorStop(0, dark ? '#d9d8d4' : '#f4f3f0');
  cup.addColorStop(1, dark ? '#8f8e8a' : '#c9c8c4');
  ctx.fillStyle = cup;
  ctx.fill();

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
    // Dark frosted face with each LED's hot spot behind it.
    ctx.globalCompositeOperation = 'lighter';
    LEDS_MM.forEach((l, i) => {
      const x = cx + l.x * k,
        y = cy + l.y * k;
      const col = `${rgb[i * 3]},${rgb[i * 3 + 1]},${rgb[i * 3 + 2]}`;
      const g = ctx.createRadialGradient(x, y, 0, x, y, R * 0.13);
      g.addColorStop(0, `rgba(${col},1)`);
      g.addColorStop(0.25, `rgba(${col},0.55)`);
      g.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x - R * 0.13, y - R * 0.13, R * 0.26, R * 0.26);
    });
    ctx.globalCompositeOperation = 'source-over';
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
  const sheen = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.45, 0, cx, cy, R);
  sheen.addColorStop(0, 'rgba(255,255,255,0.07)');
  sheen.addColorStop(0.7, 'rgba(255,255,255,0)');
  sheen.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = sheen;
  ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
  ctx.restore();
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

/** The lamp from the front, as in the STUDIO 888 profile icon. Its lens shows the live sky. */
export function LampIcon({ lens }: { lens: React.RefObject<SVGSVGElement | null> }) {
  return (
    <svg ref={lens} className="lamp-icon" viewBox="0 0 40 48" aria-hidden>
      <defs>
        <radialGradient id="lamp-icon-lens" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#ff2a2a" />
          <stop offset="0.6" stopColor="#d70d18" />
          <stop offset="1" stopColor="#8f0a12" />
        </radialGradient>
      </defs>
      <ellipse cx="20" cy="44.5" rx="9.5" ry="2.1" fill="#a7abb0" />
      <rect x="19" y="33" width="2" height="11.5" fill="#a7abb0" />
      <circle cx="20" cy="18" r="15.6" fill="none" stroke="#c9ccd0" strokeWidth="1.9" />
      <circle cx="20" cy="18" r="13.2" fill="none" stroke="#8d9196" strokeWidth="0.9" />
      <circle cx="20" cy="18" r="11.6" fill="#e9e8e4" />
      <circle cx="20" cy="18" r="10.4" fill="url(#lamp-icon-lens)" />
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

export type LinkState = 'off' | 'opening' | 'live' | 'closed';

export interface LampStatus {
  state: LinkState;
  note: string | null;
}

/**
 * Talks to the lamp's own /atmos page. The first scene rides in the link; after that the Lab keeps a handle on
 * that tab and posts each new scene to it with postMessage, and the page (served by the lamp itself) saves it
 * with a same-origin POST /scene. Cross-tab messages aren't blocked the way an HTTPS page fetching a
 * local http:// address is, so this works from the deployed site.
 */
export function useLampLink(scene: () => { bytes: Uint8Array; secs: number } | null, name: string) {
  const [addr, setAddrState] = useState(() => {
    try {
      return localStorage.getItem(LAMP_KEY) || LAMP_888.host;
    } catch {
      return LAMP_888.host;
    }
  });
  const [status, setStatus] = useState<LampStatus>({
    state: 'off',
    note: null,
  });
  const link = useRef<{ win: Window | null; origin: string } | null>(null);
  // The lamp's page is up and listening; changes made before that are sent once it says so.
  const ready = useRef(false);
  const dirty = useRef(false);

  const setAddr = (v: string) => setAddrState(v);
  const remember = (host: string) => {
    try {
      localStorage.setItem(LAMP_KEY, host);
    } catch {
      /* private mode */
    }
  };
  const describe = (s: { bytes: Uint8Array; secs: number }) => (s.secs ? `${s.secs.toFixed(1)} s loop` : 'still');

  /** Open the lamp's page with this scene. `live` keeps the tab linked so later changes follow. */
  const open = (live: boolean) => {
    const host = lampHost(addr);
    if (!host) {
      setStatus({
        state: 'off',
        note: 'That address doesn’t look right. Use 888light.local or the lamp’s IP, like 192.168.1.40.',
      });
      return;
    }
    const s = scene();
    if (!s) return;
    remember(host);
    const url = lampUrl(host, s.bytes, name);
    const win = window.open(url, 'atmos-888light', live ? 'popup,width=420,height=640' : undefined);
    if (!win) {
      location.href = url;
      return;
    }
    if (live) {
      link.current = { win, origin: `http://${host}` };
      ready.current = false;
      dirty.current = false;
      setStatus({
        state: 'opening',
        note: `Opening the lamp at ${host}… keep that tab open while you work.`,
      });
    } else {
      link.current = null;
      setStatus({
        state: 'off',
        note: `Sent a ${describe(s)} (${(s.bytes.length / 1024).toFixed(1)} KB). The lamp's page confirms it.`,
      });
    }
  };

  const stop = () => {
    link.current = null;
    setStatus({
      state: 'off',
      note: 'Live sync off. The lamp keeps playing the last sky.',
    });
  };

  /** Push the current scene to the linked lamp tab. */
  const push = () => {
    const l = link.current;
    if (!l?.win) return;
    if (l.win.closed) {
      link.current = null;
      setStatus({
        state: 'closed',
        note: 'The lamp tab was closed. Go live again to reconnect.',
      });
      return;
    }
    if (!ready.current) return void (dirty.current = true);
    const s = scene();
    if (!s) return;
    l.win.postMessage({ type: 'atmos-scene', v: 1, s: base64url(s.bytes), n: name }, l.origin);
  };

  const pushLatest = useRef(push);
  pushLatest.current = push;

  // Replies from the lamp's page.
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const l = link.current;
      if (!l || e.origin !== l.origin || e.source !== l.win) return;
      const d = e.data as {
        type?: string;
        ok?: boolean;
        secs?: number;
        err?: string;
      };
      if (d?.type === 'atmos-ready') {
        // The page is up: send what's on screen now, in case it changed while the lamp's page was loading.
        ready.current = true;
        setStatus((st) => (st.state === 'opening' ? { state: 'live', note: 'Live. Changes here play on the lamp.' } : st));
        if (dirty.current) pushLatest.current();
        dirty.current = false;
      }
      if (d?.type === 'atmos-ack')
        setStatus(
          d.ok
            ? {
                state: 'live',
                note: `Live · lamp playing ${d.secs ? `a ${Number(d.secs).toFixed(1)} s loop` : 'a still'} · synced ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}`,
              }
            : {
                state: 'live',
                note: `The lamp said: ${d.err ?? 'something went wrong'}`,
              },
        );
    };
    window.addEventListener('message', onMsg);
    const watch = setInterval(() => {
      if (link.current?.win?.closed) {
        link.current = null;
        setStatus({
          state: 'closed',
          note: 'The lamp tab was closed. Go live again to reconnect.',
        });
      }
    }, 1500);
    return () => {
      window.removeEventListener('message', onMsg);
      clearInterval(watch);
    };
  }, []);

  return {
    addr,
    setAddr,
    status,
    open,
    stop,
    push,
    linked: () => !!link.current,
  };
}

const LAMP_KEY = 'atmos.888light';
