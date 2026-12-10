#!/usr/bin/env node
// Sends a project's script and settings to your online recorder:   node tools/push.mjs my-game
// Run it again whenever lines.json or project.json change. Recordings are never uploaded from here.
import { readFileSync } from 'node:fs';
import { validateLines, validateProject } from '../lib/core.mjs';
import { PROJECTS, projectArg, online, readJson, stop } from '../lib/local.mjs';

const p = projectArg(), dir = `${PROJECTS}/${p}/`;
const bad = [...validateProject(readJson(dir + 'project.json')), ...validateLines(readJson(dir + 'lines.json'))];
if (bad.length) stop('Not sent. Fix these first (node tools/check.mjs ' + p + '):\n  ' + bad.join('\n  '));
for (const file of ['project.json', 'lines.json']) { await online('put', { project: p, file }, { body: readFileSync(dir + file) }); console.log('sent', file); }
console.log(`Online now. People open it with their own link (node tools/codes.mjs) and pick "${readJson(dir + 'project.json').name}".`);
