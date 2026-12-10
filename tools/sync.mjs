#!/usr/bin/env node
// One command after your cast has recorded online:   node tools/sync.mjs my-game
// Downloads the takes that are new, and if there are any, processes the chosen takes and rewrites the wording report.
// It says who recorded what since the last time, so it is the command to run to ask "is there anything new?".
// Options after the project name are passed to tools/process.mjs (for example --radio medium).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { ROOT, PROJECTS, projectArg } from '../lib/local.mjs';

const p = projectArg(), extra = process.argv.slice(3);
const run = (tool, args = [], show = true) => { const r = spawnSync(process.execPath, [ROOT + 'tools/' + tool, p, ...args], { encoding: 'utf8' }); if (r.status !== 0) { process.stderr.write(r.stderr + r.stdout); process.exit(r.status ?? 1); } if (show) process.stdout.write(r.stdout); return r.stdout; };

const fresh = {};      // {person: [line ids]} from pull's "downloaded <person> <take file>" lines
for (const m of run('pull.mjs', [], false).matchAll(/^downloaded (\S+) (\S+)_take\d+_/gm)) (fresh[m[1]] ||= new Set()).add(m[2]);
const people = Object.entries(fresh);
if (!people.length && existsSync(`${PROJECTS}/${p}/processed/final`)) { console.log(`Nothing new for ${p} since the last sync.`); process.exit(0); }
for (const [who, ids] of people) console.log(`New from ${who}: ${ids.size} line${ids.size > 1 ? 's' : ''} (${[...ids].join(', ')})`);
if (!people.length) console.log('No new takes, but nothing was processed yet.');
run('process.mjs', extra); run('report.mjs');
