#!/usr/bin/env node
// Personal access codes for your online recorder: one per person and project, so one person can be shut out without
// touching the rest, and a link opens only the project it was made for.
//   node tools/codes.mjs my-game                 everyone who has a code for my-game, with the link to send them
//   node tools/codes.mjs my-game add Maria Tom   a new code for each name (replaces the one they had). Their takes are
//                                                filed under that name, and they can only change their own
//   node tools/codes.mjs my-game remove Maria    Maria's code stops working within 30 seconds
//   node tools/codes.mjs owner                   YOUR link: it opens the recorder as the owner (every project, every take, cast and links)
// Codes made here stay on this computer in .castcall/codes.json (ignored by git). The online store only gets their
// SHA-256. Links can also be made in the app with the owner link; those stay in the browser that made them and are not in this file.
// The links are for you to send privately. An agent running this for you should not paste them into a chat or a commit.
import { createHash, randomInt } from 'node:crypto';
import { mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';
import { SAFE, SLUG } from '../lib/core.mjs';
import { ROOT, env, need, online, readJson, stop } from '../lib/local.mjs';

const USAGE = 'Usage: node tools/codes.mjs PROJECT [add NAME... | remove NAME...]   or   node tools/codes.mjs owner';
const file = process.env.CASTCALL_CODES || ROOT + '.castcall/codes.json', all = readJson(file, {}), [p = '', cmd = 'list', ...names] = process.argv.slice(2);
const save = () => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(all, null, 1)); chmodSync(file, 0o600); };
if (p === 'owner') {
  const e = need(env(), 'CASTCALL_URL', 'ADMIN_CODE');
  console.log(`${e.CASTCALL_URL.replace(/\/+$/, '')}/#admin=${e.ADMIN_CODE}\nThis link is the key to everything in your recorder. Open it yourself; never send it to anyone.`);
  process.exit(0);
}
if (!SLUG.test(p) || !['list', 'add', 'remove'].includes(cmd) || (cmd !== 'list' && !names.length)) stop(USAGE);
if (cmd === 'add' && names.some(n => !SAFE.test(n))) stop('A name is 1-40 letters, digits or _ (Maria, Tom_B): it is the name their takes are filed under.');
const codes = all[p] && typeof all[p] === 'object' ? all[p] : (all[p] = {});      // {name: code} for this project
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';      // no look-alike characters: people type these on phones
if (cmd === 'list') {
  const url = need(env(), 'CASTCALL_URL').CASTCALL_URL.replace(/\/+$/, ''), { people } = await online('people', { project: p });
  for (const n of Object.keys(codes)) if (!people.includes(n)) { delete codes[n]; save(); }      // removed in the app since
  for (const [n, c] of Object.entries(codes)) console.log(`${n.padEnd(12)} ${url}/?project=${p}#code=${c}`);
  const other = people.filter(n => !codes[n]);
  if (other.length) console.log(`Also with a link, made in the app (shown only there, in the browser that made it): ${other.join(', ')}`);
  if (!people.length) console.log(`Nobody has a code for ${p} yet. Add people with: node tools/codes.mjs ${p} add NAME`);
} else {
  let people = [];
  for (const n of names) {      // online first: if it fails, the local file is not changed
    const c = Array.from({ length: 14 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
    ({ people } = await online(cmd === 'add' ? 'addcode' : 'removecode', { project: p }, { body: JSON.stringify({ name: n, hash: createHash('sha256').update(c).digest('hex') }) }));
    if (cmd === 'add') codes[n] = c; else delete codes[n]; save();
  }
  console.log(`People with a code for ${p} now: ` + (people.join(', ') || 'nobody') + `. Their links: node tools/codes.mjs ${p}`);
}
