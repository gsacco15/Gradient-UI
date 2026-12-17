// STUDIO 888 objects on Atmos: a short band on the home page and the /store page.
import { useEffect, useRef, useState } from 'react';
import { linkTo } from '../router';
import stillSky from './store/888light-head_skyspace.webp';
import stillRed from './store/888light-head_red.webp';
import stillViolet from './store/888light-head_violet.webp';
import kinRed from './store/888light_red.webp';
import kinMagenta from './store/888light_magenta.webp';
import kinAmber from './store/888light_amber.webp';
import kinIce from './store/888light_ice.webp';
import loopMp4 from './store/888light_loop.mp4';
import loopWebm from './store/888light_loop.webm';
import loopPoster from './store/888light_loop_poster.webp';
import stillSkyFront from './store/888light-head_front_skyspace.webp';
import stillRedFront from './store/888light-head_front_red.webp';
import kinRedFront from './store/888light_front_red.webp';
import kinSkyFront from './store/888light_front_skyspace.webp';
import aquaAquaFront from './store/tide_aqua_front.webp';
import aquaAquaSide from './store/tide_aqua_side.webp';
import aquaRubyFront from './store/tide_ruby_front.webp';
import aquaRubySide from './store/tide_ruby_side.webp';
import aquaOliveFront from './store/tide_olive_front.webp';
import aquaOliveSide from './store/tide_olive_side.webp';
import aquaClearFront from './store/tide_clear_front.webp';
import aquaClearSide from './store/tide_clear_side.webp';
import aquaAqua from './store/tide_aqua.webp';
import aquaRuby from './store/tide_ruby.webp';
import aquaOlive from './store/tide_olive.webp';
import aquaClear from './store/tide_clear.webp';

/** One render per colour. Real photos replace these later: same 4:5 crop, same names. */
interface Look {
  name: string;
  swatch: string; // CSS background for the swatch dot
  src: string; // three-quarter view
  front?: string; // straight-on view, where there's a render of it
  side?: string; // side view
  loop?: { webm: string; mp4: string; poster: string }; // the three-quarter view in motion
}

interface Product {
  id: string;
  name: string;
  tag: string;
  kind: string;
  desc: string;
  price: string | null; // null: on request
  looks: Look[];
  lab?: boolean; // its light can be composed in the Atmos Lab
  thumbFront?: boolean; // small cards use the straight-on view
}

export const PRODUCTS: Product[] = [
  {
    id: '888light-still',
    name: '888LIGHT STILL',
    tag: 'Light in stillness.',
    kind: 'Light sculpture',
    desc: 'A stationary interpretation of 888LIGHT, stripped to its optical essence. Two concentric illumination zones create evolving gradients, atmospheric compositions and expressive light sequences. An exploration of movement through light alone.',
    price: '$280',
    thumbFront: true,
    lab: true,
    looks: [
      { name: 'Skyspace', swatch: 'linear-gradient(135deg, #2a12ff, #c21fd0)', src: stillSky, front: stillSkyFront },
      { name: 'Mars red', swatch: '#e0160e', src: stillRed, front: stillRedFront },
      { name: 'Violet', swatch: '#8e2bd9', src: stillViolet },
    ],
  },
  {
    id: '888light',
    name: '888LIGHT',
    tag: 'Light in motion.',
    kind: 'Kinetic light sculpture',
    desc: 'A kinetic light sculpture inspired by the original Mars 888 oscillating signal. Two mechanical axes and concentric illumination zones create expressive movements, evolving colors and atmospheric compositions. An object with its own personality.',
    price: '$680',
    thumbFront: true,
    lab: true,
    looks: [
      { name: 'Mars red', swatch: '#e0160e', src: kinRed, front: kinRedFront, loop: { webm: loopWebm, mp4: loopMp4, poster: loopPoster } },
      { name: 'Magenta', swatch: '#d02a9a', src: kinMagenta },
      { name: 'Amber', swatch: '#f2a23a', src: kinAmber },
      { name: 'Ice', swatch: '#a9d4ff', src: kinIce },
      { name: 'Skyspace', swatch: 'linear-gradient(135deg, #2a12ff, #c21fd0)', src: kinSkyFront }, // front render only
    ],
  },
  {
    id: 'aqua',
    name: 'AQUA',
    tag: 'Light through matter.',
    kind: 'Commissioned sculpture',
    desc: 'A monumental sculpture carved from a single block of transparent tinted material. Its sculpted grooves and polished surfaces capture, distort and transmit light, evoking the depth and fluidity of water within a solid form.',
    price: null,
    looks: [
      { name: 'Aqua', swatch: '#85ced1', src: aquaAqua, front: aquaAquaFront, side: aquaAquaSide },
      { name: 'Ruby', swatch: '#c4161c', src: aquaRuby, front: aquaRubyFront, side: aquaRubySide },
      { name: 'Olive', swatch: '#a7a43c', src: aquaOlive, front: aquaOliveFront, side: aquaOliveSide },
      { name: 'Clear', swatch: '#e6ecec', src: aquaClear, front: aquaClearFront, side: aquaClearSide },
    ],
  },
];

