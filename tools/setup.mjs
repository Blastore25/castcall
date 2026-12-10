#!/usr/bin/env node
// First-time setup for the online version:   node tools/setup.mjs
// Makes .env from .env.example and puts a random ADMIN_CODE in it. It never prints the code.
//   node tools/setup.mjs vercel-env     sends ADMIN_CODE from .env to your linked Vercel project (production), without showing it
import { existsSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ROOT, env, need } from '../lib/local.mjs';

if (process.argv[2] === 'vercel-env') {
  const code = need(env(), 'ADMIN_CODE').ADMIN_CODE;
  const r = spawnSync('npx', ['vercel', 'env', 'add', 'ADMIN_CODE', 'production', '--force'], { input: code, stdio: ['pipe', 'inherit', 'inherit'], cwd: ROOT });
  process.exit(r.status ?? 1);
}
const f = ROOT + '.env';
let text = existsSync(f) ? readFileSync(f, 'utf8') : readFileSync(ROOT + '.env.example', 'utf8');
if (/^ADMIN_CODE=\S+/m.test(text)) console.log('.env already has an ADMIN_CODE; left as it is.');
else {
  const line = 'ADMIN_CODE=' + randomBytes(24).toString('base64url');
  text = /^ADMIN_CODE=.*$/m.test(text) ? text.replace(/^ADMIN_CODE=.*$/m, line) : text + '\n' + line + '\n';
  writeFileSync(f, text); console.log('.env written with a new random ADMIN_CODE (not shown here; .env is ignored by git).');
}
chmodSync(f, 0o600);
