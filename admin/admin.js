// LBV admin: one place to run the site — requests and sign-ups, every text, holidays, team, videos,
// photos, contact details and statistics. Edits are kept in content.json (published with "שמירה ופרסום").
// Production: Vercel functions + Blob storage. Local preview: tools/serve.mjs stand-in.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = o => JSON.parse(JSON.stringify(o));
const LANGS = ['he', 'fr', 'en'];
const LNAME = { he: 'עברית', fr: 'צרפתית', en: 'אנגלית' };
const DIR = { he: 'rtl', fr: 'ltr', en: 'ltr' };
const E = window.LBVEdit;
import { QUOTE_DEFAULTS } from "../quote/defaults.js";
import { hotelsPage, showHotel } from "./hotels.js";
import { callsPage, catalogPage, netsPage, funPage } from "./smart.js";
import { ilanPage } from "./ilan.js";
import { intakePage } from "./intake.js";
import { offersPage } from "./offers.js";
import { artistsPage } from "./artists.js";
import { twinPage } from "./twin.js";
import { walinkPage } from "./walink.js";
import { mailinPage } from "./mailin.js";
import { eventsPage, remotePage, appHome, appSite, appHolidays } from "./events.js";
const IN_APP = document.documentElement.classList.contains("lbv-app");   // inside the LBV phone app (or the iPhone home-screen app)

// An old version of the phone app can't be used: the site asks to update first (from 1.7 the app checks by itself too).
// The minimum is in app/version.json (min = versionCode, name = versionName).
(async () => {
  const v = (navigator.userAgent.match(/LBVCalls\/([\d.]+)/) || [])[1];
  if (!v) return;
  try {
    const j = await (await fetch('/app/version.json', { cache: 'no-store' })).json();
    const x = String(v).split('.').map(Number), y = String(j.name || '').split('.').map(Number);
    let older = false;
    for (let k = 0; k < Math.max(x.length, y.length); k++) { if ((x[k] || 0) !== (y[k] || 0)) { older = (x[k] || 0) < (y[k] || 0); break; } }
    if (!older) return;
    const w = document.createElement('div');
    w.className = 'upd'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true');
    w.innerHTML = `<div class="upd__card"><small class="upd__brand">La Belle Vie</small><h2>יש גרסה חדשה</h2><p>כדי להמשיך צריך לעדכן את האפליקציה. לוחצים "הורדת העדכון", פותחים את הקובץ שירד ומאשרים "עדכון". הכניסה וההרשאות נשמרות.</p><button type="button" class="btn btn--gold">הורדת העדכון</button><small>בטלפון עכשיו: ${v.replace(/[^\d.]/g, '')} · החדשה: ${String(j.name).replace(/[^\d.]/g, '')}</small></div>`;
    w.querySelector('button').addEventListener('click', () => window.open(location.origin + '/app/lbv-calls.apk?v=' + Number(j.min || 0), '_blank'));
    document.body.append(w);
  } catch (e) {}
})();
// owner 25.11: inside the phone app, tell the site what the phone has done (last check, errors, version, logged in as), on every opening
setTimeout(() => {
  try {
    if (!window.LBVApp?.phone) return;
    const p = JSON.parse(window.LBVApp.phone() || '{}');
    if (p.version) fetch('/api/hotels', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'phonestat', p }) }).catch(() => {});
  } catch (e) {}
}, 4000);
let me = null; // the logged-in manager: { name, role, areas }
/** Does this manager have this area of the app (set by the owner in "מנהלים והרשאות")? */
const has = a => !me || me.role === 'owner' || (me.areas || []).includes(a);
let state = null, saved = '', storage = 'none', lang = 'he', page = 'dashboard', scopeId = 'top', leads = [], leadsReady = false;
const docs = {};      // the site's own pages (he/fr/en), scanned: the originals of every text
let maps = {};

/* ---------- small UI helpers ---------- */
/* Redis budget 25.12: when the data store refuses (the API answers 503 { error: "db-down" }), every error toast of
   every page becomes one clear message, shown once every 2 minutes, instead of a repeated "משהו השתבש". */
const DB_DOWN = 'מאגר הנתונים לא זמין כרגע. הנתונים שמורים, נסו שוב מאוחר יותר';
let dbDownAt = 0, dbToldAt = 0;
{
  const fetch0 = window.fetch.bind(window);
  window.fetch = async (...a) => {
    const r = await fetch0(...a);
    if (r.status === 503 && /\/api\//.test(String(a[0]?.url || a[0]))) { try { if ((await r.clone().json()).error === 'db-down') dbDownAt = Date.now(); } catch (e) {} }
    return r;
  };
}
function toast(text, kind = 'ok') {
  if (kind === 'err' && Date.now() - dbDownAt < 120e3) { if (Date.now() - dbToldAt < 120e3) return; dbToldAt = Date.now(); text = DB_DOWN; }
  const t = $('#toast');
  t.textContent = text; t.className = `toast toast--${kind}`; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3800);
}
function changed() {
  const d = JSON.stringify(state) !== saved;
  $('#saveBar').hidden = !d;
  return d;
}
const touch = () => { changed(); pvReload(); };
const date = iso => (iso || '').slice(0, 10).split('-').reverse().join('/');
const autosize = ta => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, 420) + 'px'; };

/** A labelled input or textarea bound to read/write. */
function field(label, value, onInput, opt = {}) {
  const wrap = document.createElement('label');
  wrap.className = 'field';
  const long = opt.multi || String(value || '').length > 70 || String(value || '').includes('\n');
  wrap.innerHTML = `<span>${label}${opt.tag || ''}</span>` + (long
    ? `<textarea rows="${opt.rows || 2}"></textarea>`
    : `<input type="${opt.type || 'text'}">`);
  const el = $('input,textarea', wrap);
  el.value = value ?? '';
  el.dir = opt.dir || DIR[lang];
  if (opt.placeholder) el.placeholder = opt.placeholder;
  el.addEventListener('input', () => { onInput(el.value); if (el.tagName === 'TEXTAREA') autosize(el); });
  if (el.tagName === 'TEXTAREA') requestAnimationFrame(() => autosize(el));
  return wrap;
}
function html(s) { const t = document.createElement('template'); t.innerHTML = s.trim(); return t.content.firstElementChild; }
function card(title, sub, actions = '') {
  return html(`<section class="card"><div class="card__head"><div><h2>${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div><div class="row-tools">${actions}</div></div></section>`);
}

