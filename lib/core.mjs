// CastCall core: every request the recorder page makes. The local server (server.mjs) and the online version
// (api/index.js on Vercel) both call make() with a store; only where the files live differs.
//
// Files, per project (the same layout on disk and in the online store):
//   <project>/project.json                         name, cast, who each character is suggested for, colours; optional: what the cast may see and record, voice change
//   <project>/lines.json                           the script: one object per line (see validateLines)
//   <project>/recordings/<Recorder>/index.json     that person's record: every take, the chosen one, proposed wordings
//   <project>/recordings/<Recorder>/room_tone.wav  a few seconds of silence, used later to remove room noise
//   <project>/recordings/<Recorder>/takes/<ID>_takeNN_YYMMDD-HHMM.wav   every take, never changed. The time in the name is the local time of the person who recorded it
//
// Access online: each person sends their own code (header x-code); the store holds only its SHA-256 in _codes.json,
// with the person's name and the project it is for. They can open that project only and listen to its chosen takes (all,
// or only their scenes), but record, choose and delete only under that name. Each take's record keeps its time in UTC and the
// recording person's distance from UTC (tz).
// The admin code (header x-admin) may do that for anyone, and also upload scripts, add and remove people's codes and export everything.
// On your own computer everyone is the admin and there are no codes.
import { createHash, timingSafeEqual } from 'node:crypto';

export const SAFE = /^[A-Za-z0-9_]{1,40}$/;                   // line ids, recorder names
export const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;              // project folder names
export const TAKE = /^[A-Za-z0-9_]{1,40}_take\d{2,4}_\d{6}-\d{4}\.wav$/;
const sha = s => createHash('sha256').update(String(s)).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));      // compares without leaking where two codes differ
const str = (v, max) => typeof v === 'string' && v.length <= max;

/** Returns a list of problems with a script (empty when it is fine). Used by tools/check.mjs and before every upload. */
export function validateLines(lines) {
  if (!Array.isArray(lines)) return ['lines.json must be a list of lines'];
  const bad = [], seen = new Set();
  lines.forEach((l, i) => {
    const at = `line ${i + 1}${l && l.id ? ' (' + l.id + ')' : ''}: `;
    if (!l || typeof l !== 'object' || Array.isArray(l)) return bad.push(at + 'must be an object');
    if (!str(l.id, 40) || !SAFE.test(l.id)) bad.push(at + '"id" must be 1-40 letters, digits or _');
    else if (seen.has(l.id)) bad.push(at + 'this id is used twice'); else seen.add(l.id);
    if (!str(l.character, 80) || !l.character.trim()) bad.push(at + '"character" is required (80 characters at most)');
    if (!str(l.line, 2000) || !l.line.trim()) bad.push(at + '"line" is required (2000 characters at most)');
    for (const k of ['section', 'scene', 'direction', 'when']) if (l[k] !== undefined && !str(l[k], 2000)) bad.push(at + `"${k}" must be text (2000 characters at most)`);
    if (l.intensity !== undefined && !(Number.isInteger(l.intensity) && l.intensity >= 1 && l.intensity <= 10)) bad.push(at + '"intensity" must be a whole number from 1 to 10');
    if (l.target !== undefined && !(typeof l.target === 'number' && l.target > 0 && l.target < 600)) bad.push(at + '"target" must be a number of seconds');
    if (l.key !== undefined && typeof l.key !== 'boolean') bad.push(at + '"key" must be true or false');
  });
  return bad.slice(0, 50);
}

/** Returns a list of problems with a project.json (empty when it is fine). */
export function validateProject(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return ['project.json must be an object'];
  const bad = [], colour = /^#[0-9a-fA-F]{6}$/;
  if (!str(p.name, 80) || !p.name.trim()) bad.push('"name" is required (80 characters at most)');
  if (p.tagline !== undefined && !str(p.tagline, 200)) bad.push('"tagline" must be text (200 characters at most)');
  if (p.cast !== undefined && !(Array.isArray(p.cast) && p.cast.every(n => str(n, 40) && SAFE.test(n)))) bad.push('"cast" must be a list of names made of letters, digits or _');
  if (p.suggest !== undefined && !(p.suggest && typeof p.suggest === 'object' && Object.values(p.suggest).every(n => str(n, 40)))) bad.push('"suggest" must map a character name to a cast name');
  if (p.access !== undefined && !(p.access && typeof p.access === 'object' && ['all', 'scenes', undefined].includes(p.access.script) && ['any', 'assigned', undefined].includes(p.access.record))) bad.push('"access" must look like {"script": "all" or "scenes", "record": "any" or "assigned"}');
  const vc = p.voice_change;
  if (vc !== undefined && !(vc && typeof vc === 'object' && (vc.consent === undefined || typeof vc.consent === 'boolean') && (vc.noise_removal === undefined || typeof vc.noise_removal === 'boolean') && (vc.voices === undefined || (vc.voices && typeof vc.voices === 'object' && Object.values(vc.voices).every(v => typeof v === 'string' && /^[A-Za-z0-9]{10,40}$/.test(v))))))
    bad.push('"voice_change" must look like {"consent": true, "voices": {"<character>": "<ElevenLabs voice id>"}}, with "noise_removal": true or false if you set it');
  for (const k of ['accent', 'background']) if (p.theme && p.theme[k] !== undefined && !colour.test(p.theme[k])) bad.push(`"theme.${k}" must be a colour like #f0b429`);
  return bad;
}

