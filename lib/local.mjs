// Shared by the scripts in tools/: where things are, the settings in .env, and calls to your online recorder.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SLUG } from './core.mjs';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const PROJECTS = process.env.CASTCALL_PROJECTS || ROOT + 'projects';      // tests point this at a temporary folder

/** The settings in .env (KEY=value lines). Real environment variables win. The scripts never print these values, except tools/codes.mjs, whose job is to show you your links. */
export function env() {
  const out = {};
  if (existsSync(ROOT + '.env')) for (const l of readFileSync(ROOT + '.env', 'utf8').split('\n')) { const m = l.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/); if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2'); }
  return { ...out, ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(CASTCALL_|ADMIN_CODE$|NOTIFY_WEBHOOK$|ELEVENLABS_)/.test(k))) };
}
export function need(e, ...keys) { const missing = keys.filter(k => !e[k]); if (missing.length) stop(`Missing in .env: ${missing.join(', ')}. See .env.example and AGENTS.md (the castcall-online and castcall-voice-change skills say which step sets each).`); return e; }
export function stop(msg) { console.error(msg); process.exit(1); }
export function projectArg(i = 2) { const p = process.argv[i]; if (!p || !SLUG.test(p)) stop('Give the project folder name (lowercase letters, digits and -), for example: my-game'); return p; }
/** The settings the owner can also change in the app (who the cast are, who plays whom, what the cast may see and record), in a form that compares. */
export const casting = pj => JSON.stringify([pj.cast || [], Object.entries(pj.suggest || {}).sort(), (pj.access || {}).script || 'all', (pj.access || {}).record || 'any']);
export const readJson = (f, dflt) => existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : dflt;

/** One call to your online recorder as the admin. Returns JSON, or the raw bytes with {raw: true}. With {soft: true} a 404 gives null instead of stopping. */
export async function online(op, params = {}, { body, raw, soft } = {}) {
  const e = need(env(), 'CASTCALL_URL', 'ADMIN_CODE'), url = e.CASTCALL_URL.replace(/\/+$/, '') + '/api/index?' + new URLSearchParams({ op, ...params });
  const r = await fetch(url, { method: body === undefined ? 'GET' : 'POST', body, headers: { 'x-admin': e.ADMIN_CODE, 'content-type': 'application/octet-stream' } });
  if (soft && r.status === 404) return null;
  if (!r.ok) { const t = await r.text(); let o = {}; try { o = JSON.parse(t); } catch (x) {} stop(`The online recorder answered ${r.status}: ${o.error || t.slice(0, 200)}${o.problems ? '\n  ' + o.problems.join('\n  ') : ''}`); }
  return raw ? Buffer.from(await r.arrayBuffer()) : r.json();
}
