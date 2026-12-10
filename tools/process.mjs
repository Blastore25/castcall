#!/usr/bin/env node
// Turns the chosen takes of a project into files ready for the game. Needs ffmpeg; uses no online service.
//   node tools/process.mjs my-game
//   node tools/process.mjs my-game --recorder Maria --radio medium --lufs -18 --denoise 6
// For every line a person recorded, the take they chose is:
//   1. cleaned of room noise, using that person's room tone (skipped if they recorded none, or with --denoise off)
//   2. trimmed to the speech (20 ms kept before the first sound, 100 ms after the last)
//   3. brought to one loudness (-16 LUFS unless --lufs says otherwise), peaks under -1 dB
//   4. with --radio light|medium|heavy, also saved as <ID>_radio.wav with a two-way-radio sound
// Results: projects/<project>/processed/<Recorder>/<ID>.wav (48 kHz mono 16-bit), and processed/final/ with one file
// per line plus manifest.csv. When several people recorded a line, final/ takes the one from the person the
// character is suggested for in project.json, otherwise the most recent. The takes themselves are never changed.
import { mkdirSync, mkdtempSync, rmSync, existsSync, readdirSync, statSync, copyFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { SAFE, TAKE } from '../lib/core.mjs';
import { PROJECTS, projectArg, readJson, stop } from '../lib/local.mjs';
import { ffmpeg, level, floor, WORK } from '../lib/audio.mjs';

const RADIO = {      // band (Hz), presence boost (dB), overdrive (dB), crunch (Hz), hiss level
  light: { hp: 230, lp: 4300, eq: 3, drive: 4, crunch: 16000, hiss: 0.006 },
  medium: { hp: 330, lp: 3300, eq: 5, drive: 7, crunch: 11000, hiss: 0.012 },
  heavy: { hp: 420, lp: 2700, eq: 6, drive: 11, crunch: 8000, hiss: 0.025 },
};
/** One take to a clean, trimmed, levelled file. tone is the room tone file or null; denoise is dB of noise to remove (0 = none). */
export function processTake(take, tone, dst, { lufs = -16, denoise = 12, tmp }) {
  const a = `${tmp}/clean.wav`, b = `${tmp}/trim.wav`;
  if (tone && denoise > 0) {
    // room tone + take in one stream: the noise filter samples the noise during the room tone, which is then cut off
    // again (the filter delays the sound by 25 ms, so the cut is 25 ms after the join)
    const d = (statSync(tone).size - 44) / 96000;
    ffmpeg(['-i', tone, '-i', take, '-filter_complex',
      `[0]aformat=sample_rates=48000:channel_layouts=mono[t];[1]aformat=sample_rates=48000:channel_layouts=mono[v];[t][v]concat=n=2:v=0:a=1,highpass=f=70:poles=2,` +
      `asendcmd=c='0.1 afftdn sn start; ${(d - 0.2).toFixed(3)} afftdn sn stop',afftdn=nr=${denoise}:nf=-40:gs=3,atrim=start=${(d + 0.025).toFixed(3)},asetpts=PTS-STARTPTS`, ...WORK, a]);
  } else ffmpeg(['-i', take, '-af', 'highpass=f=70:poles=2', ...WORK, a]);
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
  const only = opt('recorder', ''), lufs = Number.parseFloat(opt('lufs', '-16')), dn = opt('denoise', '12'), denoise = dn === 'off' ? 0 : Number.parseFloat(dn), strength = opt('radio', '');
  if (!(lufs <= -6 && lufs >= -40)) stop('--lufs must be between -40 and -6');
  if (!(denoise >= 0 && denoise <= 30)) stop('--denoise must be "off" or a number of dB from 1 to 30');
  if (strength && !RADIO[strength]) stop('--radio must be light, medium or heavy');
  const dir = `${PROJECTS}/${p}/`, lines = readJson(dir + 'lines.json') || stop('No ' + dir + 'lines.json'), project = readJson(dir + 'project.json', {});
  const tmp = mkdtempSync(tmpdir() + '/castcall-'), done = [];      // [{id, recorder, take, time, text, lufs, peak}]
  try {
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
          const m = processTake(rdir + 'takes/' + take, tone, out + id + '.wav', { lufs, denoise, tmp });
          if (strength) radio(out + id + '.wav', out + id + '_radio.wav', strength, { lufs, seed: [...id].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7), tmp });
          done.push({ id, recorder: rec, take, time: t.time || '', text: t.text || '', ...m });
          console.log(`${rec.padEnd(12)} ${id.padEnd(30)} ${tone && denoise ? 'denoised' : 'as recorded'}  ${m.lufs === null ? 'too short to measure' : m.lufs.toFixed(1) + ' LUFS'}`);
        } catch (e) { console.error(`${rec} ${id}: FAILED (${e.message})`); process.exitCode = 1; }
      }
    }
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  if (!only) {      // final/: one file per line
    const fin = dir + 'processed/final/'; rmSync(fin, { recursive: true, force: true }); mkdirSync(fin, { recursive: true });
    const esc = v => /[",\n]/.test(String(v)) ? '"' + String(v).replaceAll('"', '""') + '"' : String(v), rows = [['id', 'character', 'recorder', 'take', 'seconds', 'lufs', 'words_spoken', 'file']];
    for (const l of lines) {
      const c = done.filter(d => d.id === l.id); if (!c.length) continue;
      const pick = c.find(d => d.recorder === (project.suggest || {})[l.character]) || c.sort((x, y) => x.time < y.time ? 1 : -1)[0], src = `${dir}processed/${pick.recorder}/${l.id}`;
      copyFileSync(src + '.wav', fin + l.id + '.wav'); if (strength) copyFileSync(src + '_radio.wav', fin + l.id + '_radio.wav');
      rows.push([l.id, l.character, pick.recorder, pick.take, ((statSync(src + '.wav').size - 44) / 96000).toFixed(2), pick.lufs === null ? '' : pick.lufs.toFixed(1), pick.text || l.line, l.id + '.wav']);
    }
    writeFileSync(fin + 'manifest.csv', rows.map(r => r.map(esc).join(',')).join('\n') + '\n');
    console.log(`${rows.length - 1} of ${lines.length} lines are in ${fin} (see manifest.csv).`);
  }
  console.log(`${done.length} takes processed.` + (only ? ` final/ was not rebuilt: run without --recorder for that.` : ''));
}
