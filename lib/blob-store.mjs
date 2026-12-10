// The store for the online version: a private Vercel Blob store. Listing a Blob store is slow and counted against
// the account, so the project and recorder names are kept in two small list files instead.
import { put, get, del } from '@vercel/blob';

const A = { access: 'private' };
export function blobStore() {
  const read = async key => { const r = await get(key, { ...A, useCache: false }).catch(() => null); return r && r.statusCode === 200 ? Buffer.from(await new Response(r.stream).arrayBuffer()) : null; };
  const write = (key, data, contentType) => put(key, data, { ...A, allowOverwrite: true, addRandomSuffix: false, contentType });
  const list = async key => { const b = await read(key); return b ? JSON.parse(b.toString('utf8')) : []; };
  const add = async (key, name) => { const l = await list(key); if (!l.includes(name)) await write(key, JSON.stringify([...l, name]), 'application/json'); };
  return {
    read, write, remove: key => del(key).catch(() => {}),
    projects: () => list('_projects.json'), recorders: p => list(`${p}/recordings/_recorders.json`),
    noteProject: p => add('_projects.json', p), noteRecorder: (p, r) => add(`${p}/recordings/_recorders.json`, r),
    async forgetRecorder(p, r) { const k = `${p}/recordings/_recorders.json`; await write(k, JSON.stringify((await list(k)).filter(n => n !== r)), 'application/json'); },
  };
}
