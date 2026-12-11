---
name: castcall-write-script
description: Write the voice lines for a game that has no script yet: find where the game needs voice, list the characters, draft the lines with the user and get their approval. Use before castcall-setup when the user wants voice but has no dialogue written.
---

# Write the lines when the game has no script

Before anything else, read the rules in `AGENTS.md` at the top of the CastCall folder: they apply to every step here.
Run every command from the CastCall folder. `my-game` stands for the project's folder name under `projects/`.

1. Find where the game wants voice: dialogue triggers, cutscenes, barks (combat shouts, pickups, idle chatter),
   UI or radio prompts, tutorial text shown without audio. List them with where each plays.
2. List the characters, with one line each on who they are and how they talk. Ask the user to correct it.
3. Draft the lines in a document in the game's repository, for example `docs/voice-script.md` (if there is no game
   folder yet, ask the user where to keep it; that document is
   the source of truth, not `lines.json`). A table with one row per line works well: id, character, line, where it
   plays, direction. Here you are the writer, so the "do not invent lines" rule of the `castcall-setup` skill does not apply, but stay
   inside what the game's files and the user tell you about the story. Keep lines short enough to say in one
   breath, write for the ear, and give each bark two or three variations (`_01`, `_02`); ask the user how the game
   should pick between them.
4. **Get the user's approval of the draft before anyone records**: they say yes in the conversation, or edit the
   document. If they are not there to answer, stop here and say what you are waiting for. Then write `lines.json`
   from the document yourself (see "Anything else" in the `castcall-setup` skill) and continue.

When the draft is approved, continue with the `castcall-setup` skill (`.claude/skills/castcall-setup/SKILL.md`).
