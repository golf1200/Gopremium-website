import { createHmac, timingSafeEqual } from 'node:crypto';

export const config = { api: { bodyParser: false } };
const MAX_BODY_BYTES = 128 * 1024;
function firstHeader(value) { return String(Array.isArray(value) ? value[0] : value || '').trim(); }
async function rawBody(req) {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
  if (Buffer.isBuffer(req.body)) return req.body;
  const chunks = []; let total = 0;
  for await (const chunk of req) { const buffer = Buffer.from(chunk); total += buffer.length; if (total > MAX_BODY_BYTES) throw new Error('payload_too_large'); chunks.push(buffer); }
  return Buffer.concat(chunks);
}
function signatureValid(body, signature, secret) {
  if (!signature || !secret) return false;
  const expected = createHmac('sha256', secret).update(body).digest('base64');
  const left = Buffer.from(signature); const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}
function safeEvents(parsed) {
  if (!parsed || !Array.isArray(parsed.events)) return [];
  return parsed.events.slice(0, 50).map((event) => ({
    webhookEventId: String(event.webhookEventId || '').slice(0, 128), type: String(event.type || '').slice(0, 32), timestamp: Number(event.timestamp || 0),
    isRedelivery: Boolean(event.deliveryContext && event.deliveryContext.isRedelivery), sourceType: String(event.source && event.source.type || '').slice(0, 32),
    userId: String(event.source && event.source.userId || '').slice(0, 128), messageType: String(event.message && event.message.type || '').slice(0, 32),
    messageId: String(event.message && event.message.id || '').slice(0, 128), text: String(event.message && event.message.text || '').slice(0, 2000),
  })).filter((event) => event.webhookEventId && event.type);
}
function send(res, status, body) { res.setHeader('Cache-Control', 'no-store'); return res.status(status).json(body); }
// Capture (2026-12-17): LINE allows one webhook URL per channel, so this endpoint fans the
// raw event out to the receive-only Supabase Edge Function `line-sales-inbound` as well.
// That function verifies the LINE signature itself, so the body and signature are passed
// through byte-for-byte and no extra secret is needed here. Capture is independent of the
// attribution forward below: a failure on either side must not stop the other.
const CAPTURE_URL_DEFAULT = 'https://jrutfaqhhexgojmvioyn.supabase.co/functions/v1/line-sales-inbound';
const LINE_SIGNATURE_RE = /^[A-Za-z0-9+/]{43}=$/;
async function forwardCapture(body, signature) {
  if (!LINE_SIGNATURE_RE.test(signature) || !body.length) return false;
  const url = String(process.env.LINE_CAPTURE_WEBHOOK_URL || CAPTURE_URL_DEFAULT).trim();
  if (!url || url === 'off') return false;
  try {
    const upstream = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-line-signature': signature }, body, signal: AbortSignal.timeout(6_000) });
    return upstream.ok;
  } catch { return false; }
}
async function forwardAttribution(body, signature) {
  const channelSecret = String(process.env.LINE_OA_CHANNEL_SECRET || '').trim();
  const attributionSecret = String(process.env.LINE_ATTRIBUTION_SECRET || '').trim();
  if (!channelSecret || attributionSecret.length < 32) return 503;
  if (!signatureValid(body, signature, channelSecret)) return 401;
  let parsed; try { parsed = JSON.parse(body.toString('utf8')); } catch { return 400; }
  const events = safeEvents(parsed); if (!events.length) return 200;
  const url = process.env.LINE_ATTRIBUTION_WEBHOOK_URL || 'https://gopremium-platform.vercel.app/api/pm?action=line-attribution-webhook';
  try {
    const upstream = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-line-attribution-key': attributionSecret }, body: JSON.stringify({ contractVersion: 'line-webhook-v1', events }), signal: AbortSignal.timeout(8_000) });
    return upstream.ok ? 200 : 503;
  } catch { return 503; }
}
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  let body; try { body = await rawBody(req); } catch { return send(res, 413, { ok: false }); }
  const signature = firstHeader(req.headers?.['x-line-signature']);
  const [captured, attribution] = await Promise.all([forwardCapture(body, signature), forwardAttribution(body, signature)]);
  // LINE gets 200 once the event is safely stored by either path; otherwise the
  // attribution status is returned unchanged (401 bad signature, 503 retryable, ...).
  if (attribution === 200) return send(res, 200, { ok: true });
  if (captured) return send(res, 200, { ok: true, attribution: false });
  return send(res, attribution, { ok: false });
}
