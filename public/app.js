// CastCall recorder page. Talks to /api/index (the same on your computer and online). No libraries.
// Everything that comes from a script or from another person is put on the page as text, never as HTML.
'use strict';
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
let CFG = {}, ST = { takes: {}, kept: {}, proposals: {} }, LINES = [], OTH = {}, PROJECT = '', view = [], cur = 0, step = 0;
let ctx, node, gainNode, srcNode, micTurn = Promise.resolve(), recAt = 0, stream, analyser, chunks = [], recording = false, toning = false, toneDone = false, takePeak = 0, firstAt = -1, pos = 0, player = new Audio(), playing = '', seeking = false, stopTimer;
const mem = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } };
// the access code (and the admin code) arrive in the link as  #code=...  ; they are remembered on this device and
// taken out of the address bar at once. The part after # is never sent to a server.
new URLSearchParams(location.hash.slice(1)).forEach((v, k) => { if (k === 'code' || k === 'admin') mem(k, v); });
if (location.hash) history.replaceState(null, '', location.pathname + location.search);
// a link pasted into a tab that already shows the recorder only changes the part after #, which loads nothing: load the page again so the link is taken in
addEventListener('hashchange', () => { if (/(^#|&)(code|admin)=/.test(location.hash)) location.reload(); });
const slug = s => s.trim().replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
const nice = n => n.replaceAll('_', ' ');
const who = () => $('who').value === '+' ? '' : $('who').value;
const pmem = (k, v) => mem(PROJECT + ':' + k, v);      // remembered per project

async function api(op, p = {}, o = {}) {
  const r = await fetch('/api/index?' + new URLSearchParams({ op, project: PROJECT, recorder: who(), ...p }),
    { method: o.body === undefined ? 'GET' : 'POST', body: o.body, headers: { 'x-code': mem('code') || '', 'x-admin': mem('admin') || '', 'content-type': 'application/octet-stream' } });
  if (r.status === 401) { $('gate').hidden = false; $('codeIn').focus(); throw new Error('access code needed'); }
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'error ' + r.status);
  return o.raw ? r.blob() : r.json();
}

// ---- start: which project, then its script
async function start() {
  const all = await api('projects'); $('gate').hidden = true;
  const want = new URLSearchParams(location.search).get('project') || mem('project'), list = all.projects;
  $('switch').hidden = list.length < 2; $('switch').onclick = () => choose(list);
  if (!list.length) { $('lineTxt').textContent = all.mode === 'local' ? 'No project yet. Add one under projects/ (see AGENTS.md and the castcall-setup skill), then reload this page.' : 'No project has been sent to this recorder yet.'; return; }
  const found = list.find(p => p.slug === want) || (list.length === 1 && list[0]);
  if (found) await openProject(found.slug); else choose(list);
}
function choose(list) {
  $('pickList').replaceChildren(...list.map(p => { const b = el('button'); b.type = 'button'; b.append(el('strong', '', p.name), el('small', '', p.tagline || '')); b.onclick = () => { $('pick').hidden = true; openProject(p.slug).catch(fail); }; return b; }));
  $('pick').hidden = false;
}
async function openProject(s) {
  PROJECT = s; mem('project', s); const u = new URL(location); u.searchParams.set('project', s); history.replaceState(null, '', u);
  CFG = await api('open'); LINES = CFG.lines; view = []; cur = 0; toneDone = false;
  const pj = CFG.project, th = pj.theme || {}, root = document.documentElement.style;
  document.title = pj.name + ' · CastCall'; $('pname').textContent = pj.name;
  if (th.background) root.setProperty('--booth', th.background); else root.removeProperty('--booth');
  if (th.accent) { root.setProperty('--marker', th.accent); const [r, g, b] = [1, 3, 5].map(i => parseInt(th.accent.slice(i, i + 2), 16)); root.setProperty('--on-marker', r * 0.299 + g * 0.587 + b * 0.114 > 140 ? '#1b1a17' : '#ffffff'); }
  else { root.removeProperty('--marker'); root.removeProperty('--on-marker'); }
  fillWho(mem('who'));
  charList(); if ([...$('char').options].some(o => o.value === pmem('char'))) $('char').value = pmem('char');
  $('auto').checked = mem('auto') === '1';
  $('badge').textContent = (CFG.mode === 'cloud' ? 'Online: takes upload by themselves.' : 'Takes are saved on this computer.') + (CFG.admin && CFG.mode === 'cloud' ? ' Owner link: you can choose and delete anyone’s takes.' : '');
  SEEN = pmem('seen') || ''; lsLabel(); if (CFG.admin) api('everyone').then(a => { ALL = a; lsLabel(); }).catch(() => {});
  if ($('listen').hidden) setup(1); else loadAll();
}
function fillWho(keep) {
  if (CFG.me) return $('who').replaceChildren(new Option(nice(CFG.me), CFG.me));      // a personal link records under its own name only
  $('who').replaceChildren(new Option('Choose…', ''), ...CFG.cast.map(n => new Option(nice(n), n)), new Option('Someone else…', '+')); if (CFG.cast.includes(keep)) $('who').value = keep;
}
// once a person is chosen, the characters suggested for them are listed first and marked
function charList() {
  const was = $('char').value, me = who(), sg = CFG.project.suggest || {}, count = new Map();
  for (const l of LINES) count.set(l.character, (count.get(l.character) || 0) + 1);
  const only = !!CFG.me && (CFG.project.access || {}).record === 'assigned';      // the owner lets the cast record their own characters only
  const chars = [...count.keys()].filter(c => !only || sg[c] === me).sort((a, b) => (sg[b] === me && !!me) - (sg[a] === me && !!me));
  if (only) return $('char').replaceChildren(new Option(chars.length ? 'Choose…' : 'No character has been given to you yet', ''), ...chars.map(c => new Option(`${c} (${count.get(c)} lines)`, 'c:' + c))), $('char').value = was, undefined;
  $('char').replaceChildren(new Option('Choose…', ''), ...chars.map(c => new Option(`${me && sg[c] === me ? '★ ' : ''}${c} (${count.get(c)} lines)${me && sg[c] === me ? ', suggested for you' : ''}`, 'c:' + c)), new Option(`All characters (${LINES.length} lines)`, '*'));
  $('char').value = was;
}

// ---- first-run steps: one thing at a time, nothing else usable until it is done. Choosing an option moves on by itself,
// and a step whose answer is already known (remembered from last time, or fixed by a personal link) is skipped.
const STEPS = [null,
  ['fWho', 'Who is recording?', 'Choose your name. If it is not in the list, pick “Someone else…” and type it. Your takes are filed under this name.'],
  ['fChar', 'Whose lines do you want to record?', 'Pick a character to see only their lines, or “All characters” to record anything.'],
  ['fMic', 'Switch your microphone on', 'Press the button. Your browser will ask for permission: choose Allow. Then check the right microphone is selected.'],
  ['fTone', 'Record your room', 'Press “Record room tone” and stay completely silent for 4 seconds. This is used later to remove your room’s background noise.']];
function setup(n) {
  step = n; document.querySelectorAll('.spot').forEach(e => e.classList.remove('spot')); $('coachErr').textContent = '';
  if (n === 1 && who()) { chose(); return setup(2); }
  if (n === 2 && $('char').value) { pmem('char', $('char').value); return setup(3); }
  if (n === 3 && stream) return setup(4);      // already done earlier: skip, never wait for it again
  if (n === 4 && toneDone) return setup(5);
  if (n > 4) { document.body.classList.remove('setup'); refresh().catch(fail); $('meterTxt').textContent = 'All set. Read the line, press Record, act it, press Stop.'; return; }
  document.body.classList.add('setup'); const [id, t, sub] = STEPS[n]; $(id).classList.add('spot'); $(id).scrollIntoView({ block: 'nearest' });
  if (!view.length) { $('lineTxt').textContent = 'Finish the four steps above to start recording.'; for (const i of ['slug', 'scene', 'speaker', 'direction', 'when']) $(i).textContent = ''; }
  $('coachN').textContent = `Step ${n} of 4`; $('coachT').textContent = t; $('coachSub').textContent = sub;
}
async function chose() { mem('who', who()); ST = await api('state').catch(() => ST); showTone(); }      // this person's record, for the room tone they already have
$('who').onchange = () => { charList(); $('whoNew').hidden = $('who').value !== '+'; if ($('who').value === '+') $('whoNew').focus(); if (!who()) return;
  if (step === 1) return setup(1); if (step > 4) { mem('who', who()); refresh().catch(fail); } else chose(); };
$('whoNew').onchange = () => { const n = slug($('whoNew').value); if (!n) return; if (![...$('who').options].some(o => o.value === n)) $('who').insertBefore(new Option(n.replaceAll('_', ' '), n), $('who').lastChild); $('who').value = n; $('whoNew').hidden = true; $('who').onchange(); };
$('char').onchange = () => { if (!$('char').value) return; if (step === 2) return setup(2); pmem('char', $('char').value); if (step > 4) refresh().catch(fail); };

// ---- the list and the script page
const text = l => ST.proposals[l.id] || l.line, takes = l => ST.takes[l.id] || [];
const fail = e => { if (e.message !== 'access code needed') $('msg').textContent = 'Problem: ' + e.message; };
async function refresh(keepId) {
  if (!who()) return; ST = await api('state'); if (!keepId) OTH = await api('others').catch(() => OTH); keepId = keepId || (view[cur] && view[cur].id);
  const g = $('char').value, mine = LINES.filter(l => g === '*' || 'c:' + l.character === g);
  view = mine.filter(l => !($('todo').checked && takes(l).length && l.id !== keepId));
  const done = mine.filter(l => takes(l).length).length;
  $('progress').textContent = `${who().replaceAll('_', ' ')}: ${done} of ${mine.length} lines recorded` + (done === mine.length && mine.length ? '. All done!' : ''); $('pfill').style.width = (mine.length ? done / mine.length * 100 : 0) + '%';
  cur = Math.max(0, view.findIndex(l => l.id === keepId)); renderList(); show(); showTone();
}
function showTone() {
  const t = $('toneTxt'), d = ST.tone_db, none = d === null || d === undefined; if (toning) return;
  t.textContent = none ? 'Not recorded yet' : `${d.toFixed(0)} dB: ` + (d < -60 ? 'very quiet room' : d < -50 ? 'quiet room' : d < -40 ? 'some background noise' : 'noisy room. Try to find and stop the noise');
  t.className = none ? 'warn' : d < -50 ? 'good' : d < -40 ? 'warn' : 'poor'; $('toneBtn').textContent = none ? 'Record room tone' : 'Record room tone again';
}
function renderList() {
  const out = []; let sec = null;
  view.forEach((l, i) => {
    if ((l.section || '') !== sec) { sec = l.section || ''; if (sec) out.push(el('h4', '', sec)); }
    const b = el('button', (takes(l).length ? 'done ' : '') + (i === cur ? 'cur' : '')); b.type = 'button';
    b.append(el('span', 'dot'), el('span', 'c', l.character), el('span', 't', text(l)));
    b.onclick = () => { if (recording) return; cur = i; document.body.classList.remove('drawer'); renderList(); show(); }; out.push(b);
  });
  $('list').replaceChildren(...(out.length ? out : [el('h4', '', 'Nothing left to record here.')]));
  const c = $('list').querySelector('.cur'); if (c) c.scrollIntoView({ block: 'nearest' });
}
// a line spoken just before or after yours, with a button to hear it if someone has recorded it
function near(j, l) {
  const o = LINES[j]; if (!o || (o.section || '') !== (l.section || '')) return [];
  const out = [el('b', '', o.character), el('span', '', o.line)], rec = OTH[o.id] || (ST.kept[o.id] && { recorder: who(), take: ST.kept[o.id] });
  if (rec) { const b = el('button', 'small', '▶ Hear it (' + rec.recorder.replaceAll('_', ' ') + ')'); b.type = 'button'; b.onclick = () => { if (!recording) playAudio({ what: 'take', take: rec.take, recorder: rec.recorder }, o.character + ', recorded by ' + rec.recorder.replaceAll('_', ' ')); }; out.push(b); }
  return out;
}
function show() {
  const l = view[cur]; $('msg').textContent = ''; draw(null); resetPlayer(l && ST.kept[l.id]); $('edit').hidden = true; $('editBtn').hidden = !l; $('resetBtn').hidden = !(l && ST.proposals[l.id]);
  if (!l) { $('pace').hidden = true; $('lineTxt').textContent = $('char').value ? 'Nothing left to record here.' : ''; for (const i of ['slug', 'scene', 'speaker', 'direction', 'when', 'orig']) $(i).textContent = ''; $('before').replaceChildren(); $('after').replaceChildren(); $('takes').replaceChildren(); $('keyFlag').hidden = $('mineFlag').hidden = true; return; }
  const tk = takes(l), kept = ST.kept[l.id], k = LINES.indexOf(l);
  $('slug').textContent = l.section || ''; $('scene').textContent = l.scene || '';
  $('before').replaceChildren(...near(k - 1, l)); $('after').replaceChildren(...near(k + 1, l));
  $('speaker').textContent = l.character; $('lineTxt').textContent = text(l); $('line').className = text(l).length > 420 ? 'longer' : text(l).length > 170 ? 'long' : '';      // long speeches are set smaller so they fit the page
  $('direction').replaceChildren(...(l.intensity ? [el('span', 'stress', `Intensity ${l.intensity}/10`)] : []), ...(l.direction ? ['(' + l.direction + ')'] : []));
  $('keyFlag').hidden = !l.key; $('mineFlag').hidden = !ST.proposals[l.id]; $('orig').textContent = ST.proposals[l.id] ? 'Script: ' + l.line : '';
  $('when').textContent = l.when ? 'When it plays: ' + l.when : '';
  const tg = target(l), kt = tk.find(t => t.take === kept); $('pace').hidden = !tg;
  if (tg) { $('tgt').textContent = 'Aim for ' + tg.toFixed(1) + ' s'; $('tgtNote').textContent = (ST.proposals[l.id] ? 'Estimated for your wording. ' : '') + 'First word to last. Finish inside the green zone.';
    if (kt && kt.secs) pace(kt.secs, tg, `Your take: ${kt.secs.toFixed(1)} s, ${verdict(kt.secs, tg)}`); else pace(0, tg, ''); }
  $('play').disabled = !tk.length;
  $('takes').replaceChildren(...(tk.length ? tk.map(t => takeRow(l, t, t.take === kept)) : [el('p', '', 'None yet. The newest take is the one that gets used, unless you choose another.')]));
}
function takeRow(l, t, isKept) {
  const d = el('div', 'take' + (isKept ? ' kept' : '')), changed = t.text && t.text !== l.line, n = t.take.match(/_take(\d+)_/);
  const btn = (label, cls, fn) => { const b = el('button', 'small ' + cls, label); b.type = 'button'; b.onclick = fn; d.append(b); return b; };
  d.append(el('span', 'nm', 'Take ' + (n ? +n[1] : '?') + (isKept ? ' ✓ used' : '')));
  btn('Play', '', () => playAudio({ what: 'take', take: t.take }, t.take));
  if (!isKept) btn('Use this one', '', () => act('keep', { id: l.id, take: t.take }));
  { const del = btn('Delete', 'danger', () => { if (del.dataset.sure) return act('delete', { id: l.id, take: t.take }); del.dataset.sure = 1; del.textContent = 'Really delete?'; setTimeout(() => { delete del.dataset.sure; del.textContent = 'Delete'; }, 3000); }); }
  if (changed) d.append(el('span', 'tag', 'new wording'));
  d.append(el('small', '', [new Date(t.time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }), t.secs ? t.secs.toFixed(1) + ' s' : '', changed ? 'said: “' + t.text + '”' : ''].filter(Boolean).join(', ')));
  return d;
}
async function act(op, p) { playing = ''; try { ST = await api(op, p, { body: p.body || '' }); await refresh(p.id); } catch (e) { fail(e); } }
// ---- proposing a different wording
$('editBtn').onclick = () => { const l = view[cur]; $('editTxt').value = text(l); $('edit').hidden = false; $('editBtn').hidden = $('resetBtn').hidden = true; $('editReset').hidden = !ST.proposals[l.id]; $('editTxt').focus(); };
$('editCancel').onclick = show;
$('editSave').onclick = () => { const l = view[cur], t = $('editTxt').value.trim(); act('propose', { id: l.id, body: JSON.stringify({ text: t === l.line ? '' : t }) }); };
$('editReset').onclick = $('resetBtn').onclick = () => act('propose', { id: view[cur].id, body: JSON.stringify({ text: '' }) });

// ---- time objective: how long the line should take from the first word to the last (lines.json "target"; for a
// proposed wording it is scaled by the number of words). The bar is 150% of the target wide, the mark is the target,
// and the green zone is 7.5% either side of it.
const words = t => t.trim().split(/\s+/).length, target = l => !l.target ? 0 : ST.proposals[l.id] ? Math.max(0.5, Math.round(l.target * words(text(l)) / words(l.line) * 10) / 10) : l.target;
const verdict = (s, t) => { const r = s / t; return Math.abs(r - 1) <= 0.075 ? 'in time' : Math.round(Math.abs(r - 1) * 100) + '% ' + (r > 1 ? 'slower' : 'faster') + ' than the target'; };
function pace(s, t, label) { $('paceFill').style.width = Math.min(100, s / t / 1.5 * 100) + '%'; $('paceFill').style.background = s > t * 1.075 ? 'var(--tally)' : s >= t * 0.925 ? 'var(--ok)' : 'var(--marker)'; $('paceTxt').textContent = label; }
function spoken(all, rate) { let p = 0; for (const v of all) { const a = Math.abs(v); if (a > p) p = a; } const th = Math.max(p * 0.1, 0.01); let a = 0, b = all.length - 1; while (a < b && Math.abs(all[a]) < th) a++; while (b > a && Math.abs(all[b]) < th) b--; return (b - a) / rate; }

// ---- playback
const mmss = t => isFinite(t) ? Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0') : '0:00';
async function playAudio(p, label) {
  const key = JSON.stringify(p) + who();
  if (key === playing && player.src) { player.paused ? player.play() : player.pause(); return; }
  try { player.pause(); const a = new Audio(URL.createObjectURL(await api('audio', p, { raw: true }))); player = a; playing = key;
    $('plName').textContent = label; $('plBtn').disabled = $('plSeek').disabled = false;
    const tick = () => { if (player !== a) return; $('plBtn').textContent = a.paused ? '▶' : '❚❚'; $('plTime').textContent = mmss(a.currentTime) + ' / ' + mmss(a.duration); if (!seeking) $('plSeek').value = a.duration ? a.currentTime / a.duration * 1000 : 0; };
    ['timeupdate', 'play', 'pause', 'ended', 'loadedmetadata'].forEach(ev => a.addEventListener(ev, tick)); await a.play();
    return true;
  } catch (e) { $('msg').textContent = $('lsMsg').textContent = 'Could not play: ' + e.message; } }
$('plBtn').onclick = () => { if (player.src) player.paused ? player.play() : player.pause(); else $('play').click(); };
// on every change of line the player lets go of what it was playing, so ▶ can only ever play the line on screen
function resetPlayer(kept) {
  player.pause(); player = new Audio(); playing = ''; seeking = false;
  $('plBtn').textContent = '▶'; $('plBtn').disabled = !kept; $('plSeek').value = 0; $('plSeek').disabled = true; $('plTime').textContent = '0:00 / 0:00';
  $('plName').textContent = kept ? 'Your take of this line' : 'No take of this line yet';
}
$('plSeek').oninput = () => { seeking = true; if (player.duration) $('plTime').textContent = mmss($('plSeek').value / 1000 * player.duration) + ' / ' + mmss(player.duration); };
$('plSeek').onchange = () => { if (player.duration) player.currentTime = $('plSeek').value / 1000 * player.duration; seeking = false; };

// ---- Listen: the whole script in order with everyone's chosen takes, to hear how the scenes sound together.
// With the owner link (or on your own computer) every take is listed, and any of them can be chosen or deleted.
let ALL = {}, seq = 0, sel = null, nowId = '', SEEN = '', LINKED = [], HASHES = {}, VIEW = '';      // VIEW: '' recording, 'listen', or 'cast' (the owner's cast and links)
// the owner sees which takes arrived since they last opened this view (remembered in this browser, per project)
const fresh = r => Object.values(ALL[r].takes || {}).flat().filter(t => t.time > SEEN).length;
function lsLabel() { const n = VIEW !== 'listen' && SEEN ? Object.keys(ALL).reduce((a, r) => a + fresh(r), 0) : 0;
  $('listenBtn').textContent = VIEW === 'listen' ? 'Back to recording' : 'Listen to the cast' + (n ? ` (${n} new)` : '');
  $('castBtn').textContent = VIEW === 'cast' ? 'Back to recording' : 'Cast and links settings'; $('castBtn').hidden = !CFG.admin; }
const best = l => { const rs = Object.keys(ALL).filter(r => ALL[r].kept[l.id]), sg = (CFG.project.suggest || {})[l.character]; return rs.includes(sg) ? sg : rs[0]; };      // whose take plays for a line
function mark(id) { nowId = id; document.querySelectorAll('#lsPage .ll').forEach(d => { d.classList.toggle('on', d.dataset.id === id); if (id && d.dataset.id === id) d.scrollIntoView({ block: 'nearest' }); }); }
function stopSeq() { seq++; player.pause(); mark(''); }
async function hear(l, rec, take, then) {
  const my = ++seq; mark(l.id); playing = '';
  if (!await playAudio({ what: 'take', take, recorder: rec }, l.character + ', recorded by ' + nice(rec)) || seq !== my) return;
  player.addEventListener('ended', () => { if (seq !== my) return; if (then) then(); else mark(''); }, { once: true });
}
function playFrom(list, i) { for (; i < list.length; i++) { const l = list[i], r = best(l); if (r) return hear(l, r, ALL[r].kept[l.id], () => playFrom(list, i + 1)); } mark(''); }
const linked = o => { LINKED = o.people; HASHES = o.hashes || {}; };
async function loadAll() { const msg = $(VIEW === 'cast' ? 'pplMsg' : 'lsMsg'); try { msg.textContent = ''; ALL = await api('everyone'); if (CFG.admin && CFG.mode === 'cloud') linked(await api('people')); renderListen(); if (VIEW === 'listen') pmem('seen', new Date().toISOString()); } catch (e) { if (e.message !== 'access code needed') msg.textContent = 'Problem: ' + e.message; } }
async function owner(op) { const s = sel; sel = null; stopSeq(); try { await api(op, { recorder: s.rec, id: s.id, take: s.take }, { body: '' }); } catch (e) { $('lsMsg').textContent = 'Problem: ' + e.message; } await loadAll(); }
function renderListen() {
  const people = Object.keys(ALL), voiced = LINES.filter(best).length, out = [], btn = (cls, label, fn) => { const b = el('button', cls, label); b.type = 'button'; b.onclick = fn; return b; }; let sec = null;
  const news = SEEN ? people.filter(fresh).map(r => `${nice(r)} ${fresh(r)}`) : [];
  $('lsSum').textContent = `${voiced} of ${LINES.length} lines have a recording` + (voiced < LINES.length ? `, ${LINES.length - voiced} still to record.` : '. The script is complete.') + (news.length ? ` New takes since you last looked: ${news.join(', ')}.` : '');
  $('lsOwner').hidden = !CFG.admin; if (CFG.admin) renderPeople();
  $('lsWho').replaceChildren(...people.map(r => el('span', '', `${nice(r)}: ${Object.keys(ALL[r].kept).length} lines`))); $('lsAll').disabled = !voiced;
  for (const l of LINES.filter(l => !$('lsOnly').checked || best(l))) {
    if ((l.section || '') !== sec) { sec = l.section || ''; const h = el('div', 'lsec'), part = LINES.filter(x => (x.section || '') === sec);
      h.append(el('p', 'slug', sec || 'Lines')); if (l.scene) h.append(el('p', 'sc', l.scene)); if (part.some(best)) h.append(btn('small', '▶ Play the recordings of this part', () => playFrom(part, 0))); out.push(h); }
    const d = el('div', 'll' + (best(l) ? '' : ' none')), row = el('div', 'row'); d.dataset.id = l.id; d.append(el('b', '', l.character), el('p', '', l.line));
    for (const r of people) { const k = ALL[r].kept[l.id], tk = !k ? [] : CFG.admin ? ALL[r].takes[l.id] || [] : [{ take: k }];
      for (const t of tk) row.append(btn('small' + (sel && sel.rec === r && sel.take === t.take ? ' sel' : ''), '▶ ' + nice(r) + (tk.length > 1 ? ', take ' + +t.take.match(/_take(\d+)_/)[1] + (t.take === k ? ' ✓' : '') : '') + (SEEN && t.time > SEEN ? ' · new' : ''),
        () => { sel = { rec: r, id: l.id, take: t.take, kept: t.take === k }; renderListen(); hear(l, r, t.take); })); }
    if (!row.childNodes.length) row.append(el('small', '', 'Not recorded yet'));
    d.append(row);
    if (CFG.admin && sel && sel.id === l.id) { const a = el('div', 'row own'); a.append(el('small', '', `${nice(sel.rec)}, take ${+sel.take.match(/_take(\d+)_/)[1]}${sel.kept ? ' (the one used)' : ''}:`));
      if (!sel.kept) a.append(btn('small', 'Use this one', () => owner('keep')));
      const del = btn('small danger', 'Delete', () => { if (del.dataset.sure) return owner('delete'); del.dataset.sure = 1; del.textContent = 'Really delete?'; setTimeout(() => { delete del.dataset.sure; del.textContent = 'Delete'; }, 3000); }); a.append(del); d.append(a); }
    out.push(d);
  }
  $('lsPage').replaceChildren(...out); mark(nowId);
}
function openView(v) { if (!PROJECT || recording || toning) return; stopSeq(); sel = null; if (VIEW === 'listen') SEEN = pmem('seen') || ''; VIEW = VIEW === v ? '' : v;
  $('listen').hidden = !VIEW; document.body.classList.toggle('listening', !!VIEW); document.body.classList.toggle('casting', VIEW === 'cast'); lsLabel();
  if (VIEW) loadAll(); else if (step > 4) refresh().catch(fail); }
$('listenBtn').onclick = () => openView('listen'); $('castBtn').onclick = () => openView('cast');

// ---- the owner's "Cast and links settings" view: who the cast are, each person's link, and who plays whom.
// A link's code is made here in the browser and the server is only sent its SHA-256. This browser remembers the codes it
// made (per project), so their links stay on show here; a link made anywhere else cannot be shown, only replaced.
const links = () => { try { return JSON.parse(pmem('links')) || {}; } catch (e) { return {}; } }, keepLink = (name, v) => { const o = links(); if (v) o[name] = v; else delete o[name]; pmem('links', JSON.stringify(o)); };
const twice = (b, fn, sure = 'Really?') => { const t = b.textContent; b.onclick = () => { if (b.dataset.sure) return fn(); b.dataset.sure = 1; b.textContent = sure; setTimeout(() => { delete b.dataset.sure; b.textContent = t; }, 3000); }; return b; };
const pplFail = e => { if (e.message !== 'access code needed') $('pplMsg').textContent = 'Problem: ' + e.message; };
async function saveProject(change) {
  const pj = structuredClone(CFG.project); pj.cast = pj.cast || []; pj.suggest = pj.suggest || {}; change(pj); $('pplMsg').textContent = '';
  await api('put', { file: 'project.json' }, { body: JSON.stringify(pj) }); const o = await api('open'); CFG.project = o.project; CFG.cast = o.cast; fillWho(who()); charList(); renderPeople();
}
// takes the person out of the project: their link stops working, their recordings are deleted, and their characters are free again
async function removePerson(n, has) {
  if (has) { linked(await api('removecode', {}, { body: JSON.stringify({ name: n }) })); keepLink(n); }
  if (ALL[n]) await api('purge', { recorder: n }, { body: '' });
  await saveProject(pj => { pj.cast = pj.cast.filter(x => x !== n); for (const c in pj.suggest) if (pj.suggest[c] === n) delete pj.suggest[c]; }); await loadAll();
}
async function makeLink(name) {
  let code = ''; while (code.length < 14) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < 248 && code.length < 14) code += 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31];
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)))].map(b => b.toString(16).padStart(2, '0')).join('');
  linked(await api('addcode', {}, { body: JSON.stringify({ name, hash }) })); keepLink(name, { code, hash });
  if (!(CFG.project.cast || []).includes(name)) await saveProject(pj => pj.cast.push(name)); else renderPeople();
}
function renderPeople() {
  const names = [...new Set([...CFG.cast, ...LINKED, ...Object.keys(ALL)])], sg = CFG.project.suggest || {}, cloud = CFG.mode === 'cloud', known = links(), btn = (label, fn, cls = 'small') => { const b = el('button', cls, label); b.type = 'button'; b.onclick = fn; return b; };
  $('pplList').replaceChildren(...names.map(n => {
    const d = el('div', 'pp'), mine = LINES.filter(l => sg[l.character] === n), kept = (ALL[n] || {}).kept || {}, last = Object.values((ALL[n] || {}).takes || {}).flat().reduce((m, t) => t.time > m ? t.time : m, '');
    d.append(el('strong', '', nice(n)), el('span', '', (mine.length ? `${mine.filter(l => kept[l.id]).length} of ${mine.length} of their lines recorded` : `${Object.keys(kept).length} lines recorded`) + (last ? ', last take ' + new Date(last).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '') + (cloud && !LINKED.includes(n) ? '. No link yet.' : '.')));
    const k = known[n], has = LINKED.includes(n), shown = has && k && k.hash === HASHES[n];
    if (shown) { const row = el('div', 'lk'), i = el('input'), c = btn('Copy link', () => copy(i, c), 'go small'); i.readOnly = true; i.value = `${location.origin}/?project=${PROJECT}#code=${k.code}`; i.setAttribute('aria-label', nice(n) + '’s personal link'); row.append(i, c); d.append(row); }
    else if (cloud && has) d.append(el('p', '', 'Their link was made somewhere else, so it cannot be shown here. Make a new link to have it here; the one they have then stops working.'));
    if (cloud && has) d.append(twice(btn('Make a new link', null), () => makeLink(n).catch(pplFail))); else if (cloud) d.append(btn('Make a link', () => makeLink(n).catch(pplFail)));
    if (cloud && has) d.append(twice(btn('Cancel their link', null, 'small danger'), async () => { try { linked(await api('removecode', {}, { body: JSON.stringify({ name: n }) })); keepLink(n); renderPeople(); } catch (e) { pplFail(e); } }));
    const nt = Object.values((ALL[n] || {}).takes || {}).flat().length;
    d.append(twice(btn('Remove ' + nice(n), null, 'small danger'), () => removePerson(n, cloud && has).catch(pplFail), nt ? `Really? Deletes their ${nt} take${nt > 1 ? 's' : ''}` : 'Really?'));
    return d; }), ...(cloud ? [] : [el('p', '', 'Personal links are for the online version. On this computer, each person picks their name under “Recording as”.')]));
  const acc = CFG.project.access || {}; $('accScript').value = acc.script || 'all'; $('accRecord').value = acc.record || 'any';
  $('pplHow').textContent = cloud ? 'Everyone in the cast, each with their personal link. Send each link privately to that person only. A link stays on show in this browser, where it was made.' : 'Everyone in the cast and who plays which character.';
  $('pplChars').replaceChildren(...[...new Set(LINES.map(l => l.character))].map(c => {
    const lab = el('label', 'pc'), s = el('select'); s.append(new Option('Nobody yet', ''), ...names.map(n => new Option(nice(n), n))); s.value = names.includes(sg[c]) ? sg[c] : '';
    s.onchange = () => saveProject(pj => { if (s.value) { pj.suggest[c] = s.value; if (!pj.cast.includes(s.value)) pj.cast.push(s.value); } else delete pj.suggest[c]; }).catch(pplFail);
    lab.append(el('span', '', `${c} (${LINES.filter(l => l.character === c).length} lines)`), s); return lab; }));
}
for (const [id, k] of [['accScript', 'script'], ['accRecord', 'record']]) $(id).onchange = () => saveProject(pj => { pj.access = { ...pj.access, [k]: $(id).value }; }).catch(pplFail);
$('pplAdd').onclick = () => { const n = slug($('pplName').value); if (!n) return; $('pplName').value = ''; if (CFG.cast.includes(n)) return renderPeople(); saveProject(pj => pj.cast.push(n)).catch(pplFail); };
const copy = async (input, b) => { try { await navigator.clipboard.writeText(input.value); const t = b.textContent; b.textContent = 'Copied'; setTimeout(() => { b.textContent = t; }, 1500); } catch (e) { input.select(); $('pplMsg').textContent = 'Could not copy by itself: the link is selected, press Ctrl+C.'; } };
$('lsAll').onclick = () => playFrom(LINES, 0); $('lsStop').onclick = stopSeq; $('lsFresh').onclick = loadAll; $('lsOnly').onchange = renderListen;

