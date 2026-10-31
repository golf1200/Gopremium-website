import { createHmac } from 'node:crypto';
import QRCode from 'qrcode';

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
function isMobileLineClient(req) {
  return /Android|iPhone|iPad|iPod/i.test(firstHeader(req.headers?.['user-agent']));
}
function htmlEscape(value) {
  return String(value || '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}
function lineMessage(location) {
  try { return decodeURIComponent(new URL(location).search.slice(1)); } catch { return ''; }
}
function lineProfileUrl(location) {
  try {
    const match = new URL(location).pathname.match(/^\/R\/oaMessage\/([^/]+)\/?$/);
    return match ? `https://line.me/R/ti/p/${match[1]}` : FALLBACK_LINE_URL;
  } catch { return FALLBACK_LINE_URL; }
}
async function desktopHandoff(res, location) {
  const qr = await QRCode.toDataURL(location, { errorCorrectionLevel: 'M', margin: 2, width: 320 });
  const message = lineMessage(location);
  const profileUrl = lineProfileUrl(location);
  const html = `<!doctype html>
<html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>ทัก LINE GO PREMIUM</title>
<style>body{margin:0;background:#f5f6f8;color:#1a2230;font-family:Arial,"Noto Sans Thai",sans-serif}.card{box-sizing:border-box;max-width:560px;margin:40px auto;padding:32px 24px;border-radius:20px;background:#fff;box-shadow:0 14px 40px rgba(31,58,95,.12);text-align:center}h1{margin:0 0 10px;color:#1f3a5f;font-size:28px}p{line-height:1.65}.qr{width:min(320px,100%);height:auto;margin:12px auto;border:1px solid #e3e7ed;border-radius:12px}.message{margin:18px 0;padding:14px;border-radius:10px;background:#f5f6f8;word-break:break-word;text-align:left}.button{display:inline-block;margin-top:8px;padding:13px 22px;border-radius:999px;background:#06c755;color:#fff;text-decoration:none;font-weight:700}.small{color:#5b6472;font-size:14px}</style></head>
<body><main class="card"><h1>สแกนเพื่อทัก LINE</h1><p>ใช้กล้องมือถือสแกน QR ด้านล่าง ระบบจะเปิด LINE OA พร้อมข้อความอ้างอิงที่เตรียมไว้ แล้วกดส่งได้เลย</p>
<img class="qr" src="${qr}" width="320" height="320" alt="QR สำหรับเปิด LINE GO PREMIUM บนมือถือ">
${message ? `<div class="message"><strong>ข้อความอ้างอิง</strong><br>${htmlEscape(message)}</div>` : ''}
<a class="button" href="${htmlEscape(profileUrl)}">เปิดหน้า LINE OA</a><p class="small">หากเปิดจากมือถือ ระบบจะเข้าหน้าแชตโดยตรง · หน้านี้ไม่ส่งข้อความแทนคุณ</p></main></body></html>`;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Language', 'th');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  return res.status(200).end(html);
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
    if (isMobileLineClient(req)) return redirect(res, location);
    return await desktopHandoff(res, location);
  } catch { return redirect(res, FALLBACK_LINE_URL); }
}
