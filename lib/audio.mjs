// Small ffmpeg helpers for tools/process.mjs and tools/convert-voice.mjs. Results are 48 kHz mono 16-bit WAV.
import { spawnSync } from 'node:child_process';
import { stop } from './local.mjs';

export const OUT = ['-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le'], WORK = ['-ar', '48000', '-ac', '1', '-c:a', 'pcm_f32le'];
export function ffmpeg(args) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.error) stop('ffmpeg was not found. Install it first (https://ffmpeg.org/download.html), then run this again.');
  if (r.status !== 0) throw new Error('ffmpeg: ' + (r.stderr || '').trim().split('\n').slice(-3).join(' | '));
}
/** Loudness (LUFS) and true peak (dB) of a file. Each is null when the sound is too short or too quiet to measure. */
export function measure(file) {
  const r = spawnSync('ffmpeg', ['-nostdin', '-hide_banner', '-i', file, '-af', 'loudnorm=print_format=json', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const m = (r.stderr || '').match(/\{[^{}]*"input_i"[^{}]*\}/); if (!m) throw new Error('could not measure ' + file);
  const o = JSON.parse(m[0]), n = v => Number.isFinite(Number.parseFloat(v)) ? Number.parseFloat(v) : null;
  return { lufs: n(o.input_i), peak: n(o.input_tp) };
}
/** Peak (dB) and noise floor (dB: the quietest 50 ms of the file) of a file. */
export function floor(file) {
  const r = spawnSync('ffmpeg', ['-nostdin', '-hide_banner', '-i', file, '-af', 'astats', '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 1 << 26 });
  const n = name => { const m = (r.stderr || '').match(new RegExp(name + ' dB: (-?[\\d.]+)')); return m ? +m[1] : null; };
  return { peak: n('Peak level') ?? 0, quiet: n('RMS trough') ?? -90 };
}
/** Writes src to dst at the target loudness, with peaks kept under -1 dB by a limiter. tmp is a folder for work files. */
export function level(src, dst, target, tmp) {
  let cur = src;
  for (let pass = 0; pass < 3; pass++) {      // a limiter takes some loudness off peaky takes, so measure and correct again
    const { lufs, peak } = measure(cur);
    if (peak === null) break;      // silence
    const gain = lufs === null ? -3 - peak : target - lufs;      // too short to measure loudness: put the peak at -3 dB instead
    if (Math.abs(gain) <= 0.3 && peak <= -1) break;
    const next = `${tmp}/level${pass}.wav`;
    ffmpeg(['-i', cur, '-af', `volume=${gain.toFixed(2)}dB` + (peak + gain > -1.2 ? ',alimiter=limit=0.87:attack=2:release=60:level=false' : ''), ...WORK, next]);
    cur = next; if (lufs === null) break;
  }
  ffmpeg(['-i', cur, ...OUT, dst]);
  return measure(dst);
}