// ---- arranging the screen (wide screens only). The list of lines, the script page and the recording tools are three
// areas. Drag an area's ⠿ handle onto the left or right edge of another area to stand beside it, or onto its top or
// bottom half to share its column. Drag the edge between two columns to change a width, and the edge between two
// stacked areas to change a height. The settings bar can be dragged to the bottom and back. Everything also works
// with the arrow keys on a focused handle or edge, and the arrangement is remembered in this browser.
const WIDE = matchMedia('(min-width: 1250px)'), PANES = ['side', 'stage', 'tools'], COLW = { side: '19rem', tools: '26rem' };
const fresh0 = () => ({ cols: [['side'], ['stage'], ['tools']], bar: 'top', w: {}, f: {} });
let LAY = fresh0(), dragging = '';
try { const l = JSON.parse(mem('layout')), num = (o, lo, hi) => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => PANES.includes(k) && Number.isFinite(v) && v >= lo && v <= hi));
  if (Array.isArray(l.cols) && l.cols.every(Array.isArray) && l.cols.flat().sort().join() === 'side,stage,tools' && l.cols.every(c => c.length) && ['top', 'bottom'].includes(l.bar)) LAY = { cols: l.cols, bar: l.bar, w: num(l.w, 180, 900), f: num(l.f, 0.05, 20) }; } catch (e) {}
