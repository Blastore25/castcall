import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdtempSync, statSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { parseTable, toLines } from '../tools/import.mjs';
import { words } from '../tools/transcribe.mjs';
import { validateLines } from '../lib/core.mjs';
import { measure, ffmpeg, WORK } from '../lib/audio.mjs';
import { breaths } from '../tools/process.mjs';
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
    r = await run('codes.mjs', ['game', 'add', 'Ana', 'Ben'], env); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /Ana, Ben/);
    const codes = JSON.parse(readFileSync(mine + '/codes.json', 'utf8')).game; assert.ok(!r.stdout.includes(codes.Ana), 'adding a code does not print it');
    assert.match((await run('codes.mjs', ['game'], env)).stdout, new RegExp('\\?project=game#code=' + codes.Ana));
    assert.match((await run('codes.mjs', ['owner'], env)).stdout, /#admin=adm-1234/);
    // the owner adds a person and changes who plays whom in the app: the tools must not undo either
    const admin = (op, params, body) => fetch(url + '/api/index?' + new URLSearchParams({ op, ...params }), { method: 'POST', body, headers: { 'x-admin': 'adm-1234' } });
    await admin('addcode', { project: 'game' }, JSON.stringify({ name: 'Cy', hash: 'a'.repeat(64) })); await admin('put', { project: 'game', file: 'project.json' }, JSON.stringify({ ...PROJECT, cast: ['Ana', 'Ben', 'Cy'], suggest: { Captain: 'Ana', Medic: 'Cy' } }));
    assert.match((await run('codes.mjs', ['game'], env)).stdout, /made in the app[^\n]*: Cy/);
    r = await run('push.mjs', ['game'], env); assert.equal(r.status, 1); assert.match(r.stderr, /different online/);
    r = await run('codes.mjs', ['game', 'add', 'Ana'], env); assert.match(r.stdout, /Ana, Ben, Cy|Ben, Cy, Ana/, 'adding one person keeps the others');
    Object.assign(codes, JSON.parse(readFileSync(mine + '/codes.json', 'utf8')).game);

    const post = (who, params, body) => fetch(url + '/api/index?' + new URLSearchParams({ project: 'game', recorder: who, ...params }), { method: 'POST', body, headers: { 'x-code': codes[who] } });
    assert.equal((await fetch(url + '/api/index?op=open&project=game')).status, 401);
    assert.equal((await post('Ana', { op: 'tone', db: '-60' }, wav({ lead: 3, tone: 0, tail: 0, hiss: 0.004 }))).status, 200);
    assert.equal((await post('Ana', { op: 'save', id: 'CAP_0001', text: 'Hold the line.' }, wav({ lead: 0.6, tone: 1.2, tail: 0.8, amp: 0.2, hiss: 0.004 }))).status, 200);
    assert.equal((await post('Ben', { op: 'save', id: 'CAP_0001' }, wav({ amp: 0.6 }))).status, 200);
    assert.equal((await post('Ben', { op: 'save', id: 'MED_0001' }, wav({ tone: 0.8, amp: 0.6 }))).status, 200);

    r = await run('codes.mjs', ['game', 'remove', 'Ben'], env); assert.equal(r.status, 0, r.stderr);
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

    await run('sync.mjs', ['game'], env);      // the first sync after processing by hand processes once more: it has no note yet of what was processed
    assert.match((await run('sync.mjs', ['game'], env)).stdout, /Nothing new/);
    const firstBen = JSON.parse(readFileSync(mine + '/game/recordings/Ben/index.json', 'utf8')).kept.MED_0001; await admin('save', { project: 'game', recorder: 'Ben', id: 'MED_0001' }, wav({ amp: 0.5 })); await run('sync.mjs', ['game'], env);
    await admin('keep', { project: 'game', recorder: 'Ben', id: 'MED_0001', take: firstBen }, '');      // the owner picks the earlier take again: nothing to download
    r = await run('sync.mjs', ['game'], env); assert.match(r.stdout, /a chosen take or a setting changed/); assert.equal(parseTable(readFileSync(fin + 'manifest.csv', 'utf8'), ',')[2][3], firstBen, 'and the files follow the choice');
    assert.match((await run('sync.mjs', ['game'], env)).stdout, /Nothing new/);
    assert.equal((await post('Ana', { op: 'save', id: 'CAP_0002' }, wav({ amp: 0.5 }))).status, 200);
    r = await run('sync.mjs', ['game'], env); assert.equal(r.status, 0, r.stderr + r.stdout); assert.match(r.stdout, /New from Ana: 1 line \(CAP_0002\)/); assert.ok(existsSync(fin + 'CAP_0002.wav'), 'sync also processes');

    await post('Ana', { op: 'propose', id: 'CAP_0002' }, JSON.stringify({ text: 'Everybody back!' })); await run('pull.mjs', ['game'], env);
    r = await run('report.mjs', ['game'], env); assert.equal(r.status, 0, r.stderr); assert.match(readFileSync(mine + '/game/wording-changes.md', 'utf8'), /Everybody back!/);
  } finally { server.close(); }
});