/* ---------- uploads (photos and videos go straight to storage) ---------- */
async function uploadFile(file) {
  if (storage === 'local') {
    const r = await fetch(`/api/upload-local?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file });
    if (!r.ok) throw new Error('upload');
    return (await r.json()).url;
  }
  if (storage === 'blob') {
    const { upload } = await import('https://cdn.jsdelivr.net/npm/@vercel/blob@2.8.1/client/+esm');
    const blob = await upload(`uploads/${file.name}`, file, { access: 'public', handleUploadUrl: '/api/upload' });
    return blob.url;
  }
  throw new Error('no-storage');
}
/** A twin clip or frame: straight to storage under twin/, owner only (local preview: media/uploads). */
async function twinFile(name, file) {
  if (storage === 'blob') {
    const { upload } = await import('https://cdn.jsdelivr.net/npm/@vercel/blob@2.8.1/client/+esm');
    return (await upload(`twin/${name}`, file, { access: 'public', handleUploadUrl: '/api/upload' })).url;
  }
  return uploadFile(new File([file], name, { type: file.type }));
}
/** A hotel photo: straight to storage under hotels/ (local preview: media/uploads). */
async function hotelPhoto(file) {
  if (storage === 'blob') {
    const { upload } = await import('https://cdn.jsdelivr.net/npm/@vercel/blob@2.8.1/client/+esm');
    return (await upload(`hotels/${file.name.replace(/[^\w.\-]/g, '_')}`, file, { access: 'public', handleUploadUrl: '/api/upload' })).url;
  }
  return uploadFile(file);
}
const preview = p => !p ? '' : /^(https?:|data:|\/)/.test(p) ? p : '../' + p.replace(/^\.\.\//, '');

/** Photo/video slot with preview, upload/replace and remove. */
function slot(label, read, write, kind = 'image') {
  const el = document.createElement('div');
  el.className = 'slot';
  const draw = () => {
    const v = read();
    const isV = kind === 'video';
    el.innerHTML = `<div class="slot__preview">${v ? (isV ? `<video src="${esc(preview(v))}" muted playsinline preload="metadata"></video>` : `<img src="${esc(preview(v))}" alt="">`) : (isV ? 'אין סרטון' : 'אין תמונה')}</div>
      <div class="slot__btns"><span class="slot__label">${label}</span>
        <div class="row-tools"><label class="btn btn--line btn--sm">${v ? 'החלפה' : 'העלאה'}<input type="file" accept="${isV ? 'video/mp4,video/quicktime' : 'image/jpeg,image/png,image/webp'}" hidden></label>
        ${v ? '<button type="button" class="btn btn--sm btn--danger" data-clear>הסרה</button>' : ''}</div></div>`;
    $('input', el).addEventListener('change', async e => {
      const file = e.target.files[0];
      if (!file) return;
      el.classList.add('is-busy');
      toast(isV ? 'מעלה סרטון… זה יכול לקחת כמה דקות' : 'מעלה…', 'info');
      try { write(await uploadFile(file)); touch(); draw(); toast('הועלה. כדי שיופיע באתר לוחצים "שמירה ופרסום"'); }
      catch (err) { toast(err.message === 'no-storage' ? 'האחסון עוד לא מחובר, אי אפשר להעלות' : 'ההעלאה נכשלה. נסו שוב', 'err'); }
      finally { el.classList.remove('is-busy'); }
    });
    $('[data-clear]', el)?.addEventListener('click', () => { write(''); touch(); draw(); });
  };
  draw();
  return el;
}

/** Move / hide / delete buttons for an item in an array. */
function tools(arr, i, rerender, opt = {}) {
  const it = arr[i];
  const t = html(`<div class="row-tools">
    ${opt.hide !== false ? `<button type="button" class="btn btn--line btn--sm" data-hide>${it.hidden ? 'להציג באתר' : 'להסתיר'}</button>` : ''}
    <button type="button" class="icon" data-mv="-1" title="למעלה" ${i === 0 ? 'disabled' : ''}>↑</button>
    <button type="button" class="icon" data-mv="1" title="למטה" ${i === arr.length - 1 ? 'disabled' : ''}>↓</button>
    <button type="button" class="icon icon--del" data-del title="מחיקה">✕</button></div>`);
  $('[data-hide]', t)?.addEventListener('click', () => { if (it.hidden) delete it.hidden; else it.hidden = true; touch(); rerender(); });
  $$('[data-mv]', t).forEach(b => b.addEventListener('click', () => { const j = i + Number(b.dataset.mv); [arr[i], arr[j]] = [arr[j], arr[i]]; touch(); rerender(); }));
  $('[data-del]', t).addEventListener('click', () => { if (!confirm(opt.confirm || 'למחוק?')) return; arr.splice(i, 1); touch(); rerender(); });
  return t;
}

/* ---------- live preview: the real site, with the changes that are not published yet ---------- */
// The preview page (…/?preview=1) reads the unsaved content from here, and is updated in place while typing.
window.LBV_PREVIEW_STATE = () => state;
const pv = { on: false, url: '', dev: 'desktop', want: true };
try { pv.dev = localStorage.getItem('lbv-pv-dev') || 'desktop'; pv.want = localStorage.getItem('lbv-pv-off') !== '1'; } catch (e) {}
const wide = () => matchMedia('(min-width: 1181px)').matches;
const pvWin = () => { try { return $('#pvIframe').contentWindow; } catch (e) { return null; } };
/** The site page that shows the part being edited, or '' when this admin page has nothing to preview. */
function pvTarget() {
  if (!(page.startsWith('w-') || page.startsWith('trip-'))) return '';
  const sid = page.startsWith('trip-') ? page.slice(5) : page.slice(2);
  return `../${lang === 'he' ? '' : lang + '/'}?preview=1${['home', 'menu'].includes(sid) ? '' : '#' + sid}`;
}
function pvShow(open) {
  const url = pvTarget(), visible = !!url && open;
  $('#pv').hidden = !visible;
  $('#pvOpen').hidden = !url || visible;
  document.body.classList.toggle('pv-on', visible);
  pv.on = visible;
  if (!visible) return;
  document.documentElement.style.setProperty('--hbh', $('.hb').offsetHeight + 'px');
  if (pv.url !== url) {
    const [doc, hash = ''] = url.split('#');
    if (pv.url && pv.url.split('#')[0] === doc && pvWin()) pvWin().location.hash = hash;   // same page: just open the right window
    else $('#pvIframe').src = url;
    pv.url = url;
  }
  pvFit();
}
/** Fits the page into the panel: a full computer screen scaled down, or a phone. */
function pvFit() {
  if (!pv.on) return;
  const st = $('#pvStage'), f = $('#pvFrame'), W = st.clientWidth, H = st.clientHeight;
  const phone = pv.dev === 'phone', w = phone ? 410 : 1280, h = phone ? 864 : 0;
  const s = phone ? Math.min((W - 32) / w, (H - 32) / h, 1) : W / w;
  f.classList.toggle('is-phone', phone);
  f.style.width = w + 'px';
  f.style.height = (phone ? h : H / s) + 'px';
  f.style.transform = `scale(${s})`;
  f.style.left = phone ? (W - w * s) / 2 + 'px' : '0px';
  f.style.top = phone ? (H - h * s) / 2 + 'px' : '0px';
  $$('#pv [data-dev]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.dev === pv.dev)));
}
/** Reloads the preview with the latest changes, keeping the spot it was showing. */
function pvReload(now) {
  if (!pv.on) return;
  clearTimeout(pvReload.t);
  pvReload.t = setTimeout(() => {
    const w = pvWin();
    if (!w) return;
    let y = 0, sy = 0;
    try { y = w.scrollY; sy = w.document.querySelector('.sheet.is-open')?.scrollTop || 0; } catch (e) {}
    $('#pvIframe').addEventListener('load', () => setTimeout(() => {
      try { const w2 = pvWin(); w2.scrollTo(0, y); const s = w2.document.querySelector('.sheet.is-open'); if (s) s.scrollTop = sy; } catch (e) {}
    }, 400), { once: true });
    try { w.location.reload(); } catch (e) {}
  }, now ? 0 : 700);
}
const pvCall = (fn, ...a) => { try { pvWin()?.LBVPreview?.[fn](...a); } catch (e) {} };
const pvText = key => pvCall('text', key, textVal(lang, key));
const pvStyle = key => pvCall('style', key, state.styles?.[key] || {});
const pvFocus = key => pv.on && pvCall('show', key);
$$('#pv [data-dev]').forEach(b => b.addEventListener('click', () => {
  pv.dev = b.dataset.dev;
  try { localStorage.setItem('lbv-pv-dev', pv.dev); } catch (e) {}
  pvFit();
}));
$('#pvReload').addEventListener('click', () => pvReload(true));
$('#pvClose').addEventListener('click', () => {
  if (wide()) { pv.want = false; try { localStorage.setItem('lbv-pv-off', '1'); } catch (e) {} }
  pvShow(false);
});
$('#pvOpen').addEventListener('click', () => {
  if (wide()) { pv.want = true; try { localStorage.removeItem('lbv-pv-off'); } catch (e) {} }
  pvShow(true);
});
new ResizeObserver(() => pvFit()).observe($('#pvStage'));
let pvWasWide = wide();
addEventListener('resize', () => { if (wide() !== pvWasWide) { pvWasWide = wide(); if (state) pvShow(pvWasWide && pv.want); } });

/* ---------- the site's own pages: originals of every text ---------- */
async function loadDocs() {
  const urls = { he: '../index.html', fr: '../fr/index.html', en: '../en/index.html' };
  await Promise.all(LANGS.map(async l => {
    const t = await (await fetch(urls[l], { cache: 'no-store' })).text();
    docs[l] = new DOMParser().parseFromString(t, 'text/html');
  }));
  maps = Object.fromEntries(LANGS.map(l => [l, E.scan(docs[l])]));
}
const scopeOf = (l, id) => maps[l].find(s => s.id === id);
const SCOPE_NAME = {
  header: 'תפריט עליון', top: 'פתיחה (ראש הדף)', services: 'השירותים (דף ראשי)', about: 'מי אנחנו (דף ראשי)', team: 'הצוות (דף ראשי)',
  'about-us': 'חלון "מי אנחנו"', holidays: 'חלון "נופשים"', sukkot: 'חלון סוכות', pesach: 'חלון פסח', events: 'הפקת אירועים',
  gala: 'מערכת הגאלה', wedding: 'אפליקציה לחתונה', why: 'למה דווקא La Belle Vie', faq: 'שאלות נפוצות', contact: 'בקשת הצעת מחיר', footer: 'תחתית הדף',
};
const KIND = el => ({ H1: 'כותרת ראשית', H2: 'כותרת', H3: 'כותרת משנה', H4: 'כותרת קטנה', LI: 'פריט', A: 'כפתור', SUMMARY: 'שאלה', FIGCAPTION: 'כיתוב לתמונה', CITE: 'מקור הציטוט' })[el.tag]
  || (/\blead\b/.test(el.cls) ? 'פסקת פתיחה' : /tagline/.test(el.cls) ? 'סלוגן' : /badge/.test(el.cls) ? 'תווית' : 'פסקה');

/* ---------- texts: values, changes, hiding ---------- */
const T = () => (state.texts ??= {});
function textVal(l, key) {
  const b = scopeOf(l, key.split(':')[0])?.blocks.find(x => x.key === key);
  const c = state.texts?.[key]?.[l];
  return c && c.val && b && E.same(c.orig, b.orig) ? c.val : b?.orig;
}
function setText(l, key, val) {
  const b = scopeOf(l, key.split(':')[0]).blocks.find(x => x.key === key);
  const t = (T()[key] ??= {});
  if (E.same(val, b.orig)) delete t[l]; else t[l] = { orig: b.orig, val };
  if (!Object.keys(t).length) delete T()[key];
  changed();
  if (l === lang) pvText(key);   // the preview changes as you type, without reloading
}
const isChanged = key => !!state.texts?.[key] && LANGS.some(l => state.texts[key][l]);
const titleOrig = (l, id) => docs[l].getElementById(id)?.dataset.title || '';
const titleVal = (l, id) => state.titles?.[id]?.[l] || titleOrig(l, id);
function setTitle(l, id, v) {
  const t = ((state.titles ??= {})[id] ??= {});
  if (!v || v === titleOrig(l, id)) delete t[l]; else t[l] = v;
  if (!Object.keys(t).length) delete state.titles[id];
  touch();
}

/* ---------- lists and questions (start from the site's own, then saved in content) ---------- */
function listDefault(key, faq) {
  const id = key.split(':')[0];
  const per = Object.fromEntries(LANGS.map(l => {
    const sc = scopeOf(l, id);
    return [l, faq ? sc.faqs.find(q => q.key === key) : sc.lists.find(x => x.key === key)];
  }));
  return per.he.items.map((it, i) => Object.fromEntries(LANGS.map(l => [l, clone(per[l]?.items[i] || {})])));
}
const listItems = (key, faq) => state.lists?.[key]?.items || listDefault(key, faq);
function listOwn(key, faq) {
  const L = (state.lists ??= {});
  if (!L[key]) L[key] = { items: listDefault(key, faq) };
  return L[key].items;
}

/* ---------- navigation: area (top row) → page (second row), like a store admin ---------- */
const ICON = {
  mailin: 'M3 6h18v12H3zM3 7l9 7 9-7',
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  inbox: 'M4 4h16v12H15l-3 3-3-3H4zM8 9h8M8 12h5',
  site: 'M3 5h18v14H3zM3 9h18M7 7h.01M10 7h.01',
  people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 12 0v1M16 3.5a4 4 0 0 1 0 7.5M22 21v-1a6 6 0 0 0-4-5.6',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.4l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 13.7H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10.3 3V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  hotels: 'M3 21V7l9-4 9 4v14M3 21h18M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01M10 21v-3h4v3',
  events: 'M4 5h16v16H4zM4 9h16M8 3v4M16 3v4M8 13h3M8 17h3M14 13h2',
  artists: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM6 11a6 6 0 0 0 12 0M12 17v4M9 21h6',
  app: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  screens: 'M7 2h10a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3zM12 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM9.5 13h5M9.5 16.5h5',
  pencil: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  calls: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',
  nets: 'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM17.5 6.5v.01',
  help: 'M12 18h.01M9.2 9a3 3 0 1 1 4.1 2.8c-.8.4-1.3 1-1.3 1.9V14M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
};
/** The parts of the site, in the order they appear; each becomes one tab with everything about it. */
function windows() {
  const list = [
    ['w-home', 'דף הראשי', 'פתיחה, השירותים, מי אנחנו ודבר המנכ״ל'],
    ['w-about-us', 'מי אנחנו', 'החלון "מי אנחנו" והצוות'],
    ['w-holidays', 'נופשים', 'כרטיסי הנופשים, ולהוסיף נופש חדש'],
  ];
  for (const t of state.trips || []) list.push([`trip-${t.id}`, t.he?.name || 'נופש', t.id === 'sukkot' ? 'כל מה שבחלון סוכות: טקסטים, סרטונים וגלריה' : 'הדף של הנופש באתר']);
  list.push(['w-events', 'הפקת אירועים', 'החלון של חתונות, בר מצוות וערבי גאלה'], ['w-gala', 'מערכת הגאלה', 'הטקסטים בחלון מערכת הגאלה'],
    ['w-wedding', 'אפליקציה לחתונה', 'החלון של אפליקציית החתונה'], ['w-why', 'למה דווקא La Belle Vie', 'מה מייחד אתכם ולמי החוויה מתאימה'],
    ['w-faq', 'שאלות נפוצות', 'להוסיף, לשנות, להסתיר ולסדר שאלות'], ['w-contact', 'בקשת הצעת מחיר', 'החלון עם הטופס'], ['w-menu', 'תפריט ותחתית', 'התפריט העליון ותחתית הדף']);
  return list.map(([id, title, sub]) => ({ id, title, sub, lang: true }));
}
const GROUPS = () => [
  { id: 'home', name: 'ראשי', pages: [{ id: 'dashboard', title: 'לוח בקרה', sub: 'תמונת מצב: פניות, נרשמים וקיצורי דרך' }] },
  { id: 'inbox', name: 'פניות', badge: true, pages: [
    { zone: 'work', id: 'inbox', title: 'פניות ונרשמים', sub: 'כל מי שהשאיר פרטים באתר: בקשות להצעת מחיר והרשמות לעדכונים', badge: true },
    { id: 'quotes', title: 'הצעות מחיר', sub: 'בונים הצעת מחיר ממותגת, שולחים ללקוח בוואטסאפ ורואים מתי הוא מאשר' },
    { id: 'mail', title: 'מייל לנרשמים', sub: 'עדכון לכל מי שנרשם, מהמייל של החברה' }] },
  ...(IN_APP ? [{ id: 'app', name: 'בית', pages: [{ id: 'apphome', title: 'בית', sub: '' }, { id: 'appholidays', title: 'חגים', sub: '' }, { id: 'appsite', title: 'עריכת האתר', sub: '' }] }] : []),
  // owner 24.11: "יותר מסודר וברור": fewer, clearer areas at the top; each area's pages in the row under it
  { id: 'events', name: 'אירועים', pages: [{ id: 'events', title: 'לוח אירועים', sub: 'כל האירועים של LBV במקום אחד: מתי, איפה, עם מי, ובאיזה מצב' },
    { id: 'artists', title: 'אמנים', sub: 'האמנים שאנחנו מייצגים: לוח שנה בצבע של כל אחד, הלקוחות, הרשתות והשיחות עליו' },
    { id: 'fun', title: 'מאגר האטרקציות', sub: 'כל אטרקציה לימי כיף, פעם אחת: מה, איפה, לכמה אנשים, כמה עולה ולמי מתקשרים' },
    { id: 'remote', title: 'השלט של המסכים', sub: 'שליטה מהטלפון במסך של האירוע' }] },
  { id: 'clients', name: 'כלים ללקוחות', pages: [{ id: 'intake', title: 'טופס ללקוח', sub: 'שולחים ללקוח קישור (או ממלאים בשיחה): איזה אירוע, מתי, כמה אורחים, איפה ובאיזה תקציב. כרטיס האירוע נפתח לבד, ורואים מה מתאים מהמאגר' },
    { id: 'offers', title: 'הצעת מחיר מהמאגר', sub: 'בוחרים מקום, מלון, אטרקציות ואמן מהמאגר, מוסיפים עמלה ומעגלים, משנים כל מחיר ביד. הלקוח רואה רק את המחיר הסופי ומאשר בקישור' }] },
  { id: 'hotels', name: 'מלונות ואולמות', pages: [{ id: 'hotels', title: 'בדיקת מלונות ואולמות', sub: 'מתקשרים למלונות ולאולמות, והמערכת ממלאת לבד מהשיחות: פרטים, זמינות, מחירים, מיילים וסיכום' },
    { zone: 'smart', id: 'venues', title: 'אולמות וגני אירועים', sub: 'המאגר: כל אולם וגן אירועים שדיברנו איתו, פעם אחת: חיפוש לפי אזור ומחיר, והאפשרויות הכי טובות קודם' },
    { zone: 'smart', id: 'catalog', title: 'בתי מלון', sub: 'המאגר: כל מלון שדיברנו איתו, פעם אחת: חיפוש לפי אזור ומחיר, והאפשרויות הכי טובות קודם' }] },
  { id: 'calls', name: 'שיחות ומטלות', pages: [{ id: 'calls', title: 'השיחות', sub: 'כל שיחה בטלפון של העבודה, לפי מי התקשר: מלון, אמן, לקוח, אילן. רק הבעלים ומעיין רואים את זה' },
    { id: 'ilan', title: 'מטלות מאילן', sub: 'מה אילן ביקש בשיחות איתו, ורשימה של מה לעשות. רק הבעלים ומעיין רואים את זה' }] },
  { id: 'nets', name: 'הרשתות', pages: [{ id: 'nets', title: 'הרשתות', sub: 'אינסטגרם, טיקטוק ויוטיוב של La Belle Vie ושל האמנים: עוקבים, צפיות וסרטונים' }] },
  { id: 'twin', name: 'הכפיל', pages: [{ id: 'twin', title: 'הכפיל של אילן', sub: 'בגדים, רקע וחפצים בקליפ אמיתי, סצנות חדשות שבהן הוא הולך וזז, ומילים חדשות בקול שלו. רק לבעלים' }] },
  { id: 'mailin', name: 'דואר נכנס', pages: [{ id: 'mailin', title: 'דואר נכנס', sub: 'כל המיילים והקבצים מהמקומות במקום אחד. מה שברור נכנס לכרטיס לבד, ומה שלא ברור מחכה כאן לאישור. רק הבעלים ומעיין' }] },
  { id: 'walink', name: 'הוואטסאפ שלי', pages: [{ id: 'walink', title: 'הוואטסאפ שלי', sub: 'מחברים פעם אחת כמו וואטסאפ ווב. המערכת קוראת רק שיחות עם מקומות שיש להם כרטיס, ושולחת הודעה אחת לרשימה, לאט. רק לבעלים' }] },
  { id: 'site', name: 'עמודי האתר', pages: windows() },
  { id: 'people', name: 'צוות', pages: [{ id: 'team', title: 'צוות ודבר המנכ״ל', sub: 'תמונות, שמות ותפקידים, והמכתב של אילן', lang: true }] },
  { id: 'settings', name: 'הגדרות', pages: [
    { id: 'contact', title: 'פרטי קשר וקישורים', sub: 'טלפונים, וואטסאפ, מייל ורשתות חברתיות, בכל האתר בבת אחת' },
    { id: 'banners', title: 'תמונות רקע', sub: 'התמונה הגדולה מאחורי הכותרת של כל חלון' },
    { id: 'stats', title: 'סטטיסטיקה', sub: 'כמה פונים, כמה נרשמים, וכמה מבקרים באתר' },
    { id: 'users', title: 'מנהלים והרשאות', sub: 'להוסיף מנהלים, לקבוע מה כל אחד רשאי לעשות, ולהסיר' }] },
  { id: 'help', name: 'עזרה', pages: [
    { id: 'guide', title: 'הדרכה', sub: 'איך עושים כל דבר, צעד אחר צעד' },
    { id: 'support', title: 'תמיכה טכנית', sub: 'בדיקה שהכול מחובר, ומה עושים כשמשהו לא עובד' },
    { id: 'account', title: 'החשבון שלי', sub: 'להחליף את הסיסמה שלכם' }] },
];
/** Only the areas this manager may use. */
const myGroups = () => GROUPS().map(g => ({ ...g, pages: g.pages.filter(p => pageAllowed(p.id)) })).filter(g => g.pages.length);
// What a manager has no access to is not shown at all (the server refuses it too, see api/_areas.js).
function pageAllowed(id) {
  if (['inbox', 'mail', 'quotes', 'dashboard'].includes(id)) return canDo('leads') && has('leads');
  if (id === 'users') return canDo('users');
  if (id === 'apphome') return true;
  if (id === 'appholidays') return canDo('content') && has('site');
  if (id === 'events') return has('events');
  if (id === 'artists') return has('events');
  if (id === 'fun') return has('events');   // owner 24.11: the attractions catalog (api/_fun.js)   // owner 22.11: the artists we represent (api/_artists.js)
  if (id === 'hotels' || id === 'catalog' || id === 'venues') return has('hotels');
  if (id === 'nets') return has('nets');
  if (id === 'twin') return !!me && me.role === 'owner';   // owner 24.11: Ilan's twin (api/_twin.js), costs money, owner only
  if (id === 'walink') return !!me && (me.role === 'owner' || me.id === 'cad5d8ff-c32d-4df9-918e-38cfd1d315d8');   // owner 26.11: and מעיין   // owner 25.11: his own linked WhatsApp (api/_walink.js): only he sees it
  if (id === 'mailin') return !!me && (me.role === 'owner' || me.id === 'cad5d8ff-c32d-4df9-918e-38cfd1d315d8');   // owner 2.12: api/_inbox.js
  if (id === 'calls') return !!me && (me.role === 'owner' || me.id === 'cad5d8ff-c32d-4df9-918e-38cfd1d315d8');   // owner 22.11: includes the calls with Ilan → like the Ilan tab   // each sees only their own surveys and those shared with them
  if (id === 'ilan') return !!me && (me.role === 'owner' || me.id === 'cad5d8ff-c32d-4df9-918e-38cfd1d315d8');   // only the owner and מעיין (owner 19.11: Ilan must never see it, not even for a moment)
  if (id === 'remote') return has('remote');
  if (id === 'offers') return !!me && (me.role === 'owner' || (me.areas || []).includes('offers'));   // owner 25.11: only who the owner gave it
  if (id === 'intake') return !!me && (me.role === 'owner' || (me.areas || []).includes('intake'));   // owner 25.11: only who the owner gave it (now: owner + מעיין)
  if (['guide', 'support', 'stats', 'account'].includes(id)) return true;
  return canDo('content') && has('site');
}
/** The tiles on the app home screen (only what this manager may open). */
function appTiles() {
  const open = leads.filter(l => !l.handled).length;
  return [
    { zone: 'work', id: 'intake', title: 'טופס ללקוח', sub: 'קישור ללקוח, ומה מתאים לו', icon: 'M9 3h6a1 1 0 0 1 1 1v1h2a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2V4a1 1 0 0 1 1-1zM9 11h6M9 15h4' },
    { zone: 'work', id: 'offers', title: 'הצעת מחיר מהמאגר', sub: 'עמלה, עיגול, מחיר סופי', icon: 'M4 4h10l6 6v10H4zM14 4v6h6M8 14h8M8 17h5' },
    { zone: 'work', id: 'events', title: 'לוח אירועים', sub: 'מה, מתי ואיפה', icon: ICON.events },
    { zone: 'work', id: 'artists', title: 'אמנים', sub: 'אהרון מאיר והאמנים שלנו', icon: ICON.artists },
    { zone: 'smart', id: 'hotels', title: 'בדיקת מלונות ואולמות', sub: 'שיחות, מחירים, זמינות', icon: ICON.hotels },
    { zone: 'smart', id: 'venues', title: 'אולמות וגני אירועים', sub: 'המאגר, לפי אזור ומחיר', icon: 'M4 21V9l8-6 8 6v12M4 21h16M9 21v-5a3 3 0 0 1 6 0v5M12 8h.01' },
    { zone: 'smart', id: 'catalog', title: 'בתי מלון', sub: 'המאגר, לפי אזור ומחיר', icon: 'M3 21V8l9-5 9 5v13M9 21v-6h6v6M8 10h.01M12 10h.01M16 10h.01' },
    { zone: 'smart', id: 'fun', title: 'מאגר האטרקציות', sub: 'לימי כיף', icon: 'M3 9V7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a3 3 0 0 0 0 6v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a3 3 0 0 0 0-6zM14 5v14' },
    { zone: 'smart', id: 'twin', title: 'הכפיל של אילן', sub: 'בגדים, מקום, תנועה ודיבור', icon: 'M12 3a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1M17 3l1 2 2 1-2 1-1 2-1-2-2-1 2-1z' },
    { zone: 'smart', id: 'mailin', title: 'דואר נכנס', sub: 'מיילים והצעות מחיר מהמקומות', icon: 'M3 6h18v12H3zM3 7l9 7 9-7' },
    { zone: 'smart', id: 'walink', title: 'הוואטסאפ שלי', sub: 'חיבור, ושליחה לרשימה', icon: 'M4 20l1.3-3.9A8 8 0 1 1 8 19.1zM9 9.5c.5 2 2 3.5 4 4l1-1 2 1v1.5c-3.5 0-7-3.5-7-7H10.5l.5 2z' },
    { zone: 'smart', id: 'nets', title: 'הרשתות', sub: 'עוקבים וצפיות', icon: 'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM17.5 6.5v.01' },
    { zone: 'smart', id: 'calls', title: 'השיחות', sub: 'מי התקשר, לפי המספר', icon: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2' },
    { zone: 'work', id: 'ilan', title: 'מטלות מאילן', sub: 'מה הוא ביקש בשיחות', icon: 'M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2' },
    { zone: 'sys', id: 'remote', title: 'השלט', sub: 'המסך של האירוע', icon: ICON.screens },
    { zone: 'sys', id: 'appholidays', title: 'חגים', sub: 'סוכות, פסח וכל הנופשים', icon: 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z' },
    { zone: 'site', id: 'appsite', title: 'עריכת האתר', sub: 'טקסטים, תמונות, סרטונים', icon: ICON.pencil, need: 'w-home' },
    { zone: 'work', id: 'inbox', title: 'פניות', sub: 'מי השאיר פרטים באתר', icon: ICON.inbox, badge: open || 0 },
  ].filter(t => pageAllowed(t.need || t.id)).concat(SYSTEMS.filter(t => has(t.id)).map(t => ({ ...t, zone: 'sys', href: '/api/config?sso=' + t.id })));
}
/** The other LBV systems (their own sites and logins). Inside the Android app they open in the app too. */
const SYSTEMS = [
  { id: 'simha', href: 'https://allset.lbv-event.com/admin', title: 'שמחה', sub: 'הזמנות לחתונה', icon: 'M3 7l9 6 9-6M3 7v11h18V7M3 7h18' },
  { id: 'booking', href: 'https://booking.lbv-event.com/admin', title: 'הרשמה לחגים', sub: 'ההרשמות לנופשים בחגים', icon: 'M4 5h16v15H4zM4 10h16M9 3v4M15 3v4M8 14h3M8 17h6' },
  { id: 'gala', href: 'https://impact.lbv-event.com/', title: 'ערבי גאלה', sub: 'הערבים והתרומות', icon: 'M12 3c1 3.5 4.5 5.5 4.5 9.5a4.5 4.5 0 0 1-9 0c0-2 1-3.2 2-4.2.3 1.6 1 2.4 2 2.7-.6-2.6-.3-5.3.5-8z' },
];

/** The bar at the bottom of the app: home, calendar, hotels, remote, site. */
function appBar() {
  if ($('.ab')) return;
  // "בית" always sits in the middle, raised (the rest split around it).
  const items = [['events', 'לוח', ICON.events], ['hotels', 'מלונות', ICON.hotels], ['remote', 'השלט', ICON.screens], ['appsite', 'האתר', ICON.pencil]]
    .filter(([id]) => pageAllowed(id === 'appsite' ? 'w-home' : id));
  items.splice(Math.floor(items.length / 2), 0, ['apphome', 'בית', ICON.home]);
  const nav = document.createElement('nav');
  nav.className = 'ab';
  nav.setAttribute('aria-label', 'ניווט');
  nav.innerHTML = items.map(([id, t, ic]) => `<a href="#${id}" data-p="${id}"${id === 'apphome' ? ' class="ab__home"' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${ic}"/></svg><span>${t}</span></a>`).join('');
  nav.addEventListener('click', e => { const a = e.target.closest('a'); if (!a) return; e.preventDefault(); go(a.dataset.p); });
  document.body.append(nav);
  $$('.ab a').forEach(a => a.toggleAttribute('aria-current', a.dataset.p === page));
}
const allPages = () => myGroups().flatMap(g => g.pages.map(p => ({ ...p, group: g.id })));
function drawNav() {
  const open = leads.filter(l => !l.handled).length;
  const cur = allPages().find(p => p.id === page) || allPages()[0];
  $('#groups').innerHTML = myGroups().map(g => `<button type="button" class="grp" data-group="${g.id}" ${g.id === cur.group ? 'aria-current="true"' : ''}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${ICON[g.id]}"/></svg>${g.name}${g.badge && open ? `<span class="n">${open}</span>` : ''}</button>`).join('');
  const grp = myGroups().find(g => g.id === cur.group);
  $('#tabs').innerHTML = grp.pages.map(p => `<button type="button" class="tab" role="tab" data-page="${p.id}" aria-selected="${p.id === page}">${esc(p.title)}${p.badge && open ? `<span class="n">${open}</span>` : ''}</button>`).join('');
  $$('[data-group]', $('#groups')).forEach(b => b.addEventListener('click', () => go(myGroups().find(g => g.id === b.dataset.group).pages[0].id)));
  $$('[data-page]', $('#tabs')).forEach(b => b.addEventListener('click', () => go(b.dataset.page)));
  $('#tabs [aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}
// owner 25.11: on the phone there was no way back (each page replaced the last one): now every page opened from another one
// is a step back for the phone's Back button, and a "חזרה" button shows above the page.
let navDepth = 0, navBooted = false;
function go(p, opts = {}) {
  if (me?.must) p = 'account';   // owner 22.11: first-time password → change it before anything else
  const info = allPages().find(x => x.id === p) || allPages()[0];
  const prev = page;
  page = info.id;
  $('#pageTitle').textContent = info.title;
  $('#pageSub').textContent = info.sub;
  $('#langPick').hidden = !info.lang;
  if (opts.pop) { /* the phone's Back: the address is already right */ }
  else if (navBooted && prev !== page) { history.pushState({ lbvPage: page }, '', '#' + page); navDepth++; }
  else history.replaceState({ lbvPage: page }, '', '#' + page);
  navBooted = true;
  const bk = $('#pageBack'); if (bk) bk.hidden = !(navDepth > 0 && page !== 'apphome');
  // in the phone app the page title is in the top bar: the back arrow goes there, before the title
  if (IN_APP) {
    let ab = $('#appBack');
    if (!ab && $('.hb__brand')) { ab = document.createElement('button'); ab.type = 'button'; ab.id = 'appBack'; ab.className = 'hb__back'; ab.setAttribute('aria-label', 'חזרה'); ab.textContent = '→'; ab.addEventListener('click', () => { if (navDepth > 0) history.back(); else go('apphome'); }); $('.hb__brand').before(ab); }
    if (ab) ab.hidden = page === 'apphome';
  }
  drawNav();
  if (IN_APP) {
    $('.hb__brand b').textContent = page === 'apphome' ? 'La Belle Vie' : info.title;
    $$('.ab a').forEach(a => a.toggleAttribute('aria-current', a.dataset.p === page || (a.dataset.p === 'appsite' && ['site', 'people'].includes(info.group))));
  }
  document.documentElement.style.setProperty("--hbh", $(".hb").offsetHeight + "px");
  render();
  pvShow(wide() ? pv.want : false);
  scrollTo({ top: 0 });
  if (opts.anchor) setTimeout(() => $(opts.anchor)?.scrollIntoView({ block: 'center' }), 80);
}
function render() {
  const pg = $('#page');
  pg.innerHTML = '';
  if (page.startsWith('w-') || page.startsWith('trip-')) return windowPage(pg, page);
  const actx = { toast, showLogin, go, me, rerender: () => render() };
  if (page === 'events') return eventsPage(pg, actx);
  if (page === 'artists') return artistsPage(pg, actx);
  if (page === 'remote') return remotePage(pg, actx);
  if (page === 'apphome') return appHome(pg, actx, appTiles());
  if (page === 'appholidays') {
    const asks = {};
    leads.forEach(l => { if (l.interest) asks[l.interest] = (asks[l.interest] || 0) + 1; });
    return appHolidays(pg, actx, state.trips || [], asks);
  }
  if (page === 'appsite') return appSite(pg, actx, allPages().filter(p => p.group === 'site' || p.group === 'people' || ['contact', 'banners'].includes(p.id)));
  if (page === 'intake') return intakePage(pg, { toast, showLogin, go, rerender: () => page === 'intake' && render(), openCard: id => { showHotel(id, null); go('hotels'); }, buildOffer: pageAllowed('offers') ? f => { offerStart = f; go('offers'); } : null });
  if (page === 'offers') { const st = offerStart; offerStart = null; return offersPage(pg, { toast, showLogin, start: st, rerender: () => page === 'offers' && render(), quoteFrom: quoteFromOffer, openQuote: q => { qEdit = clone(q); qCall = null; qDirty = false; qOpen.clear(); go('quotes'); } }); }
  if (page === 'ilan') return ilanPage(pg, { toast, showLogin, rerender: () => page === 'ilan' && render() });
  if (page === 'venues') return catalogPage(pg, { venues: true, toast, showLogin, rerender: () => page === 'venues' && render(), openHotel: s => { if (!s) return; showHotel(s.surveyId, s.hotelId); go('hotels'); } });   // owner 24.11: the halls catalog
  if (page === 'catalog') return catalogPage(pg, { toast, showLogin, rerender: () => page === 'catalog' && render(), openHotel: s => { if (!s) return; showHotel(s.surveyId, s.hotelId); go('hotels'); } });
  if (page === 'twin') return twinPage(pg, { toast, showLogin, rerender: () => page === 'twin' && render(), upload: twinFile });
  if (page === 'mailin') return mailinPage(pg, { toast, showLogin, rerender: () => page === 'mailin' && render(), openCard: (sv, id) => { showHotel(sv, id); go('hotels'); } });
  if (page === 'walink') return walinkPage(pg, { toast, showLogin, rerender: () => page === 'walink' && render() });
  if (page === 'fun') return funPage(pg, { toast, showLogin, rerender: () => page === 'fun' && render() });
  if (page === 'nets') return netsPage(pg, { toast, showLogin, rerender: () => page === 'nets' && render() });
  if (page === 'calls') return callsPage(pg, { toast, showLogin, rerender: () => page === 'calls' && render(), quote: pageAllowed('quotes') ? x => startQuote(fromCall(x)) : null });
  if (page === 'hotels') return hotelsPage(pg, { toast, showLogin, rerender: () => page === 'hotels' && render(), upload: hotelPhoto });
  ({ dashboard, inbox, mail, quotes, team, contact, banners, stats, guide, support, users, account })[page](pg);
}
$$('#langPick button').forEach(b => b.addEventListener('click', () => {
  lang = b.dataset.lang;
  $$('#langPick button').forEach(x => x.setAttribute('aria-selected', String(x === b)));
  render();
  pvShow(wide() ? pv.want : pv.on);
}));

window.addEventListener('popstate', e => {
  const p = (e.state && e.state.lbvPage) || (location.hash || '').slice(1).split('?')[0];
  if (!p || p === page || !allPages().some(x => x.id === p)) return;
  navDepth = Math.max(0, navDepth - 1);
  go(p, { pop: true });
});
$('#pageBack')?.addEventListener('click', () => { if (navDepth > 0) history.back(); });

/* ---------- one tab per part of the site: everything about it, in the site's order ---------- */
const WIN_SCOPES = { 'w-home': ['top', 'services', 'about', 'team'], 'w-menu': ['header', 'footer'] };
function windowPage(pg, id) {
  const trip = id.startsWith('trip-') ? state.trips.find(t => 'trip-' + t.id === id) : null;
  const sid = trip ? trip.id : id.slice(2);
  const parts = [];   // [anchor id, label, element]
  const add = (label, el) => { const a = 'part-' + parts.length; el.id = a; el.classList.add('section-anchor'); parts.push([a, label, el]); };
  const siteLink = `../${lang === 'he' ? '' : lang + '/'}${sid === 'home' || sid === 'menu' ? '' : '#' + sid}`;
  if (trip) {
    // A holiday: its card + (Sukkot) the fixed window with its videos and gallery, or (others) its own page.
    add('הכרטיס', tripCard(trip, state.trips.indexOf(trip), true));
    if (trip.id === 'sukkot') {
      add('הטקסטים בחלון', scopeEditor('sukkot', { title: 'הטקסטים בחלון סוכות' }));
      const v = card('הסרטונים', 'הפס "רואים בעיניים" בחלון סוכות');
      v.append(videoCards(state.videos, () => state.videos));
      add('הסרטונים', v);
      const items = state.gallery || galleryDefault();
      const g = card('הגלריה', 'רגעים מהנופש');
      g.append(galleryGrid(items, () => (state.gallery ??= items)));
      add('הגלריה', g);
    } else if (trip.page?.on) {
      const c = card('דף הנופש', 'כל חלק מופיע באתר רק כשיש בו תוכן');
      c.append(tripPageEditor(trip));
      add('דף הנופש', c);
    } else if (STATIC_WIN(trip.id)) {
      add('הטקסטים בחלון', scopeEditor(trip.id, { title: 'החלון הקיים של ' + (trip.he?.name || '') }));
    }
  } else if (sid === 'holidays') {
    add('הטקסטים', scopeEditor('holidays'));
    const c = card('הנופשים', 'כל נופש הוא כרטיס בחלון "נופשים". את הדף של כל נופש עורכים בלשונית שלו למעלה.', '<button class="btn btn--gold" data-add>+ נופש חדש</button>');
    const list = html('<div class="cards"></div>');
    state.trips.forEach((t, i) => list.append(tripCard(t, i, false)));
    $('[data-add]', c).addEventListener('click', addTrip);
    c.append(list);
    add('הנופשים', c);
  } else {
    (WIN_SCOPES[id] || [sid]).forEach(s => { if (scopeOf('he', s)) add(SCOPE_NAME[s] || s, scopeEditor(s, s === 'why' ? { listTitles: ['מה מייחד אותנו', 'למי החוויה שלנו מתאימה'] } : {})); });
    if (sid === 'home') add('דבר המנכ״ל', ceoCard());
    if (sid === 'about-us') add('הצוות', teamCard());
  }
  const bannerSec = docs.he.getElementById(sid);
  if (bannerSec?.dataset.hero && !(trip && trip.page?.on)) {
    const b = card('תמונת רקע לכותרת', 'התמונה הגדולה בראש החלון');
    b.append(heroSlot(bannerSec));
    add('תמונת רקע', b);
  }
  const head = html(`<div class="jump"><a href="${siteLink}" target="_blank" rel="noopener">↗ לראות באתר</a></div>`);
  if (parts.length > 1) parts.forEach(([a, label]) => head.append(html(`<a href="#${a}">${esc(label)}</a>`)));
  $$('a[href^="#part-"]', head).forEach(a => a.addEventListener('click', e => { e.preventDefault(); $(a.getAttribute('href'))?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }));
  pg.append(head, ...parts.map(p => p[2]));
}
function addTrip() {
  const id = 'trip-' + Date.now().toString(36);
  state.trips.push({ id, status: 'soon', image: '', link: '#' + id, bookingUrl: { he: '', fr: '', en: '' },
    he: { name: 'נופש חדש', place: '', subline: '' }, page: { on: true, he: { title: '', lead: '', points: [] } } });
  touch();
  go('trip-' + id);
  toast('נוסף נופש חדש. ממלאים שם, ואז את הדף שלו', 'info');
}

/* ---------- global search: any text on the site, or any person who left details ---------- */
(function search() {
  const inp = $('#gq'), res = $('#gqRes');
  const close = () => { res.hidden = true; };
  inp.addEventListener('input', () => {
    const q = inp.value.trim().toLowerCase();
    res.innerHTML = '';
    if (q.length < 2) return close();
    const out = [];
    leads.filter(l => [l.name, l.phone, l.email].join(' ').toLowerCase().includes(q)).slice(0, 5).forEach(l =>
      out.push([`<b>${esc(l.name)}</b><small>${l.type === 'quote' ? 'בקשת הצעת מחיר' : 'נרשם לעדכונים'} · ${esc(l.phone || l.email || '')}</small>`, () => { inboxTab = 'all'; inboxQ = l.name; go('inbox'); }]));
    const where = s => { const w = windows().find(x => x.id === 'w-' + s || x.id === 'trip-' + s) || windows().find(x => (WIN_SCOPES[x.id] || []).includes(s)); return w; };
    maps.he.forEach(s => s.blocks.forEach(b => {
      if (out.length > 14) return;
      const v = textVal('he', b.key) || {};
      const str = [v.lead, v.text].filter(Boolean).join(' ');
      if (!str.toLowerCase().includes(q)) return;
      const w = where(s.id);
      if (!w) return;
      out.push([`<span>${esc(str.slice(0, 90))}</span><small>${esc(w.title)} · ${KIND(b)}</small>`, () => go(w.id, { anchor: `[data-key="${CSS.escape(b.key)}"]` })]);
    }));
    if (!out.length) res.innerHTML = '<p>לא נמצא.</p>';
    out.forEach(([h, fn]) => { const b = html(`<button type="button">${h}</button>`); b.addEventListener('click', () => { close(); inp.value = ''; fn(); }); res.append(b); });
    res.hidden = false;
  });
  document.addEventListener('click', e => { if (!e.target.closest('.hb__search')) close(); });
  inp.addEventListener('keydown', e => { if (e.key === 'Escape') { close(); inp.blur(); } });
})();

/* ---------- 1. dashboard ---------- */
function dashboard(pg) {
  const open = leads.filter(l => !l.handled), q = leads.filter(l => l.type === 'quote'), s = leads.filter(l => l.type !== 'quote');
  const month = new Date().toISOString().slice(0, 7);
  const thisMonth = leads.filter(l => (l.at || '').startsWith(month)).length;
  pg.append(html(`<div class="stats">
    <button class="stat stat--gold" data-go="inbox"><b>${open.length}</b><span>פניות שעוד לא טופלו</span></button>
    <button class="stat" data-go="inbox"><b>${q.length}</b><span>בקשות להצעת מחיר</span></button>
    <button class="stat" data-go="inbox"><b>${s.length}</b><span>נרשמים לעדכונים</span></button>
    <button class="stat" data-go="stats"><b>${thisMonth}</b><span>פניות החודש</span></button></div>`));
  if (!visits) loadVisits().then(() => page === 'dashboard' && render());
  else if (visits.ready) pg.append(html(`<div class="stats">
    <button class="stat" data-go="stats"><b>${nf(visits.today?.visitors)}</b><span>מבקרים היום</span></button>
    <button class="stat" data-go="stats"><b>${nf(visits.week)}</b><span>מבקרים ב־7 ימים</span></button>
    <button class="stat" data-go="stats"><b>${nf(visits.period?.visitors)}</b><span>מבקרים ב־30 יום</span></button>
    <button class="stat stat--gold" data-go="stats"><b>${nf(Object.values(visits.clicks || {}).reduce((a, b) => a + b, 0))}</b><span>לחיצות חשובות ב־30 יום</span></button></div>`));
  else pg.append(html('<button class="banner banner--link" data-go="stats">כדי לראות כאן כמה אנשים נכנסו לאתר ועל מה לחצו, צריך לחבר פעם אחת את המונה. לחצו כאן להסבר.</button>'));
  const two = html('<div class="dash2"></div>');
  const recent = card('הפניות האחרונות', leadsReady ? '' : 'טוען…', '<button class="btn btn--line btn--sm" data-go="inbox">לכל הפניות</button>');
  const box = html('<div class="leads"></div>');
  leads.slice(0, 5).forEach(l => box.append(leadRow(l, true)));
  if (leadsReady && !leads.length) box.innerHTML = '<p class="empty">עוד אין פניות. כשמישהו ישאיר פרטים באתר, הוא יופיע כאן.</p>';
  recent.append(box);
  const quick = card('קיצורי דרך', '');
  quick.append(html(`<div class="quick" style="grid-template-columns:1fr 1fr">
    <button data-go="w-home"><b>לשנות טקסט באתר</b><span>כל כותרת ומשפט</span></button>
    <button data-go="w-holidays"><b>להוסיף נופש</b><span>עם דף משלו</span></button>
    <button data-go="trip-sukkot"><b>סרטונים ותמונות</b><span>של סוכות</span></button>
    <button data-go="contact"><b>פרטי קשר</b><span>טלפון, וואטסאפ, קישורים</span></button>
    <button data-go="w-faq"><b>שאלות נפוצות</b><span>להוסיף ולשנות</span></button>
    <button data-go="guide"><b>הדרכה</b><span>איך עושים כל דבר</span></button></div>`));
  two.append(recent, quick);
  pg.append(two);
  $$('[data-go]', pg).forEach(b => b.addEventListener('click', () => go(b.dataset.go)));
}

/* ---------- 2. requests and sign-ups ---------- */
const INTEREST = { pesach: 'פסח', sukkot: 'סוכות', all: 'כל הנופשים והאירועים' };
const tripName = id => (state.trips || []).find(t => t.id === id)?.he?.name;
function waLink(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '972' + d.slice(1);
  return d.length >= 9 ? `https://wa.me/${d}` : '';
}
function leadRow(l, compact) {
  const quote = l.type === 'quote';
  const wa = waLink(l.phone);
  const what = quote ? (l.service || 'בקשת הצעת מחיר') : (INTEREST[l.interest] || tripName(l.interest) || l.interest || '');
  const row = html(`<article class="lead ${l.handled ? 'is-done' : ''}">
    <div>
      <div class="lead__name">${esc(l.name)}
        <span class="tag ${quote ? 'tag--gold' : 'tag--blue'}">${quote ? 'בקשת הצעת מחיר' : 'נרשם לעדכונים'}</span>
        ${l.handled ? '<span class="tag tag--ok">טופל</span>' : '<span class="tag tag--err">חדש</span>'}
        ${l.unsubscribed ? '<span class="tag tag--muted">הוסר מהמיילים</span>' : ''}</div>
      <div class="lead__meta">
        <span>${esc(what)}</span>
        ${l.phone ? `<a href="tel:${esc(l.phone)}" dir="ltr">${esc(l.phone)}</a>` : ''}
        ${l.email ? `<a href="mailto:${esc(l.email)}" dir="ltr">${esc(l.email)}</a>` : ''}
        ${l.date ? `<span>תאריך: ${esc(l.date)}</span>` : ''}${l.guests ? `<span>${esc(l.guests)} אנשים</span>` : ''}
        <span>${LNAME[l.lang] || ''}</span><span>${date(l.at)}</span></div>
    </div>
    ${compact ? '' : `<div class="row-tools">
      ${quote ? '<button type="button" class="btn btn--gold btn--sm" data-quote>הכנת הצעת מחיר</button>' : ''}
      ${wa ? `<a class="btn btn--line btn--sm" href="${wa}" target="_blank" rel="noopener">וואטסאפ</a>` : ''}
      <button type="button" class="btn btn--sm ${l.handled ? 'btn--line' : 'btn--dark'}" data-done>${l.handled ? 'להחזיר ל"חדש"' : 'סימון כטופל'}</button>
      <button type="button" class="icon icon--del" data-del title="מחיקה">✕</button></div>`}
    ${!compact && l.notes ? `<p class="lead__notes">${esc(l.notes)}</p>` : ''}
  </article>`);
  $('[data-quote]', row)?.addEventListener('click', () => startQuote(l));
  $('[data-done]', row)?.addEventListener('click', async () => {
    const r = await fetch(`/api/leads?id=${encodeURIComponent(l.id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ handled: !l.handled }) });
    if (!r.ok) return toast('לא הצלחנו לעדכן', 'err');
    l.handled = !l.handled; drawNav(); render();
  });
  $('[data-del]', row)?.addEventListener('click', async () => {
    if (!confirm(`למחוק את ${l.name}? אי אפשר לשחזר.`)) return;
    const r = await fetch(`/api/leads?id=${encodeURIComponent(l.id)}`, { method: 'DELETE' });
    if (!r.ok) return toast('המחיקה נכשלה', 'err');
    leads = leads.filter(x => x !== l); drawNav(); render(); toast('נמחק');
  });
  return row;
}
let inboxTab = 'open', inboxQ = '';
function inbox(pg) {
  const sets = { open: ['לא טופלו', l => !l.handled], all: ['הכול', () => true], quote: ['בקשות להצעת מחיר', l => l.type === 'quote'], signup: ['נרשמים לעדכונים', l => l.type !== 'quote'] };
  const c = card('', '', `<button class="btn btn--line btn--sm" data-csv>ייצוא לאקסל</button><button class="btn btn--line btn--sm" data-mails>העתקת המיילים</button><button class="btn btn--line btn--sm" data-reload>רענון</button>`);
  c.querySelector('.card__head > div').replaceWith(html(`<div class="tabs" role="tablist">${Object.entries(sets).map(([k, [n, f]]) => `<button type="button" role="tab" data-tab="${k}" aria-selected="${k === inboxTab}">${n}<em>${leads.filter(f).length}</em></button>`).join('')}</div>`));
  const search = html(`<div class="toolbar" style="margin-bottom:14px"><input type="search" placeholder="חיפוש לפי שם, טלפון או מייל" value="${esc(inboxQ)}"></div>`);
  const list = html('<div class="leads"></div>');
  const shown = () => leads.filter(sets[inboxTab][1]).filter(l => !inboxQ || [l.name, l.phone, l.email, l.notes].join(' ').toLowerCase().includes(inboxQ.toLowerCase()));
  const draw = () => {
    list.innerHTML = '';
    const arr = shown();
    if (!leadsReady) list.innerHTML = '<p class="empty">טוען…</p>';
    else if (!arr.length) list.innerHTML = `<p class="empty">${inboxTab === 'open' ? 'אין פניות שמחכות לטיפול. כל הכבוד!' : 'אין כאן פניות.'}</p>`;
    arr.forEach(l => list.append(leadRow(l)));
  };
  $('input', search).addEventListener('input', e => { inboxQ = e.target.value; draw(); });
  $$('[data-tab]', c).forEach(b => b.addEventListener('click', () => { inboxTab = b.dataset.tab; render(); }));
  $('[data-reload]', c).addEventListener('click', () => loadLeads().then(render));
  $('[data-mails]', c).addEventListener('click', async () => {
    const m = [...new Set(shown().map(l => l.email).filter(Boolean))].join(', ');
    if (!m) return toast('אין מיילים ברשימה הזאת', 'err');
    try { await navigator.clipboard.writeText(m); toast('המיילים הועתקו'); } catch (e) { prompt('העתיקו:', m); }
  });
  $('[data-csv]', c).addEventListener('click', () => {
    const rows = [['סוג', 'שם', 'טלפון', 'מייל', 'מה ביקש', 'תאריך האירוע', 'אנשים', 'הערות', 'שפה', 'נשלח ב', 'טופל']]
      .concat(shown().map(l => [l.type === 'quote' ? 'הצעת מחיר' : 'עדכונים', l.name, l.phone, l.email, l.service || INTEREST[l.interest] || l.interest, l.date, l.guests, l.notes, LNAME[l.lang] || l.lang, date(l.at), l.handled ? 'כן' : 'לא']));
    const csv = '﻿' + rows.map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `פניות-LBV-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
  });
  c.append(search, list);
  pg.append(c);
  draw();
}
async function loadLeads() {
  try {
    const r = await fetch('/api/leads', { cache: 'no-store' });
    if (r.ok) leads = await r.json();
  } catch (e) {}
  leadsReady = true;
  drawNav();
}

/* ---------- 3. mailing ---------- */
function mail(pg) {
  const c = card('מייל לנרשמים', 'נשלח מהכתובת של החברה, לכל נרשם בנפרד, עם קישור להסרה. התשובות מגיעות למייל של LBV.');
  c.append(html(`<div>
    <div class="grid2">
      <label class="field"><span>למי לשלוח</span><select id="mailTo"><option value="">כל הנרשמים עם מייל</option>${Object.entries(INTEREST).filter(([k]) => k !== 'all').map(([k, v]) => `<option value="${k}">מי שנרשם ל${v}</option>`).join('')}</select></label>
      <label class="field"><span>נושא המייל</span><input id="mailSubject" placeholder="למשל: ההרשמה לפסח נפתחה!"></label>
    </div>
    <label class="field"><span>תוכן המייל</span><textarea id="mailBody" rows="8" placeholder="שורה ריקה בין פסקאות"></textarea></label>
    <div class="grid2">
      <label class="field"><span>טקסט לכפתור (רשות)</span><input id="mailBtn" placeholder="להרשמה"></label>
      <label class="field"><span>קישור לכפתור (רשות)</span><input id="mailUrl" dir="ltr" placeholder="https://"></label>
    </div>
    <div class="toolbar">
      <label class="field" style="flex:1;margin:0"><span>שליחת בדיקה למייל שלכם</span><input id="mailTest" type="email" dir="ltr" placeholder="you@example.com"></label>
      <div class="row-tools" style="align-self:end"><button class="btn btn--line" type="button" id="mailTestBtn">שליחת בדיקה</button><button class="btn btn--gold" type="button" id="mailSendBtn">שליחה לכל הנרשמים</button></div>
    </div>
    <p class="compose__status" id="mailStatus" role="status" hidden></p></div>`));
  pg.append(c);
  const status = (t, k) => { const s = $('#mailStatus'); s.textContent = t; s.hidden = false; s.className = `compose__status compose__status--${k}`; };
  async function send(test) {
    const p = { subject: $('#mailSubject').value.trim(), message: $('#mailBody').value.trim(), buttonText: $('#mailBtn').value.trim(), buttonUrl: $('#mailUrl').value.trim(), interest: $('#mailTo').value };
    if (!p.subject || !p.message) return status('צריך לכתוב נושא ותוכן.', 'err');
    if (test) { p.test = $('#mailTest').value.trim(); if (!/\S+@\S+\.\S+/.test(p.test)) return status('כתבו מייל תקין לבדיקה.', 'err'); }
    else {
      const n = new Set(leads.filter(l => l.email && l.consent && !l.unsubscribed && (!p.interest || l.interest === p.interest || l.interest === 'all')).map(l => l.email)).size;
      if (!n) return status('אין נרשמים עם מייל ברשימה הזאת.', 'err');
      if (!confirm(`לשלוח ל-${n} נרשמים? אי אפשר לבטל אחרי השליחה.`)) return;
    }
    status('שולח…', 'info');
    try {
      const r = await fetch('/api/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 503 && j.error === 'email-not-configured') return status('שירות המיילים עוד לא מחובר (צריך את המפתח של מערכת הגאלה). עד אז אפשר "העתקת המיילים" בדף הפניות.', 'err');
      if (!r.ok) return status('השליחה נכשלה. נסו שוב.', 'err');
      status(test ? 'מייל הבדיקה נשלח.' : `נשלח ל-${j.sent} נרשמים.`, 'ok');
    } catch (e) { status('השליחה נכשלה. בדקו את האינטרנט.', 'err'); }
  }
  $('#mailTestBtn').addEventListener('click', () => send(true));
  $('#mailSendBtn').addEventListener('click', () => send(false));
}

/* ---------- 4. texts (every window), questions, "why" ---------- */
function scopeEditor(id, opt = {}) {
  const sc = scopeOf(lang, id), scHe = scopeOf('he', id);
  const c = card(opt.title || SCOPE_NAME[id] || id, opt.sub || `עורכים כעת ב${LNAME[lang]}. שדה ששונה מסומן בזהב.`, `<a class="btn btn--line btn--sm" href="../${lang === 'he' ? '' : lang + '/'}#${id === 'top' || id === 'header' || id === 'footer' ? '' : id}" target="_blank" rel="noopener">לראות באתר ↗</a>`);
  // Window title (for windows that open full screen)
  if (docs.he.getElementById(id)?.classList.contains('sheet') && !opt.noTitle) {
    const blk = html(`<div class="block ${state.titles?.[id]?.[lang] ? 'is-changed' : ''}"><div class="block__head"><span class="block__kind">שם החלון (בפס העליון ובכותרת הגדולה)</span></div></div>`);
    blk.append(field('', titleVal(lang, id), v => { setTitle(lang, id, v.trim()); blk.classList.toggle('is-changed', !!state.titles?.[id]?.[lang]); }));
    c.append(blk);
  }
  if (!opt.listsOnly) sc.blocks.forEach(b => c.append(textBlock(b)));
  sc.lists.forEach((l, i) => c.append(listEditor(l.key, !!l.lead, opt.listTitles?.[i] || `רשימה ${sc.lists.length > 1 ? i + 1 : ''}`)));
  scHe.faqs.forEach(q => c.append(faqEditor(q.key)));
  return c;
}
function textBlock(b) {
  const key = b.key;
  const v = textVal(lang, key) || {};
  const hidden = !!state.texts?.[key]?.hidden;
  const blk = html(`<div class="block ${isChanged(key) && state.texts[key][lang] ? 'is-changed' : ''} ${hidden ? 'is-hidden' : ''}" data-key="${esc(key)}">
    <div class="block__head"><span class="block__kind">${KIND(b)} ${state.texts?.[key]?.[lang] ? '<span class="tag tag--gold">שונה</span>' : ''} ${hidden ? '<span class="tag tag--muted">מוסתר באתר</span>' : ''}</span>
    <div class="row-tools">
      ${state.texts?.[key]?.[lang] ? '<button type="button" class="btn btn--line btn--sm" data-reset>להחזיר למקור</button>' : ''}
      <button type="button" class="btn btn--line btn--sm" data-hide>${hidden ? 'להציג באתר' : 'להסתיר מהאתר'}</button></div></div></div>`);
  const upd = val => { setText(lang, key, val); const ch = !!state.texts?.[key]?.[lang]; blk.classList.toggle('is-changed', ch); };
  if (b.sh === 'lead') {
    const cur = { lead: v.lead || '', text: v.text || '' };
    blk.append(field('מודגש', cur.lead, x => { cur.lead = x; upd({ ...cur }); }), field('המשך', cur.text, x => { cur.text = x; upd({ ...cur }); }, { multi: cur.text.length > 50 }));
  } else if (b.sh === 'lines') {
    blk.append(field('כל שורה בשורה נפרדת', v.text || '', x => upd({ text: x }), { multi: true, rows: 3 }));
  } else {
    blk.append(field('הטקסט <small class="muted">(Enter = שורה חדשה)</small>', v.text || '', x => upd({ text: x }), { multi: true, rows: 1 }));
  }
  blk.append(styleBox(key));
  blk.addEventListener('focusin', () => pvFocus(key));
  $('[data-reset]', blk)?.addEventListener('click', () => { delete state.texts[key][lang]; if (!Object.keys(state.texts[key]).length) delete state.texts[key]; touch(); render(); });
  $('[data-hide]', blk).addEventListener('click', () => { const t = (T()[key] ??= {}); if (t.hidden) delete t.hidden; else t.hidden = true; if (!Object.keys(t).length) delete T()[key]; touch(); render(); });
  return blk;
}
/* Design of one text: the same four simple choices for every text on the site. */
const STYLE_OPTS = [
  ['sz', 'גודל', [['', 'רגיל'], ['sm', 'קטן'], ['lg', 'גדול'], ['xl', 'גדול מאוד']]],
  ['c', 'צבע', [['', 'רגיל'], ['gold', 'זהב', '#D4A54C'], ['white', 'לבן', '#FFFFFF'], ['dark', 'כהה', '#14213D']]],
  ['it', 'אותיות', [['', 'רגיל'], ['off', 'ישרות'], ['on', 'נטויות']]],
  ['al', 'יישור', [['', 'רגיל'], ['right', 'ימין'], ['center', 'מרכז'], ['left', 'שמאל']]],
];
const openSty = new Set();   // design panels left open stay open when the page is redrawn
function setStyle(key, k, v) {
  const S = (state.styles ??= {}), o = { ...(S[key] || {}) };
  if (v) o[k] = v; else delete o[k];
  if (Object.keys(o).length) S[key] = o; else delete S[key];
  if (!Object.keys(S).length) delete state.styles;
  changed(); pvStyle(key); pvFocus(key);
}
function styleBox(key) {
  const box = html('<div class="sty"><button type="button" class="sty__toggle"></button><div class="sty__panel" hidden></div></div>');
  const tg = $('.sty__toggle', box), panel = $('.sty__panel', box);
  const cur = () => state.styles?.[key] || {};
  const sum = () => {
    const s = cur(), chosen = STYLE_OPTS.filter(([k]) => s[k]).map(([k, , o]) => o.find(x => x[0] === s[k])?.[1]).filter(Boolean);
    tg.innerHTML = `${panel.hidden ? '＋' : '−'} עיצוב הטקסט: גודל, צבע, יישור ${chosen.length ? `<span class="tag tag--gold">${esc(chosen.join(', '))}</span>` : ''}`;
  };
  const draw = () => {
    const s = cur();
    panel.innerHTML = STYLE_OPTS.map(([k, label, opts]) => `<div class="sty__row"><span>${label}</span><div class="seg">${opts.map(([v, t, sw]) =>
      `<button type="button" data-k="${k}" data-v="${v}" aria-pressed="${(s[k] || '') === v}">${sw ? `<i class="sw" style="background:${sw}"></i>` : ''}${t}</button>`).join('')}</div></div>`).join('')
      + `<div class="sty__foot"><p>רואים את השינוי מיד בתצוגה החיה. "רגיל" = כמו שהאתר בנוי. העיצוב חל על הטקסט הזה בכל השפות.</p>${Object.keys(s).length ? '<button type="button" class="btn btn--line btn--sm" data-reset-sty>איפוס העיצוב</button>' : ''}</div>`;
    $$('[data-k]', panel).forEach(b => b.addEventListener('click', () => { setStyle(key, b.dataset.k, b.dataset.v); draw(); sum(); }));
    $('[data-reset-sty]', panel)?.addEventListener('click', () => { STYLE_OPTS.forEach(([k]) => setStyle(key, k, '')); draw(); sum(); });
  };
  tg.addEventListener('click', () => { panel.hidden = !panel.hidden; panel.hidden ? openSty.delete(key) : (openSty.add(key), pvFocus(key)); sum(); });
  if (openSty.has(key)) panel.hidden = false;
  draw(); sum();
  return box;
}
function listEditor(key, hasLead, title) {
  const own = !!state.lists?.[key];
  const box = html(`<div><div class="subhead"><h3>${esc(title)} ${own ? '<span class="tag tag--gold">שונה</span>' : ''}</h3>
    <div class="row-tools">${own ? '<button type="button" class="btn btn--line btn--sm" data-reset>להחזיר למקור</button>' : ''}<button type="button" class="btn btn--dark btn--sm" data-add>+ הוספת פריט</button></div></div><div class="items"></div></div>`);
  const items = listItems(key);
  const list = $('.items', box);
  items.forEach((it, i) => {
    const v = it[lang] || {};
    const row = html(`<div class="item ${it.hidden ? 'is-hidden' : ''}"><div class="item__fields"></div></div>`);
    const edit = (k, x) => { const arr = listOwn(key); (arr[i][lang] ??= {})[k] = x; touch(); };
    const f = $('.item__fields', row);
    if (hasLead) f.append(field('מודגש', v.lead || '', x => edit('lead', x), { placeholder: lang !== 'he' ? (it.he?.lead || '') : '' }));
    f.append(field(hasLead ? 'המשך' : 'הטקסט', v.text || '', x => edit('text', x), { multi: (v.text || '').length > 50, placeholder: lang !== 'he' ? (it.he?.text || '') : '' }));
    row.append(tools(items, i, () => { ((state.lists ??= {})[key] ??= { items }); touch(); render(); }));
    list.append(row);
  });
  $('[data-add]', box).addEventListener('click', () => { listOwn(key).push({ he: { lead: '', text: '' } }); touch(); render(); });
  $('[data-reset]', box)?.addEventListener('click', () => { if (confirm('להחזיר את הרשימה למה שהיה במקור?')) { delete state.lists[key]; touch(); render(); } });
  return box;
}
function faqEditor(key) {
  const own = !!state.lists?.[key];
  const box = html(`<div><div class="subhead"><h3>השאלות והתשובות ${own ? '<span class="tag tag--gold">שונה</span>' : ''}</h3>
    <div class="row-tools">${own ? '<button type="button" class="btn btn--line btn--sm" data-reset>להחזיר למקור</button>' : ''}<button type="button" class="btn btn--dark btn--sm" data-add>+ שאלה חדשה</button></div></div><div class="items"></div></div>`);
  const items = listItems(key, true);
  const list = $('.items', box);
  items.forEach((it, i) => {
    const v = it[lang] || {};
    const row = html(`<div class="item ${it.hidden ? 'is-hidden' : ''}"><div class="item__fields"></div></div>`);
    const edit = (k, x) => { const arr = listOwn(key, true); (arr[i][lang] ??= {})[k] = x; touch(); };
    $('.item__fields', row).append(
      field('שאלה', v.q || '', x => edit('q', x), { placeholder: lang !== 'he' ? (it.he?.q || '') : '' }),
      field('תשובה', v.a || '', x => edit('a', x), { multi: true, rows: 3, placeholder: lang !== 'he' ? (it.he?.a || '') : '' }));
    row.append(tools(items, i, () => { ((state.lists ??= {})[key] ??= { items }); touch(); render(); }));
    list.append(row);
  });
  $('[data-add]', box).addEventListener('click', () => { listOwn(key, true).push({ he: { q: '', a: '' } }); touch(); render(); });
  $('[data-reset]', box)?.addEventListener('click', () => { if (confirm('להחזיר את השאלות למה שהיה במקור?')) { delete state.lists[key]; touch(); render(); } });
  return box;
}
/* ---------- 5. holidays: cards + a full page for each ---------- */
const STATIC_WIN = id => !!docs.he.getElementById(id)?.classList.contains('sheet');
/** A holiday's card. In the "Holidays" list it is short with a button to its tab; in its own tab it also has the page switch. */
function tripCard(t, i, inTab) {
  const ST = { open: ['ההרשמה פתוחה', 'tag--ok'], soon: ['בקרוב', 'tag--gold'], ended: ['הסתיים', 'tag--muted'], hidden: ['מוסתר', 'tag--muted'] };
  const tr = t[lang] || {}, W = () => (t[lang] ??= {});
  const el = html(`<article class="ecard ${t.status === 'hidden' ? 'is-hidden' : ''}"><div class="ecard__bar"><span class="ecard__title">${esc(t.he?.name || 'נופש')} <span class="tag ${ST[t.status]?.[1] || ''}">${ST[t.status]?.[0] || ''}</span></span></div><div class="ecard__body"></div></article>`);
  const bar = $('.ecard__bar', el);
  if (!inTab) {
    const b = html('<button type="button" class="btn btn--dark btn--sm">לעריכת הדף של הנופש ←</button>');
    b.addEventListener('click', () => go('trip-' + t.id));
    const tl = tools(state.trips, i, render, { hide: false, confirm: `למחוק את הנופש "${t.he?.name || ''}"?` });
    tl.prepend(b);
    bar.append(tl);
  } else if (t.id !== 'sukkot') {
    const del = html('<button type="button" class="btn btn--sm btn--danger">מחיקת הנופש</button>');
    del.addEventListener('click', () => { if (!confirm(`למחוק את הנופש "${t.he?.name || ''}" ואת הדף שלו?`)) return; state.trips.splice(i, 1); touch(); go('w-holidays'); });
    bar.append(del);
  }
  const body = $('.ecard__body', el);
  const st = html(`<label class="field"><span>מצב</span><select><option value="open">ההרשמה פתוחה</option><option value="soon">בקרוב</option><option value="ended">הסתיים</option><option value="hidden">מוסתר מהאתר</option></select></label>`);
  $('select', st).value = t.status || 'soon';
  $('select', st).addEventListener('change', e => { t.status = e.target.value; touch(); render(); });
  const g = html('<div class="grid2"></div>');
  g.append(field(`שם הנופש (${LNAME[lang]})`, tr.name || '', v => { W().name = v; touch(); drawNav(); }, { placeholder: lang !== 'he' ? t.he?.name : '' }),
    field(`מקום / שורה קטנה בכרטיס`, tr.place || '', v => { W().place = v; touch(); }, { placeholder: lang !== 'he' ? t.he?.place : '' }),
    field(`שורה בכרטיס בדף הראשי`, tr.subline || '', v => { W().subline = v; touch(); }, { placeholder: 'למשל: במלון נוף כנרת' }),
    field(`קישור להזמנה (${LNAME[lang]})`, t.bookingUrl?.[lang] || '', v => { (t.bookingUrl ??= {})[lang] = v.trim(); touch(); }, { dir: 'ltr', placeholder: 'https://' }));
  body.append(st, g, slot('תמונה לכרטיס', () => t.image, v => { t.image = v; }));
  if (inTab && t.id !== 'sukkot') {
    const pg0 = t.page || { on: false };
    const sw = html(`<label class="switch" style="margin-top:6px"><input type="checkbox" ${pg0.on ? 'checked' : ''}> לנופש יש דף משלו באתר</label>`);
    $('input', sw).addEventListener('change', e => { (t.page ??= {}).on = e.target.checked; t.link = t.page.on || STATIC_WIN(t.id) ? '#' + t.id : ''; touch(); render(); });
    body.append(sw);
    if (STATIC_WIN(t.id)) body.append(html(`<p class="hint" style="margin-top:10px">${pg0.on ? 'הדף שבונים למטה מחליף באתר את החלון הקיים של ' + esc(t.he?.name) + '.' : 'כרגע מוצג באתר החלון הקיים של ' + esc(t.he?.name) + ' (אפשר לערוך אותו למטה). כשמפעילים, בונים דף מלא כמו בסוכות, והוא מחליף אותו.'}</p>`));
  }
  return el;
}

/** The full page of a holiday: the same parts as the Sukkot window, each shown only when filled. */
function tripPageEditor(t) {
  const page = t.page;
  const p = page[lang] || {}, ph = page.he || {}, P = () => (page[lang] ??= {});
  const ph_ = k => (lang !== 'he' ? ph[k] || '' : '');
  const box = html('<div class="tp"></div>');
  const sec = (title, hint) => { const s = html(`<section class="tp__sec"><h3>${title}</h3>${hint ? `<p class="hint">${hint}</p>` : ''}</section>`); box.append(s); return s; };

  // Start from the Sukkot window (texts only), so the new page has the same shape right away.
  const tpl = html(`<div class="hint hint--box tp__tpl"><span>רוצים להתחיל מהר? אפשר למלא את הדף בטקסטים של חלון סוכות (בשלוש השפות), ואז לשנות רק מה שצריך.</span><button type="button" class="btn btn--line btn--sm">מילוי מהתבנית של סוכות</button></div>`);
  $('button', tpl).addEventListener('click', () => {
    if ((ph.title || ph.points?.length) && !confirm('זה יחליף את הטקסטים שכבר כתבתם בדף. להמשיך?')) return;
    fillFromSukkot(page); touch(); render();
  });
  box.append(tpl);

  const s1 = sec('פתיחה', `כותרת, פסקת פתיחה ונקודות חשובות (${LNAME[lang]}).`);
  s1.append(field('כותרת הדף', p.title || '', v => { P().title = v; touch(); }, { placeholder: ph_('title') || 'למשל: פסח במלון נוף כנרת' }),
    field('פסקת פתיחה', p.lead || '', v => { P().lead = v; touch(); }, { multi: true, placeholder: ph_('lead') || 'כמה משפטים שמזמינים להגיע' }));
  s1.append(pairList('נקודות חשובות', page, 'points', ['מודגש', 'המשך'], 'למשל: "פנסיון מלא" – "ארוחות עשירות בכשרות מהדרין".'));
  s1.append(field('הערה בסוף (רשות)', p.note || '', v => { P().note = v; touch(); }, { multi: true, placeholder: ph_('note') }));

  const s2 = sec('כפתורים', 'כפתור "בדיקת זמינות והזמנה" מופיע כשהמצב הוא "ההרשמה פתוחה" ויש קישור להזמנה (בשדות שלמעלה). אחרת מופיע "לעדכון ראשון".');
  s2.append(field(`קישור "לראות את החדרים" (${LNAME[lang]}, רשות)`, t.roomsUrl?.[lang] || '', v => { (t.roomsUrl ??= {})[lang] = v.trim(); touch(); }, { dir: 'ltr', placeholder: 'https://' }));

  const s3 = sec('סרטון ראשי', 'הסרטון הגדול ליד הפתיחה, כמו "למה La Belle Vie" בסוכות.');
  const g3 = html('<div class="grid2"></div>');
  g3.append(slot('הסרטון', () => page.video, v => { page.video = v; }, 'video'), slot('תמונת פתיחה לסרטון (או תמונה במקום סרטון)', () => page.image, v => { page.image = v; }));
  const g3b = html('<div class="grid2"></div>');
  g3b.append(field('שם הסרטון', p.videoTitle || '', v => { P().videoTitle = v; touch(); }, { placeholder: ph_('videoTitle') || 'למשל: למה פסח איתנו' }),
    field('שורה קטנה מתחת (רשות)', p.videoSub || '', v => { P().videoSub = v; touch(); }, { placeholder: ph_('videoSub') || 'למשל: חצי דקה' }));
  s3.append(g3, g3b);

  const s4 = sec('יום אחד אצלנו', 'לוח זמנים של יום בנופש. נשאר ריק? החלק לא יופיע.');
  s4.append(field('כותרת', p.dayTitle || '', v => { P().dayTitle = v; touch(); }, { placeholder: ph_('dayTitle') || 'יום אחד אצלנו' }),
    pairList('שעות ופעילויות', page, 'day', ['שעה', 'מה עושים'], 'למשל: "09:00" – "ארוחת בוקר".'));

  const s5 = sec('סרטונים של הנופש', 'הפס של הסרטונים, עם סרטונים של הנופש הזה בלבד (למשל סקי או פסח).');
  s5.append(field('כותרת הפס', p.videosTitle || '', v => { P().videosTitle = v; touch(); }, { placeholder: ph_('videosTitle') || 'רואים בעיניים' }));
  s5.append(videoCards(page.videos || [], () => (page.videos ??= [])));

  const s6 = sec('גלריה', 'תמונות מהנופש, עם כיתוב קטן לכל תמונה.');
  s6.append(field('כותרת הגלריה', p.galleryTitle || '', v => { P().galleryTitle = v; touch(); }, { placeholder: ph_('galleryTitle') || 'רגעים מהנופש' }));
  s6.append(galleryGrid(page.gallery || [], () => (page.gallery ??= [])));

  const s7 = sec('ציטוט של אורח', 'משפט של אורח בסוף הדף. נשאר ריק? לא יופיע.');
  s7.append(field('הציטוט', p.quote || '', v => { P().quote = v; touch(); }, { multi: true, placeholder: ph_('quote') }),
    field('מי אמר', p.cite || '', v => { P().cite = v; touch(); }, { placeholder: ph_('cite') || 'למשל: אורח בנופש פסח' }));

  const s8 = sec('תמונת רקע לכותרת', 'התמונה הגדולה בראש הדף.');
  s8.append(slot('תמונת רקע', () => page.banner, v => { page.banner = v; }));
  return box;
}

/** A list of {lead, text} pairs, kept per language (an empty translation shows the Hebrew one). */
function pairList(title, page, key, labels, hint) {
  const wrap = html(`<div><div class="subhead"><h4>${title}</h4><div class="row-tools"></div></div><div class="items"></div></div>`);
  const own = () => ((page[lang] ??= {})[key] ??= []);
  const list = (page[lang] && page[lang][key]) || [];
  const tools_ = $('.row-tools', wrap);
  if (lang !== 'he' && !list.length && page.he?.[key]?.length) {
    const cp = html('<button type="button" class="btn btn--line btn--sm">להעתיק מהעברית ולתרגם</button>');
    cp.addEventListener('click', () => { page[lang] ??= {}; page[lang][key] = clone(page.he[key]); touch(); render(); });
    tools_.append(cp);
  }
  const add = html('<button type="button" class="btn btn--dark btn--sm">+ הוספה</button>');
  add.addEventListener('click', () => { own().push({ lead: '', text: '' }); touch(); render(); });
  tools_.append(add);
  const L = $('.items', wrap);
  if (!list.length) L.append(html(`<p class="hint">${lang !== 'he' && page.he?.[key]?.length ? `עדיין לא תורגם: באתר ב${LNAME[lang]} יופיע כמו בעברית.` : hint}</p>`));
  list.forEach((x, k) => {
    const row = html('<div class="item"><div class="item__fields"></div></div>');
    $('.item__fields', row).append(field(labels[0], x.lead || '', v => { x.lead = v; touch(); }, { placeholder: lang !== 'he' ? page.he?.[key]?.[k]?.lead : '' }),
      field(labels[1], x.text || '', v => { x.text = v; touch(); }, { placeholder: lang !== 'he' ? page.he?.[key]?.[k]?.text : '' }));
    row.append(tools(list, k, render, { hide: false }));
    L.append(row);
  });
  return wrap;
}

/** Fills a holiday page with the texts of the Sukkot window (as they are on the site now). */
function fillFromSukkot(page) {
  for (const l of LANGS) {
    const sc = scopeOf(l, 'sukkot');
    const val = b => { const v = textVal(l, b.key); return [v?.lead, v?.text].filter(Boolean).join(' '); };
    const by = sel => sc.blocks.find(b => sel(b));
    const items = key => (state.lists?.[key]?.items?.map(it => it[l] || it.he) || sc.lists.find(x => x.key === key)?.items || []).map(x => ({ lead: x.lead || '', text: x.text || '' }));
    const q = by(b => b.tag === 'P' && b.el.closest('blockquote')), c = by(b => b.tag === 'CITE');
    page[l] = {
      ...(page[l] || {}),
      title: val(by(b => b.tag === 'H3' && /h2/.test(b.cls)) || {}) || '',
      lead: val(by(b => /lead/.test(b.cls)) || {}) || '',
      points: items('sukkot:L0'),
      dayTitle: val(by(b => b.tag === 'H3' && b.el.closest('.day')) || {}) || '',
      day: items('sukkot:L1'),
      quote: q ? val(q) : '', cite: c ? val(c) : '',
    };
  }
}

/* ---------- 6. team and the CEO letter ---------- */
function ceoCard() {
  const ceo = state.ceo, c = ceo[lang] || {}, C = () => (ceo[lang] ??= {});
  const k = card('דבר המנכ״ל', `המכתב של אילן בדף הראשי (${LNAME[lang]})`);
  k.append(slot('תמונה', () => ceo.photo, v => { ceo.photo = v; }));
  k.append(field('כותרת', c.title || '', v => { C().title = v; touch(); }),
    field('המכתב (שורה ריקה בין פסקאות)', (c.paragraphs || []).join('\n\n'), v => { C().paragraphs = v.split(/\n\s*\n/).map(s => s.trim()).filter(Boolean); touch(); }, { multi: true, rows: 8 }));
  const g = html('<div class="grid2"></div>');
  g.append(field('חתימה (שם)', c.name || '', v => { C().name = v; touch(); }), field('תפקיד', c.role || '', v => { C().role = v; touch(); }));
  k.append(g);
  return k;
}
function teamCard() {
  const t = card('הצוות', 'מופיע בדף הראשי ובחלון "מי אנחנו"', '<button class="btn btn--gold" data-add>+ איש צוות</button>');
  const list = html('<div class="cards"></div>');
  state.team.forEach((m, i) => {
    const tr = m[lang] || {}, W = () => (m[lang] ??= {});
    const el = html(`<article class="ecard"><div class="ecard__bar"><span class="ecard__title">${esc(m.he?.name || 'איש צוות')}</span></div><div class="ecard__body"></div></article>`);
    $('.ecard__bar', el).append(tools(state.team, i, render, { hide: false, confirm: `למחוק את ${m.he?.name || ''}?` }));
    const g2 = html('<div class="grid2"></div>');
    g2.append(field('שם', tr.name || '', v => { W().name = v; touch(); }, { placeholder: lang !== 'he' ? m.he?.name : '' }), field('תפקיד', tr.role || '', v => { W().role = v; touch(); }, { placeholder: lang !== 'he' ? m.he?.role : '' }));
    $('.ecard__body', el).append(slot('תמונה', () => m.photo, v => { m.photo = v; }), g2);
    list.append(el);
  });
  $('[data-add]', t).addEventListener('click', () => { state.team.push({ photo: '', he: { name: '', role: '' } }); touch(); render(); });
  t.append(list);
  return t;
}
function team(pg) { pg.append(teamCard(), ceoCard()); }

/* ---------- 7. videos ---------- */
/** Video cards for any list of videos (the Sukkot strip, or a holiday page). own() returns the saved array. */
function videoCards(items, own) {
  const box = html('<div><div class="cards"></div><div style="margin-top:12px"><button type="button" class="btn btn--gold">+ סרטון</button></div></div>');
  const list = $('.cards', box);
  if (!items.length) list.append(html('<p class="hint">עוד אין סרטונים. לוחצים "+ סרטון", מעלים את הקובץ ותמונת פתיחה.</p>'));
  items.forEach((v, i) => {
    const tr = v[lang] || {}, W = () => (own()[i][lang] ??= {});
    const el = html(`<article class="ecard ${v.hidden ? 'is-hidden' : ''}"><div class="ecard__bar"><span class="ecard__title">${esc(v.he?.title || 'סרטון')} ${v.hidden ? '<span class="tag tag--muted">מוסתר</span>' : ''}</span></div><div class="ecard__body"></div></article>`);
    $('.ecard__bar', el).append(tools(items, i, () => { own(); touch(); render(); }, { confirm: `למחוק את "${v.he?.title || 'הסרטון'}"?` }));
    const g = html('<div class="grid2"></div>');
    g.append(slot(`הסרטון (${LNAME[lang]}${lang !== 'he' ? ', רשות' : ''})`, () => tr.file, x => { W().file = x; }, 'video'), slot('תמונת פתיחה', () => tr.poster, x => { W().poster = x; }));
    $('.ecard__body', el).append(field(`שם הסרטון (${LNAME[lang]})`, tr.title || '', x => { W().title = x; touch(); }, { placeholder: lang !== 'he' ? v.he?.title : '' }), g);
    list.append(el);
  });
  $('button.btn--gold', box).addEventListener('click', () => { own().push({ he: { title: 'סרטון חדש', file: '', poster: '' } }); touch(); render(); });
  return box;
}
/* ---------- 8. gallery + window banners ---------- */
function galleryDefault() {
  const caps = l => [...docs[l].querySelectorAll('.gallery__item')].map(b => b.querySelector('span')?.textContent || '');
  const he = [...docs.he.querySelectorAll('.gallery__item')];
  const fr = caps('fr'), en = caps('en');
  return he.map((b, i) => ({ img: (b.dataset.full || '').replace(/^(\.\.\/)?/, ''), he: { cap: b.querySelector('span')?.textContent || '' }, fr: { cap: fr[i] || '' }, en: { cap: en[i] || '' } }));
}
/** A photo grid with captions and an upload button. own() returns the saved array. */
function galleryGrid(items, own) {
  const box = html('<div><div style="margin-bottom:12px"><label class="btn btn--gold">+ הוספת תמונות<input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden></label></div><div class="gal"></div></div>');
  const grid = $('.gal', box);
  if (!items.length) grid.append(html('<p class="hint">עוד אין תמונות. אפשר לבחור כמה תמונות בבת אחת.</p>'));
  items.forEach((p, i) => {
    const el = html(`<div class="gal__item ${p.hidden ? 'is-hidden' : ''}"><div class="gal__img"><img src="${esc(preview(p.img))}" alt="" loading="lazy"></div></div>`);
    el.append(field('כיתוב', p[lang]?.cap || '', v => { (own()[i][lang] ??= {}).cap = v; touch(); }, { placeholder: lang !== 'he' ? p.he?.cap : '' }));
    el.append(tools(items, i, () => { own(); touch(); render(); }, { confirm: 'למחוק את התמונה?' }));
    grid.append(el);
  });
  $('input', box).addEventListener('change', async e => {
    const files = [...e.target.files];
    if (!files.length) return;
    toast(`מעלה ${files.length} תמונות…`, 'info');
    try {
      for (const f of files) own().push({ img: await uploadFile(f), he: { cap: '' } });
      touch(); render(); toast('התמונות נוספו. לא לשכוח "שמירה ופרסום"');
    } catch (err) { toast(err.message === 'no-storage' ? 'האחסון עוד לא מחובר' : 'ההעלאה נכשלה', 'err'); }
  });
  return box;
}
/** The big background of a window (saved only when it differs from the original). */
function heroSlot(s) {
  const def = s.dataset.hero;
  return slot(SCOPE_NAME[s.id] || s.dataset.title, () => state.heroes?.[s.id] || 'media/' + def, v => {
    (state.heroes ??= {});
    if (!v || v === 'media/' + def) delete state.heroes[s.id]; else state.heroes[s.id] = v;
  }, /\.mp4$/.test(def) ? 'video' : 'image');
}
function banners(pg) {
  const h = card('תמונות רקע של החלונות', 'אפשר להחליף כל אחת גם מתוך הלשונית של החלון עצמו, ב"עמודי האתר".');
  const hg = html('<div class="grid2"></div>');
  [...docs.he.querySelectorAll('main > section.sheet[data-hero]')].forEach(s => hg.append(heroSlot(s)));
  h.append(hg);
  pg.append(h);
}

/* ---------- 9. contact details ---------- */
const CONTACT0 = {
  whatsapp: '058-518-2655', phone: '058-518-2655', phone2: '058-555-1826', email: 'LBV0585551826@gmail.com',
  instagram: 'https://www.instagram.com/la_belle_vie_lbv/', tiktok: 'https://www.tiktok.com/@la.belle.vie.event', facebook: 'https://www.facebook.com/share/1JXfFgiY9Y/', youtube: 'https://youtube.com/@lbv-la_belle_vie',
};
function contact(pg) {
  const ct = state.contact || {};
  const c = card('פרטי קשר', 'משתנים בבת אחת בכל האתר: בכפתורים הצפים, בתחתית, בחלון יצירת הקשר ובטופס הצעת המחיר.');
  const set = k => v => { const o = (state.contact ??= {}); v = v.trim(); if (!v || v === CONTACT0[k]) delete o[k]; else o[k] = v; if (!Object.keys(o).length) delete state.contact; touch(); };
  const g = html('<div class="grid2"></div>');
  g.append(field('וואטסאפ (לשם מגיעות גם בקשות הצעת המחיר)', ct.whatsapp || CONTACT0.whatsapp, set('whatsapp'), { dir: 'ltr' }),
    field('טלפון ראשי', ct.phone || CONTACT0.phone, set('phone'), { dir: 'ltr' }),
    field('טלפון נוסף', ct.phone2 || CONTACT0.phone2, set('phone2'), { dir: 'ltr' }),
    field('מייל', ct.email || CONTACT0.email, set('email'), { dir: 'ltr' }));
  c.append(g);
  const s = card('רשתות חברתיות', 'הכתובת המלאה של כל עמוד');
  const g2 = html('<div class="grid2"></div>');
  [['instagram', 'אינסטגרם'], ['tiktok', 'טיקטוק'], ['facebook', 'פייסבוק'], ['youtube', 'יוטיוב']].forEach(([k, n]) => g2.append(field(n, ct[k] || CONTACT0[k], set(k), { dir: 'ltr' })));
  s.append(g2);
  pg.append(c, s);
}

/* ---------- 10. statistics ---------- */
function stats(pg) {
  const months = [...Array(6)].map((_, i) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 5 + i); return d.toISOString().slice(0, 7); });
  const by = months.map(m => ({ m, q: leads.filter(l => (l.at || '').startsWith(m) && l.type === 'quote').length, s: leads.filter(l => (l.at || '').startsWith(m) && l.type !== 'quote').length }));
  const max = Math.max(1, ...by.map(x => x.q + x.s));
  const c = card('פניות ונרשמים לפי חודש', 'בקשות להצעת מחיר והרשמות לעדכונים, בחצי השנה האחרונה');
  c.append(html(`<div class="bars">${by.map(x => `<div><small>${x.q + x.s}</small><i style="height:${(x.q + x.s) / max * 100}%"></i><small>${x.m.slice(5)}/${x.m.slice(2, 4)}</small></div>`).join('')}</div>`));
  const ints = {};
  leads.filter(l => l.type !== 'quote').forEach(l => { const k = INTEREST[l.interest] || tripName(l.interest) || l.interest || 'אחר'; ints[k] = (ints[k] || 0) + 1; });
  const svc = {};
  leads.filter(l => l.type === 'quote').forEach(l => { const k = l.service || 'אחר'; svc[k] = (svc[k] || 0) + 1; });
  const two = html('<div class="grid2"></div>');
  const a = card('הרשמות לפי נושא', ''), b = card('בקשות לפי שירות', '');
  a.append(html(`<div>${Object.entries(ints).map(([k, n]) => `<p><b>${n}</b> · ${esc(k)}</p>`).join('') || '<p class="hint">עוד אין.</p>'}</div>`));
  b.append(html(`<div>${Object.entries(svc).map(([k, n]) => `<p><b>${n}</b> · ${esc(k)}</p>`).join('') || '<p class="hint">עוד אין.</p>'}</div>`));
  two.append(a, b);
  pg.append(...visitsCards(), c, two);
}

/* ---------- visitors and clicks (our own anonymous counter; see api/track.js) ---------- */
let visits = null;
const CLK = {
  whatsapp: 'לחיצה על וואטסאפ', phone: 'לחיצה על טלפון', email: 'לחיצה על מייל', quote_open: 'פתיחת טופס הצעת מחיר', quote_send: 'שליחת בקשה להצעת מחיר',
  signup_send: 'הרשמה לעדכונים', video: 'צפייה בסרטון', instagram: 'מעבר לאינסטגרם', tiktok: 'מעבר לטיקטוק', facebook: 'מעבר לפייסבוק',
  youtube: 'מעבר ליוטיוב', booking: 'הזמנת חדר', gala_demo: 'כניסה למערכת הגאלה',
};
async function loadVisits() {
  try { const r = await fetch('/api/visits?days=30', { cache: 'no-store' }); visits = r.ok ? await r.json() : { ready: false }; }
  catch (e) { visits = { ready: false }; }
}
const nf = n => new Intl.NumberFormat('he-IL').format(n || 0);
const top = (obj, label, n = 8) => {
  const all = Object.entries(obj || {}).sort((a, b) => b[1] - a[1]).slice(0, n);
  const max = Math.max(1, ...all.map(x => x[1]));
  return all.length ? `<div class="toplist">${all.map(([k, v]) => `<div><span>${esc(label(k))}</span><i style="width:${v / max * 100}%"></i><b>${nf(v)}</b></div>`).join('')}</div>` : '<p class="hint">עוד אין נתונים.</p>';
};
function visitsCards() {
  const v = card('מבקרים באתר', 'נספר אצלנו, בלי שמות ובלי עוגיות: כמה אנשים נכנסו, על מה לחצו ומאיפה הגיעו. 30 הימים האחרונים.');
  if (!visits) { v.append(html('<p class="hint">טוען…</p>')); loadVisits().then(() => ['stats', 'dashboard'].includes(page) && render()); return [v]; }
  if (!visits.ready) {
    v.append(html(`<div class="hint hint--box"><b>צריך לחבר פעם אחת מונה קטן (חינם), ואז כל ביקור וכל לחיצה נספרים:</b><ol>
      <li>נכנסים ל־Vercel, לפרויקט <b>lbv-portal</b> ← לשונית <b>Storage</b>.</li>
      <li><b>Create Database</b> ← בוחרים <b>Upstash for Redis</b> (או Redis) ← התוכנית החינמית ← <b>Create</b>.</li>
      <li>מחברים אותו לפרויקט <b>lbv-portal</b> (Connect), ואז <b>Redeploy</b>.</li></ol>
      <a class="btn btn--dark btn--sm" href="https://vercel.com/yichai/lbv-portal/stores" target="_blank" rel="noopener">לפתוח את Storage ב־Vercel ↗</a></div>`));
    return [v];
  }
  const d = visits.days || [];
  const max = Math.max(1, ...d.map(x => x.visitors));
  v.append(html(`<div class="stats">
      <div class="stat"><b>${nf(visits.today?.visitors)}</b><span>מבקרים היום</span></div>
      <div class="stat"><b>${nf(visits.week)}</b><span>מבקרים ב־7 ימים</span></div>
      <div class="stat stat--gold"><b>${nf(visits.period?.visitors)}</b><span>מבקרים ב־30 יום</span></div>
      <div class="stat"><b>${nf(visits.period?.views)}</b><span>כניסות לדפים ב־30 יום</span></div></div>`),
    html(`<div class="bars bars--days">${d.map(x => `<div title="${x.d}: ${x.visitors} מבקרים"><small>${x.visitors || ''}</small><i style="height:${x.visitors / max * 100}%"></i><small>${x.d.slice(8)}</small></div>`).join('')}</div>`));
  const winName = id => docs.he?.getElementById(id)?.dataset.title || SCOPE_NAME[id] || id;
  const two = html('<div class="grid2"></div>');
  const c1 = card('על מה לחצו', 'לחיצות שמראות עניין אמיתי'); c1.append(html(top(visits.clicks, k => CLK[k] || k, 13)));
  const c2 = card('אילו חלונות פתחו', ''); c2.append(html(top(visits.windows, winName)));
  const c3 = card('מאיפה הגיעו', ''); c3.append(html(top(visits.refs, k => (k === 'direct' ? 'כניסה ישירה / וואטסאפ' : k))));
  const dev = visits.devices || {}, all = (dev.mobile || 0) + (dev.desktop || 0) || 1, lg = visits.langs || {};
  const c4 = card('טלפון או מחשב, ובאיזו שפה', '');
  c4.append(html(`<div class="toplist">
      <div><span>טלפון</span><i style="width:${(dev.mobile || 0) / all * 100}%"></i><b>${Math.round((dev.mobile || 0) / all * 100)}%</b></div>
      <div><span>מחשב</span><i style="width:${(dev.desktop || 0) / all * 100}%"></i><b>${Math.round((dev.desktop || 0) / all * 100)}%</b></div></div>`),
    html(top(lg, k => ({ he: 'עברית', fr: 'צרפתית', en: 'אנגלית' })[k] || k)));
  two.append(c1, c2, c3, c4);
  return [v, two];
}

/* ---------- 11. guide, tech support and the first-visit tour ---------- */
const HOWTO = [
  ['לשנות טקסט באתר', ['כותבים מילה מהטקסט בחיפוש שלמעלה, ולוחצים על התוצאה.', 'או: "עמודי האתר" ← בוחרים את החלק (למשל "סוכות").', 'משנים את הטקסט בשדה. השדה נצבע בזהב כדי שתדעו מה שיניתם.', 'לוחצים "שמירה ופרסום" בפס שלמטה. תוך דקה זה באתר.'], 'w-home'],
  ['לראות איך זה ייראה, ולשנות גודל, צבע ויישור', ['במחשב: ליד העריכה מופיעה "תצוגה חיה" של האתר. בטלפון: לוחצים על הכפתור "תצוגה חיה" למטה.', 'בוחרים "מחשב" או "טלפון" כדי לראות איך זה ייראה בכל מסך.', 'כל מה שכותבים מופיע בתצוגה מיד, עוד לפני ששומרים. לחיצה על שדה מראה בתצוגה איפה הטקסט נמצא.', 'מתחת לכל טקסט לוחצים "עיצוב הטקסט" ובוחרים גודל, צבע, אותיות ישרות או נטויות, ויישור.', 'שורה חדשה: לוחצים Enter בתוך הטקסט.', 'כשזה נראה טוב, לוחצים "שמירה ופרסום".'], 'w-home'],
  ['לתרגם לצרפתית או לאנגלית', ['נכנסים לחלק שרוצים לתרגם.', 'למעלה בצד בוחרים "Français" או "English".', 'כל שדה מציג את העברית באפור, וכותבים מעליו את התרגום.', 'מה שלא תורגם יופיע באתר בעברית, אז אפשר לתרגם בהדרגה.'], 'w-home'],
  ['להסתיר משהו מהאתר בלי למחוק', ['ליד כל טקסט, פריט, סרטון או תמונה יש כפתור "להסתיר".', 'הדבר נשאר בניהול, חיוור, ואפשר להחזיר אותו בלחיצה על "להציג באתר".'], 'w-home'],
  ['לבנות דף לפסח, או לפתוח נופש חדש', ['"עמודי האתר" ← "נופשים" ← "+ נופש חדש" (או הלשונית "פסח").', 'כותבים שם ומצב ("בקרוב" או "ההרשמה פתוחה").', 'מסמנים "לנופש יש דף משלו באתר".', 'לוחצים "מילוי מהתבנית של סוכות" כדי להתחיל עם דף מלא, ומשנים מה שצריך.', 'מעלים סרטון ראשי, סרטונים לפס, תמונות לגלריה ותמונת רקע.', '"שמירה ופרסום". הנופש מופיע כרטיס בחלון "נופשים", עם דף משלו.'], 'w-holidays'],
  ['להוסיף סרטונים או תמונות', ['סרטונים ותמונות של סוכות: "עמודי האתר" ← "סוכות".', 'של נופש אחר: בלשונית של אותו נופש.', 'לוחצים "+ סרטון" או "+ הוספת תמונות" ובוחרים קבצים מהמחשב או מהטלפון.', 'אפשר לסדר בחיצים ↑↓, להסתיר או למחוק.'], 'trip-sukkot'],
  ['להכין הצעת מחיר ולשלוח ללקוח', ['"פניות" ← "הצעות מחיר" ← "+ הצעת מחיר חדשה". או ליד פנייה מהאתר: "הכנת הצעת מחיר", והפרטים שלה נכנסים לבד.', 'שלב 1: שם הלקוח, טלפון ופרטי האירוע. מה שלא ידוע יופיע כ"להשלמה".', 'שלב 2: לוחצים על הפרקים שכלולים (תכנון, עיצוב גרפי, ביום האירוע…). אפשר לשנות כל שורה.', 'שלב 3: כותבים סכום בכל שורת מחיר. הסה״כ והמע״מ מחושבים לבד.', '"שמירה ותצוגת ההצעה" מראה בדיוק מה הלקוח יראה, ומשם אפשר להוריד PDF.', '"שליחה ללקוח בוואטסאפ" שולחת לו קישור. כשהוא מאשר, ההצעה מסומנת "אושרה" עם השם שלו.'], 'quotes'],
  ['לטפל בפנייה', ['"פניות" ← "פניות ונרשמים". המספר הזהוב אומר כמה מחכות.', 'לוחצים "וואטסאפ" כדי לענות, או על מספר הטלפון כדי להתקשר.', 'כשסיימתם לוחצים "סימון כטופל". הפנייה עוברת ל"הכול".', '"ייצוא לאקסל" מוריד את כל הרשימה.'], 'inbox'],
  ['לשלוח מייל לכל הנרשמים', ['"פניות" ← "מייל לנרשמים".', 'בוחרים למי, כותבים נושא ותוכן.', 'שולחים קודם "שליחת בדיקה" למייל שלכם ובודקים איך זה נראה.', 'רק אז "שליחה לכל הנרשמים".'], 'mail'],
  ['להחליף טלפון, וואטסאפ או קישור', ['"הגדרות" ← "פרטי קשר וקישורים".', 'משנים את המספר או הכתובת. זה מתחלף בכל האתר בבת אחת.'], 'contact'],
  ['טעיתי, איך מבטלים?', ['לפני "שמירה ופרסום": לוחצים "ביטול השינויים" בפס שלמטה.', 'אחרי שפורסם: ליד הטקסט לוחצים "להחזיר למקור".'], 'w-home'],
];
function guide(pg) {
  const c = card('איך עושים…', 'לוחצים על נושא כדי לראות את הצעדים');
  const box = html('<div class="guide"></div>');
  HOWTO.forEach(([q, steps, to], i) => {
    const d = html(`<details><summary><span>${i + 1}</span>${esc(q)}</summary><ol>${steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol></details>`);
    const b = html('<button type="button" class="btn btn--line btn--sm go">לשם ←</button>');
    b.addEventListener('click', () => go(to));
    d.append(b);
    box.append(d);
  });
  c.append(box);
  const v = card('סרטון הדרכה', 'דקה אחת: כל מה שצריך לדעת על המערכת');
  v.append(html('<video class="guide__video" src="guide.mp4" poster="guide.jpg" controls playsinline preload="metadata"></video>'));
  const t = card('סיור קצר במערכת', 'מראה על המסך עצמו איפה כל דבר נמצא', '<button class="btn btn--gold" data-tour>להתחיל את הסיור</button>');
  $('[data-tour]', t).addEventListener('click', () => tour(true));
  pg.append(v, t, c);
}

async function support(pg) {
  const c = card('בדיקה שהכול מחובר', 'אם משהו כאן אדום, זו הסיבה שמשהו לא עובד');
  const list = html('<div class="checks"><p class="hint">בודק…</p></div>');
  c.append(list);
  const s = card('משהו לא עובד?', '');
  s.append(html(`<div><ol class="hint" style="padding-inline-start:20px;display:grid;gap:6px">
      <li>מרעננים את הדף (במחשב: F5, בטלפון: משיכה למטה).</li>
      <li>אם שמרתם ועדיין לא רואים את השינוי באתר: מחכים דקה ומרעננים את האתר.</li>
      <li>אם כתוב "פג תוקף הכניסה": נכנסים שוב עם הסיסמה. השינויים שלא נשמרו נשארים בדף עד שסוגרים אותו.</li>
      <li>קובץ גדול (סרטון) יכול לקחת כמה דקות להעלות. לא סוגרים את הדף באמצע.</li>
    </ol>
    <p class="hint">עדיין לא עובד? שולחים צילום מסך עם הסבר קצר:</p>
    <div class="row-tools"><a class="btn btn--dark" href="https://wa.me/972585182655?text=${encodeURIComponent('תקלה במערכת הניהול של האתר:')}" target="_blank" rel="noopener">דיווח בוואטסאפ</a>
      <a class="btn btn--line" href="mailto:LBV0585551826@gmail.com?subject=${encodeURIComponent('תקלה במערכת הניהול')}">דיווח במייל</a></div></div>`));
  pg.append(c, s);
  const rows = [];
  const add = (ok, title, text) => rows.push(`<div class="check"><i class="${ok === true ? 'ok' : ok === null ? 'warn' : 'err'}"></i><b>${title}</b><span>${text}</span></div>`);
  add(true, 'כניסה לניהול', 'מחובר');
  add(storage !== 'none', 'אחסון לתמונות, לסרטונים ולשמירה', storage === 'blob' ? 'מחובר' : storage === 'local' ? 'בדיקה במחשב' : 'לא מחובר: אי אפשר לשמור ולהעלות');
  let leadsOk = false;
  try { leadsOk = (await fetch('/api/leads', { cache: 'no-store' })).ok; } catch (e) {}
  add(leadsOk, 'אחסון פרטי לפניות ולנרשמים', leadsOk ? 'מחובר' : 'לא מחובר: פניות לא נשמרות');
  let mailOk = null;
  try { const r = await fetch('/api/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }); const j = await r.json().catch(() => ({})); mailOk = j.error === 'email-not-configured' ? false : r.status === 400 ? true : null; } catch (e) {}
  add(mailOk, 'שירות המיילים', mailOk ? 'מחובר' : mailOk === false ? 'עוד לא מחובר: צריך את המפתח של מערכת הגאלה (אבא)' : 'לא ידוע');
  let site = false;
  try { site = (await fetch('../', { cache: 'no-store' })).ok; } catch (e) {}
  add(site, 'האתר עצמו', site ? 'עולה' : 'לא עולה');
  add(null, 'ספירת מבקרים', 'מפעילים פעם אחת ב"הגדרות" ← "סטטיסטיקה"');
  list.innerHTML = rows.join('');
}

/** A short tour that points at each part of the screen. Shown once on the first visit, and from "הדרכה". */
/** The first time someone opens the app: one short window, 3 lines, once. Everything else is in "עזרה" → "הדרכה". */
function welcome() {
  if (me?.must) return;   // a first-time password is changed first
  try { if (localStorage.getItem('lbv-welcome') || localStorage.getItem('lbv-admin-tour')) return; localStorage.setItem('lbv-welcome', '1'); } catch (e) { return; }
  const el = html(`<div class="tour" role="dialog" aria-modal="true" aria-label="ברוכים הבאים" style="background:rgba(10,16,35,.45)"><div class="tour__card" style="top:50%;left:50%;transform:translate(-50%,-50%)">
    <h3>ברוכים הבאים${me && me.role !== 'owner' && me.name ? ', ' + esc(me.name) : ''}</h3>
    <p>${IN_APP ? 'במסך הבית לוחצים על אריח כדי להיכנס: לוח אירועים, מלונות, אמנים ועוד.' : 'בשורה למעלה בוחרים תחום: לוח אירועים, מלונות, אמנים ועוד.'}<br>רואים רק את מה שפתחו לכם.<br>צריכים עזרה? "עזרה" ואז "הדרכה".</p>
    <div class="tour__foot"><span></span><button type="button" class="btn btn--gold btn--sm" data-ok>הבנתי</button></div></div></div>`);
  const close = () => el.remove();
  $('[data-ok]', el).addEventListener('click', close);
  el.addEventListener('click', e => { if (e.target === el) close(); });
  el.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  document.body.append(el);
  $('[data-ok]', el).focus();
}
function tour(force) {
  try { if (!force && localStorage.getItem('lbv-admin-tour')) return; localStorage.setItem('lbv-admin-tour', '1'); } catch (e) {}
  const steps = [
    ['#groups', 'התחומים', 'בשורה הזאת בוחרים תחום: פניות, עמודי האתר, צוות, הגדרות ועזרה. המספר הזהוב = פניות שמחכות לכם.'],
    ['#tabs', 'הדפים בתוך התחום', 'כאן בוחרים דף. ב"עמודי האתר" יש לשונית לכל חלק באתר (סוכות, פסח, אירועים…), ובה כל מה ששייך אליו.'],
    ['#gq', 'חיפוש', 'כותבים מילה מהאתר או שם של לקוח, ומגיעים ישר למקום.'],
    ['#page', 'אזור העריכה', 'משנים כאן טקסטים, מעלים סרטונים ותמונות, מסתירים או מוסיפים. שדה ששונה נצבע בזהב.'],
    ['#langPick', 'שפות', 'עורכים בעברית. לחיצה על Français או English מציגה את אותו טקסט בשפה השנייה.'],
    [null, 'שמירה ופרסום', 'כשיש שינוי, מופיע למטה פס כהה עם "שמירה ופרסום". לוחצים, ותוך דקה זה באתר. אפשר גם לבטל.'],
    ['.grp[data-group="help"]', 'עזרה', 'בכל רגע: "עזרה" ← "הדרכה" (איך עושים כל דבר) או "תמיכה טכנית" (אם משהו לא עובד).'],
  ];
  if (page !== 'w-home' && $('#langPick').hidden) go('w-home');
  const el = html(`<div class="tour" role="dialog" aria-modal="true" aria-label="סיור"><div class="tour__ring"></div><div class="tour__card"><h3></h3><p></p><div class="tour__foot"><div class="tour__dots">${steps.map(() => '<i></i>').join('')}</div><div class="row-tools"><button type="button" class="btn btn--line btn--sm" data-skip>דילוג</button><button type="button" class="btn btn--gold btn--sm" data-next>הבא</button></div></div></div></div>`);
  document.body.append(el);
  let k = 0;
  const show = () => {
    const [sel, title, text] = steps[k];
    $('h3', el).textContent = title; $('p', el).textContent = text;
    $$('.tour__dots i', el).forEach((d, j) => d.classList.toggle('on', j === k));
    $('[data-next]', el).textContent = k === steps.length - 1 ? 'סיום' : 'הבא';
    const ring = $('.tour__ring', el), cardEl = $('.tour__card', el);
    const t = sel && $(sel);
    if (t && !t.hidden && t.offsetParent !== null) {
      t.scrollIntoView({ block: 'nearest' });
      const r0 = t.getBoundingClientRect();
      // Tall areas (the editing area) are framed only where they show on screen.
      const top = Math.max(r0.top, $('.hb').getBoundingClientRect().bottom + 8), bottom = Math.min(r0.bottom, innerHeight - 12);
      const r = { top, bottom, left: r0.left, width: r0.width, height: Math.max(40, bottom - top) };
      Object.assign(ring.style, { display: 'block', top: r.top - 6 + 'px', left: r.left - 6 + 'px', width: r.width + 12 + 'px', height: r.height + 12 + 'px' });
      const tall = r.height > innerHeight * .45;
      const below = !tall && r.bottom + 220 < innerHeight;
      cardEl.style.top = (tall ? r.top + 40 : below ? r.bottom + 18 : Math.max(12, r.top - 220)) + 'px';
      cardEl.style.left = Math.max(12, Math.min(innerWidth - cardEl.offsetWidth - 12, r.left + r.width / 2 - 180)) + 'px';
    } else {
      ring.style.display = 'none';
      cardEl.style.top = innerHeight / 2 - 110 + 'px';
      cardEl.style.left = innerWidth / 2 - cardEl.offsetWidth / 2 + 'px';
    }
  };
  $('[data-next]', el).addEventListener('click', () => { if (++k >= steps.length) el.remove(); else show(); });
  $('[data-skip]', el).addEventListener('click', () => el.remove());
  requestAnimationFrame(show);
}

/* ---------- 12. managers and permissions (owner only) ---------- */
const ROLE = {
  owner: ['בעלים', 'הכול, כולל הוספת מנהלים והרשאות'],
  admin: ['מנהל', 'הכול חוץ ממנהלים והרשאות'],
  editor: ['עורך תוכן', 'רק תוכן האתר: טקסטים, סרטונים ותמונות'],
  sales: ['פניות בלבד', 'רק פניות, נרשמים ומיילים'],
};
const CAN = { content: ['owner', 'admin', 'editor'], leads: ['owner', 'admin', 'sales'], mail: ['owner', 'admin', 'sales'], users: ['owner'] };
const canDo = perm => CAN[perm].includes(me?.role || 'owner');
const AREA_NAME = { events: 'לוח אירועים', hotels: 'בדיקת מלונות ואולמות', remote: 'השלט', simha: 'שמחה', gala: 'ערבי גאלה', booking: 'הרשמה לחגים', site: 'עריכת האתר', leads: 'פניות והצעות מחיר', nets: 'הרשתות (מספרים)', intake: 'טופס ללקוח', offers: 'הצעת מחיר מהמאגר', dayfile: 'תיק יום האירוע ותשלומים', wasend: 'תזמון הודעות וואטסאפ' };
async function users(pg) {
  const c = card('מנהלים והרשאות', 'כל מנהל נכנס עם שם משתמש וסיסמה משלו, ורואה רק את מה שמותר לו');
  c.append(html(`<div class="roles">${Object.entries(ROLE).map(([k, [n, d]]) => `<div><b>${n}</b>${d}</div>`).join('')}</div>`));
  const list = html('<div class="users"><p class="hint">טוען…</p></div>');
  c.append(list);
  const add = card('הוספת מנהל', 'שם המשתמש באותיות באנגלית או מספרים (למשל: maayan). הסיסמה לפחות 8 תווים. מוסרים אותה למנהל בעל פה או בהודעה.');
  const form = html(`<form class="grid2">
    <label class="field"><span>שם (כמו שיופיע)</span><input name="name" required placeholder="למשל: מעיין"></label>
    <label class="field"><span>שם משתמש לכניסה</span><input name="username" required dir="ltr" placeholder="maayan" pattern="[a-zA-Z0-9._-]{3,30}"></label>
    <label class="field"><span>סיסמה</span><input name="password" required dir="ltr" minlength="8" autocomplete="new-password"></label>
    <label class="field"><span>הרשאה</span><select name="role"><option value="editor">עורך תוכן</option><option value="sales">פניות בלבד</option><option value="admin">מנהל</option></select></label>
    <div><button class="btn btn--gold" type="submit">+ הוספת מנהל</button></div></form>`);
  add.append(form);
  pg.append(c, add);
  const load = async () => {
    const r = await fetch('/api/users', { cache: 'no-store' });
    if (!r.ok) { list.innerHTML = `<p class="hint">${r.status === 503 ? 'האחסון הפרטי עוד לא מחובר.' : 'לא הצלחנו לטעון.'}</p>`; return; }
    const data = await r.json();
    const arr = data.users || [], own = data.owner || { username: 'owner' };
    list.innerHTML = '';
    // The owner: a username of their choice, with the main password.
    const o = html(`<div class="user"><span class="user__ava">★</span>
      <div><b>הבעלים (אתם)</b><small>נכנסים עם שם המשתמש הזה והסיסמה שלכם${own.last ? ' · נכנס לאחרונה ' + date(own.last) : ''}</small></div>
      <div class="row-tools"><input aria-label="שם המשתמש של הבעלים" dir="ltr" value="${esc(own.username)}" style="width:150px"><button type="button" class="btn btn--dark btn--sm" data-user>שמירת שם המשתמש</button></div>
      <form class="user__pw" autocomplete="off"><span>סיסמה חדשה לבעלים (8 תווים לפחות). לא צריך את הסיסמה הישנה.</span>
        <div class="row-tools"><input type="password" name="next" aria-label="סיסמה חדשה" placeholder="סיסמה חדשה" minlength="8" required autocomplete="new-password" dir="ltr"><input type="password" name="again" aria-label="שוב את הסיסמה החדשה" placeholder="שוב את הסיסמה" minlength="8" required autocomplete="new-password" dir="ltr"><button type="submit" class="btn btn--gold btn--sm">החלפת הסיסמה</button></div></form>
      <label class="user__mail"><span>המייל שלכם בשמחה, בגאלה ובהרשמה לחגים</span><input type="email" dir="ltr" value="${esc(own.email || '')}" placeholder="name@example.com"></label></div>`);
    $('.user__mail input', o).addEventListener('change', async e => { const r2 = await fetch('/api/users?id=owner', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: e.target.value }) }); toast(r2.ok ? 'המייל נשמר' : 'המייל לא תקין', r2.ok ? 'ok' : 'err'); });
    $('.user__pw', o).addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target, next = f.next.value, again = f.again.value;
      if (next.length < 8) return toast('הסיסמה קצרה מדי: 8 תווים לפחות', 'err');
      if (next !== again) return toast('שתי הסיסמאות לא זהות', 'err');
      const r2 = await fetch('/api/users?id=owner', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: next }) });
      if (r2.ok) { f.reset(); toast('הסיסמה הוחלפה. מהכניסה הבאה נכנסים איתה'); } else toast('הסיסמה לא הוחלפה. נסו שוב', 'err');
    });
    $('[data-user]', o).addEventListener('click', async () => {
      const v = $('input', o).value.trim().toLowerCase();
      if (!/^[a-z0-9._-]{3,30}$/.test(v)) return toast('שם משתמש: 3 תווים לפחות, באנגלית או מספרים', 'err');
      const r2 = await fetch('/api/users?id=owner', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: v }) });
      toast(r2.ok ? `נשמר. מעכשיו נכנסים עם שם המשתמש "${v}"` : r2.status === 409 ? 'שם המשתמש תפוס' : 'לא נשמר', r2.ok ? 'ok' : 'err');
    });
    list.append(o);
    if (!arr.length) list.append(html('<p class="hint">עוד אין מנהלים נוספים.</p>'));
    arr.forEach(u => {
      const row = html(`<div class="user"><span class="user__ava">${esc((u.name || '?').charAt(0))}</span>
        <div><b>${esc(u.name)}</b><small dir="auto">${esc(u.username)} · ${u.last ? 'נכנס לאחרונה ' + date(u.last) : 'עוד לא נכנס'}</small></div>
        <div class="row-tools"><select aria-label="הרשאה">${['admin', 'editor', 'sales'].map(k => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${ROLE[k][0]}</option>`).join('')}</select>
          <button type="button" class="btn btn--line btn--sm" data-pw>סיסמה חדשה</button><button type="button" class="icon icon--del" data-del title="הסרה">✕</button></div>
        <label class="user__mail"><span>המייל של ${esc(u.name)} בשמחה, בגאלה ובהרשמה לחגים</span><input type="email" dir="ltr" value="${esc(u.email || '')}" placeholder="name@example.com"></label>
        <fieldset class="user__areas"><legend>מה ${esc(u.name)} רואה באפליקציה</legend>${(u.may || []).map(a => `<label class="chk"><input type="checkbox" value="${a}" ${(u.areas || []).includes(a) ? 'checked' : ''}><span>${AREA_NAME[a] || a}</span></label>`).join('')}</fieldset></div>`);
      const patch = async b => { const r2 = await fetch(`/api/users?id=${encodeURIComponent(u.id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); toast(r2.ok ? 'עודכן' : 'לא הצלחנו לעדכן', r2.ok ? 'ok' : 'err'); };
      $('select', row).addEventListener('change', async e => { await patch({ role: e.target.value }); load(); });
      $('.user__mail input', row).addEventListener('change', e => patch({ email: e.target.value }));
      $$('.user__areas input', row).forEach(x => x.addEventListener('change', () => patch({ areas: $$('.user__areas input', row).filter(y => y.checked).map(y => y.value) })));
      $('[data-pw]', row).addEventListener('click', () => { const pw = prompt(`סיסמה חדשה ל${u.name} (לפחות 8 תווים):`); if (pw && pw.length >= 8) patch({ password: pw }); else if (pw) toast('הסיסמה קצרה מדי', 'err'); });
      $('[data-del]', row).addEventListener('click', async () => { if (!confirm(`להסיר את ${u.name}? הוא לא יוכל להיכנס יותר.`)) return; const r2 = await fetch(`/api/users?id=${encodeURIComponent(u.id)}`, { method: 'DELETE' }); if (r2.ok) { toast('הוסר'); load(); } else toast('לא הצלחנו להסיר', 'err'); });
      list.append(row);
    });
  };
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(form));
    const r = await fetch('/api/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    if (r.ok) { form.reset(); toast(`נוסף. מוסרים ל${b.name}: שם משתמש ${b.username.toLowerCase()} והסיסמה שבחרתם`); load(); }
    else toast(r.status === 409 ? 'שם המשתמש הזה כבר קיים' : 'בדקו: שם, שם משתמש באנגלית, וסיסמה של 8 תווים לפחות', 'err');
  });
  load();
}

