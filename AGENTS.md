# CastCall: instructions for coding agents

You are probably an agent working on someone's game, and they asked you to set up voice recording with CastCall.
This file holds the rules and says where each procedure is. Read it fully before you start. `CLAUDE.md` points here.

**What CastCall is.** A recorder that shows a cast one line at a time, with the scene, the direction and the lines
around it, and saves every take. It runs on the user's computer, and optionally online on the user's own Vercel
account so a remote cast can record from their phones. Scripts in `tools/` then turn the chosen takes into
game-ready audio. There is one code base: `lib/core.mjs` serves both versions.

**Your job, in order.** Each step is a skill: a file with the full procedure. Open the file when you reach the step
(agents that load skills by name find them under the same names), and do not work from memory of an older version.

| Step | Skill | File |
|---|---|---|
| The game has no script yet: write the lines with the user | `castcall-write-script` | `.claude/skills/castcall-write-script/SKILL.md` |
| Turn the game's script into a CastCall project and run the recorder on this computer | `castcall-setup` | `.claude/skills/castcall-setup/SKILL.md` |
| Only if the user wants a remote cast: put it online on *their* Vercel account and make the links | `castcall-online` | `.claude/skills/castcall-online/SKILL.md` |
| After recording, online or on this computer: download if online, process, and put the audio into the game ("anything new?") | `castcall-sync` | `.claude/skills/castcall-sync/SKILL.md` |
| Optional: the same performance in another voice, with the user's own ElevenLabs account | `castcall-voice-change` | `.claude/skills/castcall-voice-change/SKILL.md` |
| Optional: check that the recorded words match the script | `castcall-check-words` | `.claude/skills/castcall-check-words/SKILL.md` |

Tell the user once that the two optional steps exist. They are the user's decision; set nothing up unless they say yes.

If you are working from the game's folder, the skills are not loaded for you: read the files above by their path
inside the CastCall folder, and run every CastCall command from the CastCall folder.

## Rules you must follow

- **Secrets.** Never open, print, log or commit `.env`, `.env.local` (Vercel's CLI writes a storage token there) or
  `.castcall/`. Never ask the user to paste a key or code
  into the chat: tell them which file and line to put it in. The scripts in `tools/` read secrets for you and never
  print them, with one exception: `node tools/codes.mjs my-game` (the list of links) and `node tools/codes.mjs owner`
  print codes, because showing the user their links is their job. Never run those two yourself: tell the user to run
  them in their own terminal.
- **Nothing online without a yes.** Deploying, creating a Vercel project or store, and anything that spends money or
  ElevenLabs credits needs the user's explicit go-ahead first. Use the user's own accounts only.
- **The user's script is theirs.** `projects/` is ignored by git except the example. Do not commit the user's
  project to a public repository unless they ask.
- **Voices need consent.** Do not run `tools/convert-voice.mjs`, write `"consent": true` under `voice_change` in
  `project.json`, or clone or imitate any voice, unless the user confirms the three consent points in step 1 of the
  `castcall-voice-change` skill. Never target a real person's voice without written permission.
- **What the owner changes in the page wins over the files.** Online, the owner can add people and change who plays
  whom, and what the cast may see and record (`access`), in the page. Once a project is online, before you edit `cast`, `suggest` or `access` in `project.json`, or push, run `node tools/pull.mjs my-game`
  so you start from their version. `push.mjs` refuses to undo their changes; never add `--overwrite` unless the user
  asks for this computer's version to win.
- **Recorded takes are never edited.** All audio made from them goes under `processed/`.
- Do not weaken the checks in `lib/core.mjs`, the Content Security Policy in `public/index.html`, or `.gitignore`.

## Requirements

- Node.js 20 or newer (`node --version`). Nothing to install: the recorder and every script in `tools/` run from a
  fresh clone without `npm install` (that is only needed by Vercel, which does it itself).
- ffmpeg, only for `tools/process.mjs`, `tools/sync.mjs` (which runs it) and `tools/convert-voice.mjs` (`ffmpeg -version`).
- A Chromium-based browser, Firefox or Safari with a microphone.

## Changing CastCall itself

- `lib/core.mjs` is every request and every check; `lib/fs-store.mjs` and `lib/blob-store.mjs` are where files live;
  `public/` is the page (`index.html`, `app.css`, `app.js`, no build step, no libraries).
- Run `npm test` before and after any change. Add a test for what you change.
- Keep it small: no frameworks, no new dependencies without a reason the user agrees with.
- When you change how something works, change the skill that describes it in the same commit. Each procedure lives in
  one skill only; this file keeps the rules, never a second copy of the steps.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| "No project yet" on the page | There is no `projects/<slug>/lines.json` or `project.json`. |
| "Could not load: the files of ... have problems" | `lines.json` or `project.json` is not valid: run `node tools/check.mjs <slug>`. |
| The microphone button does nothing or errors | The page is not on `localhost` or `https`, or the browser blocked the microphone: allow it in the address bar. |
| "access code needed" online | The link's code was removed or mistyped, or it is a link for another project: `node tools/codes.mjs my-game add NAME` makes a new one. |
| `push.mjs` answers 401 | `ADMIN_CODE` in `.env` differs from the Vercel project's: run `node tools/setup.mjs vercel-env`, then deploy again. |
| `push.mjs` answers 500 | The Blob store is not connected to the Vercel project, or the account is over its storage limit. |
| Recording stops by itself after 40 seconds online | Takes are limited to 40 seconds online. Split the line, or record it locally. |
| "ElevenLabs answered 401" or "404" | 401: the key in `.env` is wrong or lacks permission (speech-to-speech, voices read). 404: the voice id is not in the user's account: run `node tools/voices.mjs`. |
| The page says a take "is clipped before it reaches the browser" | The microphone's input level is too high in the computer's sound settings, so loud words are cut flat before the recorder sees them; the recorder's own gain slider cannot fix that. The person lowers the input level (or the gain knob on the microphone or interface) and records again. Check takes made earlier on that microphone too. |
| The page says a take "has gaps" or "is completely silent" | The browser lost the microphone signal for a moment. Record again; if it repeats, the person closes other tabs and apps that use the microphone, or closes the browser completely and opens it again. |
| The page says a take is "N s long for M s of recording" | The browser's audio did not keep time. Reload the page and record again. |
| The page says the browser "is still applying" noise suppression, echo cancellation or automatic gain | Another tab or app that uses the microphone is forcing it. Close it and switch the microphone on again. |
| Breathing is audible between words | Process with `--breaths` (`castcall-sync` skill). |
| A changed voice garbles words | The take has noise in it. Set `"noise_removal": true` (`castcall-voice-change` skill). |
| Processed lines are cut too early or late | A noisy room. Ask for a new room tone, or try `--denoise 20`. |
