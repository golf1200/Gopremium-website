import { chromium } from 'playwright';

const base = process.env.BASE || 'http://127.0.0.1:5175';
const browser = await chromium.launch();

try {
  const context = await browser.newContext();
  await context.route('**/googletagmanager.com/**', (route) => route.fulfill({
    status: 200,
    contentType: 'text/javascript',
    body: '',
  }));

  const page = await context.newPage();
  await page.goto(`${base}/`, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => {
    sessionStorage.clear();
    window.__contactLineCalls = [];
    window.__lineStartSubmissions = [];
    window.gtag = (...args) => window.__contactLineCalls.push(args);
    HTMLFormElement.prototype.submit = function submit() {
      if (this.action.endsWith('/api/line-start')) {
        window.__lineStartSubmissions.push(new FormData(this).get('payload'));
        return;
      }
      throw new Error(`Unexpected form submission to ${this.action}`);
    };
  });

  const lineLinks = page.locator('a[href*="lin.ee"]');
  const linkCount = await lineLinks.count();
  if (linkCount < 1) throw new Error('No LINE link was found on the homepage');

  await lineLinks.first().click();
  await lineLinks.first().click();

  const result = await page.evaluate(() => ({
    attempts: window.__contactLineCalls.filter((args) => args[0] === 'event' && args[1] === 'line_click_attempt'),
    legacy: window.__contactLineCalls.filter((args) => args[0] === 'event' && args[1] === 'contact_line'),
    submissions: window.__lineStartSubmissions,
    sent: sessionStorage.getItem('gp_contact_line_sent_v1'),
    leadId: sessionStorage.getItem('gp_lead_id_v1'),
  }));

  if (result.attempts.length !== 2 || result.legacy.length !== 1 || result.submissions.length !== 2) {
    throw new Error(`Expected two line_click_attempt and one legacy contact_line; received ${result.attempts.length}/${result.legacy.length}`);
  }
  if (result.sent !== '1' || !result.leadId) {
    throw new Error('Transitional dedupe state or correlation lead_id was not persisted');
  }

  const payload = result.attempts[0][2];
  if (payload.measurement_stage !== 'outbound_click') throw new Error('line_click_attempt payload is missing measurement metadata');

  console.log(`PASS browser LINE tracking: ${linkCount} LINE link(s), two attempts, one transitional event`);
} finally {
  await browser.close();
}
