#!/usr/bin/env node
// Sends a project's script and settings to your online recorder:   node tools/push.mjs my-game
// Run it again whenever lines.json or project.json change. Recordings are never uploaded from here.
// If the cast, who plays whom, or what the cast may see and record was changed in the app since, it stops rather than undo that: pull first, or add --overwrite.
import { readFileSync } from 'node:fs';
import { validateLines, validateProject } from '../lib/core.mjs';
import { PROJECTS, projectArg, online, readJson, stop, casting } from '../lib/local.mjs';

const p = projectArg(), dir = `${PROJECTS}/${p}/`;
const bad = [...validateProject(readJson(dir + 'project.json')), ...validateLines(readJson(dir + 'lines.json'))];
if (bad.length) stop('Not sent. Fix these first (node tools/check.mjs ' + p + '):\n  ' + bad.join('\n  '));
const there = await online('open', { project: p }, { soft: true });
if (there && casting(there.project) !== casting(readJson(dir + 'project.json')) && !process.argv.includes('--overwrite'))
  stop(`Not sent: the cast, who plays whom, or what the cast may see and record is different online (changed in the app?). Bring it here first with: node tools/pull.mjs ${p}\nOr replace what is online with this computer's project.json: node tools/push.mjs ${p} --overwrite`);
for (const file of ['project.json', 'lines.json']) { await online('put', { project: p, file }, { body: readFileSync(dir + file) }); console.log('sent', file); }
console.log(`Online now. Each person opens it with their own link (node tools/codes.mjs ${p}, or "Cast and links settings" in the page).`);
