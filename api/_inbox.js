// "דואר נכנס" (owner 2.12): every mail (and WhatsApp file) from places is kept here and never lost.
// The robot sorts each mail (place / ask / new place / irrelevant) and reads it with its attachments.
// Sure → filed in the place's card(s) by itself. Not sure → waits here; the owner (or מעיין) decides with one press.
// Part of api/_hotels.js (same storage, same endpoint), which passes its helpers in.
//
// Robot (script=…):  inboxput  a sorted mail          inboxread  what was read from it
//                    fileup    an upload token for an attachment (kept in Blob storage, so everyone can open it)
//                    filedone  the attachment's address, also replaces an old Drive link everywhere
// Admin:  GET ?inbox=1   GET ?inboxItem=<id>   POST { op:'inbox', do:'file'|'new'|'skip'|'restore', … }
import { del } from '@vercel/blob';
export const INBOX_SEE = ['cad5d8ff-c32d-4df9-918e-38cfd1d315d8'];   // the owner and מעיין
const KI = { idx: 'hs:inbox', body: 'hs:inbox:b', from: 'hs:senders', files: 'hs:mfiles', gone: 'hs:inbox:gone' };
const STATES = ['filed', 'ask', 'new', 'skip'];
const BLOB = /^https:\/\/[a-z0-9-]+\.public\.blob\.vercel-storage\.com\/hotels\/[\w.\-\/%]+$/i;
const TYPES = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx', 'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx', 'text/plain': 'txt', 'text/csv': 'csv' };
const mailOf = from => (String(from || '').match(/[^\s<>"]+@[^\s<>"]+/) || [''])[0].toLowerCase();
const robotMail = e => !e || /noreply|no-reply|donotreply|mailer-daemon|booking\.com|google\.com|newsletter/i.test(e);

