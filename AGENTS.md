# CastCall: instructions for coding agents

You are probably an agent working on someone's game, and they asked you to set up voice recording with CastCall.
This file tells you how. Read it fully before you start. `CLAUDE.md` points here.

**What CastCall is.** A recorder that shows a cast one line at a time, with the scene, the direction and the lines
around it, and saves every take. It runs on the user's computer, and optionally online on the user's own Vercel
account so a remote cast can record from their phones. Scripts in `tools/` then turn the chosen takes into
game-ready audio. There is one code base: `lib/core.mjs` serves both versions.

**Your job, in order:**

1. Turn the game's script into a CastCall project (or help write a script if there is none).
2. Run the recorder locally and show the user.
3. Only if the user wants a remote cast: deploy it to *their* Vercel account and hand out codes.
4. After recording: download, process, and put the audio into the game.

## Rules you must follow

- **Secrets.** Never open, print, log or commit `.env`, `.env.local` (Vercel's CLI writes a storage token there) or
  `.castcall/`. Never ask the user to paste a key or code
  into the chat: tell them which file and line to put it in. The scripts in `tools/` read secrets for you and never
  print them. Do not run `node tools/codes.mjs` with no arguments unless the user asks to see the links: its output
  contains personal access codes, which are for the user to send privately.
- **Nothing online without a yes.** Deploying, creating a Vercel project or store, and anything that spends money or
  ElevenLabs credits needs the user's explicit go-ahead first. Use the user's own accounts only.
- **The user's script is theirs.** `projects/` is ignored by git except the example. Do not commit the user's
  project to a public repository unless they ask.
- **Voices need consent.** Do not run `tools/convert-voice.mjs`, or clone or imitate any voice, unless the user
  confirms the three points at the top of that file. Never target a real person's voice without written permission.
- **Recorded takes are never edited.** All audio made from them goes under `processed/`.
- Do not weaken the checks in `lib/core.mjs`, the Content Security Policy in `public/index.html`, or `.gitignore`.

## 1. Requirements

- Node.js 20 or newer (`node --version`). Nothing to install: the recorder and every script in `tools/` run from a
  fresh clone without `npm install` (that is only needed by Vercel, which does it itself).
- ffmpeg, only for `tools/process.mjs` and `tools/convert-voice.mjs` (`ffmpeg -version`).
- A Chromium-based browser, Firefox or Safari with a microphone.

## 2. Make a project from the game's script

A project is a folder `projects/<slug>/` (`<slug>`: lowercase letters, digits and `-`) with two files.
Look at `projects/skybreak-example/` first.

### `lines.json`: the script

A list with one object per line, in the order the lines happen in the game.

| Field | Required | What it is |
|---|---|---|
| `id` | yes | Unique, 1-40 characters of `A-Z a-z 0-9 _`, case-sensitive. It becomes the file name of the audio. **Use the id or asset name the game already uses for the line** so the audio drops straight in. Where the game has none, make one as `<character>_<section>_<number>` (`guard_ch1_01`) in the style of the ids the game does have. |
| `character` | yes | The speaker's name as the cast should see it. Lines are grouped by this. |
| `line` | yes | The words to say. |
| `section` | no | A heading that groups lines: a level, quest, chapter or scene name. |
| `scene` | no | What is happening around the line: where we are, who is there, the mood. Two or three sentences. Usually the same text for every line of a section. |
| `direction` | no | How to say it: "whispered, out of breath". |
| `intensity` | no | Whole number 1 (calm) to 10 (screaming). Helps actors set their level. |
| `when` | no | What makes the line play in the game: "player opens the vault". |
| `key` | no | `true` when the wording must not change (a password, a line quoted later). |
| `target` | no | Seconds the line should take, when the game needs a fixed length (a cutscene, a timed event). |

```json
[
  { "id": "GUARD_GATE_01", "character": "Gate Guard", "line": "Halt. State your business.",
    "section": "Chapter 1: The Gate", "scene": "Night, heavy rain. The player reaches the city gate after the ambush.",
    "direction": "bored, then suspicious", "intensity": 3, "when": "Player enters the gate trigger" }
]
```

### `project.json`: the settings

```json
{
  "name": "My Game",
  "tagline": "One sentence the cast sees when choosing the project.",
  "cast": ["Maria", "Tom"],
  "suggest": { "Gate Guard": "Tom" },
  "theme": { "accent": "#7ad7f0", "background": "#101820" }
}
```

- `cast`: the names offered under "Recording as" (letters, digits, `_`; anyone can add their own name on the page).
- `suggest`: which cast member each character was written for. The key must be the `character` text of `lines.json`, exactly. That person sees the character first, and when two
  people record the same line, theirs is the one used. Every name must be in `cast`.
- `theme`: optional. `accent` is the highlighter and button colour, `background` the booth colour. Use the game's
  own colours; pick an accent that is clearly visible on the background. The script page itself stays paper-white.

### How to convert, by what the game has

- **A spreadsheet or localisation table** (CSV, TSV, or JSON list of rows):
  `node tools/import.mjs dialogue.csv my-game --name "My Game"`. It recognises common column names; map others with
  `--map line=EnglishText,character=NPC,section=Quest`. Then add `scene` and `direction` by hand where the source has none.
- **Anything else** (a screenplay, a design document, dialogue in code, engine assets such as dialogue trees or
  string tables): read it and write `lines.json` yourself, usually with a short throwaway script. Keep the game's
  own ids. Do not invent or reword lines: every `line` must be the source's words. Stage directions written next to
  a line ("(whispering)") go into `direction`, not into `line`.
- **Lines with no place in the story** (combat shouts, pickups, idle chatter) go after the story lines, in their own
  `section` per kind ("Hurt", "Low health"), so an actor records all variations of one in a row.
- **Add context.** The recorder is much better when each line says what is going on. Take `scene` and `when` from
  the game: the level, the trigger, the event that plays the line. You may write `scene` and `when` in your own words
  from what the game's files show; never guess at story the files do not contain. Ask the user for direction notes on
  the important lines.
- Always finish with `node tools/check.mjs my-game` and fix everything it reports. Then tell the user how many
  lines and characters you found, which ids you made up and which context you wrote yourself, and ask whether it
  matches what they expect.

### If the game has no script yet

1. Find where the game wants voice: dialogue triggers, cutscenes, barks (combat shouts, pickups, idle chatter),
   UI or radio prompts, tutorial text shown without audio. List them with where each plays.
2. List the characters, with one line each on who they are and how they talk. Ask the user to correct it.
3. Draft the lines in a document in the game's repository (that document is the source of truth, not `lines.json`).
   Keep lines short enough to say in one breath, write for the ear, and make each bark several variations.
4. **Get the user's approval of the draft before anyone records.** Then convert it as above.

## 3. Run it locally

```bash
node server.mjs          # then open http://localhost:8765   (another port: node server.mjs 9000)
```

Check it before you tell the user it works. With a browser tool: open the page and see that the project's name is
at the top (the first line appears only after the four setup steps, which need a microphone). Without one:
`curl 'http://localhost:8765/api/index?op=open&project=my-game'` must return the project and its lines.
The page talks to that one address, `/api/index?op=...`; `lib/core.mjs` is the full list of what it accepts.
Takes are saved under `projects/<slug>/recordings/<Name>/takes/`. The server listens on this computer only. To let
other people record, use the online version: browsers refuse the microphone on plain `http://` addresses.

## 4. Put it online (optional, on the user's own Vercel account)

Ask first. Explain: it needs a free Vercel account, takes are limited to 40 seconds each online, and Vercel's free
plan has monthly storage and usage limits (a few thousand takes is fine; check their current numbers).

```bash
npx vercel login                                             # the USER does this in their own terminal
npx vercel link --yes                                        # creates a new Vercel project for this folder
npx vercel blob create-store castcall --access private --yes # a private store, connected to the project
node tools/setup.mjs                                         # writes .env with a random ADMIN_CODE (never shown)
node tools/setup.mjs vercel-env                              # copies ADMIN_CODE to the Vercel project, without showing it
npx vercel deploy --prod --yes                               # prints the address
```

Then:

1. Put the address in `.env` as `CASTCALL_URL=https://...` (the address is not a secret).
2. `node tools/push.mjs my-game` sends the script and settings. Run it again after every change to them.
3. `node tools/codes.mjs add Maria Tom` gives each person their own code. The name (letters, digits, `_`) is the
   name their takes are filed under, so use the names in `cast` and `suggest`. A person can listen to everyone's
   chosen takes but can only record, choose and delete under their own name.
4. Tell the user to run `node tools/codes.mjs` themselves to see each person's link, and to send each link privately.
5. Check it: open the address without a code (it must ask for one), then `node tools/pull.mjs my-game` (it must answer).

`npx vercel link` also adds two lines to `.gitignore` and writes `.env.local`; both are expected. Leave
`"framework": null` in `vercel.json`: without it Vercel takes `server.mjs` (the local recorder) for the app and every
request fails with `FUNCTION_INVOCATION_FAILED`. These commands were last run end to end with Vercel CLI 68.9.

`node tools/codes.mjs remove Tom` shuts one person out. If a command above fails because Vercel's CLI has changed,
read `npx vercel <command> --help` rather than guessing, and never work around a failure by making the store public.

## 5. After recording: audio for the game

Recorded online: one command does it all, and it is the one to run when the user asks whether anything new came in.

```bash
node tools/sync.mjs my-game        # says who recorded which lines since last time, downloads, processes, reports
```

It prints `Nothing new` when nobody has recorded since the last run. Options after the project name go to
`process.mjs`. The three steps it runs can also be run one by one (and are all you need for a local recording):

```bash
node tools/pull.mjs my-game        # only if recorded online: downloads new takes
node tools/process.mjs my-game     # cleans, trims and levels every chosen take (needs ffmpeg)
node tools/report.mjs my-game      # lists lines the cast worded differently from the script
```

To hear takes without downloading, the user opens the recorder and presses "Listen to the cast". Online they see
every take, and can choose or delete any, only with the owner link: the address followed by `#admin=` and the
`ADMIN_CODE` from `.env`. Tell them how to build that link; do not build or print it yourself.

- `projects/my-game/processed/<Name>/<id>.wav` is each person's chosen take of each line, processed (48 kHz, mono,
  16-bit, about -16 LUFS).
