#!/usr/bin/env node
// Optional: re-voices one person's processed lines in another voice, keeping their acting (ElevenLabs speech-to-speech).
// This is the way to TRY a voice. To use one for good, put it in project.json under "voice_change" and tools/process.mjs
// delivers that character's lines in it (see .claude/skills/castcall-voice-change/SKILL.md). tools/voices.mjs lists the voice ids.
//   node tools/convert-voice.mjs my-game --recorder Sam --voice <voice id> --consent [--character "Captain Wei"] [--noise-removal]
// --noise-removal has ElevenLabs remove background noise from each take first: try it when the changed voice garbles words.
// Run tools/process.mjs first. Uses YOUR key (ELEVENLABS_API_KEY in .env; this costs credits on your account).
// Results: projects/<project>/processed/converted/<voice id>/<ID>.wav, levelled like the other processed files.
//
// --consent is required. By passing it (or by writing "consent": true under "voice_change" in project.json) you confirm that (1) the person who recorded these takes agreed to have their
// performance converted, (2) you have the right to use the target voice (your own, a licensed one, or a designed one,
// never a real person's voice without their written permission), and (3) you will say in your credits that AI voice
// conversion was used. See README.md, "Voices and consent".
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { PROJECTS, projectArg, readJson, stop } from '../lib/local.mjs';
import { SAFE } from '../lib/core.mjs';
import { convert } from '../lib/elevenlabs.mjs';
import { ffmpeg, level, WORK } from '../lib/audio.mjs';

const p = projectArg(), args = process.argv.slice(3), opt = n => { const i = args.indexOf('--' + n); return i < 0 ? '' : args[i + 1] || ''; };
const rec = opt('recorder'), voice = opt('voice'), character = opt('character'), lufs = Number.parseFloat(opt('lufs') || '-16');
if (!args.includes('--consent')) stop('Add --consent to confirm the three points at the top of tools/convert-voice.mjs (the performer agreed, you may use the target voice, you will credit the AI use).');
if (!SAFE.test(rec) || !voice) stop('Usage: node tools/convert-voice.mjs <project> --recorder NAME --voice VOICE_ID --consent [--character NAME] [--noise-removal]');
const dir = `${PROJECTS}/${p}/`, src = `${dir}processed/${rec}/`, ix = readJson(`${dir}recordings/${rec}/index.json`) || stop(`Nothing recorded by ${rec}.`);
const lines = (readJson(dir + 'lines.json') || []).filter(l => (!character || l.character === character) && (ix.kept || {})[l.id]);
if (!lines.length) stop('No recorded lines match.');
if (!existsSync(src + lines[0].id + '.wav')) stop(`No processed files for ${rec}. Run: node tools/process.mjs ${p}`);
const out = `${dir}processed/converted/${voice}/`, tmp = mkdtempSync(tmpdir() + '/castcall-'); mkdirSync(out, { recursive: true });
try {
  for (const l of lines) {
    if (!existsSync(src + l.id + '.wav')) continue;
    writeFileSync(tmp + '/in.mp3', await convert(src + l.id + '.wav', voice, { clean: args.includes('--noise-removal') }));
    ffmpeg(['-i', tmp + '/in.mp3', ...WORK, tmp + '/in.wav']); level(tmp + '/in.wav', out + l.id + '.wav', lufs, tmp);
    console.log('converted', l.id);
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
console.log(`Done: ${out}. Listen to every line before using it, and credit the AI voice conversion.`);
