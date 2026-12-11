// The online version: one Vercel Function. The recorder page itself is the static file public/index.html.
// Needs the ADMIN_CODE environment variable and a private Blob store connected to the project (see .claude/skills/castcall-online/SKILL.md).
// NOTIFY_WEBHOOK is optional: a Discord or Slack webhook address that gets a message when someone records.
import { make } from '../lib/core.mjs';
import { blobStore } from '../lib/blob-store.mjs';

// A Vercel Function accepts request bodies up to 4.5 MB: 40 seconds of 48 kHz mono 16-bit audio is 3.8 MB.
const app = make(blobStore(), { mode: 'cloud', adminCode: process.env.ADMIN_CODE || '', maxSeconds: 40, maxBytes: 4.4e6, notifyUrl: /^https:\/\//.test(process.env.NOTIFY_WEBHOOK || '') ? process.env.NOTIFY_WEBHOOK : '' });
export const GET = app, POST = app;
