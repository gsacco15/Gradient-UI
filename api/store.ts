// Vercel serverless function: STUDIO 888 waitlist sign-ups and commission enquiries.
// 1. Saves each request to Supabase (table store_requests, insert-only; read it in the dashboard).
// 2. Emails the studio, when RESEND_API_KEY and STORE_NOTIFY_EMAIL are set in Vercel.
// The studio address lives only in that environment variable: it never reaches the page or the repo.

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;
const RESEND_KEY = process.env.RESEND_API_KEY;
const NOTIFY = process.env.STORE_NOTIFY_EMAIL;
// Without a verified domain Resend only sends from its test address, to the Resend account's own email.
const FROM = process.env.STORE_FROM_EMAIL || 'STUDIO 888 <onboarding@resend.dev>';

const SITE = (process.env.SITE_URL || 'https://gradient-ui.vercel.app').replace(/\/$/, '');
const SUPABASE_TABLE = 'https://supabase.com/dashboard/project/wkvpjuwcxdhnimxogxtt/editor';

interface Item {
  name: string;
  kind: 'waitlist' | 'commission';
  tag: string;
  price: string;
}
const PRODUCTS: Record<string, Item> = {
  '888light-still': { name: '888LIGHT STILL', kind: 'waitlist', tag: 'Light in stillness.', price: '$280' },
  '888light': { name: '888LIGHT', kind: 'waitlist', tag: 'Light in motion.', price: '$680' },
  aqua: { name: 'AQUA', kind: 'commission', tag: 'Light through matter.', price: 'On request' },
};

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const WINDOW_MS = 10 * 60_000;
const MAX_PER_WINDOW = 5;
const hits = new Map<string, number[]>();
function limited(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) hits.clear();
  return recent.length > MAX_PER_WINDOW;
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Health check: open /api/store to see what's connected (never shows the address). */
export function GET(): Response {
  return json({ ok: true, saving: Boolean(SUPABASE_URL && SUPABASE_KEY), email: Boolean(RESEND_KEY && NOTIFY) });
}