/** The STUDIO 888 mark: a planet with its cap and three moons. */
export function S8Mark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 40 40" aria-hidden>
      <defs>
        <mask id="s8-mark">
          <rect width="40" height="40" fill="#fff" />
          <path d="M7.5 9.5 Q20 17 32.5 9.5" fill="none" stroke="#000" strokeWidth="2.4" />
          <circle cx="27.2" cy="16.5" r="1.7" fill="#000" />
          <circle cx="22.4" cy="22.6" r="3" fill="#000" />
          <circle cx="18.8" cy="28.4" r="1.5" fill="#000" />
        </mask>
      </defs>
      <circle cx="20" cy="21" r="17" fill="currentColor" mask="url(#s8-mark)" />
    </svg>
  );
}

/** A render in motion. The poster shows at once; the video loads and plays only while on screen, and never for reduced motion. */
function Loop({ loop, label }: { loop: NonNullable<Look['loop']>; label: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          v.preload = 'auto';
          v.play().catch(() => {});
        } else v.pause();
      },
      { threshold: 0.25 },
    );
    io.observe(v);
    return () => io.disconnect();
  }, []);
  return (
    <video ref={ref} className="s8-loop" muted loop playsInline preload="none" poster={loop.poster} width={640} height={800} aria-label={label}>
      <source src={loop.webm} type="video/webm" />
      <source src={loop.mp4} type="video/mp4" />
    </video>
  );
}

/** The object's render. On the big view: colour swatches, and an Angle / Front switch where there's a front render. */
function ProductArt({ p, swatches = false }: { p: Product; swatches?: boolean }) {
  const [i, setI] = useState(0);
  const [view, setView] = useState<'angle' | 'front' | 'side'>('angle');
  const look = p.looks[i];
  const views = (
    [
      ['angle', 'Angle', look.src],
      ['front', 'Front', look.front],
      ['side', 'Side', look.side],
    ] as const
  ).filter(([, , src]) => src);
  // Small cards: the lamps read best straight on at thumbnail size.
  const shown = swatches ? (views.find(([v]) => v === view) ?? views[0]) : views.find(([v]) => v === (p.thumbFront ? 'front' : 'angle')) ?? views[0];
  return (
    <>
      {swatches && shown[0] === 'angle' && look.loop ? (
        <Loop loop={look.loop} label={`${p.name} in ${look.name.toLowerCase()}, tracing its slow figure-8`} />
      ) : (
        <img src={shown[2]} alt={`${p.name} in ${look.name.toLowerCase()}, ${shown[0] === 'angle' ? 'three-quarter' : shown[0]} view`} loading="lazy" width={1200} height={1500} />
      )}
      {swatches && views.length > 1 && (
        <div className="s8-views" role="group" aria-label="View">
          {views.map(([v, label]) => (
            <button key={v} type="button" className={shown[0] === v ? 'on' : ''} aria-pressed={shown[0] === v} onClick={() => setView(v)}>
              {label}
            </button>
          ))}
        </div>
      )}
      {swatches && p.looks.length > 1 && (
        <div className="s8-swatches" role="group" aria-label={`${p.name} colours`}>
          {p.looks.map((l, k) => (
            <button
              key={l.name}
              type="button"
              className={k === i ? 'on' : ''}
              style={{ background: l.swatch }}
              aria-label={l.name}
              aria-pressed={k === i}
              title={l.name}
              onClick={() => setI(k)}
            />
          ))}
        </div>
      )}
    </>
  );
}

const price = (p: Product) => p.price ?? 'On request';

