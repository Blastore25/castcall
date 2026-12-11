---
name: castcall-online
description: Put the CastCall recorder online on the user's own Vercel account so a remote cast can record from a link: deploy, send the script, make each person's personal link and the owner link, set what the cast may see and record, and optionally get a Discord or Slack message when someone records. Use when the user's cast is not at their computer, or asks about links, codes, sharing or notifications.
---

# Put the recorder online for a remote cast

Before anything else, read the rules in `AGENTS.md` at the top of the CastCall folder: they apply to every step here.
Run every command from the CastCall folder. `my-game` stands for the project's folder name under `projects/`.

The project must exist first (`castcall-setup`).

Ask first. Explain: it needs a free Vercel account, takes are limited to 40 seconds each online, and Vercel's free
plan has monthly storage and usage limits (a few thousand takes is fine; check their current numbers). If the script
has a speech that takes longer than 40 seconds to say, tell the user it must be split or recorded locally.

Run every command below from inside the CastCall folder, never from the game's folder: `vercel link` makes a Vercel
project out of whatever folder it is run in.

```bash
npx vercel login                                             # the USER does this in their own terminal
npx vercel link --yes                                        # creates a new Vercel project for this folder
npx vercel blob create-store castcall --access private --yes # a private store, connected to the project
node tools/setup.mjs                                         # writes .env with a random ADMIN_CODE (never shown)
node tools/setup.mjs vercel-env                              # copies ADMIN_CODE to the Vercel project, without showing it
npx vercel deploy --prod --yes                               # prints the address
```

Then:

1. `node tools/setup.mjs url https://<the address>` writes the address into `.env` for you. Do not open `.env` to do it.
2. `node tools/push.mjs my-game` sends the script and settings. Run it again after every change to them. It never
   uploads recordings: takes recorded on this computer stay here, so the remote cast will not hear them under
   "Listen to the cast". Once there is a remote cast, have everyone record online, the owner too (with the owner link).
3. `node tools/codes.mjs my-game add Maria Tom` gives each person their own code. The name (letters, digits, `_`) is the
   name their takes are filed under, so use the names in `cast` and `suggest`. A person can listen to everyone's
   chosen takes but can only record, choose and delete under their own name. A code opens only the project it was
   made for: someone in two of the user's games gets one link per game.
4. Tell the user to run `node tools/codes.mjs my-game` themselves to see each person's link, and to send each link privately.
   Also tell them to run `node tools/codes.mjs owner` for their own owner link, and never to share that one. With it
   they can do steps 3 and 4 in the page instead ("Cast and links settings"): add a person, choose who plays which character,
   make each person's link and copy it. The page keeps showing the links it made, in that browser only; a link made
   with `codes.mjs` shows there as "made somewhere else". Neither command is for you to run:
   their output is codes.
5. Check it. Without a code the recorder must refuse:
   `curl -s -o /dev/null -w '%{http_code}' 'https://<the address>/api/index?op=projects'` must print `401` (the page
   itself loads for anyone and then asks for the code). With the admin code it must answer:
   `node tools/pull.mjs my-game` must end with "Nobody has recorded yet".
6. The script, the codes and the takes live in the store, not in the deployment: deploying again or pushing the
   script again does not cancel anyone's link or lose a take.

`npx vercel link` also adds two lines to `.gitignore` and writes `.env.local`; both are expected. Leave
`"framework": null` in `vercel.json`: without it Vercel takes `server.mjs` (the local recorder) for the app and every
request fails with `FUNCTION_INVOCATION_FAILED`. These commands were last run end to end with Vercel CLI 68.9.

`node tools/codes.mjs my-game remove Tom` shuts one person out. If a command above fails because Vercel's CLI has changed,
read `npx vercel <command> --help` rather than guessing, and never work around a failure by making the store public.

## What the owner can do in the page

With the owner link, "Cast and links settings" lists everyone in the cast with their personal link, and lets the owner add a person, make or cancel a link, remove a person (cancels their link, deletes their recordings online and frees their characters; takes already pulled stay on the owner's computer), choose who plays which character, and set what the cast can see and record (the whole script or only their scenes; any character or only their own: `access` in `project.json`, described in the `castcall-setup` skill). The owner is never limited: they can record any line under any name. What they change there wins over the files (see the rules in `AGENTS.md`).

## A message when someone records (optional)

The user makes an "incoming webhook" in their own Discord or Slack
channel and pastes its address after `NOTIFY_WEBHOOK=` in `.env` themselves (it is a secret: do not ask for it in
the chat). Then run `node tools/setup.mjs vercel-env` and `npx vercel deploy --prod --yes`. The channel gets a
message each time a person starts a recording session (their first take, or the first after 30 minutes without one)
and one when they have recorded every line of the characters suggested for them. It works online only, not for the
recorder on this computer. Without a webhook, ask the user how often they want you to run `sync.mjs`.

## Next

When people have recorded, use the `castcall-sync` skill to bring the audio home.
