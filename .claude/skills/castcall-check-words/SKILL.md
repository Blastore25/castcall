---
name: castcall-check-words
description: Check that each recorded line says the words in the script, with ElevenLabs speech-to-text on the user's own account, so subtitles match the voice. Use after processing when the user wants the recordings checked against the script.
---

# Check the recorded words against the script

Before anything else, read the rules in `AGENTS.md` at the top of the CastCall folder: they apply to every step here.
Run every command from the CastCall folder. `my-game` stands for the project's folder name under `projects/`.

This costs credits on the user's ElevenLabs account. Ask first and say how many lines it covers (the number of rows in `processed/final/manifest.csv`).

To add the key, tell the user: "Create a key at elevenlabs.io under Settings, API keys, then open `.env` in this
folder and paste it after `ELEVENLABS_API_KEY=`." Do not ask for the key in the chat and do not read `.env`.
`node tools/voices.mjs` is a free way to check that the key works.

Run `castcall-sync` (or `node tools/process.mjs my-game`) first, then:

- `node tools/transcribe.mjs my-game` checks that each final file says the expected words and writes
  `processed/transcript-check.md`. Speech-to-text makes mistakes too, so treat differences as things to listen to.