export async function POST(request: Request): Promise<Response> {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ error: 'Send JSON.' }, 400);
  }
  // Honeypot: a field people never see. Bots fill it; pretend it worked.
  if (str(body.website, 200)) return json({ ok: true });
  if (limited(ip)) return json({ error: 'Too many requests. Try again in a few minutes.' }, 429);

  const id = str(body.product, 40);
  const product = PRODUCTS[id];
  const email = str(body.email, 254).toLowerCase();
  const name = str(body.name, 80);
  const message = str(body.message, 2000);
  if (!product) return json({ error: 'Unknown object.' }, 400);
  if (!EMAIL_RE.test(email) || email.length < 5) return json({ error: 'Check your email address.' }, 400);

  let saved = false;
  if (SUPABASE_URL && SUPABASE_KEY) {
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/store_requests`, {
        method: 'POST',
        headers: { apikey: SUPABASE_KEY, authorization: `Bearer ${SUPABASE_KEY}`, 'content-type': 'application/json', prefer: 'return=minimal' },
        body: JSON.stringify({ product: id, kind: product.kind, email, name: name || null, message: message || null }),
      });
      saved = res.ok;
      if (!res.ok) console.error('store_requests insert failed', res.status, await res.text());
    } catch (e) {
      console.error('store_requests insert failed', e);
    }
  }

  let emailed = false;
  if (RESEND_KEY && NOTIFY) {
    const mail = notification({ id, item: product, email, name, message });
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${RESEND_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: FROM, to: [NOTIFY], reply_to: email, ...mail }),
      });
      emailed = res.ok;
      if (!res.ok) console.error('resend failed', res.status, await res.text());
    } catch (e) {
      console.error('resend failed', e);
    }
  }

  if (!saved && !emailed) return json({ error: "Couldn't send that just now. Please try again in a moment." }, 503);
  return json({ ok: true });
}

/** The studio's notification email: STUDIO 888 header, the object, who asked, and a reply button. */
export function notification(r: { id: string; item: Item; email: string; name: string; message: string }) {
  const { id, item, email, name, message } = r;
  const commission = item.kind === 'commission';
  const what = commission ? 'Commission enquiry' : 'Waitlist';
  const subject = `${what}: ${item.name}${name ? ` · ${name}` : ''}`;
  const reply = `mailto:${email}?subject=${encodeURIComponent(`${item.name} · STUDIO 888`)}`;
  const store = `${SITE}/store#${id}`;
  const mono = `'SFMono-Regular',Menlo,Consolas,monospace`;
  const sans = `-apple-system,'Helvetica Neue',Helvetica,Arial,sans-serif`;
  const label = (t: string) => `<div style="font-family:${mono};font-size:10px;letter-spacing:2px;color:#8a8d92;text-transform:uppercase;margin:0 0 4px">${esc(t)}</div>`;
  const field = (k: string, v: string) => `<tr><td style="padding:0 0 16px">${label(k)}<div style="font-family:${sans};font-size:15px;line-height:1.5;color:#141416">${v}</div></td></tr>`;

  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light only"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:#f4f3f0">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f3f0"><tr><td align="center" style="padding:28px 14px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;border-radius:20px;overflow:hidden;background:#fbfaf7;border:1px solid #e3e1db">
  <tr><td style="background:#141416;padding:22px 26px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td style="vertical-align:middle"><img src="${SITE}/email/s8-mark.png" width="22" height="22" alt="" style="display:inline-block;vertical-align:middle;border:0">
        <span style="font-family:${sans};font-weight:300;font-size:14px;letter-spacing:4px;color:#f4f3f0;vertical-align:middle;padding-left:10px;white-space:nowrap">STUDIO&nbsp;888</span></td>
      <td align="right" style="vertical-align:middle;font-family:${mono};font-size:10px;letter-spacing:2px;color:#a7abb0;text-transform:uppercase">
        <span style="white-space:nowrap"><span style="color:#d70d18">&#9679;</span>&nbsp; ${commission ? 'Enquiry' : 'Waitlist'}</span></td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:26px 26px 6px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
      <td width="96" style="vertical-align:top"><a href="${store}"><img src="${SITE}/email/${id}.jpg" width="96" height="120" alt="${esc(item.name)}" style="display:block;border:0;border-radius:12px;background:#141416"></a></td>
      <td style="vertical-align:middle;padding-left:20px">
        ${label(commission ? 'New enquiry for' : 'New sign-up for')}
        <div style="font-family:${sans};font-weight:300;font-size:24px;letter-spacing:4px;color:#141416;line-height:1.2">${esc(item.name)}</div>
        <div style="font-family:${sans};font-style:italic;font-weight:300;font-size:15px;color:#6f7378;padding-top:4px">${esc(item.tag)}</div>
        <div style="font-family:${mono};font-size:12px;letter-spacing:1px;color:#141416;padding-top:8px">${esc(item.price)}</div>
      </td>
    </tr></table>
  </td></tr>
  <tr><td style="padding:20px 26px 0"><div style="border-top:1px solid #e3e1db;font-size:0;line-height:0">&nbsp;</div></td></tr>
  <tr><td style="padding:20px 26px 4px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    ${name ? field('Name', esc(name)) : ''}
    ${field('Email', `<a href="mailto:${esc(email)}" style="color:#141416">${esc(email)}</a>`)}
    ${message ? field('Message', esc(message).replace(/\n/g, '<br>')) : ''}
  </table></td></tr>
  <tr><td style="padding:4px 26px 28px">
    <a href="${reply}" style="display:inline-block;background:#141416;color:#f4f3f0;text-decoration:none;font-family:${mono};font-size:11px;letter-spacing:2px;text-transform:uppercase;padding:13px 22px;border-radius:999px">Reply to ${esc(name || 'them')}</a>
    &nbsp;
    <a href="${store}" style="display:inline-block;color:#141416;text-decoration:none;font-family:${mono};font-size:11px;letter-spacing:2px;text-transform:uppercase;padding:12px 20px;border-radius:999px;border:1px solid #d6d3cb">View in store</a>
  </td></tr>
  <tr><td style="background:#f4f3f0;border-top:1px solid #e3e1db;padding:16px 26px;font-family:${mono};font-size:10px;letter-spacing:1.5px;color:#8a8d92;text-transform:uppercase">
    <a href="${SITE}" style="color:#6f7378;text-decoration:none;white-space:nowrap">STUDIO 888 &times; Atmos</a>
    &nbsp;&middot;&nbsp; <a href="${SITE}/store" style="color:#6f7378;text-decoration:none">Store</a>
    &nbsp;&middot;&nbsp; <a href="${SUPABASE_TABLE}" style="color:#6f7378;text-decoration:none;white-space:nowrap">All requests</a>
  </td></tr>
</table>
</td></tr></table>
</body></html>`;

  const text = [
    `STUDIO 888 · ${what.toUpperCase()}`,
    '',
    `${item.name} (${item.price})`,
    name ? `Name: ${name}` : null,
    `Email: ${email}`,
    message ? `Message:\n${message}` : null,
    '',
    'Reply to this email to answer them directly.',
    `Store: ${store}`,
  ]
    .filter((l) => l !== null)
    .join('\n');
  return { subject, html, text };
}
