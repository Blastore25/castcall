import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { make, validateLines, validateProject } from '../lib/core.mjs';
import { fsStore } from '../lib/fs-store.mjs';
import { wav, LINES, PROJECT, tmpProjects, memStore, hash } from './helpers.mjs';

const caller = app => async (op, params = {}, { body, headers = {} } = {}) => {
  const r = await app(new Request('http://x/api/index?' + new URLSearchParams({ op, ...params }), { method: body === undefined ? 'GET' : 'POST', body, headers }));
  return { status: r.status, body: r.headers.get('content-type') === 'audio/wav' ? Buffer.from(await r.arrayBuffer()) : await r.json() };
};
const G = { project: 'game', recorder: 'Ana' };

test('local: record, choose, delete, propose', async () => {
  const root = tmpProjects(), call = caller(make(fsStore(root)));
  const open = await call('open', { project: 'game' });
  assert.equal(open.body.lines.length, 3); assert.equal(open.body.admin, true); assert.deepEqual(open.body.cast, ['Ana', 'Ben']);
  assert.deepEqual((await call('projects')).body.projects.map(p => p.slug), ['game']);

  const s1 = await call('save', { ...G, id: 'CAP_0001', text: 'Hold the line.', character: 'Captain', peak: '-6.04', secs: '1.0' }, { body: wav() });
  const first = s1.body.kept.CAP_0001; assert.match(first, /^CAP_0001_take01_\d{6}-\d{4}\.wav$/);
  assert.ok(existsSync(`${root}/game/recordings/Ana/takes/${first}`));
  const s2 = await call('save', { ...G, id: 'CAP_0001' }, { body: wav({ tone: 0.5 }) });
  const second = s2.body.kept.CAP_0001; assert.match(second, /_take02_/); assert.equal(s2.body.takes.CAP_0001.length, 2);
  assert.equal(s2.body.takes.CAP_0001[0].peak, -6);

  assert.equal((await call('keep', { ...G, id: 'CAP_0001', take: first }, { body: '' })).body.kept.CAP_0001, first);
  assert.deepEqual((await call('audio', { ...G, what: 'take', take: first })).body, wav());
  assert.deepEqual((await call('others', { project: 'game' })).body, { CAP_0001: { recorder: 'Ana', take: first } });

  const d = await call('delete', { ...G, id: 'CAP_0001', take: first }, { body: '' });      // deleting the chosen take falls back to the newest one left
  assert.equal(d.body.kept.CAP_0001, second); assert.ok(!existsSync(`${root}/game/recordings/Ana/takes/${first}`));
  const s3 = await call('save', { ...G, id: 'CAP_0001' }, { body: wav() }); assert.match(s3.body.kept.CAP_0001, /_take03_/);      // numbers are not reused

  assert.equal((await call('propose', { ...G, id: 'CAP_0002' }, { body: JSON.stringify({ text: 'Everybody back!' }) })).body.proposals.CAP_0002, 'Everybody back!');
  assert.deepEqual((await call('propose', { ...G, id: 'CAP_0002' }, { body: JSON.stringify({ text: '' }) })).body.proposals, {});
  assert.equal((await call('tone', { ...G, db: '-58.2' }, { body: wav({ lead: 3, tone: 0, tail: 0 }) })).body.tone_db, -58.2);
  assert.equal((await call('purge', G, { body: '' })).body.purged, 'Ana'); assert.deepEqual((await call('open', { project: 'game' })).body.cast, ['Ana', 'Ben']);
  assert.ok(!existsSync(`${root}/game/recordings/Ana/index.json`));
});

test('a take is named after the clock where it was recorded, and its record keeps UTC', async () => {
  const call = caller(make(fsStore(tmpProjects()))), stamp = (t, tz) => { const d = new Date(Date.parse(t.time) + tz * 60000).toISOString(); return d.slice(2, 10).replaceAll('-', '') + '-' + d.slice(11, 16).replace(':', ''); };
  for (const tz of [-480, 330, 0]) {
    const t = (await call('save', { ...G, id: 'CAP_0001', tz: String(tz) }, { body: wav() })).body.takes.CAP_0001.at(-1);
    assert.equal(t.tz, tz); assert.match(t.time, /Z$/); assert.ok(Math.abs(Date.parse(t.time) - Date.now()) < 5000, 'the record is in UTC');
    assert.equal(t.take.match(/_(\d{6}-\d{4})\.wav$/)[1], stamp(t, tz), 'the name is in the zone the page reported: ' + tz);
  }
  const own = (await call('save', { ...G, id: 'CAP_0001', tz: 'x99999' }, { body: wav() })).body.takes.CAP_0001.at(-1);
  assert.equal(own.tz, -new Date().getTimezoneOffset(), 'without a usable zone, this computer\'s own is used');
});

