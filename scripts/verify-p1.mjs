// P1 verification for the production v2 homepage: canonical domain + GA4 plumbing.
// Run after build against a Vite preview server on BASE.
import { chromium } from 'playwright';
import { site, gaId } from '../src/config.js';

const BASE = process.env.BASE || 'http://localhost:5175';
const HOME_URL = process.env.HOME_URL || `${BASE}/`;
const appUrl = new URL(HOME_URL);
if (!['localhost', '127.0.0.1', '[::1]'].includes(appUrl.hostname)) throw new Error('P1 verification requires a local preview URL; all services are mocked.');
const results = [];
const ok = (name, pass, detail = '') => results.push({ name, pass: Boolean(pass), detail });
const fixture = {
  name: 'Playwright P1', company: 'GO PREMIUM QA', email: ' QA@Example.com ',
  phone: '081-234-5678', normalizedEmail: 'qa@example.com', normalizedPhone: '+66812345678', clickId: 'qa-click',
};
const protectedKeys = new Set([
  'gclid', 'gbraid', 'wbraid', 'dclid', 'msclkid', 'fbclid',
  'email', 'emailaddress', 'phone', 'phonenumber', 'telephone', 'contact', 'contactname',
  'company', 'companyname', 'name', 'fullname', 'firstname', 'lastname', 'userdata',
]);
const protectedValues = [fixture.name, fixture.company, fixture.normalizedEmail, fixture.phone,
  fixture.phone.replace(/\D/g, ''), fixture.normalizedPhone, fixture.clickId].map(value => value.toLowerCase());
const isUserData = call => call[0] === 'set' && call[1] === 'user_data';

function ordinaryAnalyticsViolations(calls) {
  const violations = [];
  function inspect(value, path) {
    if (value && typeof value === 'object') {
      for (const [key, child] of Object.entries(value)) {
        if (protectedKeys.has(key.toLowerCase().replace(/[^a-z0-9]/g, ''))) violations.push(`${path}.${key}: protected key`);
        inspect(child, `${path}.${key}`);
      }
    } else if (typeof value === 'string') {
      let text = value.toLowerCase();
      try { text += ` ${decodeURIComponent(value).toLowerCase()}`; } catch {}
      if (protectedValues.some(protectedValue => text.includes(protectedValue))) violations.push(`${path}: protected fixture value`);
    }
  }
  calls.forEach((call, index) => {
    // Only this exact command has a separate, strictly validated contact-data contract below.
    if (!isUserData(call)) inspect(call, `call[${index}]`);
  });
  return violations;
}

function validUserData(call) {
  // Google documents this dedicated channel; it is not an ordinary GA4 event/config parameter.
  // https://support.google.com/google-ads/answer/11021502?hl=en
  // https://support.google.com/google-ads/answer/13262500?hl=en
  const data = call[2];
  return isUserData(call) && call.length === 3 && data && typeof data === 'object' && !Array.isArray(data)
    && Object.keys(data).sort().join(',') === 'email,phone_number'
    && data.email === fixture.normalizedEmail && data.phone_number === fixture.normalizedPhone;
}