/* ---------- 13. my account: change my own password ---------- */
function account(pg) {
  const c = card('החשבון שלי', me ? `${me.role === 'owner' ? 'הבעלים' : esc(me.name)} · ${ROLE[me.role]?.[0] || ''}` : '');
  const form = html(`<form style="max-width:460px">
    <label class="field"><span>הסיסמה הנוכחית</span><input type="password" name="current" required autocomplete="current-password" dir="ltr"></label>
    <label class="field"><span>סיסמה חדשה (8 תווים לפחות)</span><input type="password" name="next" required minlength="8" autocomplete="new-password" dir="ltr"></label>
    <label class="field"><span>שוב את הסיסמה החדשה</span><input type="password" name="again" required minlength="8" autocomplete="new-password" dir="ltr"></label>
    <button class="btn btn--gold" type="submit">החלפת הסיסמה</button></form>`);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    if (f.next !== f.again) return toast('הסיסמאות החדשות לא זהות', 'err');
    if (f.next.length < 8) return toast('הסיסמה החדשה קצרה מדי', 'err');
    const r = await fetch('/api/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ current: f.current, next: f.next }) });
    if (r.ok) { form.reset(); toast('הסיסמה הוחלפה. בפעם הבאה נכנסים עם הסיסמה החדשה'); if (me?.must) { me.must = false; go(IN_APP ? 'apphome' : 'dashboard'); } }
    else toast(r.status === 403 ? 'הסיסמה הנוכחית לא נכונה' : 'לא הצלחנו להחליף. נסו שוב', 'err');
  });
  if (me?.must) c.append(html('<p class="hint" style="margin-bottom:14px;font-weight:700">זו כניסה ראשונה עם סיסמה זמנית. בחרו סיסמה משלכם, ואז נפתח לכם כל השאר.</p>'));
  c.append(form);
  if (me?.role === 'owner') c.append(html('<p class="hint" style="margin-top:14px">הסיסמה הראשית שמוגדרת בחשבון האחסון ממשיכה לעבוד כגיבוי, למקרה ששכחתם את החדשה.</p>'));
  pg.append(c);
}

