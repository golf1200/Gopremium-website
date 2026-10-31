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
export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { ok: false });
  const channelSecret = String(process.env.LINE_OA_CHANNEL_SECRET || '').trim();
  const attributionSecret = String(process.env.LINE_ATTRIBUTION_SECRET || '').trim();
  if (!channelSecret || attributionSecret.length < 32) return send(res, 503, { ok: false });
  let body; try { body = await rawBody(req); } catch { return send(res, 413, { ok: false }); }
  if (!signatureValid(body, firstHeader(req.headers?.['x-line-signature']), channelSecret)) return send(res, 401, { ok: false });
  let parsed; try { parsed = JSON.parse(body.toString('utf8')); } catch { return send(res, 400, { ok: false }); }
  const events = safeEvents(parsed); if (!events.length) return send(res, 200, { ok: true });
  const url = process.env.LINE_ATTRIBUTION_WEBHOOK_URL || 'https://gopremium-platform.vercel.app/api/pm?action=line-attribution-webhook';
  try {
    const upstream = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-line-attribution-key': attributionSecret }, body: JSON.stringify({ contractVersion: 'line-webhook-v1', events }), signal: AbortSignal.timeout(8_000) });
    if (!upstream.ok) return send(res, 503, { ok: false });
    return send(res, 200, { ok: true });
  } catch { return send(res, 503, { ok: false }); }
}
