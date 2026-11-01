/* Public catalogue search. No network calls and no internal data sources. */
(function (root) {
  'use strict';
  const normalize = value => String(value ?? '').normalize('NFKC')
    .replace(/\u0e4d\u0e32/g, 'ำ')
    .replace(/[๐-๙]/g, digit => String(digit.charCodeAt(0) - 0x0e50))
    .replace(/[\u200b-\u200d\ufeff]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const identifier = value => normalize(value).replace(/[\s_-]/g, '');
  const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('th', { granularity: 'word' }) : null;
  function terms(value) {
    const text = normalize(value).replace(/^sku(?:\s*[:#]\s*|\s+)/i, '');
    const words = segmenter ? [...segmenter.segment(text)].filter(x => x.isWordLike).map(x => x.segment) : text.split(/[\s/,:;]+/);
    return [...new Set(words.filter(x => x && x !== 'สี'))];
  }
  // Explicit allowlist: adding a private field to an input object cannot make it searchable.
  function productText(p) {
    return normalize([p.sku, p.slug, p.name, p.cat, p.catSlug, p.features, p.material, p.size,
      ...(p.logo || []), ...(p.colorNames || []), p.shipLabel, p.moq, p.price].filter(x => x != null).join(' '));
  }
  function searchProducts(products, query) {
    const text = normalize(query).replace(/^sku(?:\s*[:#]\s*|\s+)/i, '');
    if (!text) return products.slice();
    const key = identifier(text), words = terms(text);
    return products.map((product, index) => {
      const sku = identifier(product.sku), slug = identifier(product.slug);
      const haystack = productText(product);
      const exact = sku === key || slug === key;
      const prefix = key.length >= 2 && (sku.startsWith(key) || slug.startsWith(key));
      const match = exact || prefix || (words.length > 0 && words.every(word => haystack.includes(word)));
      return { product, index, score: exact ? 100 : prefix ? 80 : haystack.includes(text) ? 60 : 40, match };
    }).filter(x => x.match).sort((a, b) => b.score - a.score || a.index - b.index).map(x => x.product);
  }
  const OCCASIONS = [
    ['newyear', /ปีใหม่|new ?year|ปลายปี|ส่งท้ายปี|สงกรานต์|ปีเก่า|เทศกาล/gi],
    ['welcome', /ต้อนรับ(?:พนักงานใหม่)?|พนักงานใหม่|onboard(?:ing)?|welcome|วันแรก|เวลคัม|first ?day/gi],
    ['vip', /\bvip\b|ผู้บริหาร|ลูกค้าคนสำคัญ|ลูกค้าพิเศษ|คู่ค้า|exclusive|หรู|พรีเมียมสุด|ระดับสูง/gi],
    ['event', /อีเวนต์|สัมมนา|event|ออกบูธ|บูธ|แจกงาน|งานแสดง|ประชุม|expo|งานแฟร์|ออกงาน|seminar/gi],
    ['eco', /รักษ์โลก|eco|esg|ยั่งยืน|green|รีไซเคิล|สิ่งแวดล้อม|recycle|ใส่ใจโลก/gi],
    ['milestone', /ครบรอบ|milestone|รางวัล|เกษียณ|ความสำเร็จ|ฉลอง|anniversary|ที่ระลึกบริษัท/gi],
  ];
  const CATEGORIES = [
    ['luggage', /กระเป๋าเดินทาง|ล้อลาก|\bluggage\b|\btrolley\b/gi],
    ['packaging', /กล่องของขวัญ|บรรจุภัณฑ์|แพ็กเกจ|ริบบิ้น|ถุงกระดาษ|ถุงของขวัญ|\bpackaging\b/gi],
    ['kitchen', /กล่องข้าว|กล่องอาหาร|ปิ่นโต|ช้อน|ส้อม|จาน|ชาม|เขียง|ครัว|lunch ?box|\bkitchen\b/gi],
    ['scent', /น้ำหอม|เทียนหอม|อโรม่า|ก้านหอม|\bdiffuser\b|\bcandle\b/gi],
    ['drinkware', /กระบอกน้ำ|แก้วน้ำ|กระบอก|แก้ว|กระติก|ขวดน้ำ|เครื่องดื่ม|\btumbler\b|\bflask\b|\bmug\b/gi],
    ['powerbank', /พาวเวอร์แบง[กค]์?|พาวเวอร์|power ?bank|แบตสำรอง|ที่ชาร์จ/gi],
    ['fan', /พัดลม(?:พกพา)?|\bfan\b/gi], ['umbrella', /ร่ม|\bumbrella\b/gi],
    ['stationery', /ปากกา|สมุด|เครื่องเขียน|โน้ต|ดินสอ|แฟ้ม|post ?it|\bnote(?:book)?\b|\bpen\b/gi],
    ['souvenir', /ของชำร่วย|ของที่ระลึก|พวงกุญแจ|\bkeychain\b|เหรียญ|โล่|แม่เหล็ก|\bmagnet\b/gi],
    ['pet', /สัตว์เลี้ยง|สุนัข|หมา|แมว|\bpet\b/gi], ['baby-kid', /เด็ก|ทารก|\bbaby\b|\bkid\b/gi],
    ['hat', /หมวก|\bcap\b|บักเก็ต/gi],
    ['garment', /เสื้อ|\bpolo\b|ยูนิฟอร์ม|แจ็กเก็ต|ฮู้ด|t-?shirt|ทีเชิ้ต|\bgarment\b/gi],
    ['bags', /กระเป๋า|เป้|ถุงผ้า|ถุง|\btote\b|\bbag\b/gi],
    ['giftset', /กิฟต์เซ็ต|กิ๊ฟเซ็ต|กิฟท์เซ็ต|gift ?set|ชุดของขวัญ/gi],
    ['lifestyle', /ไลฟ์สไตล์|ของใช้|ผ้าขนหนู|หมอน|\blifestyle\b/gi],
  ];
  function parseQuery(query, products) {
    const original = normalize(query), plain = original.replace(/^sku(?:\s*[:#]\s*|\s+)/i, '');
    const plan = { cat: 'all', occ: 'all', tier: 'all', pmax: 0, q: plain };
    // SKU/model numbers must never become prices. This also preserves unknown SKUs as no-result searches.
    const prefixes = [...new Set(products.map(p => normalize(p.sku).match(/^[a-z]+/)?.[0]).filter(Boolean))];
    const compact = identifier(plain);
    if (products.some(p => normalize(p.name) === plain || identifier(p.sku) === compact || identifier(p.slug) === compact)) return plan;
    if (prefixes.some(prefix => compact.startsWith(prefix) && /^\d/.test(compact.slice(prefix.length))) && /^[a-z\d\s_-]+$/i.test(plain)) return plan;
    let rest = original;
    const amount = '(\\d[\\d,]*(?:\\.\\d+)?)';
    const range = amount + '(?:\\s*(?:-|–|ถึง|to)\\s*' + amount + ')?';
    const budgetPatterns = [
      new RegExp('(?:งบ(?:ประมาณ)?|ไม่เกิน|budget|ราคา|฿)\\s*(?:ต่อ(?:ชิ้น|คน)\\s*)?' + range + '\\s*(?:บาท|baht|฿)?', 'i'),
      new RegExp(range + '\\s*(?:บาท|baht|฿)', 'i'),
    ];
    for (const pattern of budgetPatterns) {
      const match = rest.match(pattern);
      if (!match) continue;
      const value = Math.max(...match.slice(1).filter(Boolean).map(x => Number(x.replace(/,/g, ''))));
      if (value > 0 && value < 100000) { plan.pmax = value; rest = rest.replace(match[0], ' '); }
      break;
    }
    if (!plan.pmax && /งบน้อย|ประหยัด|ราคาถูก|ถูก ๆ|ถูกๆ/.test(rest)) {
      plan.tier = 'value'; rest = rest.replace(/งบน้อย|ประหยัด|ราคาถูก|ถูก ๆ|ถูกๆ/g, ' ');
    }
    for (const [key, pattern] of OCCASIONS) {
      pattern.lastIndex = 0;
      if (pattern.test(rest)) { plan.occ = key; rest = rest.replace(pattern, ' '); break; }
    }
    for (const [key, pattern] of CATEGORIES) {
      pattern.lastIndex = 0;
      if (products.some(p => p.catSlug === key) && pattern.test(rest)) { plan.cat = key; rest = rest.replace(pattern, ' '); break; }
    }
    rest = rest.replace(/\d[\d,]*\s*(?:คน|ชิ้น|อัน|ใบ|เซ็ต|กล่อง|ท่าน|ออเดอร์|pieces?|pcs)/gi, ' ');
    // Remove brief scaffolding only when an actual recommendation constraint was identified.
    if (plan.occ !== 'all' || plan.pmax || plan.tier !== 'all') rest = rest.replace(/ของขวัญ|ของแจก|ของพรีเมียม|สำหรับ|พนักงาน|ลูกค้า|องค์กร|บริษัท|จำนวนมาก|จำนวน|ดูพรีเมียม|คุมงบได้|ต้องการ|แนะนำ|ค้นหา/g, ' ');
    plan.q = rest.replace(/[\s/,;]+/g, ' ').trim();
    return plan;
  }
  // Metadata of existing public routes only. Catalogue taxonomy is supplied by the public shell.
  const PAGES = [
    { href: '/', title: 'หน้าแรก GO PREMIUM', text: 'ของพรีเมียมพิมพ์โลโก้ ของขวัญองค์กร' },
    { href: '/products', title: 'สินค้าทั้งหมด', text: 'แคตตาล็อกสินค้า SKU ของพรีเมียม' },
    { href: '/express', title: 'สินค้าส่งด่วน', text: 'งานด่วน ของพร้อมส่ง ระยะเวลาส่ง MOQ' },
    { href: '/exclusive', title: 'Exclusive', text: 'ของพรีเมียมพิเศษ ดีไซน์ สั่งผลิต' },
    { href: '/portfolio', title: 'ผลงานของเรา', text: 'ตัวอย่างสินค้าจริง โลโก้ลูกค้า Mockup วิดีโอเครื่องพิมพ์' },
    { href: '/about', title: 'เกี่ยวกับเรา', text: 'เรื่องราวแบรนด์ GO PREMIUM Passion Grow Trading บริษัท ติดต่อ' },
    { href: '/quote', title: 'ขอใบเสนอราคา', text: 'สอบถามราคา ปรึกษา ส่งบรีฟ จำนวน งบ' },
    { href: '/privacy', title: 'นโยบายความเป็นส่วนตัว', text: 'ข้อมูลส่วนบุคคล สิทธิ RFQ PDPA' },
    { href: '/blog', title: 'บทความ & ไอเดีย', text: 'ความรู้ เทคนิค ไอเดียของขวัญองค์กร' },
    ...[
      ['ของขวัญปีใหม่บริษัท-2027', 'ของขวัญปีใหม่บริษัท 2027: สั่งล่วงหน้ากี่วันถึงทัน'],
      ['ของขวัญปีใหม่องค์กร-2026', 'ของขวัญปีใหม่องค์กร 2026: คู่มือเลือกของพรีเมียมให้พนักงานและลูกค้า'],
      ['ของพรีเมียมพิมพ์โลโก้', 'ของพรีเมียมพิมพ์โลโก้: เลือกเทคนิคสกรีน เลเซอร์ ปัก หรือ UV'],
      ['ของขวัญองค์กรตามงบประมาณ', 'จัดของขวัญองค์กรตามงบประมาณ'],
      ['ของพรีเมียมรักษ์โลก', 'ของพรีเมียมรักษ์โลก ESG และวัสดุรีไซเคิล'],
      ['ของชำร่วยงานอีเวนต์องค์กร', 'ของชำร่วยงานอีเวนต์องค์กรและงานสัมมนา'],
      ['ของขวัญองค์กรด่วน', 'ของขวัญองค์กรด่วน'],
    ].map(([slug, title]) => ({ href: '/blog/' + slug, title, text: slug.replaceAll('-', ' ') })),
  ];
  function searchPages(query, extraPages = []) {
    const words = terms(query);
    if (!words.length) return [];
    return [...PAGES, ...extraPages].filter(page => {
      const text = normalize(page.title + ' ' + (page.text || '') + ' ' + page.href);
      return words.every(word => text.includes(word));
    });
  }
  root.GPUniversalSearch = Object.freeze({ normalize, terms, parseQuery, searchProducts, searchPages });
})(globalThis);