test('bad requests are refused', async () => {
  const call = caller(make(fsStore(tmpProjects()), { maxBytes: 200000 }));
  assert.equal((await call('open', { project: '../etc' })).status, 400);
  assert.equal((await call('open', { project: 'nope' })).status, 404);
  assert.equal((await call('state', { project: 'game', recorder: '../x' })).status, 400);
  assert.equal((await call('save', { ...G, id: 'NOT_A_LINE' }, { body: wav() })).status, 400);
  assert.equal((await call('save', { ...G, id: 'CAP_0001' }, { body: Buffer.alloc(5000) })).status, 400, 'not a WAV');
  const stereo = wav(); stereo.writeUInt16LE(2, 22); assert.equal((await call('save', { ...G, id: 'CAP_0001' }, { body: stereo })).status, 400, 'only 48 kHz mono 16-bit');
  assert.equal((await call('save', { ...G, id: 'CAP_0001' }, { body: wav({ tone: 3 }) })).status, 413, 'over the size limit');
  assert.equal((await call('tone', G, { body: wav({ lead: 0.5, tone: 0, tail: 0 }) })).status, 400, 'room tone too short');
  assert.equal((await call('audio', { ...G, what: 'take', take: '../../../project.json' })).status, 404);
  assert.equal((await call('keep', { ...G, id: 'CAP_0001', take: 'CAP_0001_take09_260101-0000.wav' }, { body: '' })).status, 400);
});

