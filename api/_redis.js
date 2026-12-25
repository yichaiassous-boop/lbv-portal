// A small counter store for visits and clicks (Upstash Redis, connected from the Vercel project's Storage tab).
// Only counts are kept: no names, no IP addresses, no cookies. Without it, nothing is counted and the site works as usual.
import { AsyncLocalStorage } from 'node:async_hooks';
const url = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
export const redisReady = () => Boolean(url() && token());

/* ---------- Redis budget 25.12: the free plan allows 500K commands and 10 GB a month (it was suspended on 9.12) ----------
   Every pipeline is counted here (commands + bytes sent and received). The counts are added to "budget:YYYY-MM"
   (fields c, b = the month; cDD, bDD = that day) at most once a minute per server instance, riding on a pipeline
   that goes anyway (no extra request). Only this site is counted: wa/ and lbv-screens use the same store too. */
export const LIMITS = { cmds: 500_000, bytes: 10 * 1024 ** 3 };
export const SLOW_AT = 0.7, STOP_AT = 0.9;   // 70%: screens poll every 5 minutes; 90%: background work (the robot) rests
const FLUSH_EVERY = 60e3, FLUSH_CMDS = 50;
const pend = { c: 0, b: 0, since: 0 };
let known = { month: '', c: 0, b: 0 };
const monthOf = () => day().slice(0, 7);
export const budgetKey = (m = monthOf()) => 'budget:' + m;
function flushCmds() {
  const k = budgetKey(), d = day().slice(8, 10), c = pend.c + 5, b = pend.b;
  pend.c = 0; pend.b = 0; pend.since = 0;
  return [['HINCRBY', k, 'c', c], ['HINCRBY', k, 'b', b], ['HINCRBY', k, 'c' + d, c], ['HINCRBY', k, 'b' + d, b], ['EXPIRE', k, 40 * 86400]];
}
/** How much of this month's free plan is used, as far as this instance knows: { pct, level: 0 ok | 1 slow | 2 stop }. */
export function budget() {
  if (known.month !== monthOf()) return { pct: 0, level: 0, cmds: 0, bytes: 0, known: false };
  const pct = Math.max(known.c / LIMITS.cmds, known.b / LIMITS.bytes);
  return { pct: Math.round(pct * 1000) / 10, level: pct >= STOP_AT ? 2 : pct >= SLOW_AT ? 1 : 0, cmds: known.c, bytes: known.b, known: true };
}
/** The month's totals as saved (one small HMGET; the change-stamp GET reads it). */
export async function readBudget() {
  if (!redisReady()) return budget();
  const [r] = await redis([['HMGET', budgetKey(), 'c', 'b']]);
  const same = known.month === monthOf();
  if (Array.isArray(r)) known = { month: monthOf(), c: Math.max(Number(r[0]) || 0, same ? known.c : 0), b: Math.max(Number(r[1]) || 0, same ? known.b : 0) };
  return budget();
}

/* ---------- Redis budget 25.12: one request = one scope (api/quotes.js runs every handler inside it) ----------
   It keeps what this request already read (api/_hotels.js reads a hash once, not six times), which change stamps
   it already moved, and whether Redis refused: then a 5xx answer becomes 503 { error: "db-down" } (a clear message). */
const als = new AsyncLocalStorage();
export const reqStore = () => als.getStore() || null;
export function redisScope(res, fn) {
  const st = { cache: new Map(), bumped: new Set(), quiet: new Set(), down: false };
  if (typeof res.status === 'function') {
    const status = res.status.bind(res);
    res.status = code => {
      if (!(code >= 500 && st.down)) return status(code);
      const r = status(503);
      return { json: () => r.json({ error: 'db-down' }), send: () => r.json({ error: 'db-down' }), end: x => r.end(x) };
    };
  }
  return als.run(st, fn);
}

/** Several commands in one request: [["INCR","k"], ["HINCRBY","h","f",1], …] → their results. */
export async function redis(commands) {
  const plain = JSON.stringify(commands);
  pend.c += commands.length; pend.b += plain.length; if (!pend.since) pend.since = Date.now();
  const extra = pend.c >= FLUSH_CMDS || Date.now() - pend.since >= FLUSH_EVERY ? flushCmds() : [];   // Redis budget 25.12
  const r = await fetch(url().replace(/\/$/, '') + '/pipeline', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: extra.length ? JSON.stringify([...commands, ...extra]) : plain,
  });
  if (!r.ok) { const st = reqStore(); if (st) st.down = true; throw new Error('redis ' + r.status); }
  const text = await r.text();
  pend.b += text.length; if (!pend.since) pend.since = Date.now();
  const out = JSON.parse(text).map(x => x.result);
  if (extra.length) { known = { month: monthOf(), c: Number(out[commands.length]) || known.c, b: Number(out[commands.length + 1]) || known.b }; out.length = commands.length; }
  return out;
}

/** Today's date in Israel (the business day the visit belongs to). */
export const day = (d = new Date()) => new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Jerusalem' })).toISOString().slice(0, 10);
