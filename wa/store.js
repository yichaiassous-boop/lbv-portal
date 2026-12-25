// The shared store (the same Upstash Redis as the portal), over its REST API.
// The WhatsApp login is kept here too, so the service can move to another server without scanning again.
import crypto from 'node:crypto';
import { proto, initAuthCreds, BufferJSON } from '@whiskeysockets/baileys';

const url = () => (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '').replace(/\/$/, '');
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
export const storeReady = () => Boolean(url() && token());

/** Several commands in one request: [["HGET","h","f"], …] → their results. */
export async function redis(commands) {
  // owner 26.11: the connection to the store dropped for a moment now and then ("fetch failed"): try again before giving up
  let r;
  for (let n = 0; ; n++) {
    try {
      r = await fetch(url() + '/pipeline', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(commands),
      });
      break;
    } catch (e) { if (n >= 3) throw e; await new Promise(ok => setTimeout(ok, 1500 * (n + 1))); }
  }
  if (!r.ok) throw new Error('redis ' + r.status);
  return (await r.json()).map(x => { if (x.error) throw new Error('redis ' + x.error); return x.result; });
}
export const cmd = async (...c) => (await redis([c]))[0];
export const getJ = async (h, f) => { const v = await cmd('HGET', h, f); return v ? JSON.parse(v) : null; };
export const setJ = (h, f, v) => cmd('HSET', h, f, JSON.stringify(v));
export const allJ = async h => { const a = (await cmd('HGETALL', h)) || []; const out = []; for (let i = 0; i < a.length; i += 2) { try { out.push(JSON.parse(a[i + 1])); } catch (e) {} } return out; };

/** The WhatsApp login (like useMultiFileAuthState, but in the store: hash "wl:auth"). */
const AUTH = 'wl:auth';
// Redis budget 25.12: remember (as a short hash) what each login field holds in the store and never write the same value
// again; reading several keys is one HMGET (one command) instead of one HGET per key.
const inStore = new Map();
const sig = s => crypto.createHash('sha1').update(s).digest('base64');
export async function authState() {
  const raw = await cmd('HGET', AUTH, 'creds');
  const creds = raw ? JSON.parse(raw, BufferJSON.reviver) : initAuthCreds();
  if (raw) inStore.set('creds', sig(raw));
  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          const out = {};
          if (!ids.length) return out;
          const vals = [];
          for (let i = 0; i < ids.length; i += 200) vals.push(...((await cmd('HMGET', AUTH, ...ids.slice(i, i + 200).map(id => `${type}-${id}`))) || []));
          ids.forEach((id, i) => {
            if (vals[i]) inStore.set(`${type}-${id}`, sig(vals[i]));
            let v = vals[i] ? JSON.parse(vals[i], BufferJSON.reviver) : null;
            if (type === 'app-state-sync-key' && v) v = proto.Message.AppStateSyncKeyData.fromObject(v);
            out[id] = v;
          });
          return out;
        },
        set: async data => {
          const c = [], done = [];
          for (const type in data) for (const id in data[type]) {
            const v = data[type][id], f = `${type}-${id}`;
            if (!v) { c.push(['HDEL', AUTH, f]); done.push([f, null]); continue; }
            const s = JSON.stringify(v, BufferJSON.replacer), h = sig(s);
            if (inStore.get(f) === h) continue;   // unchanged: no write
            c.push(['HSET', AUTH, f, s]); done.push([f, h]);
          }
          for (let i = 0; i < c.length; i += 200) await redis(c.slice(i, i + 200));
          for (const [f, h] of done) { if (h) inStore.set(f, h); else inStore.delete(f); }
        },
      },
    },
    saveCreds: async () => {
      const s = JSON.stringify(creds, BufferJSON.replacer), h = sig(s);
      if (inStore.get('creds') === h) return;   // unchanged: no write
      await cmd('HSET', AUTH, 'creds', s);
      inStore.set('creds', h);
    },
  };
}
export const forgetLogin = () => { inStore.clear(); return cmd('DEL', AUTH); };