/** Join the waitlist / enquire about a commission. Posts to /api/store, which saves it and emails the studio. */
function Cta({ p }: { p: Product }) {
  const commission = p.price === null;
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [err, setErr] = useState('');
  if (state === 'done')
    return (
      <p className="s8-done" role="status">
        {commission ? "Thank you. We'll be in touch about AQUA." : `You're on the ${p.name} list. We'll write when pre-orders open.`}
      </p>
    );
  if (!open)
    return (
      <button type="button" className="s8-btn" onClick={() => setOpen(true)}>
        {commission ? 'Enquire' : 'Join waitlist'}
      </button>
    );
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setState('sending');
    setErr('');
    try {
      const res = await fetch('/api/store', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ product: p.id, email: f.get('email'), name: f.get('name'), message: f.get('message'), website: f.get('website') }),
      });
      const out = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !out.ok) throw new Error(out.error || "Couldn't send that just now. Please try again.");
      setState('done');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setState('error');
    }
  };
  return (
    <form className="s8-form" onSubmit={submit}>
      {commission && <input name="name" type="text" placeholder="Name" maxLength={80} autoComplete="name" aria-label="Name" />}
      <div className="s8-form-row">
        <input name="email" type="email" required placeholder="Email" maxLength={254} autoComplete="email" aria-label="Email" autoFocus />
        {!commission && (
          <button className="s8-btn" type="submit" disabled={state === 'sending'}>
            {state === 'sending' ? 'Sending…' : 'Join'}
          </button>
        )}
      </div>
      {commission && (
        <>
          <textarea name="message" rows={3} maxLength={2000} placeholder="Tell us about the space, scale and colour you have in mind" aria-label="Message" />
          <button className="s8-btn" type="submit" disabled={state === 'sending'}>
            {state === 'sending' ? 'Sending…' : 'Send enquiry'}
          </button>
        </>
      )}
      <input className="s8-hp" name="website" type="text" tabIndex={-1} autoComplete="off" aria-hidden />
      {err && <p className="s8-err" role="alert">{err}</p>}
    </form>
  );
}

/** Home page band, right under the hero: every object, small. */
export function StoreBand() {
  return (
    <section className="s8-band" id="store" aria-label="STUDIO 888 objects">
      <div className="s8-band-card">
        <div className="s8-band-head">
          <div className="s8-lockup">
            <S8Mark className="s8-mark" />
            <span>STUDIO 888</span>
          </div>
          <p>Studies in light, form and motion. The 888LIGHT lamps play your Atmos skies.</p>
          <a className="s8-link" {...linkTo('/store')}>
            Store →
          </a>
        </div>
        <div className="s8-band-grid">
          {PRODUCTS.map((p) => (
            <a key={p.id} className="s8-mini" {...linkTo(`/store#${p.id}`)}>
              <div className="s8-mini-art">
                <ProductArt p={p} />
              </div>
              <div className="s8-mini-text">
                <span className="s8-name">{p.name}</span>
                <em>{p.tag}</em>
                <span className="s8-price">{price(p)}</span>
              </div>
            </a>
          ))}
        </div>
      </div>
    </section>
  );
}

/** /store: every object, with its story and how to get one. */
export function StoreList() {
  useEffect(() => {
    // Arriving at /store#888light from the home band: go to that object once it's drawn.
    const id = location.hash.slice(1);
    if (id) setTimeout(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }), 60);
  }, []);
  return (
    <div className="s8-store">
      <header className="s8-store-head">
        <S8Mark className="s8-mark big" />
        <h1>STUDIO 888</h1>
        <p>Studies in light, form and motion.</p>
      </header>
      {PRODUCTS.map((p, i) => (
        <article key={p.id} id={p.id} className={`s8-item ${i % 2 ? 'flip' : ''}`}>
          <div className="s8-item-art">
            <ProductArt p={p} swatches />
          </div>
          <div className="s8-item-text">
            <span className="s8-kicker">
              OBJECT {String(i + 1).padStart(3, '0')} · {p.kind.toUpperCase()}
            </span>
            <h2 className="s8-name big">{p.name}</h2>
            <em className="s8-tag">{p.tag}</em>
            <p>{p.desc}</p>
            <div className="s8-buy">
              <span className="s8-price big">{price(p)}</span>
              <Cta p={p} />
            </div>
            {p.lab && (
              <a className="s8-lablink" {...linkTo(`/led?device=888&model=${p.id === '888light' ? 'kinetic' : 'still'}`)}>
                Compose its light in Atmos Lab ↗
              </a>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}
