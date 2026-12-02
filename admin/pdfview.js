// owner 2.12: a place's file (a price quote in PDF, a picture) full screen, on the computer and on the phone,
// with what was read from it (prices, conditions, summary) next to it. PDF pages are drawn by pdf.js (admin/vendor),
// because phones do not show a PDF inside a page.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = s => { const t = document.createElement('template'); t.innerHTML = s.trim(); return t.content.firstElementChild; };
const money = (n, c = 'ILS') => n == null || n === '' ? '' : Number(n).toLocaleString('he-IL') + ' ' + ({ ILS: '₪', EUR: '€', USD: '$' }[c] || '₪');
const typeOf = d => { const s = (d.name || '') + ' ' + String(d.url || '').split('?')[0] + ' ' + (d.mime || ''); return /\.pdf( |$)|application\/pdf/i.test(s) ? 'pdf' : /\.(jpe?g|png|webp)( |$)|^image\/(jpeg|png|webp)/i.test(s) ? 'img' : /\.(docx?|xlsx?|csv)( |$)/i.test(s) ? 'office' : ''; };
export const isDoc = f => !!typeOf(f) && !/(^|\s)(תמונה|image|img[-_]\d)/i.test(f.name || '') && !(typeOf(f) === 'img' && /\/hotels\/wa[-/]/.test(f.url));
let lib = null;
const pdfjs = () => lib || (lib = import('./vendor/pdf.min.mjs').then(m => { m.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href; return m; }));

export function openDoc(d) {
  const kind = typeOf(d), prices = d.prices || [], terms = d.terms || [];
  const info = d.summary || prices.length || terms.length;
  const prev = document.activeElement;
  const box = h(`<div class="dv" role="dialog" aria-modal="true" aria-label="${esc(d.name)}">
    <header class="dv__bar"><button class="dv__x" type="button" aria-label="סגירה">סגירה</button><div class="dv__t"><b>${esc(d.place || d.name)}</b><small>${esc(d.place ? d.name : '')}</small></div>
      <div class="dv__tools">${info ? '<button type="button" data-info>סיכום</button>' : ''}<button type="button" data-z="-" aria-label="להקטין">−</button><button type="button" data-z="+" aria-label="להגדיל">+</button><a href="${esc(d.url)}" target="_blank" rel="noopener">קובץ מקורי</a></div></header>
    <div class="dv__body"><div class="dv__doc" tabindex="0"><p class="dv__load">פותח את הקובץ…</p></div>
    ${info ? `<aside class="dv__side"><h2>מה כתוב בהצעה</h2>
      ${prices.length ? `<ul class="dv__prices">${prices.map(p => `<li><span>${esc([p.level, p.board].filter(Boolean).join(', ') || 'מחיר')}${p.note ? `<small>${esc(p.note)}</small>` : ''}</span><b>${esc(money(p.price, p.currency))}${p.per ? `<small>${esc(p.per)}</small>` : ''}</b></li>`).join('')}</ul>` : ''}
      ${terms.length ? `<h3>תנאים</h3><ul class="dv__terms">${terms.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      ${d.summary ? `<h3>סיכום</h3><p>${esc(d.summary)}</p>` : ''}
      <p class="dv__note">נקרא אוטומטית. לפני סיכום עם המקום, לבדוק מול הקובץ.</p></aside>` : ''}</div></div>`);
  const doc = box.querySelector('.dv__doc');
  let zoom = 1, pdf = null, gone = false, run = 0;
  const close = () => { gone = true; pdf?.destroy?.(); box.remove(); document.documentElement.classList.remove('dv-on'); removeEventListener('keydown', key); removeEventListener('resize', onSize); removeEventListener('popstate', close); prev?.focus?.(); };
  const back = () => { if (history.state?.dv) history.back(); else close(); };
  const key = e => { if (e.key === 'Escape') back(); };
  box.querySelector('.dv__x').addEventListener('click', back);
  addEventListener('keydown', key);
  history.pushState({ ...(history.state || {}), dv: 1 }, '');   // the phone's back button closes the file, not the page
  addEventListener('popstate', close);
  box.querySelector('[data-info]')?.addEventListener('click', () => box.classList.toggle('dv--info'));
  box.querySelectorAll('[data-z]').forEach(b => b.addEventListener('click', () => { zoom = Math.min(3, Math.max(.5, zoom * (b.dataset.z === '+' ? 1.25 : .8))); draw(); }));
  const bad = t => { doc.innerHTML = ''; doc.append(h(`<div class="dv__bad"><p>${t}</p><a class="btn btn--gold" href="${esc(d.url)}" target="_blank" rel="noopener">לפתוח את הקובץ</a></div>`)); };
  async function draw() {
    const me = ++run;
    if (kind === 'img') { const i = doc.querySelector('img'); if (i) i.style.width = zoom * 100 + '%'; return; }
    if (!pdf) return;
    const w = Math.min(doc.clientWidth - 24, 900) * zoom, frag = [];
    doc.innerHTML = '';
    for (let n = 1; n <= pdf.numPages; n++) { const page = await pdf.getPage(n); if (gone || me !== run) return; const v = page.getViewport({ scale: 1 }); const c = h(`<canvas style="width:${w}px;height:${Math.round(w * v.height / v.width)}px"></canvas>`); doc.append(c); frag.push([page, c, v]); }
    for (const [page, c, v] of frag) {
      if (gone || me !== run) return;
      const vp = page.getViewport({ scale: (w / v.width) * Math.min(devicePixelRatio || 1, 2) });
      c.width = vp.width; c.height = vp.height;
      await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    }
  }
  let rz = 0; const onSize = () => { clearTimeout(rz); rz = setTimeout(() => { if (!gone) draw(); }, 250); };
  addEventListener('resize', onSize);
  document.body.append(box); document.documentElement.classList.add('dv-on');
  box.querySelector('.dv__x').focus();
  (async () => {
    try {
      if (kind === 'img') { doc.innerHTML = `<img src="${esc(d.url)}" alt="${esc(d.name)}">`; return; }
      if (kind !== 'pdf') return bad('קובץ Word או Excel נפתח בתוכנה שלו.');
      if (/^https:\/\/(drive|docs)\.google\.com/.test(d.url)) return bad('הקובץ עדיין בדרייב. הרובוט מעביר אותו לכאן לבד.');
      const m = await pdfjs();
      pdf = await m.getDocument({ url: d.url, standardFontDataUrl: new URL('./vendor/standard_fonts/', import.meta.url).href, isEvalSupported: false }).promise;
      if (gone) return pdf.destroy();
      await draw();
    } catch (e) { if (!gone) bad('לא הצלחתי להציג את הקובץ כאן.'); }
  })();
}
