#!/usr/bin/env node
// Turns a spreadsheet of dialogue into a CastCall project.
//   node tools/import.mjs dialogue.csv my-game --name "My Game"
//   node tools/import.mjs dialogue.tsv my-game --map line=EnglishText,character=NPC,section=Quest
// Reads .csv, .tsv or .json (a list of objects). Columns are matched by their header: id, character, line, section,
// scene, direction, when, intensity, target (and common other names for them, see NAMES). A column headed "key" is
// read as the id; the "wording must not change" flag is a column headed fixed, locked or key_line. Use --map for
// headers it does not recognise. Rows without a line are skipped. Missing ids are made from the character's name.
// Writes projects/<project>/lines.json, and a starter project.json if there is none. A script in any other shape
// (a screenplay, dialogue inside code, a design document) is for the agent to convert by hand: see .claude/skills/castcall-setup/SKILL.md.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { validateLines } from '../lib/core.mjs';
import { PROJECTS, projectArg, stop } from '../lib/local.mjs';

const NAMES = {
  id: ['id', 'line_id', 'lineid', 'key', 'string_id', 'stringid', 'name'],
  character: ['character', 'speaker', 'char', 'npc', 'who', 'voice', 'role'],
  line: ['line', 'text', 'dialogue', 'dialog', 'english', 'en', 'subtitle', 'source'],
  section: ['section', 'chapter', 'level', 'quest', 'mission', 'act', 'beat', 'scene_name'],
  scene: ['scene', 'context', 'situation', 'description'],
  direction: ['direction', 'delivery', 'emotion', 'tone', 'notes', 'note', 'acting'],
  when: ['when', 'trigger', 'event', 'condition'],
  intensity: ['intensity', 'stress', 'energy'], target: ['target', 'seconds', 'duration', 'length'], key: ['fixed', 'locked', 'key_line'],
};

/** CSV or TSV text to a list of rows (handles quoted fields with commas, quotes and line breaks inside). */
export function parseTable(text, sep) {
  const rows = [[]]; let cell = '', quoted = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c; }
    else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell);
  return rows.filter(r => r.some(v => v.trim()));
}

/** A list of objects with any headers to CastCall lines. map = {field: header} overrides the automatic matching. */
export function toLines(records, map = {}) {
  const norm = s => String(s).trim().toLowerCase().replace(/[\s-]+/g, '_');
  const headers = Object.keys(records[0] || {}), col = {};
  for (const f of Object.keys(NAMES)) col[f] = map[f] ? headers.find(h => norm(h) === norm(map[f])) : headers.find(h => NAMES[f].includes(norm(h)));
  for (const f of Object.keys(map)) if (!col[f]) throw new Error(`--map ${f}=${map[f]}: there is no column "${map[f]}" (columns: ${headers.join(', ')})`);
  for (const f of ['character', 'line']) if (!col[f]) throw new Error(`No column for "${f}". Columns found: ${headers.join(', ')}. Use --map ${f}=<column>.`);
  const used = new Set(), count = {}, out = [];
  for (const r of records) {
    const get = f => col[f] === undefined || r[col[f]] === undefined || r[col[f]] === null ? '' : String(r[col[f]]).trim();
    if (!get('line')) continue;
    const character = get('character') || 'Unknown';
    let id = get('id').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
    if (!id || used.has(id)) {      // no id, or a repeated one: <CHARACTER>_<number>
      const code = character.toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 8) || 'LINE';
      do { count[code] = (count[code] || 0) + 1; id = `${code}_${String(count[code]).padStart(4, '0')}`; } while (used.has(id));
    }
    used.add(id);
    const l = { id, character, line: get('line') };
    for (const f of ['section', 'scene', 'direction', 'when']) if (get(f)) l[f] = get(f);
    const n = Number.parseInt(get('intensity'), 10); if (n >= 1 && n <= 10) l.intensity = n;
    const t = Number.parseFloat(get('target')); if (t > 0 && t < 600) l.target = t;
    if (/^(true|yes|y|1|x)$/i.test(get('key'))) l.key = true;
    out.push(l);
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2]; if (!file || !existsSync(file)) stop('Give the file to import: a .csv, .tsv or .json file.');
  const p = projectArg(3), args = process.argv.slice(4), opt = n => { const i = args.indexOf('--' + n); return i < 0 ? '' : args[i + 1] || ''; };
  const map = Object.fromEntries(opt('map').split(',').filter(Boolean).map(s => s.split('=')));
  const text = readFileSync(file, 'utf8');
  let records;
  if (file.endsWith('.json')) records = JSON.parse(text);
  else { const [head, ...rows] = parseTable(text, file.endsWith('.tsv') ? '\t' : ','); records = rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i] ?? '']))); }
  if (!Array.isArray(records) || !records.length) stop('No rows found in ' + file);
  let lines; try { lines = toLines(records, map); } catch (e) { stop(e.message); }
  const bad = validateLines(lines); if (bad.length) stop('The result has problems:\n  ' + bad.join('\n  '));
  const dir = `${PROJECTS}/${p}/`; mkdirSync(dir, { recursive: true });
  writeFileSync(dir + 'lines.json', JSON.stringify(lines, null, 1) + '\n');
  if (!existsSync(dir + 'project.json')) writeFileSync(dir + 'project.json', JSON.stringify({ name: opt('name') || p, tagline: '', cast: [], suggest: {}, theme: {} }, null, 1) + '\n');
  const chars = [...new Set(lines.map(l => l.character))];
  console.log(`${lines.length} lines for ${chars.length} characters written to ${dir}lines.json (${records.length - lines.length} rows without a line skipped).`);
  console.log(`Now fill in "tagline", "cast" and "suggest" in ${dir}project.json (ask who plays whom), then run: node tools/check.mjs ${p}`);
}
