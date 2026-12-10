import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';

/** A 48 kHz mono 16-bit WAV: silence, then a tone, then silence, over a steady hiss. */
export function wav({ lead = 0.3, tone = 1, tail = 0.3, freq = 220, amp = 0.3, hiss = 0.002 } = {}) {
  const n = Math.round((lead + tone + tail) * 48000), b = Buffer.alloc(44 + n * 2); let seed = 1;
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8, 'latin1'); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(48000, 24); b.writeUInt32LE(96000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36, 'latin1'); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff; const t = i / 48000, on = t >= lead && t < lead + tone;
    b.writeInt16LE(Math.round(((on ? amp * Math.sin(2 * Math.PI * freq * t) : 0) + hiss * (seed / 0x3fffffff - 1)) * 32767), 44 + i * 2);
  }
  return b;
}
export const LINES = [
  { id: 'CAP_0001', character: 'Captain', line: 'Hold the line.', section: 'Act 1', direction: 'calm', intensity: 3, key: true, target: 1.2 },
  { id: 'CAP_0002', character: 'Captain', line: 'Fall back!', section: 'Act 1' },
  { id: 'MED_0001', character: 'Medic', line: 'I need a hand here.', section: 'Act 2' },
];
export const PROJECT = { name: 'Test Game', cast: ['Ana', 'Ben'], suggest: { Captain: 'Ana' }, theme: { accent: '#33aaff' } };
/** A temporary projects folder holding one project called "game". */
export function tmpProjects() {
  const root = mkdtempSync(tmpdir() + '/castcall-test-'); mkdirSync(root + '/game');
  writeFileSync(root + '/game/lines.json', JSON.stringify(LINES)); writeFileSync(root + '/game/project.json', JSON.stringify(PROJECT));
  return root;
}
/** A store kept in memory, with the same list files the Blob store keeps. */
export function memStore() {
  const files = new Map(), list = k => JSON.parse(files.get(k) || '[]'), add = (k, n) => { if (!list(k).includes(n)) files.set(k, JSON.stringify([...list(k), n])); };
  return { files, reads: [], async read(k) { this.reads.push(k); return files.has(k) ? Buffer.from(files.get(k)) : null; }, async write(k, d) { files.set(k, Buffer.from(d)); }, async remove(k) { files.delete(k); },
    async projects() { return list('_projects.json'); }, async recorders(p) { return list(`${p}/recordings/_recorders.json`); },
    async noteProject(p) { add('_projects.json', p); }, async noteRecorder(p, r) { add(`${p}/recordings/_recorders.json`, r); },
    async forgetRecorder(p, r) { files.set(`${p}/recordings/_recorders.json`, JSON.stringify(list(`${p}/recordings/_recorders.json`).filter(n => n !== r))); } };
}
export const hash = c => createHash('sha256').update(c).digest('hex');
