import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import lineStart from '../api/line-start.js';
import lineWebhook from '../api/line-webhook.js';

function responseHarness() {
  return {
    statusCode: 200,
    headers: {},
    body: undefined,
    setHeader(name, value) { this.headers[String(name).toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    end(value) { this.body = value; return this; },
  };
}

const secret = 'line-attribution-test-secret-32-characters-minimum';
const previous = {
  attribution: process.env.LINE_ATTRIBUTION_SECRET,
  channel: process.env.LINE_OA_CHANNEL_SECRET,
  fetch: globalThis.fetch,
};
process.env.LINE_ATTRIBUTION_SECRET = secret;
process.env.LINE_OA_CHANNEL_SECRET = 'line-channel-test-secret';

try {
  const startPayload = {
    contractVersion: 'line-attribution-v1',
    event_id: '00000000-0000-4000-8000-000000000001',
    lead_id: 'lead_00000001',
    clicked_at: '2026-10-31T00:00:00.000Z',
    placement: 'hero',
    attribution: {
      gclid: 'test-gclid', gbraid: '', wbraid: '', utm_source: 'google', utm_medium: 'cpc',
      utm_campaign: 'pilot', utm_content: '', utm_term: '', landing_path: '/express',
      referrer_host: 'google.com', marketing_source: 'Google Ads',
    },
  };
  const upstreamCalls = [];
  globalThis.fetch = async (url, options) => {
    upstreamCalls.push({ url, options });
    return new Response(JSON.stringify({ redirect_url: 'https://line.me/R/oaMessage/%40478ayfux/?%E0%B8%AA%E0%B8%A7%E0%B8%B1%E0%B8%AA%E0%B8%94%E0%B8%B5%20%5BGP-A1B2C3D4%5D' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  const startReq = {
    method: 'POST',
    headers: { origin: 'https://gopremium.co.th', host: 'gopremium.co.th', 'x-forwarded-for': '203.0.113.7', 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    body: { payload: JSON.stringify(startPayload) },
  };
  const startRes = responseHarness();
  await lineStart(startReq, startRes);
  assert.equal(startRes.statusCode, 200);
  assert.match(startRes.headers['content-type'], /^text\/html/);
  assert.match(startRes.body, /data:image\/png;base64,/);
  assert.match(startRes.body, /GP-A1B2C3D4/);
  assert.match(startRes.body, /https:\/\/line\.me\/R\/ti\/p\/%40478ayfux/);
  assert.equal(upstreamCalls.length, 1);
  assert.equal(upstreamCalls[0].options.headers['x-line-attribution-key'], secret);
  assert.notEqual(upstreamCalls[0].options.headers['x-line-client-fingerprint'], '203.0.113.7');
  assert.equal(JSON.parse(upstreamCalls[0].options.body).attribution.gclid, 'test-gclid');

  const mobileRes = responseHarness();
  await lineStart({ ...startReq, headers: { ...startReq.headers, 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' } }, mobileRes);
  assert.equal(mobileRes.statusCode, 303);
  assert.match(mobileRes.headers.location, /^https:\/\/line\.me\/R\/oaMessage\//);
  assert.equal(upstreamCalls.length, 2);

  const crossOriginRes = responseHarness();
  await lineStart({ ...startReq, headers: { ...startReq.headers, origin: 'https://evil.example' } }, crossOriginRes);
  assert.equal(crossOriginRes.statusCode, 303);
  assert.equal(crossOriginRes.headers.location, 'https://lin.ee/z1GT1KR');
  assert.equal(upstreamCalls.length, 2, 'cross-origin start must not reach the platform');

  const lineEvent = {
    events: [{
      webhookEventId: '01HWEBHOOK', type: 'message', timestamp: 1793404800000,
      deliveryContext: { isRedelivery: false },
      source: { type: 'user', userId: 'U0123456789' },
      message: { type: 'text', id: '123456', text: 'GP-LINE-A1B2C3D4' },
    }],
  };
  const raw = Buffer.from(JSON.stringify(lineEvent));
  const signature = createHmac('sha256', process.env.LINE_OA_CHANNEL_SECRET).update(raw).digest('base64');
  globalThis.fetch = async (url, options) => {
    upstreamCalls.push({ url, options });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const webhookRes = responseHarness();
  await lineWebhook({ method: 'POST', headers: { 'x-line-signature': signature }, rawBody: raw }, webhookRes);
  assert.equal(webhookRes.statusCode, 200);
  assert.deepEqual(webhookRes.body, { ok: true });
  const forwarded = JSON.parse(upstreamCalls.at(-1).options.body);
  assert.equal(forwarded.contractVersion, 'line-webhook-v1');
  assert.equal(forwarded.events[0].userId, 'U0123456789');
  assert.equal(forwarded.events[0].text, 'GP-LINE-A1B2C3D4');

  const badSignatureRes = responseHarness();
  await lineWebhook({ method: 'POST', headers: { 'x-line-signature': 'invalid' }, rawBody: raw }, badSignatureRes);
  assert.equal(badSignatureRes.statusCode, 401);

  console.log('PASS LINE attribution APIs: desktop QR handoff, mobile deep link, same-origin start, privacy fingerprint, signature verification, safe forwarding');
} finally {
  if (previous.attribution === undefined) delete process.env.LINE_ATTRIBUTION_SECRET;
  else process.env.LINE_ATTRIBUTION_SECRET = previous.attribution;
  if (previous.channel === undefined) delete process.env.LINE_OA_CHANNEL_SECRET;
  else process.env.LINE_OA_CHANNEL_SECRET = previous.channel;
  globalThis.fetch = previous.fetch;
}