test('online: personal codes, admin code, uploads', async () => {
  const store = memStore(), call = caller(make(store, { mode: 'cloud', adminCode: 'the-admin-code', maxSeconds: 40 }));
  const adm = { 'x-admin': 'the-admin-code' }, ana = { 'x-code': 'anas-code' }, ben = { 'x-code': 'bens-code' };
  assert.equal((await call('projects')).status, 401, 'no code');
  assert.equal((await call('projects', {}, { headers: { 'x-admin': 'wrong' } })).status, 401);
  assert.equal((await call('put', { project: 'game', file: 'lines.json' }, { body: JSON.stringify(LINES), headers: ana })).status, 401);
  assert.equal((await call('put', { project: 'game', file: 'lines.json' }, { body: JSON.stringify([{ id: 'a b' }]), headers: adm })).status, 400, 'invalid script refused');
  assert.equal((await call('put', { project: 'game', file: 'index.html' }, { body: '{}', headers: adm })).status, 400, 'only the two project files');
  for (const [file, o] of [['lines.json', LINES], ['project.json', PROJECT]]) assert.equal((await call('put', { project: 'game', file }, { body: JSON.stringify(o), headers: adm })).status, 200);
  const code = (name, c, project = 'game') => call('addcode', { project }, { body: JSON.stringify({ name, hash: hash(c) }), headers: adm });
  assert.equal((await call('addcode', { project: 'game' }, { body: JSON.stringify({ name: 'Ana', hash: hash('anas-code') }), headers: ana })).status, 401, 'only the admin adds codes');
  assert.equal((await call('addcode', { project: 'game' }, { body: JSON.stringify({ name: 'Ana', hash: 'anas-code' }), headers: adm })).status, 400, 'hashes only');
  assert.equal((await call('addcode', { project: 'game' }, { body: JSON.stringify({ name: 'An a', hash: hash('x') }), headers: adm })).status, 400, 'plain names only');
  await code('Ana', 'old-code'); await code('Ana', 'anas-code'); assert.deepEqual((await code('Ben', 'bens-code')).body.people, ['Ana', 'Ben']);
  assert.deepEqual((await call('people', { project: 'game' }, { headers: adm })).body.hashes, { Ana: hash('anas-code'), Ben: hash('bens-code') }, 'the owner\'s page can tell which link is the current one');
  assert.equal((await call('projects', {}, { headers: { 'x-code': 'old-code' } })).status, 401, 'a new code replaces the old one');
  assert.equal((await call('people', { project: 'game' }, { headers: ana })).status, 400, 'only the admin sees who has a link');
  assert.ok(![...store.files.values()].some(v => String(v).includes('anas-code')), 'the store never holds a code itself');

  const open = await call('open', { project: 'game' }, { headers: ana }); assert.equal(open.status, 200); assert.equal(open.body.admin, false); assert.equal(open.body.max_seconds, 40);
  assert.equal((await call('open', { project: 'game' }, { headers: { 'x-code': '__proto__' } })).status, 401);
  const s = await call('save', { ...G, id: 'MED_0001' }, { body: wav(), headers: ana }), take = s.body.kept.MED_0001;
  assert.equal((await call('export', { project: 'game' }, { headers: ana })).status, 400, 'export is admin only');
  assert.equal((await call('purge', G, { body: '', headers: ana })).status, 400, 'purge is admin only');
  assert.equal(open.body.me, 'Ana', 'a personal code carries its name');
  // Ben may listen to Ana's chosen take, but not record, choose, reword or delete anything under her name
  for (const [op, extra, body] of [['delete', { id: 'MED_0001', take }, ''], ['keep', { id: 'MED_0001', take }, ''], ['save', { id: 'MED_0001' }, wav()], ['propose', { id: 'MED_0001' }, '{"text":"x"}'], ['tone', {}, wav({ lead: 3, tone: 0, tail: 0 })]])
    assert.equal((await call(op, { ...G, ...extra }, { body, headers: ben })).status, 403, op + ' under another name');
  assert.equal((await call('audio', { ...G, what: 'take', take }, { headers: ben })).status, 200);
  const spare = (await call('save', { ...G, id: 'MED_0001' }, { body: wav(), headers: ana })).body.kept.MED_0001; await call('keep', { ...G, id: 'MED_0001', take }, { body: '', headers: ana });
  assert.equal((await call('audio', { ...G, what: 'take', take: spare }, { headers: ben })).status, 404, 'not her other takes');
  assert.equal((await call('state', G, { headers: ben })).status, 404, 'nor her record');
  assert.equal((await call('delete', { ...G, id: 'MED_0001', take: spare }, { body: '', headers: ana })).status, 200, 'she can delete her own');
  assert.deepEqual((await call('everyone', { project: 'game' }, { headers: ben })).body, { Ana: { kept: { MED_0001: take } } }, 'the cast sees chosen takes only');
  assert.equal((await call('everyone', { project: 'game' }, { headers: adm })).body.Ana.takes.MED_0001.length, 1, 'the owner sees every take');
  assert.equal((await call('keep', { ...G, id: 'MED_0001', take }, { body: '', headers: adm })).status, 200, 'the owner can choose for anyone');
  assert.deepEqual(Object.keys((await call('export', { project: 'game' }, { headers: adm })).body), ['Ana']);
  assert.equal((await call('delete', { ...G, id: 'MED_0001', take }, { body: '', headers: adm })).status, 200, 'the admin can');

  // a link opens only the project it was made for
  for (const [file, o] of [['lines.json', LINES], ['project.json', { ...PROJECT, name: 'Other Game' }]]) await call('put', { project: 'other', file }, { body: JSON.stringify(o), headers: adm });
  assert.deepEqual((await call('projects', {}, { headers: ana })).body.projects.map(x => x.slug), ['game'], 'the cast is shown their project only');
  assert.equal((await call('projects', {}, { headers: adm })).body.projects.length, 2);
  for (const op of ['open', 'everyone', 'others']) assert.equal((await call(op, { project: 'other', recorder: 'Ana' }, { headers: ana })).status, 401, op + ' in another project');
  assert.equal((await call('save', { project: 'other', recorder: 'Ana', id: 'MED_0001' }, { body: wav(), headers: ana })).status, 401);
  await code('Ana', 'anas-other-code', 'other'); assert.equal((await call('open', { project: 'game' }, { headers: ana })).status, 200, 'a code for another project does not replace this one');
  assert.deepEqual((await call('people', { project: 'other' }, { headers: adm })).body.people, ['Ana']);

  // the owner's two settings: the cast sees only their scenes, and records only their characters (Ana plays Captain, Act 1; the Medic is in Act 2)
  const access = a => call('put', { project: 'game', file: 'project.json' }, { body: JSON.stringify({ ...PROJECT, access: a }), headers: adm });
  const medic = (await call('save', { project: 'game', recorder: 'Ben', id: 'MED_0001' }, { body: wav(), headers: ben })).body.kept.MED_0001;
  const cap = (await call('save', { ...G, id: 'CAP_0001' }, { body: wav(), headers: ana })).body.kept.CAP_0001;
  assert.equal((await access({ script: 'scenes' })).status, 200);
  assert.deepEqual((await call('open', { project: 'game' }, { headers: ana })).body.lines.map(l => l.id), ['CAP_0001', 'CAP_0002'], 'only the scenes of her character');
  assert.deepEqual((await call('everyone', { project: 'game' }, { headers: ana })).body.Ben, { kept: {} }); assert.deepEqual(Object.keys((await call('others', G, { headers: ana })).body), ['CAP_0001']);
  assert.equal((await call('audio', { project: 'game', recorder: 'Ben', what: 'take', take: medic }, { headers: ana })).status, 404, 'nor hear a take from another scene');
  assert.equal((await call('save', { ...G, id: 'MED_0001' }, { body: wav(), headers: ana })).status, 400, 'nor record a line she cannot see');
  assert.deepEqual((await call('open', { project: 'game' }, { headers: ben })).body.lines, [], 'someone with no character sees no scene');
  assert.equal((await call('open', { project: 'game' }, { headers: adm })).body.lines.length, 3, 'the owner always sees everything');
  await access({ record: 'assigned' });
  assert.equal((await call('audio', { project: 'game', recorder: 'Ben', what: 'take', take: medic }, { headers: ana })).status, 200, 'the whole script can be heard again');
  assert.equal((await call('save', { ...G, id: 'MED_0001' }, { body: wav(), headers: ana })).status, 403, 'but only her own character recorded');
  assert.equal((await call('save', { ...G, id: 'CAP_0002' }, { body: wav(), headers: ana })).status, 200);
  assert.equal((await call('save', { ...G, id: 'MED_0001' }, { body: wav(), headers: adm })).status, 200, 'the owner records any line under any name');
  assert.equal((await access({ record: 'everything' })).status, 400); await access(undefined);
  for (const [r, id, take] of [['Ana', 'CAP_0001', cap], ['Ben', 'MED_0001', medic]]) await call('purge', { project: 'game', recorder: r }, { body: '', headers: adm });

  assert.deepEqual((await call('removecode', { project: 'game' }, { body: JSON.stringify({ name: 'Ana' }), headers: adm })).body.people, ['Ben']);
  assert.equal((await call('open', { project: 'game' }, { headers: ana })).status, 401); assert.equal((await call('open', { project: 'game' }, { headers: ben })).status, 200);

  store.reads.length = 0; for (let i = 0; i < 5; i++) await call('open', { project: 'game' }, { headers: ben });
  assert.ok(store.reads.filter(k => k === 'game/lines.json').length <= 1, 'the script is read from the store once, not on every request');
});

