#!/usr/bin/env node
// First-time setup for the online version:   node tools/setup.mjs
// Makes .env from .env.example and puts a random ADMIN_CODE in it. It never prints the code.
//   node tools/setup.mjs vercel-env     sends ADMIN_CODE (and NOTIFY_WEBHOOK, if you set one) from .env to your linked Vercel
//                                       project (production), without showing them. Deploy again afterwards
//   node tools/setup.mjs url https://my-game-voices.vercel.app     writes the address of your online recorder into .env
import { existsSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ROOT, env, need } from '../lib/local.mjs';

if (process.argv[2] === 'vercel-env') {
  const e = need(env(), 'ADMIN_CODE');
  for (const key of ['ADMIN_CODE', 'NOTIFY_WEBHOOK']) {
    if (!e[key]) continue;
    // on Windows npx is a .cmd file, which Node only starts through the shell (the arguments here are fixed words)
    const r = spawnSync('npx', ['vercel', 'env', 'add', key, 'production', '--force'], { input: e[key], stdio: ['pipe', 'inherit', 'inherit'], cwd: ROOT, shell: process.platform === 'win32' });
    if (r.error) console.error('Could not start npx: ' + r.error.message);
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
  process.exit(0);
}
const f = ROOT + '.env', url = process.argv[2] === 'url' ? process.argv[3] || '' : null;
if (url !== null && !/^https?:\/\/[^\s/]+\/?$/.test(url)) { console.error('Give the address like this: node tools/setup.mjs url https://my-game-voices.vercel.app'); process.exit(1); }
let text = existsSync(f) ? readFileSync(f, 'utf8') : readFileSync(ROOT + '.env.example', 'utf8');
if (/^ADMIN_CODE=\S+/m.test(text)) console.log('.env already has an ADMIN_CODE; left as it is.');
else {
  const line = 'ADMIN_CODE=' + randomBytes(24).toString('base64url');
  text = /^ADMIN_CODE=.*$/m.test(text) ? text.replace(/^ADMIN_CODE=.*$/m, line) : text + '\n' + line + '\n';
  writeFileSync(f, text); console.log('.env written with a new random ADMIN_CODE (not shown here; .env is ignored by git).');
}
if (url !== null) { const line = 'CASTCALL_URL=' + url.replace(/\/$/, ''); text = readFileSync(f, 'utf8'); writeFileSync(f, /^CASTCALL_URL=.*$/m.test(text) ? text.replace(/^CASTCALL_URL=.*$/m, line) : text + '\n' + line + '\n'); console.log('CASTCALL_URL in .env is now ' + url); }
chmodSync(f, 0o600);