/* ---------- 14. quotes: build a branded quote, send it, see when the client approves ---------- */
let quotesList = null, quoteCat = null, qEdit = null, qDirty = false, qCatLang = 'he';
let qCall = null;   // owner 22.11: the call this draft came from { who, phone, at, summary } (shown above the editor, not saved in the quote)
const qOpen = new Set();   // services whose details are open in the editor
const Q_STATUS = { draft: ['טיוטה', 'tag--muted'], sent: ['נשלחה', 'tag--blue'], accepted: ['אושרה', 'tag--ok'] };
const Q_TYPES = { he: ['ערב דינר / התרמה', 'חתונה', 'בר מצווה', 'בת מצווה', 'נופש סוכות', 'נופש פסח', 'אירוע חברה', 'ניהול רשתות חברתיות'], fr: ['Gala / dîner de bienfaisance', 'Mariage', 'Bar-mitsva', 'Bat-mitsva', 'Séjour Souccot', 'Séjour Pessah', 'Événement d’entreprise', 'Réseaux sociaux'] };
const qMoney = (v, cur) => new Intl.NumberFormat('he-IL', { style: 'currency', currency: cur === 'EUR' ? 'EUR' : 'ILS', maximumFractionDigits: 2 }).format(v || 0);
/** Priced services + extra lines + the packages' setup; then discount and VAT. */
function qTotals(q) {
  const sub = (q.sections || []).reduce((s, x) => s + (Number(x.price) || 0), 0)
    + (q.services || []).reduce((s, x) => s + (Number(x.price) || 0), 0)
    + (q.items || []).reduce((s, it) => s + (Number(it.qty) || 1) * (Number(it.price) || 0), 0)
    + (q.packages?.setup ? Number(q.packages.setup.price) || 0 : 0);
  const after = Math.max(0, sub - (Number(q.discount) || 0));
  const r = (Number(q.vatRate) || 18) / 100;
  if (q.vat === 'plus') return { sub, after, vat: after * r, total: after * (1 + r) };
  if (q.vat === 'incl') return { sub, after, vat: after - after / (1 + r), total: after };
  return { sub, after, vat: 0, total: after };
}
const waNum = phone => { let d = String(phone || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '972' + d.slice(1); return d; };
const qLink = q => `${location.origin}/quote/?id=${encodeURIComponent(q.id)}&t=${encodeURIComponent(q.token)}`;
async function loadQuotes() {
  try { const r = await fetch('/api/quotes', { cache: 'no-store' }); quotesList = r.ok ? await r.json() : []; } catch (e) { quotesList = []; }
}
async function loadQuoteCatalog() {
  if (quoteCat) return quoteCat;
  try {
    const r = await fetch('/api/quotes?catalog', { cache: 'no-store' }); const j = r.ok ? await r.json() : {};
    // A template saved before the current version (the company's full devis) is replaced by it; saved packages are kept.
    quoteCat = j.sections && (j.version || 0) >= QUOTE_DEFAULTS.version ? j : { ...clone(QUOTE_DEFAULTS), ...(j.social?.he?.extras ? { social: j.social } : {}) };
  }
  catch (e) { quoteCat = clone(QUOTE_DEFAULTS); }
  // Packages saved before the exact list (with add-ons) existed are replaced by it.
  if (!quoteCat.social?.he?.extras) quoteCat.social = clone(QUOTE_DEFAULTS.social);
  return quoteCat;
}
/** A new quote in the company's template, optionally filled from a request that came from the site. */
function newQuote(lead) {
  const lang = lead?.lang === 'fr' ? 'fr' : 'he', D = quoteCat[lang] || QUOTE_DEFAULTS[lang];
  const services = (QUOTE_DEFAULTS.services?.[lang] || []).map((v, k) => ({ id: 's' + k + Date.now().toString(36), name: v.name, price: 0, unit: '', note: '' }));
  return {
    lang, currency: 'ILS', status: 'draft',
    title: D.title + (lead?.service ? ` — ${lead.service}` : ''), subtitle: D.subtitle,
    client: { name: lead?.name || '', phone: lead?.phone || '', email: lead?.email || '' },
    event: { type: lead?.service || '', date: lead?.date || '', place: '', guests: lead?.guests || '' },
    intro: D.intro, introTitle: D.introTitle || '', brandLine: D.brandLine || '', sectionsTitle: '-', fullDetails: true,
    finTitle: D.finTitle || '', finNote: D.finNote || '', okNote: D.okNote || '',
    services, sections: [
      ...services.flatMap((v, k) => (QUOTE_DEFAULTS.services?.[lang]?.[k]?.chapters || []).map(i => quoteCat.sections[i]?.[lang]).filter(Boolean)
        .map(c => ({ title: c.title, bullets: [...c.bullets], price: 0, unit: '', svc: v.id }))),
      // The chapters that come after the prices (collaboration, payment terms) are in every quote from the start.
      ...quoteCat.sections.filter(s => s.afterPrice && s[lang]?.title).map(s => ({ title: s[lang].title, bullets: [...s[lang].bullets], price: 0, unit: '', afterPrice: true }))],
    items: [], packages: null, included: [], excluded: [], cancellation: '',
    discount: 0, vat: 'plus', vatRate: quoteCat.vatRate || 18, vatNote: '', payment: D.payment || '', validDays: 30,
    closing: D.closing, tagline: D.tagline, leadId: lead?.id || '',
  };
}
/** What a call tells about the event: type, date, guests (plain reading of the summary; anything not found stays empty). */
function fromCall(x) {
  const t = String(x.summary || '');
  const TYPES = [['בר מצווה', 'בר מצווה'], ['בר-מצווה', 'בר מצווה'], ['בת מצווה', 'בת מצווה'], ['בת-מצווה', 'בת מצווה'], ['חתונה', 'חתונה'], ['שבת חתן', 'שבת חתן'], ['גאלה', 'ערב דינר / התרמה'], ['התרמה', 'ערב דינר / התרמה'], ['סוכות', 'נופש סוכות'], ['פסח', 'נופש פסח'], ['אירוע חברה', 'אירוע חברה'], ['הופעה', 'הופעה']];
  const type = (TYPES.find(([k]) => t.includes(k)) || [])[1] || '';
  const g = t.match(/(\d{2,4})\s*(אורחים|איש|אנשים|משתתפים|מוזמנים)/);
  const d = t.match(/\b(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?\b/);
  // an unknown number: the contact's name as the phone saved it in the file name ("שיחה Yoni Assous_261119_163751.m4a")
  const fileName = String(x.name || '').split(' · ')[0].replace(/\.[a-z0-9]+$/i, '').replace(/_\d{6}_\d{6}$/, '').replace(/^(הקלטת שיחה|שיחה)\s*/, '').trim();
  return { name: x.who && x.cat !== 'other' ? x.who : /\d{6}/.test(fileName) ? '' : fileName, phone: x.phone || '', service: type, guests: g ? g[1] : '', date: d ? d[0] : '', call: { who: x.who || (/\d{6}/.test(fileName) ? '' : fileName) || 'מספר לא ידוע', phone: x.phone || '', at: x.at, summary: t, artist: x.artist || (x.cat === 'artist' ? x.who : '') } };
}
async function startQuote(lead) {
  await loadQuoteCatalog();
  qCall = lead?.call || null;
  qEdit = newQuote(lead); qDirty = !!lead; qOpen.clear();
  if (page === 'quotes') render(); else go('quotes');
}
let offerStart = null;
/** owner 25.11: הצעת מחיר מהמאגר → the client's quote (new, or the same one updated). Only the final prices go in. */
async function quoteFromOffer(o, items) {
  await loadQuoteCatalog();
  let q = null;
  if (o.quoteId) { try { const r = await fetch('/api/quotes?id=' + encodeURIComponent(o.quoteId), { cache: 'no-store' }); if (r.ok) q = await r.json(); } catch (e) { q = null; } }
  if (q) {
    delete q.token;
    q.items = items;
    q.client = { ...q.client, name: o.client.name, phone: o.client.phone, email: o.client.email || q.client?.email || '' };
    q.event = { ...q.event, type: o.event.type, date: o.event.date, guests: String(o.event.guests || ''), place: o.event.place || q.event?.place || '' };
  } else {
    q = newQuote({ lang: o.lang, name: o.client.name, phone: o.client.phone, email: o.client.email, service: o.event.type, date: o.event.date, guests: String(o.event.guests || '') });
    q.services = []; q.sections = q.sections.filter(s => s.afterPrice); q.items = items; q.event.place = o.event.place || '';
  }
  const r = await fetch('/api/quotes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(q) });
  if (r.status === 401) { toast('פג תוקף הכניסה. היכנסו שוב', 'err'); showLogin(); return null; }
  if (r.status === 403) { toast('כדי ליצור הצעה ללקוח צריך גם הרשאה ל"פניות והצעות מחיר"', 'err'); return null; }
  if (!r.ok) { toast('השמירה נכשלה. נסו שוב', 'err'); return null; }
  quotesList = null;
  return r.json();
}
async function saveQuote(extra = {}) {
  const r = await fetch('/api/quotes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...qEdit, ...extra }) });
  if (r.status === 401) { toast('פג תוקף הכניסה. היכנסו שוב', 'err'); showLogin(); return null; }
  if (!r.ok) { toast(r.status === 503 ? 'האחסון הפרטי עוד לא מחובר' : 'השמירה נכשלה. נסו שוב', 'err'); return null; }
  qEdit = await r.json(); qDirty = false; quotesList = null;
  return qEdit;
}

function quotes(pg) {
  if (!quoteCat) { pg.append(html('<p class="hint">טוען…</p>')); loadQuoteCatalog().then(() => page === 'quotes' && render()); return; }
  if (qEdit) return quoteEditor(pg);
  if (!quotesList) { pg.append(html('<p class="hint">טוען את ההצעות…</p>')); loadQuotes().then(() => page === 'quotes' && render()); return; }
  const c = card('הצעות מחיר', 'כל ההצעות ששלחתם, ומי כבר אישר', '<button type="button" class="btn btn--gold" data-new>+ הצעת מחיר חדשה</button>');
  $('[data-new]', c).addEventListener('click', () => startQuote(null));
  if (!quotesList.length) c.append(html('<p class="empty">עוד אין הצעות. לוחצים "הצעת מחיר חדשה", או "הכנת הצעת מחיר" ליד פנייה שהגיעה מהאתר.</p>'));
  quotesList.forEach(q => {
    const st = Q_STATUS[q.status] || Q_STATUS.draft, tot = qTotals(q);
    const row = html(`<article class="lead">
      <div><div class="lead__name">${esc(q.client?.name || 'ללא שם')} <span class="tag ${st[1]}">${st[0]}</span> <span class="tag">${esc(q.number || '')}</span></div>
        <div class="lead__meta"><span>${esc(q.event?.type || q.title || '')}</span>${tot.total ? `<b>${qMoney(tot.total, q.currency)}</b>` : ''}<span>${date(q.createdAt)}</span>
        ${q.status === 'accepted' ? `<span>אושרה על ידי ${esc(q.accepted?.name || '')}${q.accepted?.package ? `, חבילת ${esc(q.accepted.package)}` : ''}, ${date(q.accepted?.at)}</span>` : ''}</div></div>
      <div class="row-tools">
        <button type="button" class="btn btn--line btn--sm" data-edit>עריכה</button>
        <a class="btn btn--line btn--sm" href="${esc(qLink(q))}" target="_blank" rel="noopener">צפייה</a>
        <button type="button" class="btn btn--line btn--sm" data-copy>העתקת קישור</button>
        <button type="button" class="icon icon--del" data-del title="מחיקה">✕</button></div></article>`);
    $('[data-edit]', row).addEventListener('click', () => { qEdit = clone(q); qCall = null; qDirty = false; qOpen.clear(); render(); });
    $('[data-copy]', row).addEventListener('click', async () => { try { await navigator.clipboard.writeText(qLink(q)); toast('הקישור הועתק'); } catch (e) { prompt('הקישור להצעה:', qLink(q)); } });
    $('[data-del]', row).addEventListener('click', async () => {
      if (!confirm(`למחוק את ההצעה ${q.number}? אי אפשר לשחזר.`)) return;
      const r = await fetch(`/api/quotes?id=${encodeURIComponent(q.id)}`, { method: 'DELETE' });
      if (!r.ok) return toast('המחיקה נכשלה', 'err');
      quotesList = quotesList.filter(x => x !== q); render(); toast('נמחקה');
    });
    c.append(row);
  });
  pg.append(c, quoteCatalogCard());
}

function quoteEditor(pg) {
  const q = qEdit, he = q.lang !== 'fr';
  const dirty = () => { qDirty = true; };
  const reDraw = () => { const y = scrollY; render(); scrollTo({ top: y }); };
  const head = html(`<div class="qbar">
    <button type="button" class="btn btn--line" data-back>→<span class="dsk"> לרשימה</span></button>
    <b>${q.id ? `הצעה ${esc(q.number)}` : 'הצעת מחיר חדשה'}</b>
    <span class="qbar__total" data-total></span>
    <span class="qbar__sp"></span>
    <button type="button" class="btn btn--line" data-save>שמירה</button>
    <button type="button" class="btn btn--dark" data-view><span class="dsk">לראות את </span>ההצעה</button>
    <button type="button" class="btn btn--gold" data-wa><span class="dsk">שליחה ב</span>וואטסאפ</button></div>`);
  const totalEls = [];
  const drawTotal = () => {
    const t = qTotals(q);
    const txt = `סה״כ: ${qMoney(t.total, q.currency)}${q.packages ? ' + חבילה חודשית' : ''}`;
    $('[data-total]', head).textContent = txt;
    totalEls.forEach(f => f(t));
  };
  $('[data-back]', head).addEventListener('click', () => { if (qDirty && !confirm('יש שינויים שלא נשמרו. לצאת בלי לשמור?')) return; qEdit = null; qCall = null; render(); });
  $('[data-save]', head).addEventListener('click', async () => { if (await saveQuote()) { toast('ההצעה נשמרה'); reDraw(); } });
  $('[data-view]', head).addEventListener('click', async () => {
    const w = window.open('', '_blank');
    const s = await saveQuote();
    if (s) { w ? (w.location = qLink(s)) : window.open(qLink(s), '_blank'); reDraw(); } else w?.close();
  });
  $('[data-wa]', head).addEventListener('click', async () => {
    if (!q.client.phone) return toast('חסר טלפון של הלקוח (בשלב 1)', 'err');
    const w = window.open('', '_blank');
    const s = await saveQuote({ status: 'sent' });
    if (!s) return w?.close();
    const msg = s.lang === 'fr'
      ? `Bonjour ${s.client.name},\nVoici notre devis${s.event.type ? ` pour ${s.event.type}` : ''} :\n${qLink(s)}\nVous pouvez le consulter, le télécharger en PDF et le valider en ligne.\nLA BELLE VIE`
      : `שלום ${s.client.name},\nמצורפת הצעת המחיר שלנו${s.event.type ? ` ל${s.event.type}` : ''}:\n${qLink(s)}\nאפשר לצפות, להוריד כ-PDF ולאשר ישירות מהקישור.\nLa Belle Vie`;
    const url = `https://wa.me/${waNum(s.client.phone)}?text=${encodeURIComponent(msg)}`;
    w ? (w.location = url) : window.open(url, '_blank');
    reDraw();
  });

  // 1. Client and event
  const c1 = card('1. הלקוח והאירוע', 'מופיע בהצעה תחת "לכבוד". שדה ריק לא מופיע. השפה קובעת את כל הכותרות בהצעה.');
  const lang = html(`<div class="seg" role="group" aria-label="שפת ההצעה"><button type="button" data-l="he" aria-pressed="${he}">ההצעה בעברית</button><button type="button" data-l="fr" aria-pressed="${!he}">L’offre en français</button></div>`);
  $$('[data-l]', lang).forEach(b => b.addEventListener('click', () => {
    if (b.dataset.l === q.lang) return;
    if ((q.sections.length || q.packages) && !confirm('להחליף את שפת ההצעה? השירותים שבחרתם יוסרו ותבחרו אותם שוב בשפה החדשה.')) return;
    const D = quoteCat[b.dataset.l];
    const fresh = newQuote({ lang: b.dataset.l });
    Object.assign(q, { lang: b.dataset.l, title: D.title, subtitle: D.subtitle, intro: D.intro, introTitle: fresh.introTitle, brandLine: fresh.brandLine, finTitle: fresh.finTitle, finNote: fresh.finNote, okNote: fresh.okNote,
      closing: D.closing, tagline: D.tagline, payment: D.payment || '', services: fresh.services, sections: fresh.sections, items: fresh.items, packages: null });
    dirty(); reDraw();
  }));
  const g1 = html('<div class="grid3"></div>');
  const dl = html(`<datalist id="qTypes">${Q_TYPES[q.lang].map(t => `<option value="${esc(t)}">`).join('')}</datalist>`);
  g1.append(
    field('שם הלקוח / המוסד', q.client.name, v => { q.client.name = v; dirty(); }),
    field('טלפון', q.client.phone, v => { q.client.phone = v; dirty(); }, { dir: 'ltr' }),
    field('מייל', q.client.email, v => { q.client.email = v; dirty(); }, { dir: 'ltr' }),
    field('סוג האירוע', q.event.type, v => { q.event.type = v; dirty(); }),
    field('תאריך האירוע', q.event.date, v => { q.event.date = v; dirty(); }, { placeholder: 'למשל 12.03.2027' }),
    );
  $('input', g1.children[3]).setAttribute('list', 'qTypes');
  const fd = html(`<label class="np"><input type="checkbox" ${q.fullDetails ? 'checked' : ''}> להציג את כל פרטי הלקוח והאירוע, גם מה שעוד חסר ("להשלמה")</label>`);
  $('input', fd).addEventListener('change', e => { q.fullDetails = e.target.checked; dirty(); });
  c1.append(lang, g1, dl);

  // 2. Services and prices: each service has one overall price, and inside it the chapters it includes
  // (quotes made before services keep the older list, with a button to rebuild them).
  let c2;
  const svcMode = Array.isArray(q.services) && q.services.length > 0;
  if (svcMode) {
    c2 = card('2. השירותים והמחירים', 'לכל שירות מחיר אחד כולל. בתוך כל שירות מסמנים מה הוא כולל, והלקוח רואה הכול מפורט מתחת למחיר.');
    const L = 'אבגדהוזחטיכלמנ';
    const svcName = id => q.services.find(v => v.id === id)?.name || '';
    const chapters = quoteCat.sections.filter(s => !s.afterPrice).map(s => s[q.lang] || s.he).filter(s => s && s.title);
    (q.services || []).forEach((v, i) => {
      const box = html(`<div class="svcbox"><div class="svcbox__head"><span class="svcbox__k">${L[i] || i + 1}</span></div></div>`);
      const head = $('.svcbox__head', box);
      const nm = html('<input type="text" class="svcbox__name" placeholder="שם השירות, למשל: הפקת האירוע" aria-label="שם השירות">');
      nm.value = v.name || '';
      nm.addEventListener('input', () => { v.name = nm.value; dirty(); });
      const pr = html(`<div class="svc__price svcbox__price"><input type="number" inputmode="decimal" dir="ltr" placeholder="מחיר כולל" aria-label="מחיר כולל לשירות"><span>${q.currency === 'EUR' ? '€' : '₪'}</span></div>`);
      $('input', pr).value = v.price || '';
      $('input', pr).addEventListener('input', e => { v.price = Number(e.target.value) || 0; dirty(); drawTotal(); });
      const del = html('<button type="button" class="icon icon--del" title="להסיר את השירות">✕</button>');
      del.addEventListener('click', () => {
        if (!confirm(`להסיר את השירות "${v.name || ''}" וכל מה שבתוכו?`)) return;
        q.sections = q.sections.filter(x => x.svc !== v.id); q.services.splice(i, 1); dirty(); reDraw();
      });
      head.append(nm, pr, del);
      const inc = html('<div class="svcbox__inc"><p>מה כלול בשירות הזה:</p><div class="incs"></div></div>');
      const incs = $('.incs', inc);
      // Only what this service includes, each removable…
      q.sections.filter(x => x.svc === v.id).forEach(x => {
        const known = chapters.some(c => c.title === x.title);
        const row = html(`<div class="incl is-on">${known ? '<span></span>' : '<input type="text" placeholder="שם הפריט">'}<button type="button" class="icon icon--del" title="להוציא מהשירות">✕</button></div>`);
        if (known) $('span', row).textContent = x.title;
        else { $('input', row).value = x.title; $('input', row).addEventListener('input', e => { x.title = e.target.value; dirty(); }); }
        $('button', row).addEventListener('click', () => { q.sections.splice(q.sections.indexOf(x), 1); dirty(); reDraw(); });
        incs.append(row);
      });
      if (!q.sections.some(x => x.svc === v.id)) incs.append(html('<p class="hint">עוד לא נבחר כלום. מוסיפים מהרשימה למטה.</p>'));
      // …and one short list to add more (taken from another service if it is there).
      const pick = html('<select class="incpick" aria-label="להוסיף לשירות הזה"><option value="">+ להוסיף לשירות הזה…</option></select>');
      chapters.filter(c => !q.sections.some(x => x.title === c.title && x.svc === v.id)).forEach(c => {
        const other = q.sections.find(x => x.title === c.title && x.svc && x.svc !== v.id);
        const o = document.createElement('option'); o.value = c.title; o.textContent = c.title + (other ? `  (יעבור מ"${svcName(other.svc)}")` : '');
        pick.append(o);
      });
      pick.addEventListener('change', () => {
        const c = chapters.find(x => x.title === pick.value); if (!c) return;
        const other = q.sections.find(x => x.title === c.title && x.svc && x.svc !== v.id);
        if (other) other.svc = v.id; else q.sections.push({ title: c.title, bullets: [...(c.bullets || [])], price: 0, unit: '', svc: v.id });
        dirty(); reDraw();
      });
      inc.append(pick);
      const tools2 = html('<div class="row-tools"></div>');
      const addOwn = html('<button type="button" class="btn btn--line btn--sm">+ פריט משלי</button>');
      addOwn.addEventListener('click', () => { q.sections.push({ title: '', bullets: [], price: 0, unit: '', svc: v.id }); dirty(); reDraw(); });
      const key = 'svc:' + v.id;
      const more = html(`<button type="button" class="btn btn--line btn--sm">${qOpen.has(key) ? 'לסגור את הפירוט' : 'לערוך את הפירוט של כל פריט'}</button>`);
      more.addEventListener('click', () => { qOpen.has(key) ? qOpen.delete(key) : qOpen.add(key); reDraw(); });
      tools2.append(addOwn, more);
      inc.append(tools2);
      if (qOpen.has(key)) {
        q.sections.filter(x => x.svc === v.id).forEach(x => {
          inc.append(field(`${x.title || 'פריט'}: מה כלול (שורה לכל דבר; # = כותרת משנה, > = פסקה)`, (x.bullets || []).join('\n'), val => { x.bullets = val.split('\n').map(y => y.trim()).filter(Boolean); dirty(); }, { multi: true, rows: 4 }));
        });
        inc.append(field('הערה קצרה מתחת לשם השירות (לא חובה)', v.note || '', val => { v.note = val; dirty(); }));
      }
      box.append(inc);
      c2.append(box);
    });
    if (Array.isArray(q.services) && q.services.length) {
      const addS = html('<button type="button" class="btn btn--line">+ שירות נוסף</button>');
      addS.addEventListener('click', () => { q.services.push({ id: 's' + Date.now().toString(36), name: '', price: 0, unit: '', note: '' }); dirty(); reDraw(); });
      c2.append(addS);
    }

  } else {
    c2 = card('2. השירותים והמחירים', 'מסמנים מה כלול, וכותבים מחיר ליד כל שירות. הסה״כ מתעדכן לבד.');
    const list = html('<div class="svcs"></div>');
    const catSecs = quoteCat.sections.map(s => ({ ...(s[q.lang] || s.he), price: s.price || 0, unit: s.unit || '', afterPrice: !!s.afterPrice })).filter(s => s.title);
    const custom = q.sections.filter(x => !catSecs.some(c => c.title === x.title));
    const svcRow = (base, isCustom) => {
      const cur = () => q.sections.find(x => x === base || x.title === base.title);
      let s = cur();
      const on = !!s, key = base.title || ('c' + q.sections.indexOf(base));
      const row = html(`<div class="svc ${on ? 'is-on' : ''}">
        <label class="svc__pick"><input type="checkbox" ${on ? 'checked' : ''}><span class="svc__name"></span></label>
        <div class="svc__price"><input type="number" inputmode="decimal" dir="ltr" placeholder="מחיר" aria-label="מחיר"><span>${q.currency === 'EUR' ? '€' : '₪'}</span></div>
        <button type="button" class="svc__more" ${on ? '' : 'hidden'}>${qOpen.has(key) ? 'לסגור פירוט' : 'פירוט'}</button></div>`);
      const name = $('.svc__name', row);
      if (isCustom) { name.innerHTML = '<input type="text" placeholder="שם השירות">'; $('input', name).value = base.title; $('input', name).addEventListener('input', e => { base.title = e.target.value; dirty(); }); }
      else name.textContent = base.title;
      const price = $('.svc__price input', row);
      price.value = on && s.price ? s.price : '';
      price.disabled = !on;
      price.addEventListener('input', () => { const x = cur(); if (x) { x.price = Number(price.value) || 0; dirty(); drawTotal(); } });
      $('input[type=checkbox]', row).addEventListener('change', e => {
        if (e.target.checked) q.sections.push(isCustom ? base : { title: base.title, bullets: [...(base.bullets || [])], price: base.price || 0, unit: base.unit || '', afterPrice: !!base.afterPrice });
        else q.sections.splice(q.sections.indexOf(cur()), 1);
        dirty(); reDraw();
      });
      $('.svc__more', row).addEventListener('click', () => { qOpen.has(key) ? qOpen.delete(key) : qOpen.add(key); reDraw(); });
      const wrap = html('<div></div>'); wrap.append(row);
      if (on && qOpen.has(key)) {
        const det = html('<div class="svc__det"></div>');
        det.append(field('מה כלול (כל שורה בשורה נפרדת; # בתחילת שורה = כותרת משנה, > = פסקה)', (s.bullets || []).join('\n'), v => { s.bullets = v.split('\n').map(x => x.trim()).filter(Boolean); dirty(); }, { multi: true, rows: 6 }),
          field('יחידה (לא חובה)', s.unit, v => { s.unit = v; dirty(); }, { placeholder: 'למשל: לאדם, לחודש, לאירוע' }));
        const ap = html(`<label class="np"><input type="checkbox" ${s.afterPrice ? 'checked' : ''}> להציג את הפרק הזה אחרי המחירים (למשל תנאים)</label>`);
        $('input', ap).addEventListener('change', e => { s.afterPrice = e.target.checked; dirty(); });
        det.append(ap);
        wrap.append(det);
      }
      return wrap;
    };
    catSecs.forEach(s => list.append(svcRow(s, false)));
    custom.forEach(s => list.append(svcRow(s, true)));
    const addSvc = html('<button type="button" class="btn btn--line btn--sm">+ שירות אחר</button>');
    addSvc.addEventListener('click', () => { const s = { title: '', bullets: [], price: 0, unit: '' }; q.sections.push(s); dirty(); reDraw(); });
    c2.append(list, addSvc);


      // A quote from before services existed: one click turns it into services.
      const conv = html('<div class="hint hint--box">ההצעה הזאת נבנתה בשיטה הקודמת. <button type="button" class="btn btn--gold btn--sm">לבנות אותה מחדש לפי שירותים עם מחיר כולל</button></div>');
      $('button', conv).addEventListener('click', () => {
        const fresh = newQuote({ lang: q.lang });
        q.services = fresh.services;
        q.sections = [...fresh.sections.filter(x => !x.afterPrice), ...q.sections.filter(x => x.afterPrice)];
        q.items = (q.items || []).filter(it => Number(it.price) && !/^[#=] /.test(it.name || ''));
        dirty(); reDraw();
      });
      c2.append(conv);

    c2.prepend(conv);
  }

  // Social media: a setup + monthly packages the client chooses from
  const soc = quoteCat.social?.[q.lang];
  if (soc) {
    const pkOn = !!q.packages;
    const box = html(`<div class="pkbox ${pkOn ? 'is-on' : ''}"><label class="svc__pick"><input type="checkbox" ${pkOn ? 'checked' : ''}><span class="svc__name">${esc(soc.title)}: הקמה + ${soc.options.length} חבילות חודשיות לבחירת הלקוח</span></label></div>`);
    $('input', box).addEventListener('change', e => { q.packages = e.target.checked ? clone(soc) : null; dirty(); reDraw(); });
    if (pkOn) {
      const P = q.packages;
      const setup = html('<div class="grid2"></div>');
      setup.append(field('הקמה (חד־פעמי)', P.setup?.name || '', v => { (P.setup ??= { name: '', price: 0, bullets: [] }).name = v; dirty(); }),
        field('מחיר ההקמה', P.setup?.price || '', v => { (P.setup ??= { name: '', price: 0, bullets: [] }).price = Number(v) || 0; dirty(); drawTotal(); }, { type: 'number', dir: 'ltr' }));
      const grid = html('<div class="pkgrid"></div>');
      P.options.forEach((o, i) => {
        const k = html(`<div class="pk ${o.recommended ? 'is-rec' : ''}"><label class="pk__rec"><input type="radio" name="pkrec" ${o.recommended ? 'checked' : ''}> מומלץ</label></div>`);
        $('input', k).addEventListener('change', () => { P.options.forEach((x, j) => { x.recommended = j === i; }); dirty(); reDraw(); });
        k.append(field('שם החבילה', o.name, v => { o.name = v; dirty(); }),
          field(`מחיר ${P.unit || ''}`, o.price || '', v => { o.price = Number(v) || 0; dirty(); }, { type: 'number', dir: 'ltr' }),
          field('מה כלול', (o.bullets || []).join('\n'), v => { o.bullets = v.split('\n').map(x => x.trim()).filter(Boolean); dirty(); }, { multi: true, rows: 6 }));
        grid.append(k);
      });
      const more = html('<div class="grid2"></div>');
      more.append(field('תוספות לפי בחירה (כל שורה בשורה נפרדת)', (P.extras || []).join('\n'), v => { P.extras = v.split('\n').map(x => x.trim()).filter(Boolean); dirty(); }, { multi: true, rows: 6 }),
        field('הערה (תקציב הפרסום)', P.note || '', v => { P.note = v; dirty(); }, { multi: true, rows: 3 }));
      const keep = html('<button type="button" class="btn btn--line btn--sm">לשמור את החבילות האלה כברירת מחדל</button>');
      keep.addEventListener('click', async () => {
        quoteCat.social[q.lang] = clone(P);
        const r = await fetch('/api/quotes?catalog', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(quoteCat) });
        if (r.ok) { quoteCat = await r.json(); quoteCat.social ??= clone(QUOTE_DEFAULTS.social); toast('החבילות נשמרו לכל ההצעות הבאות'); } else toast('השמירה נכשלה', 'err');
      });
      box.append(setup, grid, more, keep);
    }
    c2.append(box);
  }

  // Extra lines (e.g. the external suppliers' budget)
  const ex = html(svcMode ? '<div class="extras"><h3>שורות נוספות בטבלה <small>(לא חובה: תיאור, כמות ומחיר ליחידה. מופיעות בהצעה רק עם מחיר)</small></h3></div>'
    : '<div class="extras"><h3>שורות נוספות בטבלה <small>(תיאור, כמות ומחיר ליחידה. שורה שמתחילה ב־# היא כותרת קבוצה, וב־= היא סיכום של הקבוצה)</small></h3></div>');
  q.items.forEach((it, i) => {
    if (svcMode && /^[#=] /.test(it.name || '')) return;
    const row = html('<div class="svc is-on"></div>');
    const nm = html('<input type="text" class="svc__free" placeholder="תיאור">'); nm.value = it.name; nm.dir = he ? 'rtl' : 'ltr';
    nm.addEventListener('input', () => { it.name = nm.value; dirty(); });
    const qt = html('<input type="number" class="svc__qty" inputmode="numeric" min="1" dir="ltr" placeholder="כמות" aria-label="כמות" title="כמות">');
    qt.value = it.qty || 1;
    qt.addEventListener('input', () => { it.qty = Math.max(1, Number(qt.value) || 1); dirty(); drawTotal(); });
    const pr = html(`<div class="svc__price"><input type="number" dir="ltr" placeholder="מחיר ליחידה" aria-label="מחיר ליחידה"><span>${q.currency === 'EUR' ? '€' : '₪'}</span></div>`);
    $('input', pr).value = it.price || '';
    $('input', pr).addEventListener('input', e => { it.price = Number(e.target.value) || 0; dirty(); drawTotal(); });
    const del = html('<button type="button" class="icon icon--del" title="מחיקה">✕</button>');
    del.addEventListener('click', () => { q.items.splice(i, 1); dirty(); reDraw(); });
    row.append(nm, qt, pr, del); ex.append(row);
  });
  const quick = html('<div class="row-tools"></div>');
  (svcMode ? (QUOTE_DEFAULTS.external?.[q.lang] || []) : (quoteCat[q.lang]?.lines || [])).forEach(n => { const b = html(`<button type="button" class="btn btn--line btn--sm">+ ${esc(n.length > 40 ? n.slice(0, 40) + '…' : n)}</button>`); b.addEventListener('click', () => { q.items.push({ name: n, qty: 1, price: 0 }); dirty(); reDraw(); }); quick.append(b); });
  const addLine = html('<button type="button" class="btn btn--line btn--sm">+ שורה</button>');
  addLine.addEventListener('click', () => { q.items.push({ name: '', qty: 1, price: 0 }); dirty(); reDraw(); });
  quick.append(addLine); ex.append(quick); c2.append(ex);

  // Money settings and the total
  const g3 = html('<div class="grid3 qmoney"></div>');
  const cur = html(`<div class="field"><span>מטבע</span><div class="seg"><button type="button" data-c="ILS" aria-pressed="${q.currency !== 'EUR'}">₪</button><button type="button" data-c="EUR" aria-pressed="${q.currency === 'EUR'}">€</button></div></div>`);
  $$('[data-c]', cur).forEach(b => b.addEventListener('click', () => { q.currency = b.dataset.c; dirty(); reDraw(); }));
  const vat = html(`<label class="field"><span>מע״מ</span><select><option value="incl">המחירים כוללים מע״מ</option><option value="plus">להוסיף מע״מ</option><option value="none">ללא מע״מ</option><option value="note">הערה חופשית</option></select></label>`);
  $('select', vat).value = q.vat;
  $('select', vat).addEventListener('change', e => { q.vat = e.target.value; dirty(); reDraw(); });
  g3.append(cur, vat, field('הנחה', q.discount || '', v => { q.discount = Number(v) || 0; dirty(); drawTotal(); }, { type: 'number', dir: 'ltr', placeholder: '0' }));
  if (q.vat === 'note') g3.append(field('מה לכתוב על המע״מ', q.vatNote, v => { q.vatNote = v; dirty(); }, { placeholder: 'למשל: לפי המסלול החל' }));
  const sum = html('<div class="qsum"></div>');
  totalEls.push(t => {
    sum.innerHTML = `${q.discount ? `<span>לפני הנחה: ${qMoney(t.sub, q.currency)}</span>` : ''}
      ${q.vat === 'plus' ? `<span>לפני מע״מ: ${qMoney(t.after, q.currency)} · מע״מ ${q.vatRate}%: ${qMoney(t.vat, q.currency)}</span>` : ''}
      ${q.vat === 'incl' && t.total ? `<span>מתוכו מע״מ: ${qMoney(t.vat, q.currency)}</span>` : ''}
      <b>סה״כ לתשלום: ${qMoney(t.total, q.currency)}</b>${q.packages ? `<span>ובנוסף החבילה החודשית שהלקוח יבחר</span>` : ''}`;
  });
  const np = html(`<label class="np"><input type="checkbox" ${q.hidePrices ? 'checked' : ''}> הצעה בלי מחירים (רק מה כלול, בלי סכומים)</label>`);
  $('input', np).addEventListener('change', e => { q.hidePrices = e.target.checked; dirty(); });
  c2.append(g3, np, sum);

  // 3. What is included, what is not, and the terms (shown on the first page of the quote)
  const c4 = card('3. מה כלול ותנאים', 'רשימות קצרות, שורה לכל דבר. מה שנשאר ריק לא מופיע בהצעה.');
  const qDir = he ? 'rtl' : 'ltr';
  const lst = v => v.split('\n').map(x => x.trim()).filter(Boolean);
  const g5 = html('<div class="grid2"></div>');
  g5.append(field(he ? 'ההצעה כוללת' : 'ההצעה כוללת (Inclus)', (q.included || []).join('\n'), v => { q.included = lst(v); dirty(); }, { multi: true, rows: 5, dir: qDir, placeholder: he ? 'למשל: תכנון והפקה מלאים' : 'par ex. : Conception et coordination' }),
    field(he ? 'ההצעה אינה כוללת' : 'ההצעה אינה כוללת (Non inclus)', (q.excluded || []).join('\n'), v => { q.excluded = lst(v); dirty(); }, { multi: true, rows: 5, dir: qDir, placeholder: he ? 'למשל: אולם וקייטרינג' : 'par ex. : Location de la salle' }),
    field('תנאי תשלום', q.payment, v => { q.payment = v; dirty(); }, { multi: true, rows: 3, dir: qDir, placeholder: he ? 'למשל: 30% מקדמה באישור ההצעה, והיתרה עד שבוע לפני האירוע' : 'par ex. : Acompte de 30 % à la signature' }),
    field('תנאי ביטול', q.cancellation || '', v => { q.cancellation = v; dirty(); }, { multi: true, rows: 3, dir: qDir }));
  const fromSvc = html('<button type="button" class="btn btn--line btn--sm">למלא את "ההצעה כוללת" מהשירותים שנבחרו</button>');
  fromSvc.addEventListener('click', () => {
    const names = svcMode ? (q.services || []).map(v => v.name) : (q.sections || []).filter(x => !x.afterPrice).map(x => x.title);
    q.included = [...new Set([...(q.included || []), ...names.map(x => String(x || '').trim()).filter(Boolean)])];
    dirty(); reDraw();
  });
  c4.append(g5, html('<div class="row-tools"></div>'), field('תוקף ההצעה (ימים)', q.validDays, v => { q.validDays = Number(v) || 30; dirty(); }, { type: 'number', dir: 'ltr' }));
  $('.row-tools', c4).append(fromSvc);

  // 4. Wording (already filled; open only to change)
  const c3 = card('4. נוסחים נוספים', 'הפירוט של כל שירות מופיע בעמודים שאחרי הסיכום. פותחים רק אם רוצים לשנות.');
  const det = html('<details class="qcat"><summary>לפתוח ולשנות נוסחים</summary></details>');
  const g4 = html('<div class="grid2"></div>');
  g4.append(field('כותרת', q.title, v => { q.title = v; dirty(); }), field('כותרת משנה', q.subtitle, v => { q.subtitle = v; dirty(); }),
    field('כותרת מעל פסקת הפתיחה (לא חובה)', q.introTitle || '', v => { q.introTitle = v; dirty(); }),
    field('כותרת מעל הפרקים (ריק = רגיל, - = בלי כותרת)', q.sectionsTitle || '', v => { q.sectionsTitle = v; dirty(); }),
    field('כותרת של טבלת המחיר (לא חובה)', q.finTitle || '', v => { q.finTitle = v; dirty(); }));
  det.append(g4,
    field('פסקת פתיחה', q.intro, v => { q.intro = v; dirty(); }, { multi: true, rows: 3 }),
    field('הערות מתחת לטבלת המחיר (כל שורה פסקה)', q.finNote || '', v => { q.finNote = v; dirty(); }, { multi: true, rows: 3 }),
    field('פסקת סיום', q.closing, v => { q.closing = v; dirty(); }, { multi: true, rows: 3 }),
    field('שורת הסיום (מתחת לשם La Belle Vie)', q.tagline, v => { q.tagline = v; dirty(); }));
  c3.append(det);
  if (qCall) pg.append(html(`<section class="card qcall"><h3>מה הלקוח ביקש בשיחה${qCall.artist ? ` (על ${esc(qCall.artist)})` : ''}</h3>
    <p class="hint">${esc(qCall.who)}${qCall.phone ? ` · <span dir="ltr">${esc(qCall.phone)}</span>` : ''}${qCall.at ? ' · ' + new Date(qCall.at).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}. רק אתם רואים את זה, זה לא נכנס להצעה.</p>
    <p>${qCall.summary ? esc(qCall.summary) : 'לשיחה הזאת עוד אין סיכום. ממלאים את הפרטים לפי מה שזוכרים מהשיחה.'}</p></section>`));
  pg.append(head, c1, c2, c4);
  drawTotal();
}

/** The company's fixed services and wording, used to start every new quote. */
function quoteCatalogCard() {
  const L2 = qCatLang;
  const c = card('התבנית הקבועה שלך', 'השירותים, מחירי ברירת המחדל והנוסחים שמהם מתחילה כל הצעה חדשה.', '<button type="button" class="btn btn--dark btn--sm" data-save>שמירת התבנית</button>');
  const seg = html(`<div class="seg"><button type="button" data-l="he" aria-pressed="${L2 === 'he'}">עברית</button><button type="button" data-l="fr" aria-pressed="${L2 === 'fr'}">Français</button></div>`);
  $$('[data-l]', seg).forEach(b => b.addEventListener('click', () => { qCatLang = b.dataset.l; render(); }));
  c.append(seg);
  const det = html('<details class="qcat"><summary>השירותים (' + quoteCat.sections.length + ')</summary></details>');
  quoteCat.sections.forEach((s, i) => {
    const x = (s[L2] ??= { title: '', bullets: [] });
    const blk = html(`<div class="block"><div class="block__head"><span class="block__kind">שירות ${i + 1}</span></div></div>`);
    blk.firstChild.append(tools(quoteCat.sections, i, () => render(), { hide: false, confirm: 'למחוק את השירות מהתבנית (בשתי השפות)?' }));
    const g = html('<div class="grid3"></div>');
    g.append(field('שם', x.title, v => { x.title = v; }), field('מחיר ברירת מחדל', s.price || '', v => { s.price = Number(v) || 0; }, { type: 'number', dir: 'ltr', placeholder: 'לא חובה' }), field('יחידה', s.unit, v => { s.unit = v; }, { placeholder: 'לא חובה' }));
    blk.append(g, field('מה כלול (כל שורה בשורה נפרדת)', (x.bullets || []).join('\n'), v => { x.bullets = v.split('\n').map(y => y.trim()).filter(Boolean); }, { multi: true, rows: 4 }));
    det.append(blk);
  });
  const add = html('<button type="button" class="btn btn--line btn--sm">+ שירות חדש לתבנית</button>');
  add.addEventListener('click', () => { quoteCat.sections.push({ he: { title: '', bullets: [] }, fr: { title: '', bullets: [] }, price: 0, unit: '' }); render(); });
  det.append(add);
  const T = (quoteCat[L2] ??= {});
  const det2 = html('<details class="qcat"><summary>הנוסחים הקבועים</summary></details>');
  det2.append(field('כותרת', T.title, v => { T.title = v; }), field('כותרת משנה', T.subtitle, v => { T.subtitle = v; }),
    field('פסקת פתיחה', T.intro, v => { T.intro = v; }, { multi: true, rows: 3 }),
    field('שורות נוספות מוכנות (כל שורה בשורה נפרדת)', (T.lines || []).join('\n'), v => { T.lines = v.split('\n').map(y => y.trim()).filter(Boolean); }, { multi: true, rows: 3 }),
    field('תנאי תשלום', T.payment, v => { T.payment = v; }, { multi: true, rows: 2 }),
    field('פסקת סיום', T.closing, v => { T.closing = v; }, { multi: true, rows: 3 }),
    field('שורת הסיום', T.tagline, v => { T.tagline = v; }));
  c.append(det, det2);
  $('[data-save]', c).addEventListener('click', async () => {
    const r = await fetch('/api/quotes?catalog', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(quoteCat) });
    if (!r.ok) return toast('השמירה נכשלה', 'err');
    quoteCat = await r.json(); quoteCat.social ??= clone(QUOTE_DEFAULTS.social); toast('התבנית נשמרה'); render();
  });
  return c;
}

/* ---------- load / save / auth ---------- */
async function loadContent() {
  for (const url of ['/api/content', '../content.json']) {
    try { const r = await fetch(url, { cache: 'no-store' }); if (r.ok && r.status !== 204) return await r.json(); } catch (e) {}
  }
  throw new Error('load');
}
async function openApp() {
  [state] = await Promise.all([loadContent(), loadDocs()]);
  delete state.savedAt;
  saved = JSON.stringify(state);
  $('#login').hidden = true;
  $('#app').hidden = false;
  $('#storageWarn').hidden = storage !== 'none';
  $$('#langPick button').forEach(x => x.setAttribute('aria-selected', String(x.dataset.lang === lang)));
  const start = location.hash.slice(1);
  go(allPages().some(p => p.id === start) ? start : IN_APP ? 'apphome' : 'dashboard');
  if (IN_APP) appBar();
  setTimeout(welcome, 600);   // owner 22.11: one short window, once (the full tour stays in עזרה)
  $('#me').onclick = () => go('account');
  $('#me').title = 'החשבון שלי';
  $('#me').innerHTML = !me ? '' : me.role === 'owner' ? '<span>הבעלים</span><small>כל ההרשאות</small>' : `${esc(me.name)}<small>${ROLE[me.role]?.[0] || ''}</small>`;
  if (canDo('leads')) loadLeads().then(() => { if (['dashboard', 'inbox', 'stats', 'mail'].includes(page)) render(); });
  else { leadsReady = true; }
}
$('#saveBtn').addEventListener('click', async () => {
  const btn = $('#saveBtn');
  btn.disabled = true; btn.textContent = 'שומר…';
  for (const k of ['texts', 'lists', 'titles', 'heroes', 'contact', 'styles']) if (state[k] && !Object.keys(state[k]).length) delete state[k];
  try {
    const r = await fetch('/api/content', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state) });
    if (r.status === 401) { toast('פג תוקף הכניסה. היכנסו שוב', 'err'); return showLogin(); }
    if (!r.ok) throw new Error(String(r.status));
    saved = JSON.stringify(state); changed();
    toast('נשמר ופורסם! השינויים כבר באתר');
  } catch (e) { toast(e.message === '503' ? 'האחסון עוד לא מחובר, אי אפשר לשמור' : 'השמירה נכשלה. נסו שוב', 'err'); }
  finally { btn.disabled = false; btn.textContent = 'שמירה ופרסום'; }
});
$('#undoBtn').addEventListener('click', () => {
  if (!confirm('לבטל את כל השינויים שעוד לא פורסמו?')) return;
  state = JSON.parse(saved); changed(); render(); pvReload(true); toast('השינויים בוטלו', 'info');
});
function showLogin() { $('#app').hidden = true; $('#login').hidden = false; $('[name=password]').focus(); }
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const err = $('#loginErr');
  err.hidden = true;
  const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: e.target.username.value.trim(), password: e.target.password.value }) });
  if (!r.ok) { err.textContent = r.status === 503 ? 'עוד לא הוגדרה סיסמה לניהול.' : r.status === 429 ? 'יותר מדי ניסיונות. נסו שוב בעוד 15 דקות.' : 'הסיסמה לא נכונה. נסו שוב.'; err.hidden = false; return; }
  const j = await r.json().catch(() => ({}));
  if (j.artist) { location.href = j.go || '/artist/'; return; }   // owner 22.11: an artist sees only his page
  me = j.user || null;
  e.target.reset();
  openApp().catch(() => toast('לא הצלחנו לטעון את התוכן', 'err'));
});
$('#logoutBtn').addEventListener('click', async () => {
  if (changed() && !confirm('יש שינויים שלא פורסמו. לצאת בכל זאת?')) return;
  await fetch('/api/login', { method: 'DELETE' });
  saved = JSON.stringify(state); showLogin();
});
addEventListener('beforeunload', e => { if (state && changed()) { e.preventDefault(); e.returnValue = ''; } });
(async () => {
  try {
    const cfg = await (await fetch('/api/config', { cache: 'no-store' })).json();
    storage = cfg.storage;
    me = cfg.user || null;
    if (cfg.authed) await openApp();
    else if ((await fetch('/api/artists?me=1', { cache: 'no-store' })).ok) location.replace('/artist/');   // an artist logged in earlier
    else showLogin();
  } catch (e) { console.error(e); showLogin(); }
})();
