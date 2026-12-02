// "דואר נכנס" (owner 2.12, server: api/_inbox.js): every mail and file from places. Sure → already in the card.
// Not sure → here, with a guess: one press to confirm, or pick another place / open a new card / not related.
import { openDoc, isDoc } from './pdfview.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const h = s => { const t = document.createElement('template'); t.innerHTML = s.trim(); return t.content.firstElementChild; };
const when = iso => (iso ? new Date(iso).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const who = f => String(f || '').replace(/<[^>]*>/, '').replace(/"/g, '').trim() || String(f || '');
const safe = u => /^https:\/\//i.test(String(u || ''));
let ctx = null, data = null, tab = '', query = '', openId = null, pickId = null, shown = 40;

async function api(method, qs = '', body) {
  const r = await fetch('/api/hotels' + qs, { method, cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) { ctx.toast('פג תוקף הכניסה. היכנסו שוב', 'err'); ctx.showLogin(); throw new Error('login'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || String(r.status));
  return j;
}
const fail = e => { if (e.message !== 'login') ctx.toast(({ name: 'כותבים את שם המקום ובוחרים אירוע', cards: 'הכרטיס כבר לא קיים. בוחרים אחר' })[e.message] || 'משהו השתבש. נסו שוב', 'err'); };
const load = async () => { data = await api('GET', '?inbox=1'); };

const TABS = [['wait', 'מחכים לך'], ['filed', 'נכנסו לכרטיס'], ['skip', 'לא קשור']];
const inTab = (x, t) => (t === 'wait' ? x.state === 'ask' || x.state === 'new' : x.state === t);

export async function mailinPage(pg, c) {
  ctx = c;
  if (!data) pg.append(h('<p class="hint">טוען…</p>'));
  try { await load(); } catch (e) { pg.innerHTML = ''; return fail(e); }
  if (!tab) tab = data.items.some(x => inTab(x, 'wait')) ? 'wait' : 'filed';
  draw(pg);
}
function draw(pg) {
  pg.innerHTML = '';
  const n = t => data.items.filter(x => inTab(x, t)).length;
  const bar = h(`<div class="mi-bar"><div class="mi-tabs" role="tablist">${TABS.map(([k, t]) => `<button type="button" role="tab" aria-selected="${tab === k}" data-t="${k}">${t}<span>${n(k)}</span></button>`).join('')}</div>
    <input class="input" type="search" placeholder="חיפוש: מקום, שולח, נושא" aria-label="חיפוש בדואר" value="${esc(query)}"></div>`);
  bar.querySelectorAll('[data-t]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.t; openId = pickId = null; shown = 40; draw(pg); }));
  const list = h('<div class="mi-list"></div>');
  bar.querySelector('input').addEventListener('input', e => { query = e.target.value; rows(pg, list); });
  pg.append(bar, list);
  pg.append(h(`<p class="hint mi-foot">${data.ping ? 'הרובוט בדק לאחרונה: ' + when(data.ping) + '. ' : ''}הוא בודק לבד כל כ-5 דקות.</p>`));
  rows(pg, list);
}
function rows(pg, list) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const pool = words.length ? data.items : data.items.filter(x => inTab(x, tab));   // a search looks everywhere
  const all = pool.filter(x => words.every(w => [x.from, x.subject, x.snip, x.sum, x.guess?.name, ...(x.cards || []).map(c => c.name + ' ' + c.title), ...(x.files || []).map(f => f.name)].join(' ').toLowerCase().includes(w)));
  list.innerHTML = '';
  if (!all.length) list.append(h(`<div class="card mi-empty"><p>${words.length ? 'לא נמצא.' : tab === 'wait' ? 'אין כרגע מייל שמחכה להחלטה שלך.' : tab === 'filed' ? 'עוד לא נכנסו מיילים.' : 'אין מיילים שסומנו כלא קשורים.'}</p></div>`));
  if (tab === 'skip' && !words.length && all.length) {
    const c = h('<div class="mi-clean"><p>מה שכאן לא קשור לאירועים. אפשר למחוק הכול כדי לפנות מקום.</p><button class="btn btn--danger btn--sm" type="button"></button></div>'), b = c.lastElementChild;
    b.textContent = all.length === 1 ? 'למחוק את המייל' : 'למחוק את כל ' + all.length + ' המיילים';
    b.addEventListener('click', async () => {
      if (!confirm('למחוק את כל ' + all.length + ' המיילים שסומנו "לא קשור", עם הקבצים שלהם? אי אפשר לבטל. בתיבת המייל (Gmail) הם נשארים.')) return;
      b.disabled = true; let n = 0;
      try { for (let r; ;) { r = await api('POST', '', { op: 'inbox', do: 'empty' }); n += r.mails; if (!r.left || !r.mails) break; } ctx.toast(n === 1 ? 'נמחק מייל אחד' : 'נמחקו ' + n + ' מיילים'); } catch (e) { fail(e); }
      try { await load(); draw(pg); } catch (e) { fail(e); }
    });
    list.append(c);
  }
  for (const x of all.slice(0, shown)) list.append(row(pg, x));
  if (all.length > shown) { const b = h('<button class="btn btn--line" type="button">להראות עוד</button>'); b.addEventListener('click', () => { shown += 60; rows(pg, list); }); list.append(b); }
}
const cardTxt = c => `${c.name || 'מקום'} (${c.title || ''})`;
function row(pg, x) {
  const g = x.guess, gc = (g?.cards || []).map(c => data.places.find(p => p.hotelId === c.hotelId && p.surveyId === c.surveyId)).filter(Boolean);
  const files = (x.files || []).filter(f => safe(f.url));
  const el = h(`<article class="card mi mi--${x.state}">
    <button class="mi__top" type="button" aria-expanded="${openId === x.id}"><span class="mi__who">${esc(who(x.from))}</span>${x.src === 'wa' ? '<em>וואטסאפ</em>' : ''}<time>${when(x.at)}</time><b class="mi__subj">${esc(x.subject || 'בלי נושא')}</b><span class="mi__snip">${esc(x.sum || x.snip || '')}</span></button>
    ${files.length ? `<div class="mi__files">${files.map((f, i) => `<button type="button" class="mi-file${f.kind === 'quote' ? ' mi-file--q' : ''}" data-f="${i}">${f.kind === 'quote' ? 'הצעת מחיר: ' : ''}${esc(f.name)}</button>`).join('')}</div>` : ''}
    <div class="mi__act"></div><div class="mi__more"></div></article>`);
  el.querySelector('.mi__top').addEventListener('click', () => { openId = openId === x.id ? null : x.id; draw(pg); });
  el.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', async () => {
    const f = files[+b.dataset.f];
    if (!isDoc(f)) return window.open(f.url, '_blank', 'noopener');
    let r = null; try { r = (await api('GET', '?inboxItem=' + encodeURIComponent(x.id))).result; } catch (e) { /* the file still opens */ }
    const doc = (r?.docs || []).find(d => d.name === f.name) || (files.length === 1 ? r?.docs?.[0] : null);
    openDoc({ ...f, place: x.cards?.[0]?.name || g?.name || who(x.from), prices: r?.prices || [], terms: doc?.terms || [], summary: r?.summary || '' });
  }));
  const act = el.querySelector('.mi__act');
  const btn = (t, cls, fn) => { const b = h(`<button class="btn ${cls} btn--sm" type="button">${esc(t)}</button>`); b.addEventListener('click', fn); return b; };
  const run = async (body, ok) => {
    el.classList.add('mi--busy');
    try { const r = await api('POST', '', { op: 'inbox', id: x.id, ...body }); openId = pickId = null; await load(); ctx.toast(typeof ok === 'function' ? ok(r.item) : ok); draw(pg); } catch (e) { el.classList.remove('mi--busy'); fail(e); }
  };
  const gone = () => btn('למחוק', 'btn--danger', () => { if (confirm('למחוק את המייל הזה מהמערכת, עם הקבצים שלו? אי אפשר לבטל. בתיבת המייל (Gmail) הוא נשאר.')) run({ do: 'delete' }, 'נמחק'); });
  const filedTo = it => 'נכנס ל' + (it.cards || []).map(c => c.name).filter(Boolean)[0];
  const other = t => btn(t, 'btn--line', () => { pickId = pickId === x.id ? null : x.id; draw(pg); });
  const skip = () => btn('לא קשור', 'btn--line', () => run({ do: 'skip' }, 'הועבר ל"לא קשור". אפשר להחזיר'));
  if (x.state === 'filed') {
    act.append(h(`<p class="mi__q mi__q--ok">נכנס ל: ${x.cards.map(c => esc(cardTxt(c))).join(', ')}${x.need ? '. הרובוט עוד קורא אותו' : ''}</p>`));
    const c = x.cards[0];
    if (c) act.append(btn('לפתוח את הכרטיס', 'btn--dark', () => ctx.openCard(c.surveyId, c.hotelId)));
    act.append(other('זה של מקום אחר'), skip());
  } else if (x.state === 'ask' && gc.length) {
    const names = [...new Set(gc.map(c => c.name))];
    act.append(h(`<p class="mi__q">${gc.length === 1 ? `זה של ${esc(cardTxt(gc[0]))}?` : names.length === 1 ? `זה של ${esc(names[0])}. לאיזה אירוע?` : 'של איזה מקום זה?'}${x.why ? `<small>${esc(x.why)}</small>` : ''}</p>`));
    if (gc.length === 1) act.append(btn('כן, להכניס', 'btn--gold', () => run({ do: 'file', cards: gc }, filedTo)));
    else { for (const c of gc) act.append(btn(names.length === 1 ? c.title : cardTxt(c), 'btn--gold', () => run({ do: 'file', cards: [c] }, filedTo))); if (names.length === 1) act.append(btn('לכולם', 'btn--line', () => run({ do: 'file', cards: gc }, filedTo))); }
    act.append(other('מקום אחר'), skip(), gone());
  } else if (x.state === 'skip') {
    if (x.why) act.append(h(`<p class="mi__q"><small>${esc(x.why)}</small></p>`));
    act.append(btn('להחזיר', 'btn--line', () => run({ do: 'restore' }, 'חזר ל"מחכים לך"')), gone());
  } else {
    act.append(h(`<p class="mi__q">${x.state === 'new' ? `מקום חדש${g?.name ? ': ' + esc(g.name) : ''}. לפתוח לו כרטיס?` : 'לא ברור של מי זה.'}${x.why ? `<small>${esc(x.why)}</small>` : ''}</p>`));
    act.append(other(x.state === 'new' ? 'לפתוח כרטיס או לבחור מקום' : 'לבחור מקום'), skip(), gone());
  }
  const more = el.querySelector('.mi__more');
  if (pickId === x.id) more.append(picker(x, run, filedTo));
  if (openId === x.id) {
    const box = h('<div class="mi-read"><p class="hint">טוען…</p></div>');
    more.append(box);
    api('GET', '?inboxItem=' + encodeURIComponent(x.id)).then(d => {
      const r = d.result;
      box.innerHTML = (r && (r.summary || r.prices?.length) ? `<div class="mi-sum"><h3>מה הרובוט הבין</h3>${r.summary ? `<p>${esc(r.summary)}</p>` : ''}${r.prices?.length ? `<ul>${r.prices.map(p => `<li>${esc([p.level, p.board].filter(Boolean).join(', '))}: <b>${esc(p.price != null ? Number(p.price).toLocaleString('he-IL') + ' ' + ({ EUR: '€', USD: '$' }[p.currency] || '₪') : '')}</b> ${esc(p.per || '')}</li>`).join('')}</ul>` : ''}</div>` : d.need ? '<p class="hint">הרובוט עוד לא קרא את המייל הזה. זה קורה תוך כמה דקות.</p>' : '') + `<p class="mi-from" dir="auto">${esc(d.from)}</p><pre dir="auto">${esc(d.text || 'אין טקסט')}</pre>`;
    }).catch(fail);
  }
  return el;
}
function picker(x, run, filedTo) {
  const ev = x.guess?.surveyId || data.events[0]?.id || '';
  const f = h(`<div class="mi-pick"><label class="field"><span>לאיזה מקום?</span><input class="input" type="search" placeholder="להקליד שם של מקום"></label><div class="mi-pick__l"></div>
    <form class="mi-pick__new"><h3>או לפתוח כרטיס חדש</h3><label class="field"><span>שם המקום</span><input name="name" class="input" required minlength="2" value="${esc(x.guess?.name || '')}"></label>
    <label class="field"><span>לאיזה אירוע?</span><select name="surveyId" class="input" required>${data.events.map(e => `<option value="${esc(e.id)}" ${e.id === ev ? 'selected' : ''}>${esc(e.title)}</option>`).join('')}</select></label>
    <button class="btn btn--gold btn--sm" type="submit">לפתוח כרטיס ולהכניס</button></form></div>`);
  const l = f.querySelector('.mi-pick__l'), inp = f.querySelector('input');
  const fill = () => {
    const w = inp.value.trim().toLowerCase();
    const hit = data.places.filter(p => p.name && (p.name + ' ' + p.city + ' ' + p.title).toLowerCase().includes(w)).sort((a, b) => a.name.localeCompare(b.name, 'he')).slice(0, 40);
    l.innerHTML = hit.length ? '' : '<p class="hint">אין מקום כזה. אפשר לפתוח כרטיס חדש למטה.</p>';
    for (const p of hit) { const b = h(`<button type="button"><b>${esc(p.name)}</b><small>${esc([p.city, p.title].filter(Boolean).join(', '))}</small></button>`); b.addEventListener('click', () => run({ do: 'file', cards: [p] }, filedTo)); l.append(b); }
  };
  inp.addEventListener('input', fill); fill();
  f.querySelector('form').addEventListener('submit', e => { e.preventDefault(); const d = new FormData(e.target); run({ do: 'new', name: d.get('name'), surveyId: d.get('surveyId') }, filedTo); });
  return f;
}
