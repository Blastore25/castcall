#!/usr/bin/env node
// Checks a project's script and settings:   node tools/check.mjs my-game
// Prints every problem and exits with an error if there is one. Run it after writing or changing lines.json.
import { validateLines, validateProject } from '../lib/core.mjs';
import { PROJECTS, projectArg, readJson, stop } from '../lib/local.mjs';

const p = projectArg(), dir = `${PROJECTS}/${p}/`;
const lines = readJson(dir + 'lines.json'), project = readJson(dir + 'project.json');
if (!lines) stop(`No ${dir}lines.json`);
if (!project) stop(`No ${dir}project.json`);
const bad = [...validateProject(project), ...validateLines(lines)];
const chars = [...new Set(lines.map(l => l.character))];
for (const c of Object.keys(project.suggest || {})) if (!chars.includes(c)) bad.push(`project.json: "suggest" names the character "${c}", which has no lines`);
for (const c of Object.keys((project.voice_change || {}).voices || {})) if (!chars.includes(c)) bad.push(`project.json: "voice_change" names the character "${c}", which has no lines`);
for (const n of Object.values(project.suggest || {})) if (!(project.cast || []).includes(n)) bad.push(`project.json: "suggest" names "${n}", who is not in "cast"`);
if (bad.length) stop(`${bad.length} problem(s) in ${p}:\n  ` + bad.join('\n  '));
console.log(`${p}: ${lines.length} lines, ${chars.length} characters (${chars.map(c => `${c} ${lines.filter(l => l.character === c).length}`).join(', ')}). No problems.`);
