import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import '../public/universal-search.js';

const { parseQuery, searchProducts, searchPages, terms } = globalThis.GPUniversalSearch;
const products = [
  { sku: 'EX001', slug: 'ex001-drinkware', name: 'แก้วสแตนเลส รุ่น Ruby', cat: 'แก้ว & กระบอกน้ำ', catSlug: 'drinkware', material: 'สแตนเลส', colorNames: ['แดง'], price: 100, supplier: 'private-supplier-8675309' },
  { sku: 'EX010', name: 'แก้วน้ำ รุ่น Ocean', cat: 'แก้ว & กระบอกน้ำ', catSlug: 'drinkware', colorNames: ['น้ำเงิน'], price: 50 },
  { sku: 'NPD-0230', name: 'กระบอกน้ำ รุ่น Captain', cat: 'แก้ว & กระบอกน้ำ', catSlug: 'drinkware', colorNames: ['แดง'], price: 250 },
  { sku: 'ST001', name: 'สมุดบันทึก', cat: 'เครื่องเขียน', catSlug: 'stationery', size: 'A5', price: 90 },
];
const skus = list => list.map(p => p.sku);

test('exact, lowercase, spaced and hyphenated SKUs rank the correct product first', () => {
  for (const query of ['EX001', 'ex001', 'EX-001', 'ex 001', 'SKU: ex-001', 'ＥＸ００１']) {
    assert.equal(searchProducts(products, query)[0]?.sku, 'EX001', query);
    assert.equal(parseQuery(query, products).pmax, 0, query);
  }
  assert.equal(searchProducts(products, 'npd 0230')[0]?.sku, 'NPD-0230');
  assert.deepEqual(skus(searchProducts(products, 'EX0')), ['EX001', 'EX010']);
});

test('unknown SKUs and bare years/numbers remain searches, never price filters', () => {
  for (const query of ['EX9999', 'NPD-0230', '2027', '150', '100-300']) assert.equal(parseQuery(query, products).pmax, 0, query);
  assert.deepEqual(searchProducts(products, parseQuery('EX9999', products).q), []);
});

test('SKU labels require a delimiter and never strip ordinary words or standalone SKU', () => {
  for (const word of ['skull', 'skunk', 'SKU']) {
    assert.deepEqual(terms(word), [word.toLowerCase()]);
    assert.equal(parseQuery(word, products).q, word.toLowerCase());
  }
  const models = [{ sku: 'XX001', name: 'Skull mug' }, { sku: 'XX002', name: 'Yellow mug' }];
  assert.deepEqual(skus(searchProducts(models, 'skull')), ['XX001']);
  assert.deepEqual(searchProducts(products, 'SKU'), []);
  for (const label of ['SKU:EX001', 'SKU EX001', 'SKU#EX001']) assert.equal(searchProducts(products, label)[0]?.sku, 'EX001', label);
});

test('model digits and material/colour terms survive intent parsing', () => {
  const model = parseQuery('สมุด A5', products);
  assert.equal(model.cat, 'stationery');
  assert.equal(model.pmax, 0);
  assert.deepEqual(skus(searchProducts(products.filter(p => p.catSlug === model.cat), model.q)), ['ST001']);
  assert.deepEqual(skus(searchProducts(products, 'แก้วสีแดง')), ['EX001', 'NPD-0230']);
  assert.deepEqual(skus(searchProducts(products, 'Captain')), ['NPD-0230']);
  assert.deepEqual(skus(searchProducts(products, 'สแตนเลส')), ['EX001']);
});

test('explicit budgets and quantities retain existing gift recommendation intent', () => {
  const plan = parseQuery('ของขวัญปีใหม่สำหรับพนักงาน 300 ชิ้น งบ 150 บาท', products);
  assert.equal(plan.occ, 'newyear');
  assert.equal(plan.pmax, 150);
  assert.equal(plan.q, '');
  assert.equal(parseQuery('งบ 100-150 บาท', products).pmax, 150);
  assert.equal(parseQuery('budget 1,000 to 1,500 baht', products).pmax, 1500);
  assert.equal(parseQuery('ไม่เกิน ๑๕๐ บาท', products).pmax, 150);
  assert.equal(parseQuery('150 บาท', products).pmax, 150);
});

test('recommendation constraints preserve residual product details', () => {
  const plan = parseQuery('กระบอกน้ำสีแดง 300 ชิ้น งบ 150 บาท', products);
  assert.equal(plan.cat, 'drinkware');
  assert.equal(plan.pmax, 150);
  assert.match(plan.q, /แดง/);
  assert.deepEqual(skus(searchProducts(products.filter(p => p.catSlug === plan.cat && p.price <= plan.pmax), plan.q)), ['EX001']);
});

test('public pages and articles are searched without returning arbitrary URLs', () => {
  assert(searchPages('เทคนิคพิมพ์โลโก้').some(p => p.href === '/blog/ของพรีเมียมพิมพ์โลโก้'));
  assert(searchPages('ผลงาน').some(p => p.href === '/portfolio'));
  assert(searchPages('ร่ม', [{ href: '/category/umbrella', title: 'ร่ม', text: 'หมวดสินค้า' }]).some(p => p.href === '/category/umbrella'));
  assert(searchPages('ปีใหม่ 2027').some(p => p.href === '/blog/ของขวัญปีใหม่บริษัท-2027'));
  assert.deepEqual(searchPages('<img src=x onerror=alert(1)>'), []);
});

test('search never indexes private properties supplied alongside public fields', () => {
  assert.deepEqual(searchProducts(products, 'private-supplier-8675309'), []);
});

test('real committed public catalogue supports SKU normalization for every visible product', () => {
  const context = { window: {} };
  vm.runInNewContext(readFileSync(new URL('../public/catalogue-data.js', import.meta.url), 'utf8'), context);
  const published = context.window.GP_PRODUCTS.filter(p => p.name && p.name.trim());
  assert(published.length > 300);
  for (const product of published) {
    const query = 'SKU: ' + product.sku.toLowerCase().replaceAll('-', ' ');
    assert.equal(searchProducts(published, query)[0]?.sku, product.sku, query);
    assert.equal(parseQuery(query, published).pmax, 0, query);
  }
});