const keepLay = () => mem('layout', JSON.stringify(LAY));
// puts every area on body's grid. Rows: one line wherever any column is divided, so columns can be split differently.
function place() {
  const b = document.body, wide = WIDE.matches, std = JSON.stringify(LAY) === JSON.stringify(fresh0());
  $('layReset').hidden = std || !wide; b.classList.toggle('barlow', wide && LAY.bar === 'bottom');
  if (!wide) { for (const k of ['grid-template-areas', 'grid-template-rows', 'grid-template-columns', '--row']) b.style.removeProperty(k); for (const e of [$('bar'), $('coach'), ...PANES.map($)]) e.style.gridArea = ''; return; }
  const r4 = v => Math.round(v * 1e4) / 1e4, spans = {}, cuts = new Set([0, 1]);
  for (const c of LAY.cols) { const t = c.reduce((a, p) => a + (LAY.f[p] || 1), 0); let at = 0; for (const p of c) { const end = r4(at + (LAY.f[p] || 1) / t); spans[p] = [r4(at), p === c.at(-1) ? 1 : end]; cuts.add(spans[p][1]); at = end; } }
  const lines = [...cuts].sort((x, y) => x - y), tracks = lines.slice(1).map((v, i) => `minmax(0, ${r4(v - lines[i])}fr)`).join(' '), off = LAY.bar === 'top' ? 3 : 2, n = lines.length - 1;
  b.style.gridTemplateAreas = 'none'; b.style.gridTemplateRows = LAY.bar === 'top' ? `auto auto ${tracks}` : `auto ${tracks} auto`;
  b.style.gridTemplateColumns = LAY.cols.map(c => c.includes('stage') ? 'minmax(22rem, 1fr)' : LAY.w[c[0]] ? LAY.w[c[0]] + 'px' : COLW[c[0]]).join(' ');
  $('bar').style.gridArea = `${LAY.bar === 'top' ? 1 : off + n} / 1 / auto / -1`; $('coach').style.gridArea = `${LAY.bar === 'top' ? 2 : 1} / 1 / auto / -1`; b.style.setProperty('--row', `${off} / ${off + n}`);
  LAY.cols.forEach((c, ci) => c.forEach(p => { $(p).style.gridArea = `${off + lines.indexOf(spans[p][0])} / ${ci + 1} / ${off + lines.indexOf(spans[p][1])} / ${ci + 2}`; }));
  for (const z of document.querySelectorAll('.sizer')) z.style.gridArea = z.dataset.above ? $(z.dataset.above).style.gridArea : `${off} / ${+z.dataset.col + 1} / ${off + n} / ${+z.dataset.col + 2}`;
}
// rebuilds the draggable edges for the current arrangement, then places everything
function arrange() {
  document.querySelectorAll('.sizer').forEach(z => z.remove()); const stageCol = LAY.cols.findIndex(c => c.includes('stage'));
  const edge = (cls, label, data, onDrag, onKey, onReset) => { const z = el('div', 'sizer ' + cls); Object.assign(z.dataset, data); z.tabIndex = 0; z.setAttribute('role', 'separator'); z.setAttribute('aria-label', label); z.title = label + ': drag, or use the arrow keys. Double-click to put it back.';
    z.onpointerdown = e => { const move = onDrag(e); z.setPointerCapture(e.pointerId); z.classList.add('on'); e.preventDefault(); z.onpointermove = m => { move(m); place(); }; z.onpointerup = z.onpointercancel = () => { z.onpointermove = null; z.classList.remove('on'); keepLay(); }; };
    z.onkeydown = e => { if (!onKey(e.key)) return; e.preventDefault(); e.stopPropagation(); place(); keepLay(); }; z.ondblclick = () => { onReset(); place(); keepLay(); }; document.body.append(z); };
  LAY.cols.forEach((c, ci) => {
    if (ci !== stageCol) { const dir = ci > stageCol ? -1 : 1, others = () => LAY.cols.reduce((a, o, oi) => a + (oi !== ci && oi !== stageCol ? $(o[0]).offsetWidth : 0), 0);
      const set = w => { for (const p of c) LAY.w[p] = Math.round(Math.max(180, Math.min(w, innerWidth - others() - 352, 900))); };
      edge(dir < 0 ? 'left' : '', 'Width of this column', { col: ci }, e => { const x0 = e.clientX, w0 = $(c[0]).offsetWidth; return m => set(w0 + (m.clientX - x0) * dir); },
        k => { const d = { ArrowLeft: -16, ArrowRight: 16 }[k]; if (d) set($(c[0]).offsetWidth + d * dir); return d; }, () => { for (const p of c) delete LAY.w[p]; }); }
    c.slice(0, -1).forEach((p, i) => { const q = c[i + 1], set = ha => { const hp = $(p).offsetHeight, hq = $(q).offsetHeight, t = (LAY.f[p] || 1) + (LAY.f[q] || 1), h = Math.max(110, Math.min(ha, hp + hq - 110)); LAY.f[p] = t * h / (hp + hq); LAY.f[q] = t - LAY.f[p]; };
      edge('h', 'Height of these two areas', { above: p }, e => { const y0 = e.clientY, h0 = $(p).offsetHeight; return m => set(h0 + m.clientY - y0); },
        k => { const d = { ArrowUp: -16, ArrowDown: 16 }[k]; if (d) set($(p).offsetHeight + d); return d; }, () => { const t = (LAY.f[p] || 1) + (LAY.f[q] || 1); LAY.f[p] = LAY.f[q] = t / 2; }); });
  });
  place();
}
// moves an area next to another one: 'left' / 'right' = a column of its own beside it, 'above' / 'below' = sharing its column
function move(pane, target, where) {
  if (pane === 'bar') LAY.bar = where; else { if (pane === target) return;
    LAY.cols = LAY.cols.map(c => c.filter(p => p !== pane)).filter(c => c.length); const ci = LAY.cols.findIndex(c => c.includes(target)), ri = LAY.cols[ci].indexOf(target);
    if (where === 'left' || where === 'right') LAY.cols.splice(ci + (where === 'right'), 0, [pane]); else LAY.cols[ci].splice(ri + (where === 'below'), 0, pane); }
  keepLay(); arrange();
}
const landing = e => { const t = dragging && dragging !== 'bar' ? e.target.closest('#side, #stage, #tools') : null; if (!t || t.id === dragging) return null;
  const r = t.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height; return [t, x < 0.25 ? 'left' : x > 0.75 ? 'right' : y < 0.5 ? 'above' : 'below']; };
