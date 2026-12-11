#!/usr/bin/env node
// Downloads everything recorded online for a project into projects/<project>/recordings/:   node tools/pull.mjs my-game
// Safe to run again: it only fetches takes that are not here yet. Takes deleted online are left alone here.
// It also brings the cast, who plays whom and what the cast may see and record into project.json when the owner changed them in the app.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { SAFE, TAKE } from '../lib/core.mjs';
import { PROJECTS, projectArg, online, readJson, casting } from '../lib/local.mjs';

const p = projectArg(), all = await online('export', { project: p }); let fresh = 0, total = 0;
const pjFile = `${PROJECTS}/${p}/project.json`, mine = readJson(pjFile), theirs = (await online('open', { project: p })).project;
if (mine && casting(mine) !== casting(theirs)) { writeFileSync(pjFile, JSON.stringify({ ...mine, cast: theirs.cast || [], suggest: theirs.suggest || {}, ...(theirs.access || mine.access ? { access: theirs.access || {} } : {}) }, null, 1) + '\n'); console.log('project.json: the cast, who plays whom, and what the cast may see and record updated from the app.'); }
for (const [rec, cloud] of Object.entries(all)) {
  if (!SAFE.test(rec)) continue;      // names and file names from the server are checked before they become paths
  const dir = `${PROJECTS}/${p}/recordings/${rec}/`; mkdirSync(dir + 'takes', { recursive: true });
  const ix = { recorder: rec, takes: {}, kept: {}, proposals: {}, tone_db: null, ...readJson(dir + 'index.json', {}) };
  for (const [id, takes] of Object.entries(cloud.takes || {})) for (const t of takes) {
    total++;
    if (!SAFE.test(id) || !TAKE.test(t.take) || existsSync(dir + 'takes/' + t.take)) continue;
    writeFileSync(dir + 'takes/' + t.take, await online('audio', { project: p, recorder: rec, what: 'take', take: t.take }, { raw: true }));
    ix.takes[id] = [...(ix.takes[id] || []), t]; fresh++; console.log('downloaded', rec, t.take);
  }
  for (const [id, k] of Object.entries(cloud.kept || {})) if (SAFE.test(id) && TAKE.test(k) && existsSync(dir + 'takes/' + k)) ix.kept[id] = k;
  Object.assign(ix.proposals, cloud.proposals || {});
  if (cloud.tone_db !== null && cloud.tone_db !== undefined) { writeFileSync(dir + 'room_tone.wav', await online('audio', { project: p, recorder: rec, what: 'tone' }, { raw: true })); ix.tone_db = cloud.tone_db; }
  writeFileSync(dir + 'index.json', JSON.stringify(ix, null, 1));
}
console.log(total ? `${fresh} new takes downloaded; ${total} takes online for ${p}. Next: node tools/process.mjs ${p}` : `Nobody has recorded yet for ${p}.`);