- `processed/final/<id>.wav` is one file per line, and `final/manifest.csv` says who recorded each, how long it is
  and the exact words spoken. When several people recorded a line, `final/` takes the one from the person in
  `suggest`, otherwise the most recent.
- Room noise is removed using each person's own room tone. Someone who recorded none is processed without it, and
  the script says so: ask them to record one and run it again.
- `projects/my-game/wording-changes.md` is the report of changed wording.
- Options: `--lufs -18` for a different loudness, `--denoise off|6|12|20`, `--recorder Maria` for one person,
  `--radio light|medium|heavy` to also write `<id>_radio.wav` with a two-way-radio sound. `--recorder` does not
  rebuild `final/`.
- **Put the files into the game** the way the game expects: copy or convert them into its audio folder under the
  names its code looks up, and import them in the engine if it has an import step (Godot and Unity import on the
  next editor start; Unreal needs the files imported as sound assets). Keep the ids as the link. If the game has
  no code yet that plays a line, say so rather than guessing where it should load from.
- **Wording changes:** read `wording-changes.md` with the user. Where they keep an actor's wording, update the
  game's text and subtitles to match what is actually said.

## 6. Optional AI steps, with the user's own ElevenLabs key

Both cost credits on the user's ElevenLabs account. Ask before each run and say roughly how many lines it covers.