const unmark = () => PANES.forEach(p => $(p).classList.remove('to-left', 'to-right', 'to-above', 'to-below'));
document.querySelectorAll('.grip').forEach(g => { const pane = g.dataset.pane;
  g.ondragstart = e => { dragging = pane; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', pane); e.dataTransfer.setDragImage($(pane), 30, 20); };
  g.ondragend = () => { dragging = ''; unmark(); };
  g.onkeydown = e => { const ci = LAY.cols.findIndex(c => c.includes(pane)), col = LAY.cols[ci] || [], ri = col.indexOf(pane), side = { ArrowLeft: -1, ArrowRight: 1 }[e.key], up = { ArrowUp: -1, ArrowDown: 1 }[e.key];
    if (pane === 'bar' && up) move('bar', '', up > 0 ? 'bottom' : 'top');
    else if (pane !== 'bar' && side && col.length > 1) move(pane, col[ri ? 0 : 1], side < 0 ? 'left' : 'right');      // out of a shared column, into its own
    else if (pane !== 'bar' && side && LAY.cols[ci + side]) move(pane, LAY.cols[ci + side][0], side < 0 ? 'left' : 'right');      // past the neighbouring column
    else if (pane !== 'bar' && up && col[ri + up]) move(pane, col[ri + up], up < 0 ? 'above' : 'below');      // up or down inside a shared column
    else if (pane !== 'bar' && up && col.length === 1 && LAY.cols.length > 1) move(pane, (LAY.cols[ci - 1] || LAY.cols[ci + 1]).at(up < 0 ? 0 : -1), up < 0 ? 'above' : 'below');      // join the neighbouring column
    else return; e.preventDefault(); e.stopPropagation(); g.focus(); }; });
document.addEventListener('dragover', e => { if (!dragging) return; e.preventDefault(); unmark(); const l = landing(e); if (l) l[0].classList.add('to-' + l[1]); });
document.addEventListener('drop', e => { if (!dragging) return; e.preventDefault(); unmark(); const l = landing(e); if (dragging === 'bar') move('bar', '', e.clientY > innerHeight / 2 ? 'bottom' : 'top'); else if (l) move(dragging, l[0].id, l[1]); });
$('layReset').onclick = () => { LAY = fresh0(); keepLay(); arrange(); };
WIDE.addEventListener('change', arrange); arrange();

// ---- microphone: raw 48 kHz mono, with the browser's own echo, noise and gain processing switched off
async function mics() {
  const d = (await navigator.mediaDevices.enumerateDevices()).filter(x => x.kind === 'audioinput'), was = $('mic').value || mem('mic');
  $('mic').replaceChildren(...d.map((x, i) => new Option(x.label || 'Microphone ' + (i + 1), x.deviceId)));
  if (d.some(x => x.deviceId === was)) $('mic').value = was;
}
// one at a time: a second call (the menu changing while the button's call is still opening the microphone) waits for the first
const openMic = () => (micTurn = micTurn.catch(() => {}).then(openMicNow));
async function openMicNow() {
  if (!navigator.mediaDevices) throw new Error('this page has no access to a microphone (it needs https, or localhost)');
  // take the previous microphone fully out first. Left connected, its capture keeps running on a stopped stream and adds blocks of silence to every take.
  if (stream) stream.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null;
  if (node) { node.port.onmessage = null; srcNode.disconnect(); gainNode.disconnect(); node.disconnect(); node = null; }
  const want = $('mic').value || mem('mic') || '', ask = id => navigator.mediaDevices.getUserMedia({ audio: { deviceId: id ? { exact: id } : undefined, channelCount: 1, sampleRate: 48000, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  try { stream = await ask(want); } catch (e) { if (!want || !['OverconstrainedError', 'NotFoundError'].includes(e.name)) throw e; stream = await ask(''); }      // the microphone used last time is gone: use the default one
  if (!ctx) { ctx = new AudioContext({ sampleRate: 48000 });
    const src = `registerProcessor('cap', class extends AudioWorkletProcessor { process(i) { if (i[0][0]) this.port.postMessage(i[0][0].slice()); return true; } })`;
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([src], { type: 'application/javascript' }))); }
  if (node) node.disconnect();
  srcNode = ctx.createMediaStreamSource(stream); node = new AudioWorkletNode(ctx, 'cap'); analyser = ctx.createAnalyser(); analyser.fftSize = 2048;
  gainNode = ctx.createGain(); setGain(); srcNode.connect(gainNode); gainNode.connect(node); gainNode.connect(analyser);
  node.port.onmessage = e => { if (recording || toning) { chunks.push(e.data); for (const v of e.data) { const a = Math.abs(v); if (a > takePeak) takePeak = a; if (a > 0.03 && firstAt < 0) firstAt = pos; pos++; } } };
  const track = stream.getAudioTracks()[0], real = track.getSettings().deviceId;
  await ctx.resume(); await mics(); if (real && [...$('mic').options].some(o => o.value === real)) $('mic').value = real;      // the menu shows the microphone that is really in use
  mem('mic', $('mic').value); meter(); $('micBtn').hidden = true;
  track.onended = () => { stream = null; $('micBtn').hidden = false; $('meterTxt').textContent = 'The microphone was disconnected. Plug it back in and switch it on again.'; $('meterTxt').className = 'clip'; if (recording) toggle(); };
  const got = track.getSettings(), fx = [got.echoCancellation && 'echo cancellation', got.noiseSuppression && 'noise suppression', got.autoGainControl && 'automatic gain'].filter(Boolean);
  $('meterTxt').textContent = fx.length ? `Microphone is on, but the browser is still applying ${fx.join(', ')} to it, which can make takes sound gated. Another tab or app using the microphone may be the cause: close it and switch the microphone on again.` : 'Microphone is on. Say a few words and watch the meter move.';
  $('meterTxt').className = fx.length ? 'clip' : ''; if (step === 3) setup(4);
}
function setGain() { const d = +$('gain').value; $('gainTxt').textContent = (d > 0 ? '+' : '') + d + ' dB'; if (gainNode) gainNode.gain.value = 10 ** (d / 20); mem('gain', d); }
$('gain').value = mem('gain') || 0; setGain(); $('gain').oninput = setGain;
// the browser's own error names: NotFoundError = it sees no microphone at all (so it never asks for permission); NotAllowedError = permission refused
const micFail = e => { (step <= 4 ? $('coachErr') : $('msg')).textContent = e.name === 'NotFoundError' ? 'Your browser cannot find a microphone on this device, so it did not ask for permission. Plug one in (or check that it is switched on in your sound settings), then press the button again.'
  : e.name === 'NotAllowedError' ? 'The microphone is blocked for this page. Click the icon at the left of the address bar, allow the microphone, then press the button again.'
  : 'Microphone problem: ' + e.message + '. Check your microphone and try again.'; };
$('micBtn').onclick = () => openMic().catch(micFail); $('mic').onchange = () => openMic().catch(micFail);
let hold = 0, raf;
function meter() {
  cancelAnimationFrame(raf); const buf = new Float32Array(analyser.fftSize);
  (function tick() { analyser.getFloatTimeDomainData(buf); let p = 0; for (const v of buf) p = Math.max(p, Math.abs(v));
    const db = 20 * Math.log10(Math.max(p, 1e-5)), w = Math.max(0, (db + 60) / 60 * 100); hold = Math.max(w, hold - 0.6);
    $('mfill').style.width = w + '%'; $('mfill').style.background = db > -1 ? 'var(--tally)' : db > -6 ? 'var(--marker)' : 'var(--ok)'; $('peak').style.left = hold + '%';
    if (recording) { $('meterTxt').textContent = `Recording… ${(chunks.length * 128 / ctx.sampleRate).toFixed(1)} s, peak ${(20 * Math.log10(Math.max(takePeak, 1e-5))).toFixed(1)} dB`; $('meterTxt').className = takePeak >= 0.99 ? 'clip' : '';
      const tg = target(view[cur]); if (tg) { const sp = firstAt < 0 ? 0 : (pos - firstAt) / ctx.sampleRate; pace(sp, tg, firstAt < 0 ? 'Start when you are ready: the clock starts with your first word.' : `${sp.toFixed(1)} s of ${tg.toFixed(1)} s`); } }
    raf = requestAnimationFrame(tick); })();
}
function wav(f32, rate) {      // 16-bit mono WAV
  const b = new DataView(new ArrayBuffer(44 + f32.length * 2)), s = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); b.setUint32(4, 36 + f32.length * 2, true); s(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); s(36, 'data'); b.setUint32(40, f32.length * 2, true);
  f32.forEach((v, i) => b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 32767, true)); return b.buffer;
}
// a working microphone never gives 30 ms of exact zeros: such a stretch inside a take means the browser lost the signal for a moment
const gaps = (x, rate) => { let a = 0, b = x.length - 1; while (a < x.length && x[a] === 0) a++; while (b > a && x[b] === 0) b--; let n = 0, run = 0; for (let i = a; i <= b; i++) { if (x[i] === 0) run++; else { if (run >= rate * 0.03) n++; run = 0; } } return a >= x.length ? -1 : n; };
// clipped before the browser: the loudest value is reached again and again in flat runs, below full scale because the computer turned it down afterwards
const flat = x => { let p = 0; for (const v of x) { const a = v < 0 ? -v : v; if (a > p) p = a; } if (p >= 0.99 || p < 0.02) return 0; const lim = p * 0.9995; let runs = 0, r = 0; for (const v of x) { if (v >= lim || v <= -lim) r++; else { if (r >= 3) runs++; r = 0; } } return runs >= 8 ? p : 0; };
const GAPS = 'the browser lost the microphone signal while recording. Record it again. If it keeps happening, close other tabs and apps that use the microphone, or close the browser completely and open it again.';
const gather = () => { const n = chunks.reduce((a, c) => a + c.length, 0), all = new Float32Array(n); let o = 0; chunks.forEach(c => { all.set(c, o); o += c.length; }); return all; };

