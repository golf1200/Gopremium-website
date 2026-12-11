// Catalogue page: category filter, search, and "my list" that turns picks into a LINE message.
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const items = $$('.item');
  if (!items.length) return;
  const KEY = 'gp-creator-merch-list';
  const info = new Map(items.map((el) => [el.dataset.code, { en: el.dataset.en, th: el.dataset.th, img: $('img', el).getAttribute('src') }]));
  let picked = [];
  try { picked = JSON.parse(localStorage.getItem(KEY) || '[]').filter((c) => info.has(c)); } catch (e) { picked = []; }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(picked)); } catch (e) { /* storage is optional */ } };

  // ---- filter + search
  let cat = 'all', q = '';
  const secs = $$('.cat'), none = $('#none'), chips = $$('.fchips button'), search = $('#q');
  function apply() {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    items.forEach((el) => {
      const ok = (cat === 'all' || el.dataset.cat === cat) && words.every((w) => el.dataset.q.includes(w));
      el.hidden = !ok;
      if (ok) shown++;
    });
    secs.forEach((s) => { s.hidden = !$$('.item', s).some((el) => !el.hidden); });
    none.classList.toggle('show', shown === 0);
  }
  chips.forEach((b) => b.addEventListener('click', () => {
    cat = b.dataset.cat;
    chips.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    apply();
    $('#all').scrollIntoView({ block: 'start' });
  }));
  search.addEventListener('input', () => { q = search.value; apply(); });

  // ---- my list
  const count = $('#lcount'), sheet = $('#sheet'), plist = $('#plist'), ta = $('#msg'), empty = $('#empty'), toastEl = $('#toast');
  let tt;
  function toast(t) { toastEl.textContent = t; toastEl.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => toastEl.classList.remove('show'), 2400); }
  function message() {
    const lines = picked.map((c) => `- ${c} ${info.get(c).en} (${info.get(c).th})`);
    return ['สวัสดีครับ/ค่ะ สนใจทำ Creator Merch กับ GO PREMIUM', '', 'ตัวเลือกที่สนใจ:', ...(lines.length ? lines : ['- ยังไม่ได้เลือก']), '', 'จำนวนโดยประมาณ:', 'ขนาดโดยประมาณ:', 'วันที่ต้องใช้งาน:', '', 'แนบไฟล์ลายหรือภาพร่างมาด้วย'].join('\n');
  }
  function render() {
    items.forEach((el) => {
      const on = picked.includes(el.dataset.code), b = $('.pick', el);
      b.setAttribute('aria-pressed', String(on));
      b.textContent = on ? 'เลือกแล้ว' : 'เลือกแบบนี้';
      el.classList.toggle('on', on);
    });
    count.textContent = picked.length;
    plist.textContent = '';
    picked.forEach((c) => {
      const d = info.get(c), li = document.createElement('li');
      const im = document.createElement('img'); im.src = d.img; im.alt = ''; im.width = 46; im.height = 46;
      const nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = `${c} ${d.en}`;
      const sm = document.createElement('small'); sm.textContent = d.th; nm.appendChild(sm);
      const rm = document.createElement('button'); rm.type = 'button'; rm.textContent = '×'; rm.setAttribute('aria-label', `เอา ${c} ออกจากลิสต์`);
      rm.addEventListener('click', () => toggle(c));
      li.append(im, nm, rm); plist.appendChild(li);
    });
    empty.hidden = picked.length > 0;
    ta.value = message();
  }
  function toggle(c, force) {
    const has = picked.includes(c), want = force === undefined ? !has : force;
    if (want && !has) picked.push(c);
    if (!want && has) picked = picked.filter((x) => x !== c);
    save(); render();
  }
  items.forEach((el) => $('.pick', el).addEventListener('click', () => toggle(el.dataset.code)));
  $$('.addpack').forEach((b) => b.addEventListener('click', () => {
    const codes = b.dataset.codes.split(',').filter((c) => info.has(c));
    codes.forEach((c) => toggle(c, true));
    toast(`เพิ่ม ${codes.length} รายการจากชุดนี้ลงลิสต์แล้ว`);
  }));

  let opener = null;
  function open() { opener = document.activeElement; sheet.classList.add('open'); document.body.classList.add('sheet-open'); $('#sheet-x').focus(); }
  function close() { sheet.classList.remove('open'); document.body.classList.remove('sheet-open'); if (opener) opener.focus(); }
  $('#open-list').addEventListener('click', open);
  $('#sheet-x').addEventListener('click', close);
  sheet.addEventListener('click', (e) => { if (e.target === sheet) close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sheet.classList.contains('open')) close(); });
  $('#clear').addEventListener('click', () => { picked = []; save(); render(); });
  $('#copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(ta.value); toast('คัดลอกแล้ว วางในแชต LINE ได้เลย'); }
    catch (e) { ta.focus(); ta.select(); toast('เลือกข้อความไว้ให้แล้ว กดคัดลอกจากเมนูได้เลย'); }
  });

  render(); apply();
})();
