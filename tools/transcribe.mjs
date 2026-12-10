#!/usr/bin/env node
// Optional check that each recorded line says the words in the script (so subtitles match the voice).
//   node tools/transcribe.mjs my-game
// Run tools/process.mjs first. Sends each file in processed/final/ to ElevenLabs speech-to-text with YOUR key
// (ELEVENLABS_API_KEY in .env; this costs credits on your account) and writes processed/transcript-check.md
// listing the lines where the words heard differ from the words expected.
import { writeFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PROJECTS, projectArg, stop } from '../lib/local.mjs';
import { transcribe } from '../lib/elevenlabs.mjs';
import { parseTable } from './import.mjs';

/** Words only: lower case, no punctuation, so "Copy that!" equals "copy that". */
export const words = s => s.toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const p = projectArg(), fin = `${PROJECTS}/${p}/processed/final/`;
  if (!existsSync(fin + 'manifest.csv')) stop(`No ${fin}manifest.csv. Run: node tools/process.mjs ${p}`);
  const [head, ...rows] = parseTable(readFileSync(fin + 'manifest.csv', 'utf8'), ','), col = n => head.indexOf(n), diff = [];
  for (const r of rows) {
    const id = r[col('id')], want = r[col('words_spoken')], heard = await transcribe(fin + r[col('file')]);
    const ok = words(want) === words(heard); if (!ok) diff.push({ id, who: r[col('recorder')], want, heard });
    console.log(`${ok ? 'same     ' : 'DIFFERENT'} ${id}`);
  }
  const T = ['# Transcript check', '', `Made by \`tools/transcribe.mjs\`. ${rows.length} lines checked, ${diff.length} differ. Speech-to-text makes mistakes too (names, numbers written as digits), so listen before changing anything.`, ''];
  for (const d of diff) T.push(`## \`${d.id}\` (${d.who})`, '', `- **Expected:** "${d.want}"`, `- **Heard:** "${d.heard}"`, '');
  writeFileSync(`${PROJECTS}/${p}/processed/transcript-check.md`, T.join('\n').trimEnd() + '\n');
  console.log(`${diff.length} of ${rows.length} lines differ -> ${PROJECTS}/${p}/processed/transcript-check.md`);
}
