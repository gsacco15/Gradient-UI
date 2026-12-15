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

const PRODUCTS: Record<string, { name: string; kind: 'waitlist' | 'commission' }> = {
  '888light-still': { name: '888LIGHT STILL', kind: 'waitlist' },
  '888light': { name: '888LIGHT', kind: 'waitlist' },
  aqua: { name: 'AQUA', kind: 'commission' },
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
    const what = product.kind === 'commission' ? 'Commission enquiry' : 'Waitlist';
    const rows = [
      ['Object', product.name],
      ['Email', email],
      name && ['Name', name],
      message && ['Message', message],
    ].filter(Boolean) as [string, string][];
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${RESEND_KEY}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          from: FROM,
          to: [NOTIFY],
          reply_to: email,
          subject: `${what}: ${product.name}${name ? ` · ${name}` : ''}`,
          text: rows.map(([k, v]) => `${k}: ${v}`).join('\n') + '\n\nReply to this email to answer them directly.',
          html:
            `<div style="font-family:-apple-system,Helvetica,Arial,sans-serif;color:#141416;font-size:15px;line-height:1.5">` +
            `<p style="letter-spacing:.2em;font-size:12px;color:#6f7378;margin:0 0 12px">STUDIO 888 · ${esc(what.toUpperCase())}</p>` +
            rows.map(([k, v]) => `<p style="margin:0 0 8px"><b>${esc(k)}</b><br>${esc(v).replace(/\n/g, '<br>')}</p>`).join('') +
            `<p style="color:#6f7378;font-size:13px;margin-top:16px">Reply to this email to answer them directly.</p></div>`,
        }),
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
