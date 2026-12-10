#!/usr/bin/env node
// Lists every line somebody worded differently from the script:   node tools/report.mjs my-game
// Writes projects/<project>/wording-changes.md, so you can decide which changes go back into the game's text and subtitles.
import { writeFileSync, readdirSync, existsSync } from 'node:fs';
import { PROJECTS, projectArg, readJson, stop } from '../lib/local.mjs';

const p = projectArg(), dir = `${PROJECTS}/${p}/`, lines = readJson(dir + 'lines.json') || stop('No ' + dir + 'lines.json');
const byId = new Map(lines.map(l => [l.id, l])), out = new Map();
const note = (id, text, who, take, chosen) => { if (!byId.has(id) || !text || text === byId.get(id).line) return; const m = out.get(id) || out.set(id, new Map()).get(id); m.set(text, [...(m.get(text) || []), { who, take, chosen }]); };
for (const rec of existsSync(dir + 'recordings') ? readdirSync(dir + 'recordings').sort() : []) {
  const ix = readJson(`${dir}recordings/${rec}/index.json`); if (!ix) continue;
  for (const [id, text] of Object.entries(ix.proposals || {})) note(id, text, rec, null, false);
  for (const [id, takes] of Object.entries(ix.takes || {})) for (const t of takes) note(id, t.text, rec, t.take, (ix.kept || {})[id] === t.take);
}
const T = ['# Wording changes proposed in the recorder', '', 'Made by `tools/report.mjs`; do not edit by hand. **Chosen** means the take that person selected uses the new wording.', ''];
if (!out.size) T.push('No wording changes so far.');
for (const l of lines) if (out.has(l.id)) {
  T.push(`## \`${l.id}\` (${l.character}${l.section ? ', ' + l.section : ''})`, '', `- **Script:** "${l.line}"${l.key ? ' (key line)' : ''}`);
  for (const [text, uses] of out.get(l.id)) { const takes = uses.filter(u => u.take), chosen = [...new Set(takes.filter(u => u.chosen).map(u => u.who))];
    T.push(`- **Changed to:** "${text}"`, `  - By: ${[...new Set(uses.map(u => u.who))].join(', ')}. Takes with this wording: ${takes.map(u => '`' + u.who + '/' + u.take + '`').join(', ') || 'none yet'}${chosen.length ? '. **Chosen** for: ' + chosen.join(', ') : ''}`); }
  T.push('');
}
writeFileSync(dir + 'wording-changes.md', T.join('\n').trimEnd() + '\n');
console.log(`${out.size} lines with changed wording -> ${dir}wording-changes.md`);