test('voice change: lines of a character with a voice are converted once, land in final/, and are converted again only after a retake', { skip: !hasFfmpeg && 'ffmpeg is not installed' }, async () => {
  const mine = tmpProjects(), pjFile = mine + '/game/project.json', VOICE = 'VoiceAbc123456789'; let hits = 0, key = '', sent = '';
  const eleven = createServer((q, r) => {      // a stand-in for ElevenLabs: any performance comes back as a 440 Hz tone
    key = q.headers['xi-api-key']; q.resume();
    if (q.method === 'GET' && q.url === '/voices') return r.end(JSON.stringify({ voices: [{ voice_id: VOICE, name: 'Gruff Commander', category: 'generated', labels: { accent: 'american' } }, { voice_id: 'OtherVoice12345', name: 'Soft Narrator' }] }));
    if (q.method === 'POST' && q.url === '/speech-to-speech/' + VOICE) { hits++; sent = ''; q.on('data', d => { sent += d.toString('latin1'); }); return q.on('end', () => r.end(wav({ lead: 0, tone: 1, tail: 0, freq: 440, amp: 0.5 }))); }
    r.statusCode = 404; r.end('{}');
  }).listen(0, '127.0.0.1'); await new Promise(d => eleven.once('listening', d));
  const server = await start(0, mine), url = 'http://127.0.0.1:' + server.address().port;
  const env = { CASTCALL_PROJECTS: mine, ELEVENLABS_URL: `http://127.0.0.1:${eleven.address().port}`, ELEVENLABS_API_KEY: 'test-key' };      // no slash at the end of the address: both forms must work
  const save = (who, id, o) => fetch(url + '/api/index?' + new URLSearchParams({ op: 'save', project: 'game', recorder: who, id }), { method: 'POST', body: wav(o) });
  const setVoices = vc => writeFileSync(pjFile, JSON.stringify({ ...PROJECT, voice_change: vc })), fin = mine + '/game/processed/final/';
  const voiceOf = () => Object.fromEntries(parseTable(readFileSync(fin + 'manifest.csv', 'utf8'), ',').slice(1).map(m => [m[0], m[8]]));
  try {
    assert.equal((await save('Ana', 'CAP_0001', {})).status, 200); assert.equal((await save('Ben', 'MED_0001', {})).status, 200);
    setVoices({ voices: { Captain: VOICE } });
    let r = await run('process.mjs', ['game'], env); assert.equal(r.status, 0, r.stderr + r.stdout); assert.match(r.stdout, /switched off/); assert.equal(hits, 0, 'nothing is sent without consent');
    setVoices({ consent: true, voices: { Captain: VOICE } });
    r = await run('process.mjs', ['game', '--no-convert'], env); assert.match(r.stdout, /1 line waiting for a voice change \(CAP_0001\)/); assert.equal(hits, 0); assert.deepEqual(voiceOf(), { CAP_0001: '', MED_0001: '' });
    r = await run('process.mjs', ['game', '--radio', 'light'], env); assert.equal(r.status, 0, r.stderr + r.stdout); assert.match(r.stdout, /Changing the voice of 1 line/); assert.ok(!r.stdout.includes('test-key'));
    assert.equal(hits, 1); assert.equal(key, 'test-key'); assert.deepEqual(voiceOf(), { CAP_0001: VOICE, MED_0001: '' }, 'only the character with a voice is changed');
    assert.notEqual(readFileSync(fin + 'CAP_0001.wav').length, readFileSync(mine + '/game/processed/Ana/CAP_0001.wav').length, 'final/ holds the changed voice, the actor\'s own file stays');
    for (const f of ['CAP_0001.wav', 'CAP_0001_radio.wav']) { const m = measure(fin + f); assert.ok(Math.abs(m.lufs + 16) < 1, `${f} is at ${m.lufs} LUFS`); }
    r = await run('process.mjs', ['game'], env); assert.equal(hits, 1, 'processing again does not pay again'); assert.equal(voiceOf().CAP_0001, VOICE);
    r = await run('process.mjs', ['game', '--lufs', '-20'], env); assert.equal(hits, 1, 'another loudness is free'); { const m = measure(fin + 'CAP_0001.wav'), row = parseTable(readFileSync(fin + 'manifest.csv', 'utf8'), ',').find(x => x[0] === 'CAP_0001'); assert.ok(Math.abs(m.lufs + 20) < 1, `the changed line follows --lufs (${m.lufs})`); assert.ok(Math.abs(+row[5] + 20) < 1, 'and the manifest says what the file is'); }
    assert.equal((await save('Ana', 'CAP_0001', { tone: 0.6 })).status, 200);
    r = await run('process.mjs', ['game'], env); assert.equal(r.status, 0, r.stderr + r.stdout); assert.equal(hits, 2, 'a retake is converted again'); assert.ok(!sent.includes('remove_background_noise'));
    setVoices({ consent: true, noise_removal: true, voices: { Captain: VOICE } });
    r = await run('process.mjs', ['game'], env); assert.equal(hits, 3, 'switching noise removal on converts the line again'); assert.match(r.stdout, /with its noise removal/); assert.match(sent, /name="remove_background_noise"\r\n\r\ntrue/);
    r = await run('process.mjs', ['game'], env); assert.equal(hits, 3, 'and then it is kept');
    setVoices({ consent: true, voices: { Captian: VOICE } }); r = await run('check.mjs', ['game'], env); assert.equal(r.status, 1); assert.match(r.stderr, /"Captian", which has no lines/);
    r = await run('voices.mjs', ['gruff'], env); assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, new RegExp('Gruff Commander\\s+' + VOICE)); assert.ok(!r.stdout.includes('Soft Narrator'));
  } finally { server.close(); eleven.close(); }
});