export function inboxOf(d) {
  const { kv, getJ, setJ, allJ, K, str, link, pick, rid, now, norm, digits, sha, AVAIL, cleanHotel, cleanPrices, mergeCall, cardLive, send, token } = d;

  const cleanFiles = list => (Array.isArray(list) ? list : []).slice(0, 10).map(f => ({ name: str(f.name, 160), url: link(f.url, 500), mime: str(f.mime, 90) })).filter(f => f.name);
  const cleanResult = r => !r ? null : {
    relevant: r.relevant !== false, hotel: r.hotel || {}, availability: r.availability || {}, prices: cleanPrices(r.prices), followUp: r.followUp || null, summary: str(r.summary, 1500),
    keyQuotes: (Array.isArray(r.keyQuotes) ? r.keyQuotes : []).slice(0, 8).map(x => ({ speaker: str(x.speaker, 40), text: str(x.text, 500) })),
    docs: (Array.isArray(r.docs) ? r.docs : []).slice(0, 8).map(x => ({ name: str(x.name, 160), kind: pick(x.kind, ['quote', 'menu', 'contract', 'other'], 'other'), terms: (Array.isArray(x.terms) ? x.terms : []).slice(0, 10).map(t => str(t, 240)).filter(Boolean) })),
  };

  /** Puts a kept mail into cards: the mail itself in the history, and (when read) its prices, dates and terms. Safe to run twice. */
  async function file(item, body, cards) {
    const done = [];
    for (const c of cards) {
      const sv = await getJ(K.surveys, c.surveyId), key = K.hotels(c.surveyId);
      const h = sv && await getJ(key, c.hotelId);
      if (!h) continue;
      if (item.src === 'mail' && !(h.log || []).some(l => l.msgId === item.id))
        h.log = [...(h.log || []), { t: 'mail-in', at: item.at, from: item.from, subject: item.subject, body: body.text || '', msgId: item.id, threadId: item.threadId, files: item.files }].slice(-80);
      const mark = item.id + '|' + h.id, r = body.result;
      if (r && !(body.applied || []).includes(mark)) {
        // the mail was read before (a copy of this system's older way): its text entry is there already
        mergeCall(h, { ...r, hotel: r.hotel || {} }, { t: 'text', src: item.src === 'wa' ? 'wa' : 'mail', at: now(), inbox: item.id, files: item.files, summary: r.summary, avail: pick(r.availability?.status, AVAIL, 'unknown'), availText: str(r.availability?.text, 400), prices: r.prices, docs: r.docs, quotes: r.keyQuotes.map(x => ({ time: '', who: x.speaker, text: x.text })) });
        body.applied = [...(body.applied || []), mark];
      }
      if (item.src === 'mail' && !h.email && !robotMail(item.email)) { h.email = item.email.slice(0, 160); h.mailScan = h.email; }
      h.updatedAt = now();
      await setJ(key, h.id, h);
      done.push({ surveyId: sv.id, hotelId: h.id, name: h.name || '', title: sv.title || '' });
    }
    return done;
  }
  /** Takes it out of the cards it was in: the mail, what was read from it, and those prices. */
  async function unfile(item, body) {
    for (const c of item.cards || []) {
      const key = K.hotels(c.surveyId), h = await getJ(key, c.hotelId);
      if (!h) continue;
      const mineLog = l => l.msgId === item.id || l.inbox === item.id;
      const pk = p => norm(p.level) + '|' + norm(p.board) + '|' + (p.price || '');
      const gone = (h.log || []).filter(mineLog).flatMap(l => l.prices || []);
      h.log = (h.log || []).filter(l => !mineLog(l));
      h.prices = (h.prices || []).filter(p => !gone.some(g => pk(g) === pk(p)));
      if (item.email && String(h.email || '').toLowerCase() === item.email) { h.email = ''; delete h.mailScan; }
      h.updatedAt = now();
      await setJ(key, h.id, h);
      body.applied = (body.applied || []).filter(m => m !== item.id + '|' + h.id);
    }
    item.cards = [];
  }
  async function learn(email, rule) { if (!robotMail(email)) await setJ(KI.from, email, { ...rule, at: now() }); }
  const needRead = (item, body) => !body.result && (body.tries || 0) < 4 && item.state !== 'skip';
  const saveItem = async (item, body) => { item.read = !!body.result; item.need = needRead(item, body); await setJ(KI.body, item.id, body); await setJ(KI.idx, item.id, item); };

  /** A mail that reached a card some other way (a reply in a thread, a search by address): also kept on the page. */
  async function note(x, card) {
    const id = str(x.msgId, 80);
    if (!id || x.out || await kv.hget(KI.gone, id)) return;
    const old = await getJ(KI.idx, id);
    if (old) { if (old.state !== 'skip' && !(old.cards || []).some(c => c.hotelId === card.hotelId)) { old.cards = [...(old.cards || []), card]; old.state = 'filed'; await setJ(KI.idx, id, old); } return; }
    const item = { id, src: 'mail', at: str(x.at, 40) || now(), from: str(x.from, 200), email: mailOf(x.from), subject: str(x.subject, 200), snip: str(x.body, 200), threadId: str(x.threadId, 80), files: cleanFiles(x.files), state: 'filed', cards: [card], by: 'auto', read: true, need: false, put: now() };
    await setJ(KI.body, id, { text: str(x.body, 12000), old: true });
    await setJ(KI.idx, id, item);
  }
  /** A document a place sent on WhatsApp. */
  async function waDoc({ id, phone, from, url, name, mime, at, cards, text }) {
    if (await getJ(KI.idx, id) || await kv.hget(KI.gone, id)) return;
    const item = { id, src: 'wa', at, from: from || phone, email: '', subject: name, snip: str(text, 200), threadId: '', files: [{ name, url, mime }], state: 'filed', cards, by: 'auto', put: now() };
    await saveItem(item, { text: text || '' });
  }

  /** What the robot needs: which mails it has already brought, what we learned about senders, the events, what is left to read. */
  async function status(surveys) {
    const all = await allJ(KI.idx);
    const rules = Object.entries((await kv.hgetall(KI.from)) || {}).slice(-400).map(([email, v]) => { try { return { email, ...JSON.parse(v) }; } catch (e) { return null; } }).filter(Boolean).map(x => ({ email: x.email, place: x.place || '', skip: !!x.skip }));
    const read = [];
    for (const it of all.filter(x => x.need).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 4)) {
      const b = (await getJ(KI.body, it.id)) || {};
      read.push({ id: it.id, src: it.src, name: it.cards?.[0]?.name || it.guess?.name || '', surveyId: it.cards?.[0]?.surveyId || it.guess?.surveyId || '', from: it.from, subject: it.subject, text: b.text || '', files: it.files || [] });
    }
    const events = surveys.filter(sv => cardLive(sv) && !sv.archived).map(sv => ({ id: sv.id, title: sv.title, from: sv.from, to: sv.to, need: str(sv.need, 200) }));
    // an old attachment that sits only in the private Drive: the robot copies it, so the phone and מעיין can open it
    // mails that were in the cards before this page existed: shown on it too (a few each run)
    const ids = new Set(all.map(x => x.id)); let back = 0;
    for (const sv of surveys) for (const h of await allJ(K.hotels(sv.id))) for (const l of h.log || []) {
      if (back >= 30 || l.t !== 'mail-in' || !l.msgId || ids.has(l.msgId)) continue;
      ids.add(l.msgId); back++;
      await note(l, { surveyId: sv.id, hotelId: h.id, name: h.name || '', title: sv.title || '' });
    }
    const drive = [], have = new Set();
    for (const sv of surveys) {
      if (drive.length >= 3) break;
      if (!cardLive(sv)) continue;
      for (const h of await allJ(K.hotels(sv.id))) for (const l of h.log || []) for (const f of l.files || []) {
        if (l.t === 'call' || drive.length >= 3 || !/^https:\/\/(drive|docs)\.google\.com\//.test(f.url || '') || have.has(f.url)) continue;
        if (!/\.(pdf|docx?|xlsx?|jpe?g|png)$/i.test(f.name || '') || await kv.hget(KI.files, 'd' + sha(f.url).slice(0, 24))) continue;
        have.add(f.url); drive.push({ url: f.url, name: f.name });
      }
    }
    return { seen: all.filter(x => x.src === 'mail').map(x => x.id).slice(-3000).concat(Object.keys((await kv.hgetall(KI.gone)) || {}).slice(-3000)), rules, read, events, drive };
  }

  async function script(req, res, what, userId, b) {
    if (userId !== 'owner') return send(res, 403, { error: 'owner' });
    if (what === 'fileup') {
      const type = str(b.type, 90).toLowerCase(), size = Number(b.size) || 0, key = b.drive ? 'd' + sha(str(b.drive, 500)).slice(0, 24) : 'm' + sha(str(b.msgId, 80) + '|' + str(b.name, 160)).slice(0, 24);
      const was = await getJ(KI.files, key);
      if (was?.url) return send(res, 200, { ok: true, key, url: was.url });
      if (!TYPES[type]) return send(res, 400, { error: 'type' });
      if (!(size > 0 && size <= 30 * 1024 * 1024)) return send(res, 400, { error: 'size' });
      const pathname = 'hotels/mail/' + now().slice(0, 10) + '-' + rid('m') + '.' + TYPES[type];
      const t = await token(pathname, type);
      return send(res, 200, { ok: true, key, token: t, pathname, storeId: t.split('_')[3] || '' });
    }
    if (what === 'filedone') {
      const key = str(b.key, 40), url = str(b.url, 500);
      if (!/^[dm][0-9a-f]{24}$/.test(key) || !(b.fail || BLOB.test(url))) return send(res, 400, { error: 'bad' });
      await setJ(KI.files, key, { url: b.fail ? '' : url, at: now() });
      let swapped = 0;
      if (key[0] === 'd' && !b.fail && b.drive) for (const sv of await allJ(K.surveys)) for (const h of await allJ(K.hotels(sv.id))) {
        let hit = false;
        for (const l of h.log || []) for (const f of l.files || []) if (f.url === b.drive) { f.drive = f.url; f.url = url; hit = true; }
        if (hit) { await setJ(K.hotels(sv.id), h.id, h); swapped++; }
      }
      return send(res, 200, { ok: true, swapped });
    }
    if (what === 'inboxput') {
      const out = [];
      for (const x of (Array.isArray(b.items) ? b.items : []).slice(0, 12)) {
        const id = str(x.id, 80);
        if (!/^[\w-]{6,80}$/.test(id) || await getJ(KI.idx, id) || await kv.hget(KI.gone, id)) continue;
        const email = mailOf(x.from);
        const item = { id, src: 'mail', at: str(x.at, 40) || now(), from: str(x.from, 200), email, subject: str(x.subject, 200), snip: str(x.body, 200), threadId: str(x.threadId, 80), files: cleanFiles(x.files), why: str(x.why, 240), cards: [], by: 'auto', put: now(), state: pick(x.state, STATES, 'ask') };
        const body = { text: str(x.body, 12000), applied: [] };
        const cards = (Array.isArray(x.cards) ? x.cards : []).slice(0, 20).map(c => ({ surveyId: str(c.surveyId, 40), hotelId: str(c.hotelId, 40) }));
        if (x.guess) item.guess = { name: str(x.guess.name, 120), city: str(x.guess.city, 60), phone: str(x.guess.phone, 40), surveyId: str(x.guess.surveyId, 40), cards };
        if (item.state === 'filed') {
          item.cards = await file(item, body, cards);
          if (!item.cards.length) item.state = 'ask';
          else if (item.cards[0].name) { const r = await getJ(KI.from, email); if (!r) await learn(email, { place: item.cards[0].name }); }
        }
        await saveItem(item, body);
        out.push({ id, state: item.state, need: item.need });
      }
      return send(res, 200, { ok: true, items: out });
    }
    if (what === 'inboxread') {
      const item = await getJ(KI.idx, str(b.id, 80));
      if (!item) return send(res, 404, { error: 'not-found' });
      const body = (await getJ(KI.body, item.id)) || { text: '' };
      const busy = b.error && /503|429|quota|busy|overload|out of time|timeout|timed out|unavailable|rate/i.test(String(b.error));
      if (b.error) { if (!busy) body.tries = (body.tries || 0) + 1; body.err = str(b.error, 200); }
      else {
        body.result = cleanResult(b.result); delete body.err;
        if (item.state === 'filed') { const c = await file(item, body, item.cards || []); if (c.length) item.cards = c; }
        const r = body.result;
        item.sum = r ? r.summary.slice(0, 300) : ''; item.hasPrice = !!r?.prices.length;
        if (r) item.files = (item.files || []).map(f => { const doc = r.docs.find(x => x.name === f.name) || (item.files.length === 1 ? r.docs[0] : null); return doc ? { ...f, kind: doc.kind } : f; });
        if (item.state === 'new' && r?.hotel?.name && !item.guess?.name) item.guess = { ...(item.guess || {}), name: str(r.hotel.name, 120) };
      }
      await saveItem(item, body);
      return send(res, 200, { ok: true });
    }
    return send(res, 400, { error: 'what' });
  }

  /** owner 2.12: deletes mails that are not needed (text, what was read, files in our storage). Gmail itself is not touched.
   *  Only their ids stay, so the robot does not bring them back. A file that a card (or another mail) uses is kept. */
  async function remove(list) {
    const ids = new Set(list.map(x => x.id)), used = new Set();
    for (const x of await allJ(KI.idx)) if (!ids.has(x.id)) for (const f of x.files || []) used.add(f.url);
    for (const sv of await allJ(K.surveys)) for (const h of await allJ(K.hotels(sv.id))) for (const l of h.log || []) for (const f of l.files || []) used.add(f.url);
    const urls = [...new Set(list.flatMap(x => (x.files || []).map(f => f.url)))].filter(u => BLOB.test(u) && /\/hotels\/mail\//.test(u) && !used.has(u));
    if (urls.length) await del(urls);
    if (urls.length) for (const [k, v] of Object.entries((await kv.hgetall(KI.files)) || {})) if (urls.some(u => v.includes(u))) await kv.hdel(KI.files, k);
    for (const x of list) { await kv.hset(KI.gone, x.id, now().slice(0, 10)); await kv.hdel(KI.body, x.id); await kv.hdel(KI.idx, x.id); }
    return { mails: list.length, files: urls.length };
  }

  /** A file that was copied from Drive opens from our storage in the list of mails too. */
  async function fresh(items) {
    const done = (await kv.hgetall(KI.files)) || {};
    for (const x of items) for (const f of x.files || []) {
      if (!(f.url || '').startsWith('https://drive.google.com/') && !(f.url || '').startsWith('https://docs.google.com/')) continue;
      let v = done['d' + sha(f.url).slice(0, 24)];
      try { v = typeof v === 'string' ? JSON.parse(v) : v; } catch { v = null; }
      if (v?.url) { f.drive = f.url; f.url = v.url; }
    }
    return items;
  }

  async function admin(req, res, s, q, body) {
    if (s.r !== 'owner' && !INBOX_SEE.includes(s.id)) return send(res, 403, { error: 'forbidden' });
    if (req.method === 'GET' && q('inboxItem')) {
      const item = await getJ(KI.idx, str(q('inboxItem'), 80));
      if (!item) return send(res, 404, { error: 'not-found' });
      await fresh([item]);
      const bd = (await getJ(KI.body, item.id)) || {};
      let result = bd.result || null;
      if (!result && item.cards?.[0]) {   // came the old way: what was read is on the card
        const h = await getJ(K.hotels(item.cards[0].surveyId), item.cards[0].hotelId);
        const l = (h?.log || []).filter(x => x.t === 'text' && x.src === 'mail' && (x.files || []).some(f => (item.files || []).some(g => g.url === f.url || g.name === f.name))).pop();
        if (l) result = { summary: l.summary || '', prices: l.prices || [], availability: { status: l.avail, text: l.availText }, keyQuotes: [], docs: l.docs || [] };
      }
      return send(res, 200, { ...item, text: bd.text || '', result, err: bd.err || '' });
    }
    if (req.method === 'GET') {
      const items = await fresh((await allJ(KI.idx)).sort((a, b) => String(b.at).localeCompare(String(a.at))));
      const places = [];
      for (const sv of await allJ(K.surveys)) {
        if (!cardLive(sv) || sv.archived) continue;
        for (const h of await allJ(K.hotels(sv.id))) places.push({ surveyId: sv.id, hotelId: h.id, name: h.name || '', city: h.city || '', title: sv.title || '' });
      }
      const events = (await allJ(K.surveys)).filter(sv => cardLive(sv) && !sv.archived).map(sv => ({ id: sv.id, title: sv.title || '' }));
      const counts = Object.fromEntries(STATES.map(k => [k, items.filter(x => x.state === k).length]));
      const ping = (await getJ(K.users, 'owner'))?.ping || null;
      return send(res, 200, { items: items.slice(0, 600), counts, places, events, ping });
    }
    // every "not related" mail at once (up to 150 in one go; the page goes on until none is left)
    if (body.do === 'empty') {
      const all = (await allJ(KI.idx)).filter(x => x.state === 'skip');
      const r = await remove(all.slice(0, 150));
      return send(res, 200, { ok: true, ...r, left: Math.max(0, all.length - 150) });
    }
    // POST { op: 'inbox', do, id, cards, name, surveyId }
    const item = await getJ(KI.idx, str(body.id, 80));
    if (!item) return send(res, 404, { error: 'not-found' });
    const bd = (await getJ(KI.body, item.id)) || { text: '' };
    const act = pick(body.do, ['file', 'new', 'skip', 'restore'], '');
    if (body.do === 'delete') {   // a mail that is in a card is first taken out of it ("not related")
      if (item.state === 'filed') return send(res, 400, { error: 'filed' });
      return send(res, 200, { ok: true, ...(await remove([item])) });
    }
    if (act === 'file') {
      const cards = (Array.isArray(body.cards) ? body.cards : []).slice(0, 10).map(c => ({ surveyId: str(c.surveyId, 40), hotelId: str(c.hotelId, 40) }));
      let ok = cards.length > 0;
      for (const c of cards) if (!(await getJ(K.hotels(c.surveyId), c.hotelId))) ok = false;
      if (!ok) return send(res, 400, { error: 'cards' });
      await unfile(item, bd);
      item.state = 'filed'; item.cards = await file(item, bd, cards); item.by = s.n || '';
      const names = [...new Set(item.cards.map(c => c.name).filter(Boolean))];
      if (item.email && names.length === 1) await learn(item.email, { place: names[0] });
    } else if (act === 'new') {
      const sv = await getJ(K.surveys, str(body.surveyId, 40)), name = str(body.name, 120).trim();
      if (!sv || name.length < 2) return send(res, 400, { error: 'name' });
      const key = K.hotels(sv.id), same = (await allJ(key)).find(h => norm(h.name) === norm(name));
      const h = same || { ...cleanHotel({ name, city: item.guess?.city || '', phone: item.guess?.phone || '', status: 'new' }), id: rid('h'), createdAt: now(), updatedAt: now(), log: [] };
      if (!same) await setJ(key, h.id, h);
      await unfile(item, bd);
      item.state = 'filed'; item.cards = await file(item, bd, [{ surveyId: sv.id, hotelId: h.id }]); item.by = s.n || '';
      if (item.email) await learn(item.email, { place: name });
    } else if (act === 'skip') {
      const wasFiled = item.state === 'filed';
      await unfile(item, bd);
      item.state = 'skip'; item.by = s.n || '';
      // "not related" on a mail that was waiting: the sender is remembered. On a filed one: only this mail.
      if (!wasFiled && item.email) { const r = await getJ(KI.from, item.email); if (!r?.place) await learn(item.email, { skip: true }); }
    } else if (act === 'restore') {
      item.state = item.guess?.cards?.length || item.guess?.name ? 'ask' : 'new'; item.by = s.n || '';
      if (item.email) { const r = await getJ(KI.from, item.email); if (r?.skip) await kv.hdel(KI.from, item.email); }
    } else return send(res, 400, { error: 'do' });
    await saveItem(item, bd);
    return send(res, 200, { ok: true, item });
  }

  return { note, waDoc, status, script, admin };
}
