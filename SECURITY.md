# Security

## Reporting a problem

Please report security problems privately: on GitHub, open the **Security** tab of this repository and choose
**Report a vulnerability**. Do not open a public issue for something that could put people's recordings at risk.

## What CastCall protects, and how

**On your own computer** (`node server.mjs`) the recorder listens on `127.0.0.1` only, so other machines on your
network cannot reach it. There are no codes: whoever can use the computer can use the recorder.

**Online** (your own Vercel project):

- **Each person has their own access code.** The store keeps only the SHA-256 of each code (`_codes.json`), never the
  code. Removing a person stops their code within 30 seconds and affects nobody else. Codes are 14 characters from a
  31-character alphabet (about 69 bits).
- **The admin code** is a 32-character random value that `tools/setup.mjs` generates. It lives in your `.env` and in
  your Vercel project's environment variables, and nowhere else. It can upload scripts, set codes, delete anyone's
  takes and download everything. Codes are compared in constant time.
- **Codes travel in request headers**, not in web addresses, so they do not end up in server logs or browser history.
  The link you send a person carries the code after a `#`, which browsers never send to a server; the page stores it
  on that device and removes it from the address bar at once.
- **Recordings are private.** They sit in a private Vercel Blob store and are served only through the function,
  after the code check. Nothing is public and the page asks search engines not to index it.
- **Every input is checked**: project, person, line and take names against strict patterns, so no request can reach
  a file outside its project; uploads must be WAV files under the size limit; a take must belong to a line in the
  script; scripts and settings are validated before they are stored.
- **The page runs under a Content Security Policy** that allows scripts and styles only from the recorder itself,
  and everything that comes from a script or another person is shown as text, never as HTML.
- **The code that runs online is the code you deployed.** The admin code can change data (scripts, codes), never code.

## What it does not protect against

- **Guessing is not rate-limited.** The codes are long enough that guessing is not practical, but there is no
  lock-out. If you need one, put Vercel's firewall or Vercel Authentication in front of the project.
- **The owner link is the admin code in a link.** Whoever has it can do everything in the recorder. `tools/codes.mjs
  owner` prints it for you alone; open it on your own devices and send it to nobody. A browser that opened it
  remembers it until you clear that site's data.
- **A link made in the page stays in the browser that made it.** The code is made in your browser and only its
  fingerprint is sent, so the store never holds a usable link. That browser remembers the code (in its site data, next
  to your owner code) and keeps the link on show under "Cast and links settings". Any other device can only replace the link,
  not show it. Clearing the site's data removes the links from view; make new ones if needed. CastCall sends no email
  and stores no addresses.
- **A notification webhook address is a secret.** Anyone who has it can post in that channel. It lives in `.env` and
  in your Vercel project's settings. The messages contain a person's name and the project's name, nothing else.
- **A code opens one project.** It is refused for every other project on the same recorder, and the list of projects
  shows that person only theirs. Links made before this rule existed stop working: make new ones.
- **Anyone with a valid code can read the script and hear every chosen take of the project**, unless you limit the
  cast to their own scenes under "Cast and links settings" (the server then leaves the lines and recordings of the other scenes out of what it sends; they still see the
  names of the cast and of every character, and who plays whom). Give codes only to
  people you trust with both. A code records, chooses and deletes only under its own name, so someone who gets
  hold of another person's link can act as that person until you remove the code.
- **A code in a link is as safe as the place you send the link.** Send links privately, one person at a time.
- **Your Vercel account is the real key.** Whoever can sign in to it can read the store. Use two-factor sign-in.

## What leaves your computer

From your computer, nothing, unless you switch on an optional ElevenLabs step with your own key. (Online, a
notification webhook, if you set one, sends a person's name and the project's name to your Discord or Slack channel.) The voice change sends the processed
lines of the characters you listed to ElevenLabs, and the transcript check sends the final files. Their handling of
that audio is governed by your ElevenLabs account and its terms. No other script sends recordings anywhere except
to and from your own online recorder.

## Keeping secrets out of the repository

`.env`, `.castcall/` (the personal codes), recordings and your own projects are ignored by git. The scripts in
`tools/` never print your ElevenLabs key, and print the admin code and personal codes only as the links of
`tools/codes.mjs` (`owner`, and the list of a project's links), which are for you alone. If you fork CastCall, turn on GitHub secret scanning
and push protection for your fork.
