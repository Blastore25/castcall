# CastCall

**A voice recorder for game dialogue.** Give it your script, send your cast a link, and get one clean,
game-ready audio file per line back.

![The recorder: a script page with the current line highlighted, and the record controls under it](docs/recorder.jpg)

CastCall shows an actor one line at a time, set like a page of a screenplay: the scene, the lines spoken just
before and after, the direction, and the line itself under a highlighter. They press Record, act it, and move on.
Every take is kept, the one they choose is the one you get, and a few scripts turn the chosen takes into files your
game can load.

It is built to be handed to a coding agent. The agent that works on your game reads your script, sets CastCall up
around it, and walks you through the rest.

## Start in one message

Clone this repository next to your game, then tell your agent:

> Set up CastCall for my game. The instructions are in `CastCall/AGENTS.md`. My script is at `<path to your script>`.

No script yet? Say so instead. The agent will find where your game needs voice, draft the lines with you, and only
then set up the recorder.

Prefer to do it by hand? It is three steps:

1. Make `projects/my-game/lines.json` and `project.json` (copy `projects/skybreak-example/` and edit, or run
   `node tools/import.mjs dialogue.csv my-game`).
2. `node server.mjs`
3. Open http://localhost:8765 and record.

You need Node.js 20 or newer. Nothing to install.

## How it works

```
your script ──► projects/my-game/lines.json ──► the recorder page ──► takes (WAV, untouched)
                                                  on your computer,          │
                                                  or online for your cast    ▼
your game  ◄── processed/final/<line id>.wav ◄── tools/process.mjs (clean, trim, level)
```

- **One project per game.** A project is a folder with the script (`lines.json`) and a few settings
  (`project.json`): its name, the cast, who each character is meant for, and its colours. Several projects can
  live side by side, and the recorder asks which one to open.
- **Record on your computer.** `node server.mjs` serves the recorder on `localhost`. Takes are saved as 48 kHz
  mono WAV files under the project, with the browser's own noise and gain processing switched off.
- **Or record online.** Deploy the same code to your own free Vercel account and give each cast member a personal
  link. Send it any way you like: a text, an email, a chat message. Their takes upload as they record.
- **Hear it as it comes in.** "Listen to the cast" on the same page shows the whole script in order, with a play
  button on every recorded line. With your owner link you see every take and can choose or delete any of them, and
  the page tells you which takes are new since you last looked.
- **Run the cast from the page.** With the owner link you can add a person, choose who plays which character, and
  make each person's link, ready to copy or to drop into an email. Each link is tied to one name, so you always
  know who recorded what.
- **Get told when someone records** (optional). Give CastCall the webhook address of your own Discord or Slack
  channel and it posts there when a person starts recording and when they have recorded all their lines.
- **Get the audio.** `node tools/sync.mjs my-game` says who recorded what since last time, downloads it and
  processes it in one go. Your agent can run it whenever you ask "anything new?".
- **Then process.** `node tools/process.mjs` removes each person's room noise using the few seconds of silence
  they recorded, trims every take to the speech, and brings all lines to the same loudness. `--radio` adds a
  two-way-radio version. You get `processed/final/<line id>.wav` plus a `manifest.csv`.

### For the person recording

Open the link you were sent. There is nothing to install and no account to make: it works in the browser of a
phone or a computer. The page walks you through the setup (pick your character, switch the microphone on, record a
few seconds of silence), then shows one line at a time. Press Record, say it, press Stop. Record a line as often as
you like and choose the take you prefer.

### What the cast gets

- The line in context: scene, direction, intensity, and what triggers it in the game.
- A button to hear the lines around theirs once someone has recorded them, and "Listen to the cast" to play whole
  scenes in order with everyone's chosen takes.
- A level meter that says when a take clipped or was too quiet, and a pace bar for lines that must fit a length.
- "Propose a different wording" when a line does not sit right in the mouth. You get a report of every change.
- It works on a phone.

### Optional, with your own ElevenLabs key

- `tools/transcribe.mjs` checks that each recorded line says the words in your script, so subtitles match.
- `tools/convert-voice.mjs` re-voices a performance in another voice while keeping the acting.

Neither is needed to record or process. Your key goes in `.env` on your computer and is never committed or shown.

## Your recordings, keys and codes stay yours

- CastCall has no server of its own and no account. Everything runs on your computer or in your own Vercel project.
- Online, each person has their own access code, which you can cancel on its own. A person can listen to everyone's
  chosen takes but can only record, choose and delete under their own name; you, the owner, can do it for anyone. The store holds only a
  fingerprint of each code, and recordings are in a private store that only the code-checked recorder can read.
- `.env`, personal codes, recordings and your own projects are ignored by git, so they cannot be committed by accident.

The details and the limits are in [SECURITY.md](SECURITY.md).

## Voices and consent

A recording of someone's voice is personal. Before you record, agree with each person how their takes may be used.
Before you convert or clone anything with AI: get the performer's agreement to that specifically, use only target
voices you have the right to use (never a real person's voice without their written permission), and say in your
credits where AI voice tools were used. `tools/convert-voice.mjs` will not run until you confirm this.

## Licence

MIT with the Commons Clause, in [LICENSE](LICENSE). In plain words:

- **Free to use, change and share**, including to make commercial games.
- **Everything you make with it is yours**: recordings, scripts, processed audio.
- **You may not sell CastCall itself**, or a hosted or supported version of it.

Because of that last point CastCall is "source-available" rather than "open source" in the strict sense.

## More

- [AGENTS.md](AGENTS.md): the full setup guide, written for coding agents and readable by people.
- `npm test` runs the tests (the audio ones need ffmpeg).
- CastCall began as the recorder for a game-jam shooter with a small remote cast and one weekend to record about
  150 lines. The example project is the opening of that script.
