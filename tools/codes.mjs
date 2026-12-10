#!/usr/bin/env node
// Personal access codes for your online recorder: one per person, so one person can be shut out without touching the rest.
//   node tools/codes.mjs                 everyone who has a code, with the link to send them
//   node tools/codes.mjs add Maria Tom   a new code for each name (replaces the one they had). Their takes are filed under
//                                        that name, and they can only change their own
//   node tools/codes.mjs remove Maria    Maria's code stops working within 30 seconds
// The codes stay on this computer in .castcall/codes.json (ignored by git). The online store only gets their SHA-256.
// The links are for you to send privately. An agent running this for you should not paste them into a chat or a commit.
import { createHash, randomInt } from 'node:crypto';
import { mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';
import { SAFE } from '../lib/core.mjs';
import { ROOT, env, need, online, readJson, stop } from '../lib/local.mjs';

const file = process.env.CASTCALL_CODES || ROOT + '.castcall/codes.json', codes = readJson(file, {}), [cmd = 'list', ...names] = process.argv.slice(2);
if (!['list', 'add', 'remove'].includes(cmd) || (cmd !== 'list' && !names.length)) stop('Usage: node tools/codes.mjs [add NAME... | remove NAME...]');
if (cmd === 'add' && names.some(n => !SAFE.test(n))) stop('A name is 1-40 letters, digits or _ (Maria, Tom_B): it is the name their takes are filed under.');
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';      // no look-alike characters: people type these on phones
if (cmd === 'list') {
  const url = need(env(), 'CASTCALL_URL').CASTCALL_URL.replace(/\/+$/, '');
  for (const [n, c] of Object.entries(codes)) console.log(`${n.padEnd(12)} ${url}/#code=${c}`);
  if (!Object.keys(codes).length) console.log('Nobody has a code yet. Add people with: node tools/codes.mjs add NAME');
} else {
  for (const n of names) { if (cmd === 'add') codes[n] = Array.from({ length: 14 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''); else delete codes[n]; }
  const hashed = Object.fromEntries(Object.entries(codes).map(([n, c]) => [createHash('sha256').update(c).digest('hex'), n]));
  const r = await online('setcodes', {}, { body: JSON.stringify(hashed) });      // online first: if it fails, the local file is not changed
  mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(codes, null, 1)); chmodSync(file, 0o600);
  console.log('People with a code now: ' + (r.people.join(', ') || 'nobody') + '. Their links: node tools/codes.mjs');
}
