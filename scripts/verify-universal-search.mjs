// Local-only browser regression. Serves the production public shell without live master sync.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { chromium } from 'playwright';

const root = path.resolve('public');
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const server = http.createServer((req, res) => {
  const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  let file = path.resolve(root, '.' + pathname);
  if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (pathname === '/' || (!path.extname(pathname) && !fs.existsSync(file))) file = path.join(root, 'v2.html');
  if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const context = await browser.newContext();
const errors = [];
const data = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'catalogue-data.js'), 'utf8'), data);
const products = data.window.GP_PRODUCTS.filter(p => p.name && p.name.trim());
const screenshotDir = process.env.SEARCH_SCREENSHOT_DIR ? path.resolve(process.env.SEARCH_SCREENSHOT_DIR) : '';
if (screenshotDir) fs.mkdirSync(screenshotDir, { recursive: true });
// No test may submit a real RFQ, analytics event, or other outgoing request.
await context.route('**/*', route => {
  const url = new URL(route.request().url());
  if (url.origin !== base || url.pathname.startsWith('/api/') || url.pathname.startsWith('/_vercel/')) {
    return route.fulfill({ status: 200, contentType: 'text/javascript', body: '' });
  }
  return route.continue();
});
const page = await context.newPage();
page.on('pageerror', error => errors.push(error.message));
page.on('dialog', dialog => { errors.push('Unexpected dialog: ' + dialog.message()); void dialog.dismiss(); });
const results = [];
const verify = async (name, action) => { await action(); results.push(name); console.log('PASS ' + name); };
const count = () => page.locator('#grid .pcard').count();
async function search(query, method = 'enter') {
  await page.locator('#aifq').fill(query);
  if (method === 'click') await page.locator('.ai-hero-input button').click();
  else await page.locator('#aifq').press('Enter');
}
try {
  await page.goto(base + '/products', { waitUntil: 'networkidle' });
  await verify('initial catalogue exposes only current named public products', async () => assert.equal(await count(), products.length));
  await verify('Enter searches an exact SKU and ranks its real product', async () => {
    await search('EX001');
    assert.equal(await count(), 1);
    assert.match(await page.locator('#grid .pcard').getAttribute('href'), /ex001/i);
    assert(!((await page.locator('#afchips').innerText()).includes('งบไม่เกิน')));
  });
  await verify('button supports case, spaces and SKU label normalization', async () => {
    await search('SKU: ex 001', 'click');
    assert.equal(await count(), 1);
  });
  await verify('refresh restores the visible query and result', async () => {
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.locator('#aifq').inputValue(), 'SKU: ex 001');
    assert.equal(await count(), 1);
  });
  await verify('unknown SKU produces zero results rather than a price filter', async () => {
    await search('EX9999');
    assert.equal(await count(), 0);
    assert(await page.locator('#empty').isVisible());
    assert(!((await page.locator('#afchips').innerText()).includes('งบไม่เกิน')));
  });
  await verify('model A5 remains a text search', async () => {
    await search('A5');
    assert((await count()) > 0);
    assert(!((await page.locator('#afchips').innerText()).includes('งบไม่เกิน')));
  });
  await verify('article results navigate to existing public content and back', async () => {
    await search('เทคนิคพิมพ์โลโก้');
    const article = page.locator('#siteSearchResults a[href="/blog/ของพรีเมียมพิมพ์โลโก้"]');
    assert(await article.isVisible());
    await article.click();
    await page.waitForURL('**/blog/**');
    assert.match(await page.locator('h1').innerText(), /พิมพ์โลโก้/);
    await page.goBack({ waitUntil: 'networkidle' });
    assert.equal(await page.locator('#aifq').inputValue(), 'เทคนิคพิมพ์โลโก้');
    assert(await page.locator('#siteSearchResults').isVisible());
  });
  await verify('existing example still applies explicit budget and occasion', async () => {
    await page.locator('.ai-hero-ex button').first().click();
    const chips = await page.locator('#afchips').innerText();
    assert.match(chips, /ปีใหม่/);
    assert.match(chips, /150/);
    assert((await count()) > 0);
  });
  await verify('removing a recommendation chip survives refresh without reapplying it', async () => {
    await search('งบ 150 บาท');
    await page.locator('[data-clr="pmax"]').click();
    assert.equal(await count(), products.length);
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await count(), products.length);
    assert(!((await page.locator('#afchips').innerText()).includes('งบไม่เกิน')));
  });
  await verify('manual category and sort survive refresh alongside a query', async () => {
    await search('A5');
    await page.locator('#catFilter [data-cat="stationery"]').click();
    await page.locator('#sort').selectOption('name');
    const before = await count();
    assert(before > 0);
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await count(), before);
    assert.equal(await page.locator('#sort').inputValue(), 'name');
    assert(await page.locator('#catFilter [data-cat="stationery"]').evaluate(el => el.classList.contains('on')));
  });
  await verify('untrusted query remains escaped text', async () => {
    const query = '\"><img data-search-xss src=x onerror=alert(1)>';
    await search(query);
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.locator('#aifq').inputValue(), query);
    assert.equal(await page.locator('[data-search-xss]').count(), 0);
  });
  await verify('blank submission clears query and restores all products', async () => {
    await search('');
    assert.equal(await count(), products.length);
    assert.equal(new URL(page.url()).searchParams.get('q'), null);
  });
  await verify('homepage uses the same universal SKU search', async () => {
    await page.goto(base + '/', { waitUntil: 'networkidle' });
    await page.locator('#aiq').fill('DW001');
    await page.locator('#aiq').press('Enter');
    await page.waitForURL('**/products?q=DW001');
    await page.locator('#grid .pcard').first().waitFor();
    assert.equal(await count(), 1);
    assert.match(await page.locator('#grid .pcard').getAttribute('href'), /dw001/i);
  });
  await verify('mobile search supports SKU Enter and visible controls', async () => {
    if (screenshotDir) {
      await page.setViewportSize({ width: 1440, height: 1000 });
      await search('EX001');
      await page.screenshot({ path: path.join(screenshotDir, 'website-search-desktop.png'), fullPage: true });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await search('EX001');
    assert.equal(await count(), 1);
    const button = await page.locator('.ai-hero-input button').boundingBox();
    assert(button && button.x >= 0 && button.x + button.width <= 390);
    if (screenshotDir) await page.screenshot({ path: path.join(screenshotDir, 'website-search-mobile.png'), fullPage: true });
  });
  assert.deepEqual(errors, []);
  console.log(`PASS ${results.length} browser checks; ${products.length} public products; no page errors`);
} finally {
  await context.close();
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
