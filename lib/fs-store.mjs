// The store for your own computer: plain files under one folder (normally projects/).
import { mkdir, readFile, writeFile, rm, readdir, stat } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';

export function fsStore(root) {
  root = resolve(root);
  const at = key => { const f = resolve(root, key); if (!f.startsWith(root + sep)) throw new Error('bad path'); return f; };
  const dirs = async d => (await readdir(d, { withFileTypes: true }).catch(() => [])).filter(e => e.isDirectory()).map(e => e.name).sort();
  const isFile = f => stat(f).then(s => s.isFile(), () => false);
  return {
    read: key => readFile(at(key)).catch(e => { if (e.code === 'ENOENT') return null; throw e; }),
    async write(key, data) { const f = at(key); await mkdir(dirname(f), { recursive: true }); await writeFile(f, data); },
    remove: key => rm(at(key), { force: true }),
    async projects() { const out = []; for (const d of await dirs(root)) if (await isFile(at(d + '/lines.json'))) out.push(d); return out; },
    async recorders(p) { const out = []; for (const d of await dirs(at(p + '/recordings'))) if (await isFile(at(`${p}/recordings/${d}/index.json`))) out.push(d); return out; },
    async noteProject() {}, async noteRecorder() {}, async forgetRecorder() {},      // folders are the list here
  };
}
