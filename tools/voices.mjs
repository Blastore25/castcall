#!/usr/bin/env node
// Lists the voices in YOUR ElevenLabs account, with the id to put in project.json under "voice_change".
//   node tools/voices.mjs            all of them
//   node tools/voices.mjs gruff      only those whose name, kind or description mentions "gruff"
// Uses ELEVENLABS_API_KEY in .env. Listing is free: it uses no credits.
import { voices } from '../lib/elevenlabs.mjs';

const find = (process.argv[2] || '').toLowerCase(), one = s => String(s || '').replace(/\s+/g, ' ').trim();
const rows = (await voices()).map(v => ({ id: v.voice_id, name: one(v.name), about: [v.category, ...Object.values(v.labels || {}), one(v.description).slice(0, 80)].filter(Boolean).join(', ') }))
  .filter(v => !find || (v.name + ' ' + v.about).toLowerCase().includes(find)).sort((a, b) => a.name.localeCompare(b.name));
for (const v of rows) console.log(`${v.name.padEnd(28)} ${v.id.padEnd(22)} ${v.about}`);
console.log(rows.length ? `${rows.length} voices. To use one: "voice_change": {"consent": true, "voices": {"<character>": "<id>"}} in project.json.` : 'No voice matches. Add or design voices at elevenlabs.io, in your own account.');
