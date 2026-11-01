import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../public/contact-line-tracking.js', import.meta.url), 'utf8');

function createHarness() {
  const storage = new Map();
  const listeners = new Map();
  const calls = [];
  const submissions = [];
  function createElement(tagName) {
    const element = {
      tagName: String(tagName).toUpperCase(),
      children: [],
      style: {},
      appendChild(child) { this.children.push(child); },
      remove() { this.removed = true; },
      submit() {
        submissions.push({
          action: this.action,
          method: this.method,
          target: this.target,
          payload: this.children.find((child) => child.name === 'payload')?.value || '',
        });
      },
    };
    return element;
  }
  const window = {
    location: { pathname: '/express', search: '?gclid=test-gclid&utm_source=google&utm_medium=cpc' },
    crypto: { randomUUID: () => '00000000-0000-4000-8000-000000000001' },
    sessionStorage: {
      getItem: (key) => storage.get(key) || null,
      setItem: (key, value) => storage.set(key, String(value)),
    },
    gtag: (...args) => calls.push(args),
  };
  const document = {
    referrer: 'https://www.google.com/search?q=ของพรีเมี่ยม',
    body: { appendChild() {} },
    createElement,
    addEventListener: (name, handler) => listeners.set(name, handler),
  };
  vm.runInNewContext(source, { window, document, Date, Math, Object, URL, URLSearchParams });
  return { window, listeners, calls, submissions };
}

function lineClick(harness) {
  harness.listeners.get('click')({
    preventDefault() {},
    target: { closest: (selector) => selector.includes('lin.ee') ? {
      href: 'https://lin.ee/z1GT1KR', id: 'hero-line', className: 'line-cta', textContent: 'LINE OA',
      getAttribute: (name) => name === 'data-line-placement' ? 'hero' : '',
    } : null },
  });
}

const firstSession = createHarness();
lineClick(firstSession);
lineClick(firstSession);

const attempts = firstSession.calls.filter((call) => call[1] === 'line_click_attempt');
const legacy = firstSession.calls.filter((call) => call[1] === 'contact_line');
assert.equal(attempts.length, 2, 'every click must emit a diagnostic line_click_attempt');
assert.equal(legacy.length, 1, 'legacy contact_line must remain once per tab during transition');
assert.equal(firstSession.submissions.length, 2, 'every click must start one attribution attempt');
assert.equal(firstSession.submissions[0].action, '/api/line-start');
assert.equal(firstSession.submissions[0].target, '_blank');
const payload = JSON.parse(firstSession.submissions[0].payload);
assert.equal(payload.contractVersion, 'line-attribution-v1');
assert.equal(payload.placement, 'hero');
assert.equal(payload.attribution.gclid, 'test-gclid');
assert.equal(payload.attribution.utm_source, 'google');
assert.equal(payload.attribution.landing_path, '/express');
assert.equal(payload.attribution.referrer_host, 'www.google.com');
assert.equal(payload.lead_id, '00000000-0000-4000-8000-000000000001');
assert.equal(legacy[0][2].dedupe_version, 'contact-line-v1-transition');

const nextSession = createHarness();
lineClick(nextSession);
assert.equal(nextSession.calls.filter((call) => call[1] === 'contact_line').length, 1, 'a new tab session must emit the transitional event once');

console.log('PASS LINE attribution: every click starts an attempt while legacy contact_line stays deduplicated');
