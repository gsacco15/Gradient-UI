// STUDIO 888 objects on Atmos: a short band on the home page and the /store page.
import { useEffect } from 'react';
import { linkTo } from '../router';
import kinetic from './store/888light.webp';

/** Where Enquire / Pre-order buttons write to. Empty until there's a studio address: the buttons then say so. */
export const STORE_CONTACT = '';

type Art = 'kinetic' | 'still' | 'aqua';

interface Product {
  id: string;
  name: string;
  tag: string;
  kind: string;
  desc: string;
  price: string | null; // null: on request
  cta: string;
  art: Art;
  lab?: boolean; // its light can be composed in the Atmos Lab
}

export const PRODUCTS: Product[] = [
  {
    id: '888light',
    name: '888LIGHT',
    tag: 'Light in motion.',
    kind: 'Kinetic light sculpture',
    desc: 'A kinetic light sculpture inspired by the original Mars 888 oscillating signal. Two mechanical axes and concentric illumination zones create expressive movements, evolving colors and atmospheric compositions. An object with its own personality.',
    price: null,
    cta: 'Enquire',
    art: 'kinetic',
    lab: true,
  },
  {
    id: '888light-still',
    name: '888LIGHT STILL',
    tag: 'Light in stillness.',
    kind: 'Light sculpture',
    desc: 'A stationary interpretation of 888LIGHT, stripped to its optical essence. Two concentric illumination zones create evolving gradients, atmospheric compositions and expressive light sequences. An exploration of movement through light alone.',
    price: '$1,200', // placeholder until the real price is set
    cta: 'Pre-order',
    art: 'still',
    lab: true,
  },
  {
    id: 'aqua',
    name: 'AQUA',
    tag: 'Light through matter.',
    kind: 'Commissioned sculpture',
    desc: 'A monumental sculpture carved from a single block of transparent tinted material. Its sculpted grooves and polished surfaces capture, distort and transmit light, evoking the depth and fluidity of water within a solid form.',
    price: null,
    cta: 'Commission',
    art: 'aqua',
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

/** Object pictures. Renders and photos replace the drawn ones as they arrive. */
function ProductArt({ art, name }: { art: Art; name: string }) {
  if (art === 'kinetic') return <img src={kinetic} alt={`${name}, kinetic desk light, glowing Mars red`} loading="lazy" />;
  return (
    <div className={`s8-draw s8-${art}`} role="img" aria-label={art === 'still' ? `${name}: the lamp's head, glowing` : `${name}: a block of tinted transparent material`}>
      <i />
    </div>
  );
}

const price = (p: Product) => p.price ?? 'On request';

function Cta({ p, small = false }: { p: Product; small?: boolean }) {
  if (!STORE_CONTACT)
    return (
      <span className={`s8-soon ${small ? 'small' : ''}`} title="Enquiries open soon">
        {p.price ? 'Pre-orders open soon' : 'Enquiries open soon'}
      </span>
    );
  const subject = encodeURIComponent(`${p.cta}: ${p.name}`);
  return (
    <a className={`s8-btn ${small ? 'small' : ''}`} href={`mailto:${STORE_CONTACT}?subject=${subject}`}>
      {p.cta}
    </a>
  );
}

/** Home page band, right under the hero: the two lights, small. */
export function StoreBand() {
  const lights = PRODUCTS.filter((p) => p.art !== 'aqua');
  return (
    <section className="s8-band" id="store" aria-label="STUDIO 888 objects">
      <div className="s8-band-card">
        <div className="s8-band-head">
          <div className="s8-lockup">
            <S8Mark className="s8-mark" />
            <span>STUDIO 888</span>
          </div>
          <p>Studies in light, form and motion. Objects you can light with your Atmos skies.</p>
          <a className="s8-link" {...linkTo('/store')}>
            Store →
          </a>
        </div>
        <div className="s8-band-grid">
          {lights.map((p) => (
            <a key={p.id} className="s8-mini" {...linkTo(`/store#${p.id}`)}>
              <div className="s8-mini-art">
                <ProductArt art={p.art} name={p.name} />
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
    // Arriving at /store#888light-still from the home band: go to that object once it's drawn.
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
            <ProductArt art={p.art} name={p.name} />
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
              <a className="s8-lablink" {...linkTo('/led')}>
                Compose its light in Atmos Lab ↗
              </a>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}
