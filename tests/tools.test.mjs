import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseTable, toLines } from '../tools/import.mjs';
import { words } from '../tools/transcribe.mjs';
import { validateLines } from '../lib/core.mjs';
import { measure } from '../lib/audio.mjs';
import { start } from '../server.mjs';
import { wav, tmpProjects, PROJECT } from './helpers.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// not spawnSync: one test runs a server in this process, and a blocked process could not answer the tool it is waiting for
const run = (tool, args, env = {}) => new Promise(done => execFile('node', [ROOT + 'tools/' + tool, ...args], { encoding: 'utf8', env: { ...process.env, ...env } },
  (e, stdout, stderr) => done({ status: e ? e.code ?? 1 : 0, stdout, stderr })));
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;

test('import: a spreadsheet with awkward cells becomes a valid script', () => {
  const csv = '﻿Key,Speaker,Text,Quest,Notes,Stress\r\nintro-01,Guard,"Halt, ""friend"".\nWho goes there?",Gate,stern,7\r\n,Guard,Move along.,Gate,,\r\n,Old Mage,,Gate,,\r\nintro-01,Old Mage,Patience.,Tower,soft,2\r\n';
  const [head, ...rows] = parseTable(csv, ',');
  const lines = toLines(rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? '']))), { direction: 'Notes', intensity: 'Stress' });
  assert.deepEqual(validateLines(lines), []);
  assert.equal(lines.length, 3, 'the row without a line is skipped');
  assert.deepEqual(lines[0], { id: 'intro_01', character: 'Guard', line: 'Halt, "friend".\nWho goes there?', section: 'Gate', direction: 'stern', intensity: 7 });
  assert.equal(lines[1].id, 'GUARD_0001'); assert.equal(lines[2].id, 'OLDMAGE_0001', 'a repeated id gets a new one');
  assert.throws(() => toLines([{ a: 1 }]), /No column for "character"/);
});

test('import and check from the command line', async () => {
  const dir = mkdtempSync(tmpdir() + '/castcall-test-'), env = { CASTCALL_PROJECTS: dir };
  writeFileSync(dir + '/d.tsv', 'npc\tdialogue\tchapter\nPilot\tWheels up.\tOne\nPilot\tBrace!\tTwo\n');
  const r = await run('import.mjs', [dir + '/d.tsv', 'my-game', '--name', 'My Game'], env); assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(readFileSync(dir + '/my-game/project.json', 'utf8')).name, 'My Game');
  assert.match((await run('check.mjs', ['my-game'], env)).stdout, /2 lines, 1 characters/);
  writeFileSync(dir + '/my-game/lines.json', '[{"id":"x y","character":"P","line":"hi"}]');
  assert.equal((await run('check.mjs', ['my-game'], env)).status, 1);
  assert.equal((await run('check.mjs', ['../escape'], env)).status, 1);
});

test('transcript comparison ignores case and punctuation', () => {
  assert.equal(words('Copy that, Overlord!'), words('copy that overlord')); assert.equal(words("Don't."), words('dont'));
  assert.notEqual(words('Hold the line.'), words('Hold that line.'));
});

