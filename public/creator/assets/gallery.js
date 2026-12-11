// Idea gallery page: category tabs (with #hash) and a keyboard friendly lightbox.
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const items = $$('.g-item'), tabs = $$('.g-tabs button'), lb = $('#g-lb');
  if (!items.length) return;
  let shown = items, cur = 0;
  const setCat = (cat, push) => {
    if (!tabs.some((t) => t.dataset.cat === cat)) cat = 'all';
    tabs.forEach((t) => t.setAttribute('aria-selected', String(t.dataset.cat === cat)));
    items.forEach((el) => { el.hidden = cat !== 'all' && el.dataset.cat !== cat; });
    shown = items.filter((el) => !el.hidden);
    if (push) history.replaceState(null, '', cat === 'all' ? location.pathname + location.search : '#' + cat);
  };
  tabs.forEach((t) => t.addEventListener('click', () => setCat(t.dataset.cat, true)));
  setCat((location.hash || '#all').slice(1), false);
  addEventListener('hashchange', () => setCat((location.hash || '#all').slice(1), false));
  if (!lb || !lb.showModal) return;
  const img = $('img', lb), cap = $('figcaption', lb);
  const show = (i) => {
    cur = (i + shown.length) % shown.length;
    const el = shown[cur];
    img.src = el.getAttribute('href'); img.alt = el.dataset.th;
    cap.textContent = el.dataset.th;
    const tag = document.createElement('i'); tag.textContent = 'ภาพจำลอง'; cap.appendChild(tag);
  };
  items.forEach((el) => el.addEventListener('click', (e) => { e.preventDefault(); show(shown.indexOf(el)); lb.showModal(); }));
  $('.g-x', lb).addEventListener('click', () => lb.close());
  $('.g-prev', lb).addEventListener('click', () => show(cur - 1));
  $('.g-next', lb).addEventListener('click', () => show(cur + 1));
  lb.addEventListener('click', (e) => { if (e.target === lb || e.target.tagName === 'FIGURE') lb.close(); });
  lb.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') show(cur - 1); if (e.key === 'ArrowRight') show(cur + 1); });
})();
