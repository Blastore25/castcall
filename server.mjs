#!/usr/bin/env node
// CastCall on your own computer:  node server.mjs [port]   then open http://localhost:8765
// Serves public/ and the same API as the online version, with projects/ as the store. It listens on this computer
// only (127.0.0.1): browsers allow the microphone on localhost, and nobody else on the network can reach it.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { make } from './lib/core.mjs';
import { fsStore } from './lib/fs-store.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const TYPES = { html: 'text/html; charset=utf-8', txt: 'text/plain; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };

export function start(port = 8765, root = here + 'projects', options = { mode: 'local' }) {      // the tests pass other options
  const app = make(fsStore(root), options);
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://localhost');
    let r;
    if (u.pathname === '/api/index') {
      const chunks = []; for await (const c of req) chunks.push(c);
      r = await app(new Request(u, { method: req.method, headers: req.headers, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined }));
    } else {
      const name = u.pathname === '/' ? 'index.html' : u.pathname.slice(1), type = TYPES[name.split('.').pop()];
      const file = type && /^[a-z0-9.-]+$/.test(name) ? await readFile(here + 'public/' + name).catch(() => null) : null;
      r = file ? new Response(file, { headers: { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' } }) : new Response('not found', { status: 404 });
    }
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
  });
  return new Promise(ok => server.listen(port, '127.0.0.1', () => ok(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = +process.argv[2] || 8765; await start(port);
  console.log(`CastCall: http://localhost:${port}   (projects in ${here}projects)`);
}