test('online round trip: push a script, hand out codes, record, pull, process', { skip: !hasFfmpeg && 'ffmpeg is not installed' }, async () => {
  const cloud = mkdtempSync(tmpdir() + '/castcall-cloud-'), mine = tmpProjects();
  const server = await start(0, cloud, { mode: 'cloud', adminCode: 'adm-1234', maxSeconds: 40, maxBytes: 4.4e6 }), url = 'http://127.0.0.1:' + server.address().port;
  const env = { CASTCALL_PROJECTS: mine, CASTCALL_URL: url, ADMIN_CODE: 'adm-1234', CASTCALL_CODES: mine + '/codes.json' };
  try {
    assert.equal((await run('push.mjs', ['game'], { ...env, ADMIN_CODE: 'wrong' })).status, 1, 'a wrong admin code is refused');
    let r = await run('push.mjs', ['game'], env); assert.equal(r.status, 0, r.stderr);
    r = await run('codes.mjs', ['add', 'Ana', 'Ben'], env); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /Ana, Ben/);
    const codes = JSON.parse(readFileSync(mine + '/codes.json', 'utf8')); assert.ok(!r.stdout.includes(codes.Ana), 'adding a code does not print it');
    assert.match((await run('codes.mjs', [], env)).stdout, new RegExp('#code=' + codes.Ana));
    assert.match((await run('codes.mjs', ['owner'], env)).stdout, /#admin=adm-1234/);
    // the owner adds a person and changes who plays whom in the app: the tools must not undo either
    const admin = (op, params, body) => fetch(url + '/api/index?' + new URLSearchParams({ op, ...params }), { method: 'POST', body, headers: { 'x-admin': 'adm-1234' } });
    await admin('addcode', {}, JSON.stringify({ name: 'Cy', hash: 'a'.repeat(64) })); await admin('put', { project: 'game', file: 'project.json' }, JSON.stringify({ ...PROJECT, cast: ['Ana', 'Ben', 'Cy'], suggest: { Captain: 'Ana', Medic: 'Cy' } }));
    assert.match((await run('codes.mjs', [], env)).stdout, /made in the app[^\n]*: Cy/);
    r = await run('push.mjs', ['game'], env); assert.equal(r.status, 1); assert.match(r.stderr, /different online/);
    r = await run('codes.mjs', ['add', 'Ana'], env); assert.match(r.stdout, /Ana, Ben, Cy|Ben, Cy, Ana/, 'adding one person keeps the others');
    Object.assign(codes, JSON.parse(readFileSync(mine + '/codes.json', 'utf8')));

    const post = (who, params, body) => fetch(url + '/api/index?' + new URLSearchParams({ project: 'game', recorder: who, ...params }), { method: 'POST', body, headers: { 'x-code': codes[who] } });
    assert.equal((await fetch(url + '/api/index?op=open&project=game')).status, 401);
    assert.equal((await post('Ana', { op: 'tone', db: '-60' }, wav({ lead: 3, tone: 0, tail: 0, hiss: 0.004 }))).status, 200);
    assert.equal((await post('Ana', { op: 'save', id: 'CAP_0001', text: 'Hold the line.' }, wav({ lead: 0.6, tone: 1.2, tail: 0.8, amp: 0.2, hiss: 0.004 }))).status, 200);
    assert.equal((await post('Ben', { op: 'save', id: 'CAP_0001' }, wav({ amp: 0.6 }))).status, 200);
    assert.equal((await post('Ben', { op: 'save', id: 'MED_0001' }, wav({ tone: 0.8, amp: 0.6 }))).status, 200);

    r = await run('codes.mjs', ['remove', 'Ben'], env); assert.equal(r.status, 0, r.stderr);
    r = await run('pull.mjs', ['game'], env); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /3 new takes/);
    assert.equal(JSON.parse(readFileSync(mine + '/game/project.json', 'utf8')).suggest.Medic, 'Cy', 'pull brings the in-app casting home');
    assert.equal((await run('push.mjs', ['game'], env)).status, 0, 'and then push goes through');
    assert.match((await run('pull.mjs', ['game'], env)).stdout, /0 new takes/, 'pulling again downloads nothing');
    assert.ok(existsSync(mine + '/game/recordings/Ana/room_tone.wav'));

    r = await run('process.mjs', ['game', '--radio', 'medium'], env); assert.equal(r.status, 0, r.stderr + r.stdout);
    const fin = mine + '/game/processed/final/', manifest = parseTable(readFileSync(fin + 'manifest.csv', 'utf8'), ',');
    assert.deepEqual(manifest.slice(1).map(m => [m[0], m[2]]), [['CAP_0001', 'Ana'], ['MED_0001', 'Ben']], 'the suggested actor wins the shared line');
    for (const f of ['CAP_0001.wav', 'CAP_0001_radio.wav', 'MED_0001.wav']) {
      const m = measure(fin + f); assert.ok(Math.abs(m.lufs + 16) < 1, `${f} is at ${m.lufs} LUFS`); assert.ok(m.peak <= -0.5, `${f} peaks at ${m.peak} dB`);
    }
    const secs = (statSync(fin + 'CAP_0001.wav').size - 44) / 96000; assert.ok(secs > 1.2 && secs < 1.5, `trimmed to the speech: ${secs} s of the 2.6 s recorded`);
    assert.equal(readFileSync(mine + '/game/recordings/Ana/takes/' + manifest[1][3]).length, wav({ lead: 0.6, tone: 1.2, tail: 0.8 }).length, 'the take itself is untouched');

    assert.match((await run('sync.mjs', ['game'], env)).stdout, /Nothing new/);
    assert.equal((await post('Ana', { op: 'save', id: 'CAP_0002' }, wav({ amp: 0.5 }))).status, 200);
    r = await run('sync.mjs', ['game'], env); assert.equal(r.status, 0, r.stderr + r.stdout); assert.match(r.stdout, /New from Ana: 1 line \(CAP_0002\)/); assert.ok(existsSync(fin + 'CAP_0002.wav'), 'sync also processes');

    await post('Ana', { op: 'propose', id: 'CAP_0002' }, JSON.stringify({ text: 'Everybody back!' })); await run('pull.mjs', ['game'], env);
    r = await run('report.mjs', ['game'], env); assert.equal(r.status, 0, r.stderr); assert.match(readFileSync(mine + '/game/wording-changes.md', 'utf8'), /Everybody back!/);
  } finally { server.close(); }
});

test('the local server serves the page, with safety headers, and nothing else from disk', async () => {
  const server = await start(0, tmpProjects()), url = 'http://127.0.0.1:' + server.address().port;
  try {
    const page = await fetch(url + '/'); assert.equal(page.status, 200); assert.match(await page.text(), /<title>CastCall<\/title>/); assert.equal(page.headers.get('x-frame-options'), 'DENY');
    for (const f of ['/app.js', '/app.css', '/robots.txt']) assert.equal((await fetch(url + f)).status, 200, f);
    for (const f of ['/../server.mjs', '/%2e%2e/package.json', '/.env', '/projects/game/lines.json']) assert.equal((await fetch(url + f)).status, 404, f);
    assert.equal((await (await fetch(url + '/api/index?op=projects')).json()).mode, 'local');
  } finally { server.close(); }
});
