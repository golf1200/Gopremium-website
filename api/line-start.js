import { createHmac } from 'node:crypto';

const MAX_BODY_BYTES = 16 * 1024;
const FALLBACK_LINE_URL = 'https://lin.ee/z1GT1KR';
const ATTR_KEYS = new Set(['gclid', 'gbraid', 'wbraid', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'landing_path', 'referrer_host', 'marketing_source']);
function firstHeader(value) { return String(Array.isArray(value) ? value[0] : value || '').split(',')[0].trim(); }
function isPlainObject(value) { return Boolean(value) && typeof value === 'object' && !Array.isArray(value); }
function sameOrigin(req) {
  const supplied = firstHeader(req.headers?.origin); const host = firstHeader(req.headers?.host);
  if (!supplied || !host) return false;
  try {
    const expected = new URL(`${/^(localhost|127\.0\.0\.1)(?::\d+)?$/i.test(host) ? 'http' : 'https'}://${host}`).origin;
    return new URL(supplied).origin === expected;
  } catch { return false; }
}
function readPayload(req) {
  const declared = Number(firstHeader(req.headers?.['content-length']));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return null;
  let body = req.body;
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  if (typeof body === 'string') body = Object.fromEntries(new URLSearchParams(body));
  if (!isPlainObject(body) || typeof body.payload !== 'string' || Buffer.byteLength(body.payload, 'utf8') > MAX_BODY_BYTES) return null;
  try { return JSON.parse(body.payload); } catch { return null; }
}
function validPayload(payload) {
  if (!isPlainObject(payload) || payload.contractVersion !== 'line-attribution-v1') return false;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(String(payload.lead_id || ''))) return false;
  if (!/^[-A-Za-z0-9_:.]{8,128}$/.test(String(payload.event_id || ''))) return false;
  if (!Number.isFinite(Date.parse(String(payload.clicked_at || '')))) return false;
  if (typeof payload.placement !== 'string' || payload.placement.length > 160) return false;
  if (!isPlainObject(payload.attribution) || !Object.keys(payload.attribution).every((key) => ATTR_KEYS.has(key))) return false;
  for (const [key, value] of Object.entries(payload.attribution)) {
    if (typeof value !== 'string' || value.length > (key === 'landing_path' ? 1200 : 512)) return false;
  }
  return String(payload.attribution.landing_path || '').startsWith('/') && !String(payload.attribution.landing_path || '').startsWith('//');
}
function redirect(res, location) {
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('Location', location); return res.status(303).end();
}
export default async function handler(req, res) {
  if (req.method !== 'POST' || !sameOrigin(req)) return redirect(res, FALLBACK_LINE_URL);
  const payload = readPayload(req);
  if (!validPayload(payload)) return redirect(res, FALLBACK_LINE_URL);
  const secret = String(process.env.LINE_ATTRIBUTION_SECRET || '').trim();
  if (secret.length < 32) return redirect(res, FALLBACK_LINE_URL);
  const fingerprint = createHmac('sha256', secret).update(firstHeader(req.headers?.['x-forwarded-for']) || 'unavailable').digest('hex');
  const url = process.env.LINE_ATTRIBUTION_START_URL || 'https://gopremium-platform.vercel.app/api/pm?action=line-attribution-start';
  try {
    const upstream = await fetch(url, {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'x-line-attribution-key': secret, 'x-line-source-origin': firstHeader(req.headers.origin), 'x-line-client-fingerprint': fingerprint },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(8_000),
    });
    const body = await upstream.json().catch(() => null);
    const location = body && typeof body.redirect_url === 'string' ? body.redirect_url : '';
    if (!upstream.ok || !location.startsWith('https://line.me/R/oaMessage/')) return redirect(res, FALLBACK_LINE_URL);
    return redirect(res, location);
  } catch { return redirect(res, FALLBACK_LINE_URL); }
}
