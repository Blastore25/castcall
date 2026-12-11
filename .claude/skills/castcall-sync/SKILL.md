---
name: castcall-sync
description: Bring recorded voice lines into the game: check whether anyone recorded something new, download it, clean, trim and level the chosen takes, report changed wording, and copy the files into the game. Use when the user asks if anything new came in, wants the audio processed, or wants the recordings in their game.
---

# Get the recordings into the game

Before anything else, read the rules in `AGENTS.md` at the top of the CastCall folder: they apply to every step here.
Run every command from the CastCall folder. `my-game` stands for the project's folder name under `projects/`.

There are two cases:

- **Recorded on this computer only** (no online recorder): run `node tools/process.mjs my-game`, then
  `node tools/report.mjs my-game`. `sync.mjs` is not for this case: it needs the online recorder and stops with
  "Missing in .env".
- **Recorded online:** one command does it all, and it is the one to run when the user asks whether anything new came in.

```bash
node tools/sync.mjs my-game        # says who recorded which lines since last time, downloads, processes, reports
```

It prints `Nothing new` and processes nothing when no take was downloaded and no chosen take or project setting
changed since the last run. After a run that did bring something new, copy
the new files into the game again (see below) and tell the user which lines are still missing: `manifest.csv` lists
the lines that have audio, and `process.mjs` prints how many of the script's lines that is. Options after the project name go to
`process.mjs`. **Options are not remembered:** pass the same ones on every `process.mjs` and `sync.mjs` run for a
project (a run without `--breaths` puts the breathing back), and tell the user which ones the project uses. The three steps it runs can also be run one by one (and are all you need for a local recording):

```bash
node tools/pull.mjs my-game        # only if recorded online: downloads new takes
node tools/process.mjs my-game     # cleans, trims and levels every chosen take (needs ffmpeg)
node tools/report.mjs my-game      # lists lines the cast worded differently from the script
```

**Which take is used.** The newest take of a line is the chosen one, unless the person (or the owner) picked another
in the page with "Use this one". Only chosen takes are processed. When several people recorded a line, `final/` and the page both prefer the person in
`suggest`; without one, `final/` takes the most recent and the page plays the first person who recorded it.

**Deleting online does not delete here.** `pull.mjs` only adds: a take deleted in the page, or a person removed under "Cast and links settings", stays on this computer, and
if it was the chosen one it still lands in `final/`. To drop it here too, delete the take's file under
`recordings/<Name>/takes/` and its entries in that person's `index.json`, after asking the user.

To hear takes without downloading, the user opens the recorder and presses "Listen to the cast". Online they see
every take, and can choose or delete any, only with the owner link (`node tools/codes.mjs owner`, run by them). That
view also marks the takes that arrived since they last looked.

**The cast, who plays whom and what the cast may see and record can change in the page**, so the online copy is the
truth for those settings. `pull.mjs` and `sync.mjs` bring them into `project.json`. `push.mjs` refuses to send a
`project.json` whose `cast`, `suggest` or `access` differs from the online one: run `pull.mjs` first. Use
`push.mjs my-game --overwrite` only when the user wants this computer's version to win.

To be told when someone records without asking, see "A message when someone records" in the `castcall-online` skill. Without that, ask the user how often they want you to run `sync.mjs`.

- `projects/my-game/processed/<Name>/<id>.wav` is each person's chosen take of each line, processed (48 kHz, mono,
  16-bit, about -16 LUFS).
- `processed/final/<id>.wav` is one file per line, and `final/manifest.csv` has one row per line with the columns
  `id, character, recorder, take, seconds, lufs, words_spoken, file, voice, recorded` (`voice` is the voice id of a
  voice-changed line; `recorded` is when the take was made, on this computer's clock). When several people recorded a line, `final/` takes the one from the person in
  `suggest`, otherwise the most recent.
- Room noise is removed using each person's own room tone. Someone who recorded none is processed without it, and
  the script says so: tell the user, and ask that person to press "Record room tone" in the bar at the top of the
  recorder (a few seconds of silence in the room they record in), then run it again.
- `projects/my-game/wording-changes.md` is the report of changed wording.
- Options: `--lufs -18` for a different loudness, `--denoise off|6|12|20`, `--recorder Maria` for one person,
  `--breaths` to turn down breaths and other quiet sound between the words by 26 dB and cut a breath before the first
  word (good for narration and for lines that get a voice change, which otherwise copies the breathing; leave it off
  when the breathing is part of the performance), `--radio light|medium|heavy` to also write `<id>_radio.wav` with a two-way-radio sound, `--no-convert` to send
  nothing to ElevenLabs when a voice change is set up (`castcall-voice-change` skill). `--recorder` does not rebuild `final/`.
- **Put the files into the game** the way the game expects: copy or convert them into its audio folder under the
  names its code looks up, and import them in the engine if it has an import step (Godot and Unity import on the
  next editor start; Unreal needs the files imported as sound assets). Keep the ids as the link. If the game has
  no code yet that plays a line, say so rather than guessing where it should load from, and ask before you add
  calls to the game's code. If the game wants another format, convert with ffmpeg, for example
  `ffmpeg -i final/GUARD_GATE_01.wav -c:a libvorbis -q:a 5 audio/GUARD_GATE_01.ogg`.
- If a voice change is set up, the user listens to the changed lines before you copy them (`castcall-voice-change`).
- **Wording changes:** read `wording-changes.md` with the user (nothing to do when it lists none). Where they keep an actor's wording, update the
  game's text and subtitles to match what is actually said.
