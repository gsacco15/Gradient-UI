// 888LIGHT (STUDIO 888, object 001): the lamp's front view, its icon, and the live link to the lamp.
import { useEffect, useRef, useState } from 'react';
import { base64url, lamp888Layout, LAMP_888, lampHost, lampTarget, lampUrl, type LampEntry } from '../lib/led';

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
    // Each LED as a defined point, to the lamp's real sizes: the 5 mm package (faint, so off LEDs still show), a
    // 2.5 mm sharp core and a 6 mm halo that fades fast. Halos never overlap (ring 7.5 mm, Jewel 8 mm apart), and
    // nothing is added on top of anything else, so neighbours keep a dark gap.
    ctx.fillStyle = '#1c1c1f';
    ctx.fillRect(cx - R, cy - R, 2 * R, 2 * R);
    const pkg = 5 * k,
      core = Math.max(1, 1.25 * k),
      halo = 3 * k;
    LEDS_MM.forEach((l, i) => {
      const x = cx + l.x * k,
        y = cy + l.y * k;
      ctx.fillStyle = 'rgba(255,255,255,0.035)';
      ctx.fillRect(x - pkg / 2, y - pkg / 2, pkg, pkg);
      ctx.strokeStyle = 'rgba(255,255,255,0.07)';
      ctx.lineWidth = Math.max(0.5, 0.15 * k);
      ctx.strokeRect(x - pkg / 2, y - pkg / 2, pkg, pkg);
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
export function useLampLink(scene: () => { bytes: Uint8Array; secs: number } | null, name: string) {
  const [book, setBook] = useState<LampBook>(loadBook);
  const lamp = book.lamps.find((l) => l.id === book.selected) ?? book.lamps[0];
  const [status, setStatus] = useState<LampStatus>({ state: 'off', note: null });
  // The lamp page this tab opened: `live` stays linked for every change; otherwise it saves one sky and closes itself.
  const link = useRef<{ win: Window | null; origin: string; live: boolean; lampId: string; viaIp: boolean } | null>(null);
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
    const where = l.viaIp ? lamp.ip : lamp.host;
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
      note: `No answer from ${where}. Check the lamp is on and on the same Wi-Fi${!l.viaIp && !lamp.ip ? ', or add its IP address' : ''}.`,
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
      setStatus({ state: 'off', error: true, note: 'That address doesn’t look right. Use the lamp’s name, like 888light-ab12.local, or its IP, like 192.168.1.40.' });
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
    if (!ready.current) return void (dirty.current = true);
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
      const d = e.data as { type?: string; v?: number; fw?: string; leds?: number; ok?: boolean; secs?: number; err?: string };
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
        setStatus(d.ok ? { state: 'off', note: `Saved to ${lampLatest.current.name} · ${saved(d)}.` } : { state: 'off', error: true, note: `The lamp said: ${d.err ?? 'something went wrong'}` });
        return;
      }
      ready.current = true;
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

  return { lamps: book.lamps, lamp, select, saveLamp, removeLamp, newId, status, open, stop, push, linked: () => !!link.current?.live };
}

const BOOK_KEY = 'atmos.888lamps';
const OLD_KEY = 'atmos.888light';

type LampLink = ReturnType<typeof useLampLink>;

/** The 888LIGHT card at the top of the Lab's panel: which lamp, Go live / Send once, and what the lamp said. */
export function LampCard({ link, onExit }: { link: LampLink; onExit: () => void }) {
  const [edit, setEdit] = useState<LampEntry | null>(null);
  const { lamp, lamps, status } = link;
  const live = status.state === 'live' || status.state === 'opening';
  const hostOk = edit ? !!lampHost(edit.host) : true;
  const ipOk = edit ? !edit.ip || !!lampHost(edit.ip) : true;

  return (
    <section className="led-group lamp-card">
      <div className="lamp-card-head">
        <h3>888LIGHT</h3>
        <button className="lamp-card-x" onClick={onExit}>
          Design a frame
        </button>
      </div>
      <p className="lamp-card-spec">Kinetic desk light · 16-LED ring + 7-LED Jewel · Ø4 in frosted lens · 450 mA</p>

      {edit ? (
        <div className="lamp-edit">
          <label className="led-lamp-addr">
            <span>Name</span>
            <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Office" maxLength={24} />
          </label>
          <label className="led-lamp-addr">
            <span>Address</span>
            <input value={edit.host} onChange={(e) => setEdit({ ...edit, host: e.target.value })} placeholder="888light-ab12.local" spellCheck={false} autoCapitalize="off" autoCorrect="off" inputMode="url" />
          </label>
          <label className="led-lamp-addr">
            <span>IP fallback (optional)</span>
            <input value={edit.ip ?? ''} onChange={(e) => setEdit({ ...edit, ip: e.target.value, preferIp: false })} placeholder="192.168.1.40" spellCheck={false} autoCapitalize="off" autoCorrect="off" inputMode="url" />
          </label>
          <p className="lamp-card-spec">The address is on the lamp's label and in its serial log. The IP is for networks or Android phones where the .local name won't open; it's in your router's device list.</p>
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
          {(!hostOk || !ipOk) && <p className="led-hint strong lamp-err">{!hostOk ? 'The address should look like 888light-ab12.local.' : 'The IP should look like 192.168.1.40.'}</p>}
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