test('a hand-edited script with mistakes is reported, not served', async () => {
  const root = tmpProjects(); writeFileSync(root + '/game/lines.json', JSON.stringify([{ id: 'bad id', character: 'X', line: 'hi' }])); mkdirSync(root + '/Not A Slug');
  const call = caller(make(fsStore(root))), r = await call('open', { project: 'game' });
  assert.equal(r.status, 500); assert.match(r.body.error, /tools\/check\.mjs game/);
  assert.deepEqual((await call('projects')).body.projects.map(p => p.slug), ['game']);
});

test('script and project checks', () => {
  assert.deepEqual(validateLines(LINES), []); assert.deepEqual(validateProject(PROJECT), []);
  const bad = validateLines([{ id: 'A', character: 'X', line: 'hi' }, { id: 'A', character: '', line: 'hi', intensity: 11 }, 'nope']);
  assert.equal(bad.length, 4); assert.match(bad[0], /used twice/);
  assert.equal(validateProject({ name: 'G', cast: ['a b'], theme: { accent: 'red' } }).length, 2);
  assert.deepEqual(validateProject({ name: 'G', voice_change: { consent: true, voices: { Captain: 'VoiceAbc123456789' } } }), []);
  assert.equal(validateProject({ name: 'G', voice_change: { voices: { Captain: '../x' } } }).length, 1);
});

test('vercel.json tells Vercel there is no framework', () => {      // otherwise Vercel deploys server.mjs as the app and every request fails
  assert.equal(JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8')).framework, null);
});

test('notifications: one message when a person starts, one when they have recorded all their lines', async () => {
  const got = [], hook = createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => { got.push(JSON.parse(b).text); res.end('ok'); }); });
  await new Promise(ok => hook.listen(0, '127.0.0.1', ok));
  try {
    const call = caller(make(fsStore(tmpProjects()), { notifyUrl: 'http://127.0.0.1:' + hook.address().port }));      // Ana is suggested for Captain: CAP_0001, CAP_0002
    await call('save', { ...G, id: 'CAP_0001' }, { body: wav() }); await call('save', { ...G, id: 'CAP_0001' }, { body: wav() });
    await call('save', { ...G, id: 'CAP_0002' }, { body: wav() }); await call('save', { ...G, id: 'CAP_0002' }, { body: wav() });
    assert.deepEqual(got, ['Ana started recording for Test Game.', 'Ana has now recorded all 2 of their lines for Test Game.']);
    const quiet = caller(make(fsStore(tmpProjects()), { notifyUrl: 'http://127.0.0.1:1' }));
    assert.equal((await quiet('save', { ...G, id: 'CAP_0001' }, { body: wav() })).status, 200, 'a webhook that cannot be reached never fails a save');
  } finally { hook.close(); }
});