// ---- room tone
$('toneBtn').onclick = async () => {
  if (recording || toning) return; const t = $('toneTxt');
  try { if (!stream) await openMic(); await ctx.resume(); player.pause(); chunks = []; takePeak = 0; toning = true; $('toneBtn').disabled = true; t.className = 'warn';
    for (let s = 4; s > 0; s--) { t.textContent = `Stay silent… ${s}`; await new Promise(r => setTimeout(r, 1000)); }
    const all = gather(); toning = false; if (gaps(all, ctx.sampleRate) > 0) throw new Error('the room tone has gaps: ' + GAPS); if (Math.abs(all.length / ctx.sampleRate - 4) > 0.4) throw new Error("the browser's audio did not keep time. Reload the page and record the room tone again"); let q = 0; for (const v of all) q += v * v; const db = 10 * Math.log10(Math.max(q / Math.max(all.length, 1), 1e-12));
    t.textContent = 'Saving…'; ST = await api('tone', { db: db.toFixed(1) }, { body: wav(all, ctx.sampleRate) }); toneDone = true; showTone(); if (step === 4) setup(5); else show();
  } catch (e) { toning = false; if (step <= 4) showTone(); (step <= 4 ? $('coachErr') : t).textContent = 'Problem: ' + e.message; }
  $('toneBtn').disabled = false;
};
// ---- recording a take
const recLook = on => { document.body.classList.toggle('recording', on); $('recTxt').textContent = on ? 'Stop' : 'Record'; };
async function toggle() {
  const l = view[cur]; if (!l || step <= 4 || toning || !$('edit').hidden) return;
  try {
    if (!recording) { if (!stream) await openMic(); await ctx.resume(); player.pause(); chunks = []; takePeak = 0; firstAt = -1; pos = 0; recAt = performance.now(); recording = true; recLook(true);
      stopTimer = setTimeout(() => { if (recording) toggle(); }, (CFG.max_seconds || 600) * 1000); return; }
    clearTimeout(stopTimer); recording = false; recLook(false); const wall = (performance.now() - recAt) / 1000;
    const all = gather(), db = 20 * Math.log10(Math.max(takePeak, 1e-5)), clipped = takePeak >= 0.99, secs = spoken(all, ctx.sampleRate), tg = target(l);
    if (all.length < ctx.sampleRate * 0.3) { $('msg').textContent = 'Too short, nothing saved.'; return; }
    $('meterTxt').textContent = 'Saving…'; playing = '';
    ST = await api('save', { id: l.id, character: l.character, text: text(l), peak: db.toFixed(1), secs: secs.toFixed(1), tz: -new Date().getTimezoneOffset() }, { body: wav(all, ctx.sampleRate) });
    const gp = gaps(all, ctx.sampleRate), got = all.length / ctx.sampleRate, off = Math.abs(got - wall) > Math.max(0.2, wall * 0.03), fl = off || gp ? 0 : flat(all);
    $('meterTxt').textContent = off ? `Saved, but the take is ${got.toFixed(1)} s long for ${wall.toFixed(1)} s of recording: the browser's audio did not keep time. Reload the page and record it again.` : gp < 0 ? 'Saved, but the take is completely silent: ' + GAPS : gp ? `Saved, but the take has ${gp} gap${gp > 1 ? 's' : ''}: ` + GAPS : fl ? `Saved, but the sound is clipped before it reaches the browser (it is cut flat at ${(20 * Math.log10(fl)).toFixed(1)} dB). Turn down the microphone's input level in your computer's sound settings, not here, and record it again.` : clipped ? 'Clipped (peak 0 dB): step back from the microphone or turn the gain down, and record it again.' : db < -24 ? `Saved, but it is quiet (peak ${db.toFixed(1)} dB): get closer or turn the gain up.` : `Saved. You spoke for ${secs.toFixed(1)} s${tg ? ' (' + verdict(secs, tg) + ')' : ''}, peak ${db.toFixed(1)} dB.`;
    $('meterTxt').className = clipped || gp || off || fl ? 'clip' : ''; await refresh(l.id); draw(all);
    if ($('auto').checked && !clipped && !gp && !off && !fl) go(1);
  } catch (e) { recording = false; recLook(false); $('msg').textContent = 'Problem: ' + e.message + '. The take was not saved.'; }
}
function draw(x) {
  const c = $('wave'), g = c.getContext('2d'), W = c.width, H = c.height, css = getComputedStyle(document.documentElement); g.clearRect(0, 0, W, H); if (!x) return;
  const n = Math.max(1, Math.floor(x.length / W)), ok = css.getPropertyValue('--marker'), bad = css.getPropertyValue('--tally');
  for (let i = 0; i < W; i++) { let p = 0; for (let k = i * n; k < (i + 1) * n && k < x.length; k++) p = Math.max(p, Math.abs(x[k]));
    g.fillStyle = p >= 0.99 ? bad : ok; g.fillRect(i, H / 2 - p * H / 2, 1, Math.max(1, p * H)); }
}
const go = d => { if (recording) return; const n = cur + d; if (n >= 0 && n < view.length) { cur = n; renderList(); show(); } };
$('rec').onclick = toggle; $('next').onclick = () => go(1); $('prev').onclick = () => go(-1);
$('play').onclick = () => { const l = view[cur]; if (l && ST.kept[l.id]) playAudio({ what: 'take', take: ST.kept[l.id] }, ST.kept[l.id]); };
$('todo').onchange = () => refresh().catch(fail); $('auto').onchange = () => mem('auto', $('auto').checked ? '1' : '0');
$('sideBtn').onclick = () => document.body.classList.toggle('drawer');
document.addEventListener('click', e => { if (document.body.classList.contains('drawer') && !$('side').contains(e.target) && e.target !== $('sideBtn')) document.body.classList.remove('drawer'); });
$('gateForm').onsubmit = e => { e.preventDefault(); mem('code', $('codeIn').value.trim()); $('codeErr').textContent = ''; start().catch(() => { $('codeErr').textContent = 'That code was not accepted.'; }); };
// ---- Help: with "Show help" on, pointing at (or tabbing to) any part of the page shows a short note on what it is for.
// Each entry: a selector, the start of the button's text when the selector alone is not enough, and the note.
const HELP = [
  ['#helpBtn', '', 'Switches these notes on and off.'],
  ['#switch', '', 'Go back to the list of projects and open another one.'],
  ['#fWho', '', 'Who is recording. Every take is saved under this name, so pick your own.'],
  ['#fChar', '', 'Which character’s lines are listed. Characters suggested for you come first.'],
  ['#micBtn', '', 'Asks the browser for your microphone. Nothing is recorded until you press Record.'],
  ['#fMic', '', 'The microphone used for recording. Choose another one here if you have several.'],
  ['#fGain', '', 'Makes the microphone louder or quieter before recording. Keep the meter out of the red.'],
  ['#fTone', '', 'Records a few seconds of your silent room. It is used later to clean hum and hiss from your takes.'],
  ['#listenBtn', '', 'Opens the whole script with everyone’s recordings, to hear how the scenes sound together.'],
  ['#castBtn', '', 'Owner only: the people in the cast, their personal links, who plays whom, and what the cast may see and record.'],
  ['#layReset', '', 'Puts every area back where it was before you moved or resized them.'],
  ['#badge', '', 'Where your takes are kept, and what your link lets you do.'],
  ['.grip', '', 'Drag to move this area next to, above or below another one. Arrow keys work too.'],
  ['.sizer', '', 'Drag to resize the areas on both sides. Double-click to put it back.'],
  ['#brand', '', 'The project you are recording for.'],
  ['#bar', '', 'Setup: who you are, which character, your microphone and its level.'],
  ['#coach', '', 'The next thing to do. It walks you through the four setup steps, then stays out of the way.'],
  ['#pbar, #progress', '', 'How many of the listed lines have a take.'],
  ['label:has(#todo)', '', 'Hides the lines you have already recorded.'],
  ['label:has(#auto)', '', 'Jumps to the next line by itself when a take is saved.'],
  ['#list button', '', 'A line of the script. Click to go to it. A green dot means it has a take.'],
  ['#side', '', 'All the lines for the chosen character, in story order.'],
  ['#before, #after', '', 'The lines just before and after yours, for context. “Hear it” plays the other person’s take if there is one.'],
  ['#direction', '', 'How the line should be delivered.'],
  ['#flags', '', 'Notes on this line: a key line must be said exactly as written; “Your wording” means you proposed a change.'],
  ['#cue', '', 'The line to record, with the character who says it and how to say it.'],
  ['#when', '', 'The moment in the game when this line is heard.'],
  ['#editBtn', '', 'Suggest other words for this line. The owner sees your wording next to the script’s.'],
  ['#resetBtn, #editReset', '', 'Drops your wording and goes back to the script’s.'],
  ['#editSave', '', 'Keeps your wording for this line and shows it as the text to record.'],
  ['#edit', '', 'Type the words you would rather say for this line.'],
  ['#page', '', 'The script page: the scene, the line to record and the lines around it.'],
  ['#prev', '', 'Previous line (← key).'],
  ['#next', '', 'Next line (→ or Enter).'],
  ['#rec', '', 'Starts recording; press again to stop (Space). The take is saved when you stop.'],
  ['#play', '', 'Plays the take chosen for this line (P).'],
  ['#meter, #meterTxt', '', 'How loud the microphone is right now. Green is good; red means too loud.'],
  ['#console', '', 'Recording controls and the microphone level.'],
  ['#pace', '', 'How long the line should take, first word to last. Finish inside the green zone.'],
  ['#wave', '', 'The shape of your last take: tall means loud, flat means silence.'],
  ['#pl', '', 'The player: play, pause and move through whatever is playing.'],
  ['#takes button', 'Play', 'Plays this take.'],
  ['#takes button', 'Use this one', 'Makes this the take that counts for the line.'],
  ['#takes button', 'Delete', 'Deletes this take for good. It asks once more first.'],
  ['#takes button', 'Really', 'Click again to delete this take for good.'],
  ['#takes', '', 'Every take of this line under your name. One is marked as the chosen one.'],
  ['#help', '', 'Short advice on level and room tone, and the keyboard keys.'],
  ['#deck', '', 'Your takes of this line, with the player.'],
  ['#lsAll', '', 'Plays every recorded line from the top, one after another, like a read-through.'],
  ['#lsStop', '', 'Stops the playback.'],
  ['#lsFresh', '', 'Looks for takes recorded since this view was opened.'],
  ['label:has(#lsOnly)', '', 'Hides the lines nobody has recorded yet.'],
  ['#lsSum, #lsWho', '', 'How much of the script is recorded, and by whom.'],
  ['#lsPage button', '▶ Play the recordings', 'Plays the recorded lines of this part in order.'],
  ['#lsPage button', '▶', 'Plays this person’s take of the line. A tick marks the chosen take.'],
  ['#lsPage button', 'Use this one', 'Makes the selected take the one that counts for this line.'],
  ['#lsPage button', 'Delete', 'Deletes the selected take for good. It asks once more first.'],
  ['#lsPage button', 'Really', 'Click again to delete the selected take for good.'],
  ['#lsPage', '', 'The whole script in story order, with the takes recorded for each line.'],
  ['#lsHead', '', 'Listen to the cast: play the script through with everyone’s recordings.'],
  ['.lk input', '', 'This person’s personal link. It opens the recorder as them, for this project only. Send it to them privately.'],
  ['#pplList button', 'Copy', 'Copies the link, ready to paste into a message to this person.'],
  ['#pplList button', 'Make a new link', 'Makes a fresh link for this person. The one they have stops working.'],
  ['#pplList button', 'Make a link', 'Makes this person’s personal link.'],
  ['#pplList button', 'Cancel their link', 'Shuts this person out: their link stops working. Their recordings stay.'],
  ['#pplList button', 'Remove', 'Takes this person out of the project: cancels their link, deletes their recordings and frees their characters.'],
  ['#pplList button', 'Really', 'Click again to go ahead. This cannot be undone.'],
  ['.pp', '', 'One person in the cast: how much they have recorded, and their link.'],
  ['#pplName, #pplAdd', '', 'Adds a person to the cast. Give them a link afterwards.'],
  ['#pplChars .pc', '', 'Who is asked to record this character. Their recorder opens on it, and their take is the one preferred.'],
  ['label:has(#accScript)', '', 'Whether the cast see and hear the whole script, or only the scenes their own characters are in.'],
  ['label:has(#accRecord)', '', 'Whether the cast may record any character, or only the ones given to them.'],
  ['#ppl', '', 'Cast and links settings: the people, their links, who plays whom, and what they may see and record.'],
];
let helped = null;
function helpAt(t) {
  let found = null;
  for (let n = t instanceof Element ? t : null; n && !found; n = n.parentElement) found = HELP.find(([s, starts]) => n.matches(s) && (!starts || n.textContent.trim().startsWith(starts))) && n;
  if (found === helped) return; if (helped) helped.classList.remove('helped'); helped = found; const tip = $('tip'); tip.hidden = !found; if (!found) return;
  found.classList.add('helped'); tip.textContent = HELP.find(([s, starts]) => found.matches(s) && (!starts || found.textContent.trim().startsWith(starts)))[2];
  const r = found.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight, below = Math.min(r.bottom, innerHeight) + 8;      // under the element, or above it when there is no room
  tip.style.left = Math.max(8, Math.min(Math.max(r.left, 0), innerWidth - w - 8)) + 'px'; tip.style.top = (below + h < innerHeight ? below : Math.max(8, Math.max(r.top, 0) - h - 8)) + 'px';
}
const helpOn = on => { mem('help', on ? '1' : ''); $('helpBtn').textContent = on ? 'Hide help' : 'Show help'; $('helpBtn').setAttribute('aria-pressed', on); if (!on) helpAt(null); };
$('helpBtn').onclick = () => helpOn(!mem('help')); helpOn(!!mem('help'));
for (const ev of ['mouseover', 'focusin']) document.addEventListener(ev, e => { if (mem('help')) helpAt(e.target); });
document.addEventListener('mouseleave', () => helpAt(null)); document.addEventListener('scroll', () => helpAt(null), true);

document.addEventListener('keydown', e => { if (['SELECT', 'INPUT', 'TEXTAREA'].includes(e.target.tagName) || step <= 4 || !$('listen').hidden || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'Space') { e.preventDefault(); toggle(); } else if (e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); go(1); }
  else if (e.key === 'ArrowLeft') go(-1); else if (e.key.toLowerCase() === 'p') $('play').click(); });
document.querySelectorAll('main button, #side button').forEach(b => b.addEventListener('keydown', e => { if (e.code === 'Space') e.preventDefault(); }));
start().catch(e => { if (e.message !== 'access code needed') $('lineTxt').textContent = 'Could not load: ' + e.message; });
