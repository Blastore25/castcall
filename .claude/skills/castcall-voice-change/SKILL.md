---
name: castcall-voice-change
description: Give a character another voice while keeping the actor's performance, with ElevenLabs speech-to-speech on the user's own account: consent, choosing a voice, trying it, switching it on in project.json, checking the cost first, and crediting it. Use when one person plays several characters, the user records every part themselves, a character needs a voice nobody in the cast has, or the user asks about changing, converting or re-voicing a voice.
---

# Voice change: the same performance in another voice

Before anything else, read the rules in `AGENTS.md` at the top of the CastCall folder: they apply to every step here.
Run every command from the CastCall folder. `my-game` stands for the project's folder name under `projects/`.

This is the user's choice and costs credits on the user's ElevenLabs account, except listing voices. Ask before each run that spends credits and say how many lines it covers.

To add the key, tell the user: "Create a key at elevenlabs.io under Settings, API keys, then open `.env` in this
folder and paste it after `ELEVENLABS_API_KEY=`." Do not ask for the key in the chat and do not read `.env`.
`node tools/voices.mjs` is a free way to check that the key works.

ElevenLabs speech-to-speech takes a recorded line and returns it in another voice, keeping the actor's timing and
emotion. Offer it when it would help: one person plays several characters, the user records every part themselves,
or a character needs a voice nobody in the cast has. Explain it in one or two sentences and let the user decide.

1. **Consent first.** Put these three points to the user, in these words, and go on only when they confirm all three.
   "Voice change: yes" is not enough.
   - The person who recorded these takes agreed to have their performance converted.
   - You have the right to use the target voice: your own, a licensed one, or a designed one. Never a real person's
     voice without their written permission.
   - You will say in the game's credits that AI voice conversion was used.
2. **Choose a voice.** `node tools/voices.mjs` lists the voices in the user's account as name, id and description
   (`node tools/voices.mjs gruff` filters). Offer a few by name that fit the character. If none fits, the user adds or
   designs one at elevenlabs.io in their own account; then run the list again. Never use a voice id from anywhere else.
   The user picks; if only one fits, say so and ask before using it.
3. **Try it on a few lines before deciding.**
   `node tools/convert-voice.mjs my-game --recorder Tom --character "Gate Guard" --voice <voice id> --consent`
   writes `processed/converted/<voice id>/<id>.wav` (run `process.mjs` first). It converts every recorded line of that
   character: tell the user how many lines that is before you run it, and have them listen. This folder is for trying
   out only; the game files are not touched. A second try-out with the same voice writes over the first, so copy
   the folder aside first if the user wants to compare two (for example with and without `--noise-removal`). **The try-out is paid for on its own:** these lines are converted, and
   charged, once more when you run it in step 5. Say so when you ask, and skip the try-out if the user
   would rather pay once.
4. **Switch it on** by adding this to `project.json` (the keys are the `character` text of `lines.json`, exactly):

   ```json
   "voice_change": { "consent": true, "voices": { "Gate Guard": "<voice id>", "Old Sailor": "<voice id>" } }
   ```

   If the changed voice garbles words (it happens with takes that have noise in them: no room tone recorded, or a
   noisy room), add `"noise_removal": true` next to `"consent"`. ElevenLabs then removes the background noise from
   each take before it changes the voice. Switching it on or off converts those lines again, which is charged again,
   so ask first. To hear the difference before deciding, run the try-out in step 3 with `--noise-removal`.

   Then run `node tools/check.mjs my-game`: it reports a wrong shape and any name in `voices` that is not a character
   of the script.
5. **Count, ask, then run.** In both commands below, repeat the options this project is processed with (for example
   `--breaths`): they are not remembered, and the voice is changed from the processed take, so decide on `--breaths`
   before the first conversion. `node tools/process.mjs my-game --no-convert` sends nothing and prints a line such as
   `2 lines waiting for a voice change (...)` among its output. Tell the user that number, and after their yes run
   `node tools/process.mjs my-game`. It prints `Changing the voice of N lines with ElevenLabs` with
   the line ids, converts them, and puts them in `processed/final/` in place of the recorded voice.
6. **Have the user listen before anything goes into the game.** Play them the changed files in `processed/final/`.
   Only then copy the files into the game (`castcall-sync` skill).
7. **Add the credit.** Add a line to the game's credits saying AI voice conversion was used and for which characters
   (the `voice` and `recorder` columns of `final/manifest.csv` say which lines and whose performance). If the game
   has no credits yet, tell the user it is still owed.

What to know afterwards:

- **It keeps itself up to date.** Every later `sync.mjs` or `process.mjs` run converts only lines whose chosen take
  is new or changed, so a line is paid for once. By switching it on, the user agreed to that for new takes of those
  characters; still say in your report how many lines were converted.
- **To convert a line again** although its take did not change (after adding `--breaths`, say): delete that line's
  file in `processed/voice-changed/` and process again. It is charged again, so ask first.
- **To see the cost before spending:** `node tools/process.mjs my-game --no-convert` sends nothing and prints how
  many lines are waiting. `sync.mjs my-game --no-convert` does the same after downloading, when it has something new to process. Do this first when many
  lines are waiting, tell the user the number, and run without the option after their yes.
- **What is where.** `processed/final/<id>.wav` is what the game gets: the changed voice for characters listed in
  `voices`, the recorded voice for everyone else. The actor's own processed file stays in `processed/<Name>/`, and
  the changed lines are kept in `processed/voice-changed/`. The `voice` column of `final/manifest.csv` holds the
  voice id of every changed line and `recorder` says whose performance it was: use both for the game's credits.
- **Changing your mind.** Another voice id converts that character's lines again (and costs again). Removing the
  character from `voices`, or the whole `voice_change` block, puts the recorded voice back at the next run, free.
- **If `"consent"` is missing or the key is not set,** nothing is sent; the run says so and `final/` holds the
  recorded voices.
- Shouts, whispers and laughs convert less reliably than plain speech; where one sounds wrong, ask the actor for a retake or leave that character
  unchanged.
- `voice_change` is part of `project.json`, which the online recorder also holds once you push. It contains voice
  ids, not the key.
