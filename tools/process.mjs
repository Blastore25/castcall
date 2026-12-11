#!/usr/bin/env node
// Turns the chosen takes of a project into files ready for the game. Needs ffmpeg. It uses no online service, unless
// project.json asks for a voice change (see step 5).
//   node tools/process.mjs my-game
//   node tools/process.mjs my-game --recorder Maria --radio medium --lufs -18 --denoise 6 --breaths
// For every line a person recorded, the take they chose is:
//   1. cleaned of room noise, using that person's room tone (skipped if they recorded none, or with --denoise off)
//      with --breaths, breaths and other quiet sound between the words are turned down by 26 dB, and a breath before the first word is cut off
//   2. trimmed to the speech (20 ms kept before the first sound, 100 ms after the last)
//   3. brought to one loudness (-16 LUFS unless --lufs says otherwise), peaks under -1 dB
//   4. with --radio light|medium|heavy, also saved as <ID>_radio.wav with a two-way-radio sound
//   5. optional voice change: if project.json has "voice_change": {"consent": true, "voices": {"<character>": "<voice id>"}},
//      the lines of those characters in final/ are the same performance in that ElevenLabs voice. This uses YOUR key
//      (ELEVENLABS_API_KEY in .env) and costs credits on your account, once per chosen take: a line is only sent again
//      when its take changes. Add "noise_removal": true there to have ElevenLabs remove background noise from each take before it
//      changes the voice: use it when the changed voice garbles words, which happens with takes that have noise in them (no room
//      tone recorded, a noisy room). Switching it on or off converts those lines again. --no-convert sends nothing and says how many lines are waiting. "consent": true confirms
//      the three points at the top of tools/convert-voice.mjs.
// Results: projects/<project>/processed/<Recorder>/<ID>.wav (48 kHz mono 16-bit), and processed/final/ with one file
// per line plus manifest.csv (its "recorded" column is in this computer's time zone; a take's file name carries the
// local time of the person who recorded it). When several people recorded a line, final/ takes the one from the person the
// character is suggested for in project.json, otherwise the most recent. The takes themselves are never changed.
import { mkdirSync, mkdtempSync, rmSync, existsSync, readdirSync, statSync, copyFileSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { SAFE, TAKE } from '../lib/core.mjs';
import { PROJECTS, projectArg, readJson, stop, env } from '../lib/local.mjs';
import { ffmpeg, level, floor, WORK } from '../lib/audio.mjs';
import { convert } from '../lib/elevenlabs.mjs';

const RADIO = {      // band (Hz), presence boost (dB), overdrive (dB), crunch (Hz), hiss level
  light: { hp: 230, lp: 4300, eq: 3, drive: 4, crunch: 16000, hiss: 0.006 },
  medium: { hp: 330, lp: 3300, eq: 5, drive: 7, crunch: 11000, hiss: 0.012 },
  heavy: { hp: 420, lp: 2700, eq: 6, drive: 11, crunch: 8000, hiss: 0.025 },
};
/** Turns down what is not speech: any stretch of 60 ms or more that is 28 dB quieter than the take's loudest moment (a breath, a pause,
 *  a lip sound), and everything before the first solid 100 ms of speech. Words are not touched. src and dst are the tools' work files. */
export function breaths(src, dst, tmp) {
  const b = readFileSync(src), at = b.indexOf('data') + 8, n = (b.length - at) >> 2, K = 480, F = Math.floor(n / K), x = new Float32Array(n), db = new Float32Array(F);
  for (let i = 0; i < n; i++) x[i] = b.readFloatLE(at + i * 4);
  for (let j = 0; j < F; j++) { let q = 0; for (let i = j * K; i < (j + 1) * K; i++) q += x[i] * x[i]; db[j] = 10 * Math.log10(Math.max(q / K, 1e-12)); }      // 10 ms steps
  const top = F ? Math.max(...db) : -120; if (top < -60) return copyFileSync(src, dst);      // nothing but silence
  const quiet = new Uint8Array(F); let first = 0; while (first < F - 10 && !db.subarray(first, first + 10).every(v => v > top - 19)) first++;
  for (let j = 0; j < F;) { if (db[j] > top - 28) { j++; continue; } let e = j; while (e < F && db[e] <= top - 28) e++; if (e - j >= 6) quiet.fill(1, j, e); j = e; }
  if (first < F - 10) quiet.fill(1, 0, Math.max(0, first - 3));
  // the gain, smoothed over 15 ms so the change never clicks
  const low = 10 ** (-26 / 20), g = i => quiet[Math.min(F - 1, Math.floor(i / K))] ? low : 1, S = 360, out = Buffer.alloc(n * 4); let sum = 0;
  for (let i = -S; i < S; i++) sum += g(Math.max(0, i));
  for (let i = 0; i < n; i++) { out.writeFloatLE(x[i] * sum / (2 * S), i * 4); sum += g(Math.min(n - 1, i + S)) - g(Math.max(0, i - S)); }
  writeFileSync(tmp + '/breaths.raw', out); ffmpeg(['-f', 'f32le', '-ar', '48000', '-ac', '1', '-i', tmp + '/breaths.raw', ...WORK, dst]);
}
/** One take to a clean, trimmed, levelled file. tone is the room tone file or null; denoise is dB of noise to remove (0 = none). */
export function processTake(take, tone, dst, { lufs = -16, denoise = 12, soften = false, tmp }) {
  let a = `${tmp}/clean.wav`; const b = `${tmp}/trim.wav`;
  if (tone && denoise > 0) {
    // room tone + take in one stream: the noise filter samples the noise during the room tone, which is then cut off
    // again (the filter delays the sound by 25 ms, so the cut is 25 ms after the join)
    const d = (statSync(tone).size - 44) / 96000;
    ffmpeg(['-i', tone, '-i', take, '-filter_complex',
      `[0]aformat=sample_rates=48000:channel_layouts=mono[t];[1]aformat=sample_rates=48000:channel_layouts=mono[v];[t][v]concat=n=2:v=0:a=1,highpass=f=70:poles=2,` +
      `asendcmd=c='0.1 afftdn sn start; ${(d - 0.2).toFixed(3)} afftdn sn stop',afftdn=nr=${denoise}:nf=-40:gs=3,atrim=start=${(d + 0.025).toFixed(3)},asetpts=PTS-STARTPTS`, ...WORK, a]);
  } else ffmpeg(['-i', take, '-af', 'highpass=f=70:poles=2', ...WORK, a]);
  if (soften) { breaths(a, `${tmp}/soft.wav`, tmp); a = `${tmp}/soft.wav`; }
  // trim to the speech. "Silence" is anything 50 dB under the take's peak (55 dB at the end, where words fade out). In a
  // room too noisy for that, it is anything up to 14 dB over the quietest moment instead, but never within 30 dB of the peak.
  const { peak, quiet } = floor(a), under = (db, over) => Math.min(peak - 30, Math.max(peak - db, quiet + over)).toFixed(1);
  const cut = (th, keep) => `silenceremove=start_periods=1:start_threshold=${th}dB:start_silence=${keep}:detection=peak`;
  ffmpeg(['-i', a, '-af', `${cut(under(50, 14), 0.02)},areverse,${cut(under(55, 12), 0.1)},areverse`, ...WORK, b]);
  return level(b, dst, lufs, tmp);
}
/** A processed line to its two-way-radio version. The same line always gets the same hiss (seed). */
export function radio(src, dst, strength, { lufs = -16, seed = 1, tmp }) {
  const r = RADIO[strength], b = `${tmp}/radio.wav`;
  ffmpeg(['-i', src, '-filter_complex',
    `[0]highpass=f=${r.hp}:poles=2,highpass=f=${r.hp}:poles=2,lowpass=f=${r.lp}:poles=2,lowpass=f=${r.lp}:poles=2,equalizer=f=1900:t=q:w=1:g=${r.eq},` +
    `acompressor=threshold=0.06:ratio=8:attack=2:release=60:makeup=4,volume=${r.drive}dB,asoftclip=type=hard:threshold=0.5,aresample=${r.crunch},aresample=48000,lowpass=f=${r.lp + 400}:poles=2[v];` +
    `anoisesrc=color=white:sample_rate=48000:amplitude=${r.hiss}:seed=${seed},highpass=f=500:poles=2,lowpass=f=3200:poles=2[n];[v][n]amix=inputs=2:duration=first:normalize=0`, ...WORK, b]);
  return level(b, dst, lufs, tmp);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const p = projectArg(), args = process.argv.slice(3), opt = (n, d) => { const i = args.indexOf('--' + n); return i < 0 ? d : args[i + 1]; };
  const only = opt('recorder', ''), lufs = Number.parseFloat(opt('lufs', '-16')), dn = opt('denoise', '12'), denoise = dn === 'off' ? 0 : Number.parseFloat(dn), strength = opt('radio', ''), soften = args.includes('--breaths');
  if (!(lufs <= -6 && lufs >= -40)) stop('--lufs must be between -40 and -6');
  if (!(denoise >= 0 && denoise <= 30)) stop('--denoise must be "off" or a number of dB from 1 to 30');
  if (strength && !RADIO[strength]) stop('--radio must be light, medium or heavy');
  const dir = `${PROJECTS}/${p}/`, lines = readJson(dir + 'lines.json') || stop('No ' + dir + 'lines.json'), project = readJson(dir + 'project.json', {});
  const tmp = mkdtempSync(tmpdir() + '/castcall-'), done = [];      // [{id, recorder, take, time, text, lufs, peak}]
  process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));
  const seed = id => [...id].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7);      // the same line always gets the same radio hiss
  {
    for (const rec of existsSync(dir + 'recordings') ? readdirSync(dir + 'recordings').sort() : []) {
      if (!SAFE.test(rec) || (only && rec !== only)) continue;
      const rdir = `${dir}recordings/${rec}/`, ix = readJson(rdir + 'index.json'); if (!ix) continue;
      const tone = existsSync(rdir + 'room_tone.wav') ? rdir + 'room_tone.wav' : null, out = `${dir}processed/${rec}/`;
      rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });      // no files left over from lines that were since deleted or re-chosen
      if (!tone && denoise) console.log(`${rec}: no room tone recorded, so their lines are not denoised.`);
      for (const [id, take] of Object.entries(ix.kept || {})) {
        if (!SAFE.test(id) || !TAKE.test(take) || !existsSync(rdir + 'takes/' + take)) continue;
        const t = (ix.takes[id] || []).find(x => x.take === take) || {};
        try {
          const m = processTake(rdir + 'takes/' + take, tone, out + id + '.wav', { lufs, denoise, soften, tmp });
          if (strength) radio(out + id + '.wav', out + id + '_radio.wav', strength, { lufs, seed: seed(id), tmp });
          done.push({ id, recorder: rec, take, time: t.time || '', text: t.text || '', ...m });
          console.log(`${rec.padEnd(12)} ${id.padEnd(30)} ${tone && denoise ? 'denoised' : 'as recorded'}  ${m.lufs === null ? 'too short to measure' : m.lufs.toFixed(1) + ' LUFS'}`);
        } catch (e) { console.error(`${rec} ${id}: FAILED (${e.message})`); process.exitCode = 1; }
      }
    }
  }
  if (!only) {      // final/: one file per line
    const picks = [];      // [{l, pick, voice}]: the take that speaks each line, and the voice it is changed to ('' = none)
    for (const l of lines) {
      const c = done.filter(d => d.id === l.id); if (!c.length) continue;
      picks.push({ l, pick: c.find(d => d.recorder === (project.suggest || {})[l.character]) || c.sort((x, y) => x.time < y.time ? 1 : -1)[0], voice: ((project.voice_change || {}).voices || {})[l.character] || '' });
    }
    // optional voice change. voice-changed/ keeps each changed line with the take it was made from, so no line is paid for twice.
    const vdir = dir + 'processed/voice-changed/', vix = readJson(vdir + 'index.json', {}), wanted = picks.filter(x => x.voice);
    const clean = (project.voice_change || {}).noise_removal === true;
    const made = x => { const e = vix[x.l.id]; return !!e && !!e.clean === clean && e.voice === x.voice && e.recorder === x.pick.recorder && e.take === x.pick.take && e.time === x.pick.time && existsSync(vdir + x.l.id + '.wav'); };
    const waiting = wanted.filter(x => !made(x)), n = waiting.length, these = `${n} line${n > 1 ? 's' : ''}`;
    if (wanted.length && project.voice_change.consent !== true) console.log(`Voice change is switched off: project.json names voices but "consent" is not true (see tools/convert-voice.mjs). ${wanted.length} lines stay as recorded.`);
    else if (n && args.includes('--no-convert')) console.log(`${these} waiting for a voice change (${waiting.map(x => x.l.id).join(', ')}). They stay as recorded in final/ until you run this without --no-convert.`);
    else if (n && !env().ELEVENLABS_API_KEY) console.log(`${these} waiting for a voice change, but there is no ELEVENLABS_API_KEY in .env. They stay as recorded in final/.`);
    else if (n) {
      console.log(`Changing the voice of ${these} with ElevenLabs${clean ? ', with its noise removal' : ''} (this uses credits on your account): ${waiting.map(x => x.l.id).join(', ')}`); mkdirSync(vdir, { recursive: true });
      for (const x of waiting) {
        writeFileSync(tmp + '/voice.mp3', await convert(`${dir}processed/${x.pick.recorder}/${x.l.id}.wav`, x.voice, { clean }));
        ffmpeg(['-i', tmp + '/voice.mp3', ...WORK, tmp + '/voice.wav']); level(tmp + '/voice.wav', vdir + x.l.id + '.wav', lufs, tmp);
        vix[x.l.id] = { voice: x.voice, recorder: x.pick.recorder, take: x.pick.take, time: x.pick.time, clean };
        writeFileSync(vdir + 'index.json', JSON.stringify(vix, null, 1));      // after every line: a run that stops halfway keeps what it paid for
      }
    }
    const fin = dir + 'processed/final/'; rmSync(fin, { recursive: true, force: true }); mkdirSync(fin, { recursive: true });
    const esc = v => /[",\n]/.test(String(v)) ? '"' + String(v).replaceAll('"', '""') + '"' : String(v), rows = [['id', 'character', 'recorder', 'take', 'seconds', 'lufs', 'words_spoken', 'file', 'voice', 'recorded']];
    const when = t => { const d = new Date(t); return isNaN(d) ? '' : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace('T', ' '); };      // on this computer's clock
    for (const { l, pick, voice } of picks) {
      const src = `${dir}processed/${pick.recorder}/${l.id}`, changed = voice && project.voice_change.consent === true && made({ l, pick, voice }), from = changed ? vdir + l.id + '.wav' : src + '.wav';
      const m = changed ? level(from, fin + l.id + '.wav', lufs, tmp) : (copyFileSync(from, fin + l.id + '.wav'), pick);      // a changed voice was stored at the loudness of the run that made it
      if (strength && changed) radio(fin + l.id + '.wav', fin + l.id + '_radio.wav', strength, { lufs, seed: seed(l.id), tmp }); else if (strength) copyFileSync(src + '_radio.wav', fin + l.id + '_radio.wav');
      rows.push([l.id, l.character, pick.recorder, pick.take, ((statSync(fin + l.id + '.wav').size - 44) / 96000).toFixed(2), m.lufs === null ? '' : m.lufs.toFixed(1), pick.text || l.line, l.id + '.wav', changed ? voice : '', when(pick.time)]);
    }
    writeFileSync(fin + 'manifest.csv', rows.map(r => r.map(esc).join(',')).join('\n') + '\n');
    const vn = rows.filter(r => r[8]).length - 1;
    console.log(`${rows.length - 1} of ${lines.length} lines are in ${fin} (see manifest.csv)` + (vn > 0 ? `, ${vn} of them with a changed voice.` : '.'));
  }
  console.log(`${done.length} takes processed.` + (only ? ` final/ was not rebuilt: run without --recorder for that.` : ''));
}