test('agent guide: every skill is well formed, and every file and tool the guide names exists', () => {
  const skills = readdirSync(ROOT + '.claude/skills'), guide = readFileSync(ROOT + 'AGENTS.md', 'utf8'), texts = [guide];
  for (const n of skills) {
    const t = readFileSync(`${ROOT}.claude/skills/${n}/SKILL.md`, 'utf8'), m = t.match(/^---\nname: (.+)\ndescription: (.+)\n---\n/); texts.push(t);
    assert.ok(m && m[1] === n && m[2].length > 40, n + ' needs a name that matches its folder and a description');
    assert.ok(guide.includes(`.claude/skills/${n}/SKILL.md`), 'AGENTS.md points to ' + n); assert.match(t, /read the rules in `AGENTS.md`/);
  }
  for (const t of texts) {
    for (const [, f] of t.matchAll(/(?:node |`)(tools\/[a-z-]+\.mjs)/g)) assert.ok(existsSync(ROOT + f), f + ' is named in the guide but does not exist');
    for (const [, n] of t.matchAll(/`(castcall-[a-z-]+)`/g)) assert.ok(skills.includes(n), 'no skill called ' + n);
  }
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

test('--breaths turns down the quiet sound between words and leaves the words alone', { skip: !hasFfmpeg && 'ffmpeg is not installed' }, () => {
  // a "breath" (soft noise), a pause, a word, a breath, a word. ffmpeg's sine is quiet by itself, hence the volume of 4 (about -9 dB)
  const tmp = mkdtempSync(tmpdir() + '/castcall-breath-'), part = (d, amp, noise) => `${noise ? 'anoisesrc=color=pink:amplitude=' + amp + ':seed=3' : 'sine=frequency=220'}:sample_rate=48000:duration=${d}${noise ? '' : ',volume=' + amp}`;
  ffmpeg(['-f', 'lavfi', '-i', part(0.3, 0.02, 1), '-f', 'lavfi', '-i', part(0.2, 0.0005, 1), '-f', 'lavfi', '-i', part(1, 4), '-f', 'lavfi', '-i', part(0.4, 0.02, 1), '-f', 'lavfi', '-i', part(1, 4), '-filter_complex', 'concat=n=5:v=0:a=1', ...WORK, tmp + '/in.wav']);
  breaths(tmp + '/in.wav', tmp + '/out.wav', tmp);
  const rms = (file, from, to) => { const b = readFileSync(file), at = b.indexOf('data') + 8; let q = 0, n = 0; for (let i = Math.round(from * 48000); i < to * 48000; i++, n++) q += b.readFloatLE(at + i * 4) ** 2; return 10 * Math.log10(q / n); };
  const drop = (from, to) => rms(tmp + '/in.wav', from, to) - rms(tmp + '/out.wav', from, to);
  assert.ok(drop(0.05, 0.25) > 24, 'the breath before the first word is turned down'); assert.ok(drop(1.6, 1.8) > 24, 'the breath between the words is turned down');
  assert.ok(Math.abs(drop(0.6, 1.4)) < 0.1 && Math.abs(drop(2.0, 2.8)) < 0.1, 'the words keep their level'); assert.equal(statSync(tmp + '/in.wav').size, statSync(tmp + '/out.wav').size, 'the length is unchanged');
});
