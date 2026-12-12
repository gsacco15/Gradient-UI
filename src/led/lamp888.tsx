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

export interface LampLook {
  view: 'diffused' | 'leds' | 'split';
  room: 'dark' | 'light';
  spill?: boolean;
}

/** The 888LIGHT's head from the front, lit with the sky: the frosted lens with a faint hairline bezel. */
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

  // The head, as large as fits between the stage's top label and its control bar (several rows on a phone).
  const top = 64 * dpr,
    bottom = H - (W < 640 * dpr ? 170 : 76) * dpr;
  const R = Math.max(8, Math.min(W * 0.32, (bottom - top) / 2 / 1.06)); // lens radius on screen
  const cx = W / 2,
    cy = top + (bottom - top) / 2;
  const [ar, ag, ab] = avg(rgb);
  const lit = (a: number) => `rgba(${ar},${ag},${ab},${a})`;

  // Light thrown onto the wall around the head.
  if (look.spill !== false) {
    const glow = ctx.createRadialGradient(cx, cy, R * 0.8, cx, cy, R * 3.4);
    glow.addColorStop(0, lit(dark ? 0.38 : 0.22));
    glow.addColorStop(1, lit(0));
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);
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
    // The frosted face lit from behind by 23 separate points: a crisp dot for each LED and a tight halo.
    ctx.fillStyle = '#1c1c1f';
    ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
    const halo = R * 0.06,
      dot = Math.max(1.5, R * 0.021);
    ctx.globalCompositeOperation = 'lighter';
    LEDS_MM.forEach((l, i) => {
      const x = cx + l.x * k,
        y = cy + l.y * k;
      const col = `${rgb[i * 3]},${rgb[i * 3 + 1]},${rgb[i * 3 + 2]}`;
      const g = ctx.createRadialGradient(x, y, dot * 0.6, x, y, halo);
      g.addColorStop(0, `rgba(${col},0.55)`);
      g.addColorStop(1, `rgba(${col},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(x - halo, y - halo, 2 * halo, 2 * halo);
    });
    ctx.globalCompositeOperation = 'source-over';
    LEDS_MM.forEach((l, i) => {
      ctx.beginPath();
      ctx.arc(cx + l.x * k, cy + l.y * k, dot, 0, Math.PI * 2);
      ctx.fillStyle = `rgb(${[0, 1, 2].map((c) => Math.min(255, Math.round(rgb[i * 3 + c] * 1.15 + 18))).join(',')})`;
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
  // The lamp page this tab opened: `live` stays linked for every change; otherwise it saves one sky and closes itself.
  const link = useRef<{ win: Window | null; origin: string; live: boolean } | null>(null);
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

  /**
   * Send this scene to the lamp. A browser can't reach the lamp from an HTTPS page in the background, so the lamp's
   * own page carries it: with Go live that page stays open; with Send once it pops up, saves, and closes itself.
   * If a live page is already open, Send once just goes through it and nothing new opens.
   */
  const open = (live: boolean) => {
    const host = lampHost(addr);
    if (!host) {
      setStatus({
        state: 'off',
        note: 'That address doesn’t look right. Use 888light.local or the lamp’s IP, like 192.168.1.40.',
      });
      return;
    }
    const l = link.current;
    if (!live && l?.live && ready.current && l.win && !l.win.closed && l.origin === `http://${host}`) {
      push();
      return;
    }
    const s = scene();
    if (!s) return;
    remember(host);
    const url = lampUrl(host, s.bytes, name) + (live ? '' : '&c=1');
    const win = window.open(url, 'atmos-888light', 'popup,width=420,height=640');
    if (!win) {
      location.href = url;
      return;
    }
    link.current = { win, origin: `http://${host}`, live };
    ready.current = false;
    dirty.current = false;
    setStatus(
      live
        ? { state: 'opening', note: `Opening the lamp at ${host}… keep that window open while you work.` }
        : { state: 'off', note: `Sending a ${describe(s)} to the lamp…` },
    );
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
        note: 'The lamp window was closed. Go live again to reconnect.',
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
      if (!l.live) {
        // Send once: the page saves the sky from its link, reports back, and closes itself.
        if (d?.type === 'atmos-ack') {
          link.current = null;
          setStatus({
            state: 'off',
            note: d.ok ? `Saved to the lamp · ${d.secs ? `a ${Number(d.secs).toFixed(1)} s loop` : 'a still'}.` : `The lamp said: ${d.err ?? 'something went wrong'}`,
          });
        }
        return;
      }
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
      const l = link.current;
      if (!l?.win?.closed) return;
      link.current = null;
      setStatus(
        l.live
          ? { state: 'closed', note: 'The lamp window was closed. Go live again to reconnect.' }
          : { state: 'off', note: 'The lamp window closed before confirming. If the lamp didn’t change, check the address and that you’re on its Wi-Fi.' },
      );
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
    linked: () => !!link.current?.live,
  };
}

const LAMP_KEY = 'atmos.888light';
