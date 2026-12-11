---
name: castcall-setup
description: Set up CastCall for a game that has a script: turn the game's dialogue into a CastCall project (lines.json and project.json), run the recorder on this computer and check it. Use when the user asks to set up CastCall, add voice recording to their game, or change the script, cast or settings of a project.
---

# Set up CastCall from a game's script

Before anything else, read the rules in `AGENTS.md` at the top of the CastCall folder: they apply to every step here.
Run every command from the CastCall folder. `my-game` stands for the project's folder name under `projects/`.

If the game has no script yet, use the `castcall-write-script` skill first (`.claude/skills/castcall-write-script/SKILL.md`).

## Make a project from the game's script

A project is a folder `projects/<slug>/` (`<slug>`: lowercase letters, digits and `-`) with two files.
Look at `projects/skybreak-example/` first.

## `lines.json`: the script

A list with one object per line, in the order the lines happen in the game.

| Field | Required | What it is |
|---|---|---|
| `id` | yes | Unique, 1-40 characters of `A-Z a-z 0-9 _`, case-sensitive. It becomes the file name of the audio. **Use the id or asset name the game already uses for the line** so the audio drops straight in. Where the game has none, make one as `<character>_<section>_<number>` (`guard_ch1_01`) in the style of the ids the game does have. |
| `character` | yes | The speaker's name as the cast should see it, written the same way on every line (`Maren`, not `MAREN` on one line and `Old Maren` on another). Lines are grouped by this, and `suggest` and `voice_change` in `project.json` must match it exactly. |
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

## `project.json`: the settings

```json
{
  "name": "My Game",
  "tagline": "One sentence the cast sees when choosing the project.",
  "cast": ["Maria", "Tom"],
  "suggest": { "Gate Guard": "Tom" },
  "theme": { "accent": "#7ad7f0", "background": "#101820" }
}
```

- `cast`: the names offered under "Recording as" (letters, digits, `_`). On this computer, and online with the owner link, a name
  can be added on the page; a personal link records under its own name only.
- `suggest`: which cast member each character was written for. The key must be the `character` text of `lines.json`, exactly. That person sees the character first, and when two
  people record the same line, theirs is the one used. Every name must be in `cast`. One person can be suggested
  for several characters. **Ask the user who the cast are (including the name for the user's own takes) and who
  plays whom; do not guess.** Until they answer, leave `suggest` empty.
- `access`: optional, what a person with a personal link may do online. `"script": "scenes"` shows them only the
  sections their characters speak in (script, recordings and context); the default `"all"` shows the whole script.
  `"record": "assigned"` lets them record only the characters given to them in `suggest`; the default `"any"` lets them
  record any character. The owner is never limited, and can change both in the page under "Cast and links settings". It only
  matters online: leave it out for a recording on this computer, and ask the user which they want when you put the
  recorder online; with `"scenes"` or `"assigned"`, a person with no character in `suggest` sees or records nothing.
- `voice_change`: optional, and only after the user asked for it. See the `castcall-voice-change` skill.
- `theme`: optional. `accent` is the highlighter and button colour, `background` the booth colour. Use the game's
  own colours; pick an accent that is clearly visible on the background. The script page itself stays paper-white.
  If the game has no colours you can find, leave `theme` out: the default look is fine.

## How to convert, by what the game has

- **A spreadsheet or localisation table** (CSV, TSV, or JSON list of rows):
  `node tools/import.mjs dialogue.csv my-game --name "My Game"`. It recognises common column names; map others with
  `--map line=EnglishText,character=NPC,section=Quest`. Then add `scene` and `direction` by hand where the source has none,
  and fill in `tagline`, `cast` and `suggest` in the `project.json` it made (it leaves them empty).
- **Anything else** (a screenplay, a design document, dialogue in code, engine assets such as dialogue trees or
  string tables): read it and write `lines.json` yourself, usually with a short throwaway script. Keep the game's
  own ids. When converting a script that exists, do not invent or reword lines: every `line` must be the source's words. Stage directions written next to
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

## Run it on this computer

```bash
node server.mjs          # then open http://localhost:8765   (another port: node server.mjs 9000)
```

Run it from the CastCall folder, in the background if you need to keep working, and stop it when the user is done.
If it fails with `EADDRINUSE`, another program has that port: use another one, and do not trust answers from 8765.

Check it before you tell the user it works. With a browser tool: open the page and see that the project's name is
at the top (the first line appears only after the four setup steps, which need a microphone). Without one:
`curl 'http://localhost:<the port you started it on>/api/index?op=open&project=my-game'` must return the project and its lines.
The page talks to that one address, `/api/index?op=...`; `lib/core.mjs` is the full list of what it accepts.
A take can be up to 10 minutes long on this computer (40 seconds online).
Takes are saved under `projects/<slug>/recordings/<Name>/takes/` as `<line id>_takeNN_YYMMDD-HHMM.wav`. The time in the
name is the clock time of wherever that person is recording; `index.json` next to the folder keeps each take's time in
UTC (`time`) and that person's distance from UTC in minutes (`tz`).

On this computer the page's "Cast and links settings" view (add a person, who plays whom, what the cast may see and record)
writes straight into `project.json`. Read the file again before you edit it after the user has had the page open. The server listens on this computer only. To let
other people record, use the online version: browsers refuse the microphone on plain `http://` addresses.

## Next

Tell the user what is possible from here, and let them choose: record on this computer now; put the recorder online for a remote cast (`castcall-online`); and, once lines are recorded, get the audio into the game (`castcall-sync`). Mention once that two optional steps exist, both with their own ElevenLabs account: a voice change (`castcall-voice-change`: the same performance in another voice) and a check that the recorded words match the script (`castcall-check-words`). Set none of it up unless they say yes.