export function make(store, { mode = 'local', adminCode = '', maxSeconds = 600, maxBytes = 64e6, notifyUrl = '' } = {}) {
  // optional: one short message to the owner's Discord or Slack channel (an "incoming webhook" address) each time someone
  // starts recording (first take, or the first after 30 minutes without one) and when they have recorded all their lines. It never holds up or fails a save.
  const notify = async text => { try { await fetch(notifyUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(3000),
    body: JSON.stringify(/(^|\.)discord(app)?\.com$/.test(new URL(notifyUrl).hostname) ? { content: text } : { text }) }); } catch (e) { console.error('notification not sent: ' + e.message); } };
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  const err = (status, error) => json({ error }, status);
  const readJson = async (key, dflt) => { const b = await store.read(key); return b ? JSON.parse(Buffer.from(b).toString('utf8')) : dflt; };
  const writeJson = (key, o) => store.write(key, Buffer.from(JSON.stringify(o, null, 1)), 'application/json');
  const audio = async key => { const b = await store.read(key); return b ? new Response(b, { headers: { 'content-type': 'audio/wav', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } }) : err(404, 'not found'); };
  // online, scripts, project settings and codes are remembered for 30 seconds so that a busy session does not read the
  // store on every click. On your own computer they are read every time, so an edit shows on the next page load.
  const cache = new Map(), keep = mode === 'local' ? 0 : 30000;
  const cached = async (key, dflt) => { const c = cache.get(key); if (c && Date.now() - c.at < keep) return c.v; const v = await readJson(key, dflt); cache.set(key, { v, at: Date.now() }); return v; };
  const index = async (p, rec) => ({ recorder: rec, takes: {}, kept: {}, proposals: {}, tone_db: null, ...(await readJson(`${p}/recordings/${rec}/index.json`, {})) });
  let queue = Promise.resolve();      // changes run one after another, so two saves cannot overwrite each other's record
  const inTurn = fn => { const r = queue.then(fn); queue = r.catch(() => {}); return r; };

  async function handle(request) {
    const u = new URL(request.url), q = Object.fromEntries(u.searchParams), post = request.method === 'POST';
    const { op = '', project: p = '', recorder: rec = '', id = '', take = '' } = q;
    const admin = mode === 'local' || (!!adminCode && same(request.headers.get('x-admin') || '', adminCode));
    let me = '', home = '';      // whose code this is, and for which project: online, a person can only open that project and only record and change takes under that name
    if (!admin) {
      const codes = await cached('_codes.json', {}), h = sha(request.headers.get('x-code') || '').toString('hex'), c = Object.hasOwn(codes, h) ? codes[h] : null;
      if (!c || typeof c !== 'object' || (p && p !== c.project)) return err(401, 'access code needed');
      me = c.name; home = c.project;
    }
    const size = +request.headers.get('content-length') || 0;
    if (post && size > maxBytes) return err(413, 'too large');
    const body = post ? Buffer.from(await request.arrayBuffer()) : null;
    if (body && body.length > maxBytes) return err(413, 'too large');

    if (op === 'projects') {
      const out = [];
      for (const slug of (await store.projects()).filter(s => SLUG.test(s) && (admin || s === home))) { const pj = await cached(`${slug}/project.json`, null); if (pj) out.push({ slug, name: pj.name, tagline: pj.tagline || '', theme: pj.theme || {} }); }
      return json({ mode, admin, projects: out });
    }
    if (!SLUG.test(p)) return err(400, 'choose a project first');
    // who has a link to this project, and the fingerprint of each person's code, so the owner's page can tell whether a link it remembers still works
    const linked = codes => { const here = Object.entries(codes).filter(([, c]) => c && c.project === p); return { people: [...new Set(here.map(([, c]) => c.name))], hashes: Object.fromEntries(here.map(([h, c]) => [c.name, h])) }; };
    if (admin && op === 'people') return json(linked(await cached('_codes.json', {})));
    if (admin && post && (op === 'addcode' || op === 'removecode')) return inTurn(async () => {      // {name, hash}: the SHA-256 of a new code for that person, good for this project only
      let o; try { o = JSON.parse(body.toString('utf8')); } catch (e) { return err(400, 'not JSON'); }
      if (!o || !str(o.name, 40) || !SAFE.test(o.name) || (op === 'addcode' && !(str(o.hash, 64) && /^[0-9a-f]{64}$/.test(o.hash)))) return err(400, 'bad code');
      const codes = Object.fromEntries(Object.entries(await readJson('_codes.json', {})).filter(([, c]) => c && typeof c === 'object' && !(c.project === p && c.name === o.name)));      // one code per person and project: a new one replaces the old
      if (op === 'addcode') codes[o.hash] = { name: o.name, project: p };
      await writeJson('_codes.json', codes); cache.delete('_codes.json'); return json(linked(codes));
    });
    if (admin && post && op === 'put') {      // upload a project's script or settings
      if (!['lines.json', 'project.json'].includes(q.file)) return err(400, 'bad file');
      let o; try { o = JSON.parse(body.toString('utf8')); } catch (e) { return err(400, 'not JSON'); }
      const bad = q.file === 'lines.json' ? validateLines(o) : validateProject(o); if (bad.length) return json({ error: 'not valid', problems: bad }, 400);
      await writeJson(`${p}/${q.file}`, o); cache.delete(`${p}/${q.file}`); await store.noteProject(p); return json({ ok: q.file });
    }
    const pj = await cached(`${p}/project.json`, null), lines = await cached(`${p}/lines.json`, null);
    if (!pj || !lines) return err(404, 'no such project');
    if (validateProject(pj).length || validateLines(lines).length) return err(500, `the files of "${p}" have problems: run node tools/check.mjs ${p}`);      // only possible on your own computer: uploads are checked
    const dir = r => `${p}/recordings/${r}/`;
    // what a cast member sees and may record. The owner sets both in project.json ("access") and is never limited:
    //   script "scenes": only the sections their characters speak in (script, recordings, context); "all" (default): everything
    //   record "assigned": only the characters given to them in "suggest"; "any" (default): any character
    const acc = pj.access || {}, sg = pj.suggest || {}, own = new Set(lines.filter(l => sg[l.character] === me).map(l => l.section || ''));
    const seen = admin || acc.script !== 'scenes' ? lines : lines.filter(l => own.has(l.section || '')), ids = new Set(seen.map(l => l.id)), hears = i => seen === lines || ids.has(i);

    if (op === 'open') return json({ mode, admin, me, max_seconds: maxSeconds, project: pj, lines: seen, cast: [...new Set([...(pj.cast || []), ...(await store.recorders(p))])] });
    if (op === 'others') {      // every line someone has recorded: {id: {recorder, take}}, so the page can play the lines around yours
      const out = {}, who = sg, byId = new Map(lines.map(l => [l.id, l]));
      for (const r of await store.recorders(p)) for (const [i, t] of Object.entries((await index(p, r)).kept))
        if (hears(i) && (!out[i] || (byId.get(i) && who[byId.get(i).character] === r))) out[i] = { recorder: r, take: t };      // the suggested actor's take wins
      return json(out);
    }
    if (op === 'everyone') {      // the Listen view: who has recorded what. The cast gets each person's chosen takes; the admin gets every take
      const out = {};
      for (const r of await store.recorders(p)) { const ix = await index(p, r); out[r] = admin ? { kept: ix.kept, takes: ix.takes } : { kept: Object.fromEntries(Object.entries(ix.kept).filter(([i]) => hears(i))) }; }
      return json(out);
    }
    if (admin && op === 'export') { const out = {}; for (const r of await store.recorders(p)) out[r] = await index(p, r); return json(out); }

    if (!SAFE.test(rec)) return err(400, 'choose who is recording first');
    const mine = admin || rec === me;
    if (!post) {
      // of another person, the cast can hear the chosen takes and nothing else: not their other takes, record or room tone
      if (op === 'audio' && q.what === 'take' && TAKE.test(take) && (mine || Object.entries((await index(p, rec)).kept).some(([i, k]) => k === take && hears(i)))) return audio(dir(rec) + 'takes/' + take);
      if (mine && op === 'state') return json(await index(p, rec));
      if (mine && op === 'audio' && q.what === 'tone') return audio(dir(rec) + 'room_tone.wav');
      return err(404, 'not found');
    }
    if (!mine) return err(403, 'you can only record, choose and delete takes under your own name');
    // what the page records: a WAV with the plain 44-byte header, 48 kHz, mono, 16-bit. The audio tools rely on exactly that.
    const isWav = body.length >= 1000 && body.toString('latin1', 0, 4) === 'RIFF' && body.toString('latin1', 8, 16) === 'WAVEfmt ' && body.toString('latin1', 36, 40) === 'data' &&
      body.readUInt16LE(22) === 1 && body.readUInt32LE(24) === 48000 && body.readUInt16LE(34) === 16;
    return inTurn(async () => {
      const ix = await index(p, rec), save = async () => { await writeJson(dir(rec) + 'index.json', ix); return json(ix); };
      if (admin && op === 'purge') {      // remove this person and everything they recorded
        for (const tk of Object.values(ix.takes)) for (const t of tk) await store.remove(dir(rec) + 'takes/' + t.take);
        await store.remove(dir(rec) + 'room_tone.wav'); await store.remove(dir(rec) + 'index.json'); await store.forgetRecorder(p, rec); return json({ purged: rec });
      }
      if (op === 'tone') {
        if (!isWav || body.length < 44 + 48000 * 2 * 2) return err(400, 'room tone must be at least 2 seconds');
        await store.write(dir(rec) + 'room_tone.wav', body, 'audio/wav'); ix.tone_db = Number.parseFloat(q.db) || 0; await store.noteRecorder(p, rec); return save();
      }
      const line = seen.find(l => l.id === id); if (!SAFE.test(id) || !line) return err(400, 'no such line');
      if (op === 'propose') {      // this person's wording for a line; empty text goes back to the script's
        let text = ''; try { text = String(JSON.parse(body.toString('utf8')).text || '').trim().slice(0, 2000); } catch (e) { return err(400, 'not JSON'); }
        if (text) ix.proposals[id] = text; else delete ix.proposals[id];
        return save();
      }
      if (op === 'save') {
        if (!admin && acc.record === 'assigned' && sg[line.character] !== me) return err(403, 'this character is recorded by someone else');
        if (!isWav) return err(400, 'not a 48 kHz mono 16-bit WAV');
        const last = Object.values(ix.takes).flat().reduce((m, t) => t.time > m ? t.time : m, ''), had = !!ix.kept[id];
        const list = ix.takes[id] || (ix.takes[id] = []), n = 1 + Math.max(0, ...list.map(t => +t.take.match(/_take(\d+)_/)[1])), at = new Date(), now = at.toISOString();
        // the name carries the clock time where the person is recording: the page sends its distance from UTC in minutes (tz). Without it,
        // this computer's own zone is used. "time" in the record stays in UTC, so takes from different places still sort and compare correctly.
        const tz = /^-?\d{1,3}$/.test(q.tz || '') && Math.abs(+q.tz) <= 840 ? +q.tz : -at.getTimezoneOffset(), there = new Date(at.getTime() + tz * 60000).toISOString();
        const name = `${id}_take${String(n).padStart(2, '0')}_${there.slice(2, 10).replaceAll('-', '')}-${there.slice(11, 16).replace(':', '')}.wav`;      // the stamp keeps a retake from reusing a deleted take's name
        await store.write(dir(rec) + 'takes/' + name, body, 'audio/wav');
        const num = v => Number.isFinite(+v) ? +(+v).toFixed(1) : null;
        list.push({ take: name, time: now.slice(0, 19) + 'Z', tz, text: (q.text || '').slice(0, 2000), character: (q.character || '').slice(0, 80), peak: num(q.peak), secs: num(q.secs) });
        ix.kept[id] = name; await store.noteRecorder(p, rec);
        if (notifyUrl) {
          const todo = lines.filter(l => (pj.suggest || {})[l.character] === rec), who = rec.replaceAll('_', ' ');
          if (!had && todo.length && todo.every(l => ix.kept[l.id])) await notify(`${who} has now recorded all ${todo.length} of their lines for ${pj.name}.`);
          else if (!last || Date.parse(now) - Date.parse(last) > 30 * 60000) await notify(`${who} started recording for ${pj.name}.`);
        }
        return save();
      }
      const t = (ix.takes[id] || []).find(x => x.take === take); if (!t) return err(400, 'no such take');
      if (op === 'keep') { ix.kept[id] = take; return save(); }
      if (op === 'delete') {
        await store.remove(dir(rec) + 'takes/' + take);
        ix.takes[id] = ix.takes[id].filter(x => x.take !== take);
        if (ix.kept[id] === take) { if (ix.takes[id].length) ix.kept[id] = ix.takes[id].at(-1).take; else delete ix.kept[id]; }
        if (!ix.takes[id].length) delete ix.takes[id];
        return save();
      }
      return err(404, 'not found');
    });
  }
  return async request => { try { return await handle(request); } catch (e) { console.error(e); return err(500, 'server error'); } };
}