To add the key, tell the user: "Create a key at elevenlabs.io under Settings, API keys, then open `.env` in this
folder and paste it after `ELEVENLABS_API_KEY=`." Do not ask for the key in the chat and do not read `.env`.

- `node tools/transcribe.mjs my-game` checks that each final file says the expected words and writes
  `processed/transcript-check.md`. Speech-to-text makes mistakes too, so treat differences as things to listen to.
- `node tools/convert-voice.mjs my-game --recorder Tom --voice <voice id> --consent` re-voices one person's lines in
  another voice while keeping their acting. Read the consent rules at the top of that file to the user first.

## 7. Changing CastCall itself

- `lib/core.mjs` is every request and every check; `lib/fs-store.mjs` and `lib/blob-store.mjs` are where files live;
  `public/` is the page (`index.html`, `app.css`, `app.js`, no build step, no libraries).
- Run `npm test` before and after any change. Add a test for what you change.
- Keep it small: no frameworks, no new dependencies without a reason the user agrees with.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| "No project yet" on the page | There is no `projects/<slug>/lines.json`, or it is not valid: run `node tools/check.mjs <slug>`. |
| The microphone button does nothing or errors | The page is not on `localhost` or `https`, or the browser blocked the microphone: allow it in the address bar. |
| "access code needed" online | The link's code was removed or mistyped: `node tools/codes.mjs add NAME` makes a new one. |
| `push.mjs` answers 401 | `ADMIN_CODE` in `.env` differs from the Vercel project's: run `node tools/setup.mjs vercel-env`, then deploy again. |
| `push.mjs` answers 500 | The Blob store is not connected to the Vercel project, or the account is over its storage limit. |
| A take is refused as "too large" online | Takes are limited to 40 seconds online. Split the line, or record it locally. |
| Processed lines are cut too early or late | A noisy room. Ask for a new room tone, or try `--denoise 20`. |