const browser = await chromium.launch();
const context = await browser.newContext({ serviceWorkers: 'block' });
await context.addInitScript(() => {
  window.__events = [];
  window.dataLayer = [];
  const originalPush = window.dataLayer.push.bind(window.dataLayer);
  window.dataLayer.push = function (...items) {
    for (const item of items) window.__events.push(Array.from(item));
    return originalPush(...items);
  };
  window.gtag = (...args) => window.__events.push(args);
});
const appOrigin = appUrl.origin;
const mockedRequests = [];
await context.route('**/*', (route) => {
  const url = new URL(route.request().url());
  if (url.origin === appOrigin && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/_vercel/')) return route.continue();
  mockedRequests.push(`${url.origin}${url.pathname}`);
  return route.fulfill({ status: 200, contentType: route.request().resourceType() === 'stylesheet' ? 'text/css' : 'text/javascript', body: '' });
});
let submittedPayload = null;
let formspreeHits = 0;
await context.route('**/api/rfq', async (route) => {
  submittedPayload = route.request().postDataJSON();
  await route.fulfill({
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify({ ok: true, status: 'completed', submission_id: submittedPayload.submission_id, rfq_id: '7feee989-b36b-4893-bdec-72955fca398b' }),
  });
});
await context.route('**/formspree.io/**', (route) => { formspreeHits++; return route.abort(); });

const page = await context.newPage();
const consoleErrors = [];
page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });
page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message}`));

const trackedHome = new URL(HOME_URL);
trackedHome.searchParams.set('gclid', fixture.clickId);
trackedHome.searchParams.set('utm_source', 'google');
trackedHome.searchParams.set('utm_medium', 'cpc');
await page.goto(trackedHome.href, { waitUntil: 'networkidle' });
const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
ok('1a. canonical follows config.siteUrl', canonical === site.siteUrl || canonical === `${site.siteUrl}/`, `canonical=${canonical}`);
const ogUrl = await page.locator('meta[property="og:url"]').getAttribute('content');
ok('1b. og:url follows config.siteUrl', ogUrl === `${site.siteUrl}/`, `og:url=${ogUrl}`);
ok('1c. no unreplaced __SITE_URL__ tokens', !(await page.content()).includes('__SITE_URL__'));

const gaScripts = await page.locator('script[src*="googletagmanager.com/gtag"]').count();
ok('2a. GA script presence follows gaId', gaId ? gaScripts > 0 : gaScripts === 0, `gaId="${gaId}" scripts=${gaScripts}`);
const initialEvents = await page.evaluate(() => window.__events);

await page.evaluate(() => { window.__events = []; });
const lineLink = page.locator('a.line-fab[href*="lin.ee"]').first();
ok('2b. v2 LINE floating CTA exists', await lineLink.count() === 1);
if (await lineLink.count()) {
  await lineLink.evaluate((element) => element.addEventListener('click', (event) => event.preventDefault(), { once: true }));
  await lineLink.click({ force: true });
}
await page.waitForTimeout(100);
let events = await page.evaluate(() => window.__events);
const lineEvents = events;
const lineEvent = events.find((event) => event[0] === 'event' && event[1] === 'contact_line');
ok('2c. LINE click fires contact_line', Boolean(lineEvent), JSON.stringify(lineEvent?.[2] || null));

await page.evaluate(() => { window.__events = []; });
await page.locator('#qf-name').fill(fixture.name);
await page.locator('#qf-email').fill(fixture.email);
await page.locator('#qf-phone').fill(fixture.phone);
await page.locator('#qf-company').fill(fixture.company);
await page.locator('#qf-qty').fill('200');
await page.locator('#qf-date').fill('2026-09-30');
await page.locator('#qf-budget').fill('300');
await page.locator('#qf-consent').check();
await page.locator('#quoteForm button[type="submit"]').click();
await page.waitForTimeout(500);
events = await page.evaluate(() => window.__events);
const leadEvent = events.find((event) => event[0] === 'event' && event[1] === 'generate_lead');
ok('3a. successful v2 RFQ fires generate_lead', Boolean(leadEvent), JSON.stringify(leadEvent?.[2] || null));
ok('3b. generate_lead tags source=v2_quote_form', leadEvent?.[2]?.source === 'v2_quote_form');
ok('3c. generate_lead carries a non-PII first landing path', leadEvent?.[2]?.landing_path === trackedHome.pathname);
const qualifiedEvent = events.find((event) => event[0] === 'event' && event[1] === 'qualified_rfq');
ok('3d. completed qualified form fires qualified_rfq', Boolean(qualifiedEvent), JSON.stringify(qualifiedEvent?.[2] || null));
ok('3e. click ID stays in protected RFQ payload', submittedPayload?.attribution?.gclid === fixture.clickId);
const allCalls = [...initialEvents, ...lineEvents, ...events];
const ordinaryViolations = ordinaryAnalyticsViolations(allCalls);
ok('3f. click IDs and contact/company/name stay out of ordinary analytics params', ordinaryViolations.length === 0, ordinaryViolations.join(' | '));
ok('3g. browser does not call Formspree directly', formspreeHits === 0, `hits=${formspreeHits}`);
const userDataCalls = allCalls.filter(isUserData);
ok('3h. enhanced conversion user_data contains only normalized fixture contacts', userDataCalls.length === 1 && userDataCalls.every(validUserData), `calls=${userDataCalls.length}`);
const contaminatedCalls = [
  ['event', 'generate_lead', { attribution: { gclid: fixture.clickId } }],
  ['event', 'generate_lead', { label: fixture.name }],
  ['event', 'generate_lead', { label: fixture.company }],
  ['event', 'generate_lead', { label: fixture.normalizedEmail }],
  ['event', 'generate_lead', { label: fixture.normalizedPhone }],
  ['event', 'generate_lead', { user_data: { email: fixture.normalizedEmail } }],
  ['config', 'G-QA', { contact: { phone_number: fixture.normalizedPhone } }],
  ['config', 'G-QA', { company_name: 'an unexpected company' }],
  ['set', { email: 'unexpected@example.net' }],
];
const cleanControl = ['event', 'generate_lead', { source: 'v2_quote_form', qty: 200 }];
ok('3i. privacy guard rejects contaminated event/config/set params', ordinaryAnalyticsViolations([cleanControl]).length === 0
  && contaminatedCalls.every(call => ordinaryAnalyticsViolations([cleanControl, call]).length > 0), `negative controls=${contaminatedCalls.length}`);
const expectedUserData = { email: fixture.normalizedEmail, phone_number: fixture.normalizedPhone };
const invalidUserData = [
  { ...expectedUserData, company: fixture.company },
  { ...expectedUserData, gclid: fixture.clickId },
  { ...expectedUserData, email: fixture.email },
  { ...expectedUserData, phone_number: fixture.phone },
  { ...expectedUserData, email: 'unexpected@example.net' },
];
ok('3j. user_data guard rejects extra keys and unnormalized/unexpected contacts', validUserData(['set', 'user_data', expectedUserData])
  && invalidUserData.every(data => !validUserData(['set', 'user_data', data])), `negative controls=${invalidUserData.length}`);
ok('3k. external services are mocked', mockedRequests.length > 0, `mocked=${mockedRequests.length}`);
ok('4. no console errors / page exceptions', consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' | '));

await browser.close();

let passed = 0;
console.log('\n================ P1 V2 VERIFICATION ================');
for (const result of results) {
  console.log(`${result.pass ? 'PASS' : 'FAIL'}  ${result.name}${result.detail ? `  — ${result.detail}` : ''}`);
  if (result.pass) passed++;
}
console.log('----------------------------------------------------');
console.log(`${passed}/${results.length} checks passed`);
console.log('====================================================\n');
process.exit(passed === results.length ? 0 : 1);
