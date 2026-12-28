{
const $ = i => document.getElementById(i), store = { get(k) { try { return JSON.parse(localStorage.getItem('coloring-' + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem('coloring-' + k, JSON.stringify(v)); } catch {} } };
const COLORS = ['#ffd1dc #f26d8f', '#ffb3b0 #e23d3d', '#ffc7a8 #f0682f', '#ffdca3 #f79a1e', '#fff0a6 #f9cf27', '#eef2a2 #bccb32', '#cfe8a9 #74b043', '#b4dfb8 #2f8f55', '#b5e6d8 #1fa38a', '#b8ebf0 #1fa9c0', '#bfe0fa #2f86d6', '#c3cffa #3a55c4', '#d3c5f7 #6d4bc7', '#e6c3f2 #a13fc0', '#f8c0e4 #d63a9c', '#e9d3ff #4b2a7b', '#c9f2e4 #0d5c63', '#dbe7b8 #4c5f2a', '#fbe3cc #e0ac86', '#c98a5e #8d5534', '#5f3622 #3b2018', '#ead9c4 #b08d62', '#ffffff #d5d2d8', '#98939e #242028'].flatMap(s => s.split(' '));
const E = new Engine($('paint'), $('lines'), $('live'), $('tail')), stage = $('stage'), sheet = $('sheet');
const prefs = Object.assign({ tool: 'marker', color: '#f26d8f', finger: true, quiet: false, set: {}, recent: [] }, store.get('prefs'));
const cfg = t => prefs.set[t] ||= { size: TOOLS[t].size, alpha: TOOLS[t].alpha };
let proj = null, dirty = false, timer = 0, view = { s: 1, x: 0, y: 0 }, penSeen = false;

// ---------- saved pictures (this device's browser) ----------
const mem = { meta: new Map(), art: new Map() };
const dbp = new Promise(r => { try { const q = indexedDB.open('coloring-book', 2); q.onupgradeneeded = () => { const d = q.result, has = d.objectStoreNames; if (!has.contains('meta')) d.createObjectStore('meta', { keyPath: 'id' }); if (!has.contains('art')) d.createObjectStore('art'); if (!has.contains('pages')) d.createObjectStore('pages', { keyPath: 'id' }); }; q.onsuccess = () => { q.result.onversionchange = () => q.result.close(); r(q.result); }; q.onerror = q.onblocked = () => r(null); } catch { r(null); } });
const tx = async (mode, fn) => { const d = await dbp; if (!d) throw 0; return new Promise((ok, no) => { const t = d.transaction(['meta', 'art', 'pages'], mode), q = fn(t.objectStore('meta'), t.objectStore('art'), t.objectStore('pages')); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); }); };
const list = async () => { let a = []; try { a = await tx('readonly', m => m.getAll()); } catch {} return [...a, ...mem.meta.values()].filter(m => cloud.sees(m)).sort((a, b) => b.at - a.at); };
const getArt = async id => { let b = mem.art.get(id) || await tx('readonly', (m, a) => a.get(id)); if (!b) { b = await cloud.file(id); try { await tx('readwrite', (m, a) => { a.put(b, id); }); } catch {} } return b; };
const drop = async id => { const m = (await list()).find(m => m.id === id); if (m) cloud.forget(m); mem.meta.delete(id); mem.art.delete(id); try { await tx('readwrite', (m, a) => { m.delete(id); a.delete(id); }); } catch {} };
async function save() {
  clearTimeout(timer); if (!proj || !dirty) return; dirty = false;
  const p = proj, meta = { id: p.id, name: p.name, page: p.page, guard: p.guard, owner: p.owner ||= cloud.me?.id, synced: p.synced, at: Date.now(), thumb: E.flat(480, Math.round(480 * H / W)).toDataURL('image/jpeg', .85) };
  const blob = await new Promise(r => E.base.toBlob(r)); if (!blob) return; const buf = await blob.arrayBuffer();
  try { await tx('readwrite', (m, a) => { m.put({ ...meta, synced: p.synced }); a.put(buf, meta.id); }); mem.meta.delete(meta.id); mem.art.delete(meta.id); }
  catch { mem.meta.set(meta.id, meta); mem.art.set(meta.id, buf); oops("This browser can't store pictures. This one will be lost when you close the page."); }
}
const changed = () => { dirty = true; buttons(); later(); };
// Saving a full page is heavy, so it waits for a pause and never runs in the middle of a stroke.
const later = () => { clearTimeout(timer); timer = setTimeout(() => act ? later() : save(), 2000); };
document.addEventListener('visibilitychange', async () => { if (document.hidden) await save(); cloud.sync(); }); addEventListener('pagehide', save);

// ---------- the account's copy ----------
const storeOf = kind => (m, a, g) => kind === 'page' ? g : m;
const cloud = new Cloud({
  all: kind => tx('readonly', (...s) => storeOf(kind)(...s).getAll()),
  isOpen: id => !!proj && (proj.id === id || proj.page === id),
  async mark(kind, id, set) { for (const x of [proj?.id === id && proj, mine.find(p => p.id === id)]) if (x) Object.assign(x, set); await tx('readwrite', (...s) => { const o = storeOf(kind)(...s), q = o.get(id); q.onsuccess = () => { if (q.result) o.put(Object.assign(q.result, set)); }; }); },
  async keep(kind, r) { // a record from the account; its file is fetched when first opened
    if (kind === 'page') { const p = { id: r.id, name: r.name, gap: r.gap, hidden: r.hidden, src: r.src, at: r.at, thumb: r.thumb, owner: r.owner, synced: r.synced }, old = mine.find(m => m.id === r.id); if (old?.buf) p.buf = old.buf; mine = [...mine.filter(m => m.id !== r.id), p]; return tx('readwrite', (m, a, g) => { g.put(p); }); }
    return tx('readwrite', (m, a) => { m.put({ id: r.id, name: r.name, page: r.page, guard: r.guard, at: r.at, thumb: r.thumb, owner: r.owner, synced: r.synced }); a.delete(r.id); });
  },
  async remove(kind, id) { if (kind === 'page') mine = mine.filter(m => m.id !== id); await tx('readwrite', (m, a, g) => { if (kind === 'page') g.delete(id); else { m.delete(id); a.delete(id); } }); },
  async copy(kind, x) { const y = { ...x, id: newId(kind === 'page' ? 'u' : 'p'), synced: undefined }, art = kind === 'page' ? null : await getArt(x.id); if (kind === 'page') mine.push(y); await tx('readwrite', (m, a, g) => { if (kind === 'page') g.put(y); else { m.put(y); a.put(art, y.id); } }); return y; },
  bytes: async (kind, x) => kind === 'page' ? x.buf : tx('readonly', (m, a) => a.get(x.id)),
  status: () => { account(); }, changed: () => { if (!proj) cards(); },
});

// ---------- pages ----------
let mine = []; // pages the person uploaded
const findPage = id => PAGES.find(p => p.id === id) || mine.find(p => p.id === id);
const picture = async blob => { const url = URL.createObjectURL(blob), img = new Image(); try { img.src = url; await img.decode(); return img; } finally { setTimeout(() => URL.revokeObjectURL(url), 5000); } };
async function sheetOf(p) { if (!p) return null; if (p.draw) return drawPage(p, 2048, 1536); if (!p.buf) { p.buf = await cloud.file(p.id); try { await tx('readwrite', (m, a, g) => { g.put(p); }); } catch {} } const i = await picture(new Blob([p.buf], { type: 'image/png' })), c = mk(i.naturalWidth, i.naturalHeight); c.getContext('2d', { willReadFrequently: true }).drawImage(i, 0, 0); return c; }

// ---------- gallery ----------
const card = (img, name, attr) => `<li><button class="card" ${attr}>${img}<span>${name}</span></button></li>`;
$('start').innerHTML = card('<i class="blank"><svg viewBox="0 0 400 300"><path d="M200 200V80M145 130L200 75L255 130M90 190V235H310V190"/></svg></i>', 'Upload a coloring page', 'id="upload"') + card('<i class="blank"><svg viewBox="0 0 400 300"><path d="M70 190C110 60 160 80 150 150S200 250 240 150S310 70 330 130"/></svg></i>', 'Blank page', 'data-new=""');
// Nothing is deleted until the person says yes here
const ask = (title, text, yes, only) => new Promise(done => { $('askNo').hidden = !!only; $('askH').textContent = title; $('askP').textContent = text; $('askYes').textContent = yes; let ok = false; $('askYes').onclick = () => { ok = true; $('ask').close(); }; $('askNo').onclick = () => $('ask').close(); $('ask').onclose = () => done(ok); $('ask').showModal(); $(only ? 'askYes' : 'askNo').focus(); });
// A picture has one name. The account passes a new one on to anything already posted from it.
const nameOf = m => m.name || (m.page ? findPage(m.page)?.name || 'Picture' : 'Blank page');
async function setName(m, name) {
  name = name.trim(); if (!name || name === nameOf(m)) return;
  if (proj?.id === m.id) { proj.name = name; $('title').textContent = name; dirty = true; await save(); }
  else { const x = { ...m, name, at: Date.now() }; if (mem.meta.has(m.id)) mem.meta.set(m.id, x); else await tx('readwrite', o => { o.put(x); }); await cards(); }
  await cloud.sync();
}
let named = null; const renaming = m => { named = m; $('nmT').value = nameOf(m); $('nm').showModal(); $('nmT').select(); };
$('nmForm').onsubmit = e => { e.preventDefault(); $('nm').close(); setName(named, $('nmT').value).catch(x => oops(x.message || 'the name was not saved')); }; $('nmNo').onclick = () => $('nm').close();
const ICON = { name: '<path d="M4 20L5 15.5L16 4.5L19.5 8L8.5 19ZM13.5 7L17 10.5"/>', x: '<path d="M6 6L18 18M18 6L6 18"/>', share: '<path d="M12 15V3M7.5 7.5L12 3L16.5 7.5M8 11H5V21H19V11H16"/>' };
// A saved card with share and delete
function kept(thumb, name, go, remove, share, rename) {
  const li = document.createElement('li'); li.className = 'kept'; li.innerHTML = '<button class="card"><img alt=""><span></span></button><div class="acts"></div>'; li.querySelector('img').src = thumb; li.querySelector('span').textContent = name; li.children[0].onclick = go;
  const act = (icon, label, fn) => { const b = document.createElement('button'); b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[icon]}</svg>`; b.ariaLabel = b.title = label + ' ' + name; b.onclick = fn; li.children[1].append(b); };
  if (rename) act('name', 'Rename', rename);
  if (share) act('share', 'Share', share);
  act('x', 'Delete', async () => { if (await ask(share ? 'delete this picture?' : 'delete this template?', `"${name}" will be deleted${cloud.me ? ' from all your devices' + (share ? ', and from the shared gallery if you posted it' : '') : ''}. this can't be undone.` + (share ? '' : ' pictures colored from it stay.'), 'delete')) { await remove(); gallery(); } }); return li;
}
const fresh = page => open({ id: newId('p'), page, guard: true, owner: cloud.me?.id }, true);
// Pictures already colored from an upload still need its lines, so it is only hidden then.
const dropPage = async p => { const used = (await list()).some(m => m.page === p.id); if (used) { p.hidden = true; p.at = Date.now(); } else mine = mine.filter(m => m !== p); try { await tx('readwrite', (m, a, g) => { used ? g.put(p) : g.delete(p.id); }); } catch {} used ? cloud.sync() : cloud.forget(p); };
// Other people's templates: a copy goes into your own, and coloring starts on it
let tpls = [];
async function templates(more) {
  if (!cloud.on || !cloud.me) return; try { const j = await cloud.api('GET', 'templates' + (more ? '?before=' + tpls.at(-1).at : '')); tpls = more ? [...tpls, ...j.templates] : j.templates; $('tplMore').hidden = !j.more; $('tplNote').textContent = tpls.length ? '' : 'nothing here yet'; } catch (x) { $('tplNote').textContent = x.message; }
  paintTpls();
}
function paintTpls() {
  $('tpls').replaceChildren(...tpls.map(t => { const li = document.createElement('li'); li.innerHTML = '<button class="card"><img alt=""><span></span></button>'; li.querySelector('img').src = t.thumb; li.querySelector('span').textContent = t.name; li.children[0].onclick = () => use(t); const foot = document.createElement('div'), b = document.createElement('button'), got = mine.some(p => p.src === t.src && !p.hidden && cloud.sees(p)); foot.className = 'foot'; b.textContent = got ? 'saved' : 'save'; b.disabled = got; b.ariaLabel = `${b.textContent} ${t.name}`; b.onclick = () => use(t, true); foot.append(by(t.by), b); li.append(foot); return li; }));
}
$('tplMore').onclick = () => templates(true);
let taking = false;
async function use(t, later) {
  if (taking) return; taking = true; $('gallery').classList.add('busy');
  try {
    let p = mine.find(p => p.src === t.src && cloud.sees(p));
    if (!p) { const buf = await cloud.file(t.id, 'template').catch(() => { throw Error('that template couldn\'t be loaded'); }); p = { ...await cloud.api('POST', 'use', { id: t.id }), id: newId('u'), owner: cloud.me.id, buf, at: Date.now() }; mine.push(p); }
    else if (p.hidden) Object.assign(p, { hidden: false, at: Date.now() });
    try { await tx('readwrite', (m, a, g) => { g.put(p); }); } catch {} if (!later) await fresh(p.id); await cards(); paintTpls(); cloud.sync();
  } catch (x) { oops(x.message); } finally { taking = false; $('gallery').classList.remove('busy'); }
}
async function gallery() {
  await save(); const left = !!proj; proj = null; $('editor').hidden = true; $('gallery').hidden = false; await cards(); if (greet && cloud.me) tour(); if (left) cloud.sync();
}
// Redraws the lists only, so a sync finishing never closes a picture
async function cards() {
  const a = await list(); $('landNote').textContent = 'log in to see the pictures saved on this device'; $('landNote').hidden = !a.length && !mine.some(p => !p.hidden && cloud.sees(p)); $('mineWrap').hidden = !a.length;
  $('mine').replaceChildren(...a.map(m => kept(m.thumb, nameOf(m), () => open(m), () => drop(m.id), async () => { await open(m); if (proj?.id === m.id) $('save').click(); }, () => renaming(m))));
  $('start').querySelectorAll('.kept').forEach(e => e.remove()); $('start').append(...mine.filter(p => !p.hidden && cloud.sees(p)).map(p => kept(p.thumb, p.name, () => fresh(p.id), () => dropPage(p))));
}
$('gallery').addEventListener('click', e => { const b = e.target.closest('[data-new]'); if (b) fresh(b.dataset.new); });

// ---------- upload: find the lines ----------
let up1 = null, upT = 0; $('upload').onclick = () => locked() ? signIn(true) : $('file').click();
$('file').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const i = await picture(f); if (!i.naturalWidth) throw 0; up1 = i; } catch { return oops(/pdf/i.test(f.type) ? "PDFs aren't supported. Use an image or screenshot." : "That file isn't a picture this browser can open."); }
  $('upName').value = f.name.replace(/\.[^.]*$/, '').replace(/[-_]+/g, ' ').slice(0, 40); $('level').value = 0; $('gap').value = 5; $('up').showModal(); preview(); };
const sizeTo = area => { const a = up1.naturalWidth / up1.naturalHeight, h = Math.sqrt(area / Math.max(.4, Math.min(2.5, a))); return [Math.round(area / h), Math.round(h)]; };
const upSize = area => { const a = up1.naturalWidth / up1.naturalHeight; return a > .4 && a < 2.5 ? sizeTo(area) : a >= 2.5 ? [2400, Math.round(2400 / a)].map(v => Math.round(v * Math.sqrt(area / 3145728))) : [Math.round(2400 * a), 2400].map(v => Math.round(v * Math.sqrt(area / 3145728))); };
function preview() { // tint each shape so gaps are easy to see
  const [w, h] = upSize(6e5), c = detectLines(up1, w, h, +$('level').value), k = Math.max(w, h) / 2400, x = c.getContext('2d'), d = toLines(c), { lab, boxes } = findRegions(d, w, h, Math.round($('gap').value * k * 1.2)), o = $('upPic'); o.width = w; o.height = h;
  const im = new ImageData(w, h), pal = [[255, 209, 220], [191, 224, 250], [255, 240, 166], [207, 232, 169], [211, 197, 247], [255, 199, 168], [181, 230, 216]]; for (let i = 0; i < lab.length; i++) { const l = lab[i]; im.data.set(l === 1 ? [255, 255, 255] : pal[l * 5 % 7], i * 4); im.data[i * 4 + 3] = 255; }
  const p = o.getContext('2d'); p.putImageData(im, 0, 0); p.drawImage(c, 0, 0); const n = boxes.length - 1; $('upCount').textContent = n < 3 ? 'Few shapes found. Adjust line darkness or close gaps.' : `${n} shapes to color. Each tint is one shape.`;
}
for (const i of ['level', 'gap']) $(i).oninput = () => { clearTimeout(upT); upT = setTimeout(preview, 60); };
$('upNo').onclick = () => $('up').close();
$('upGo').onclick = async () => {
  $('upGo').disabled = true; try {
    const [w, h] = upSize(3145728), c = detectLines(up1, w, h, +$('level').value), blob = await new Promise(r => c.toBlob(r)), t = mk(480, Math.round(480 * h / w)), x = t.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, t.width, t.height); c.width = 0;
    const p = { id: newId('u'), owner: cloud.me?.id, name: $('upName').value.trim() || 'My page', gap: +$('gap').value, buf: await blob.arrayBuffer(), thumb: t.toDataURL('image/jpeg', .85), at: Date.now() };
    mine.push(p); $('up').close(); await fresh(p.id); try { await tx('readwrite', (m, a, g) => { g.put(p); }); cloud.sync(); } catch { oops("This browser can't store uploads. This one will be lost when you close the page."); }
  } catch { oops("That page couldn't be prepared. The picture may be too large."); } finally { $('upGo').disabled = false; up1 = $('up').open ? up1 : null; }
};
let opening = 0;
async function open(m, isNew) {
  if (locked()) return signIn(true);
  const turn = ++opening, slow = setTimeout(() => $('gallery').classList.add('busy'), 300); try { await load(m, isNew, () => turn === opening); } finally { clearTimeout(slow); $('gallery').classList.remove('busy'); }
}
async function load(m, isNew, wanted) {
  hush(false);
  let img = null, sheetC = null; const page = m.page ? findPage(m.page) : null;
  try { if (m.page && !page) throw 0; sheetC = await sheetOf(page); } catch { return oops("That page couldn't be loaded. Check your connection."); }
  if (!isNew) { try { img = await picture(new Blob([await getArt(m.id)], { type: 'image/png' })); } catch { oops("That picture couldn't be opened."); return; } }
  if (!wanted()) return; // another picture was tapped meanwhile
  proj = { id: m.id, name: m.name, page: m.page, guard: m.guard !== false, owner: m.owner, synced: m.synced }; dirty = false;
  guide.stop(); $('gallery').hidden = true; $('editor').hidden = false; $('title').textContent = nameOf(proj); $('modes').hidden = !page; E.load(sheetC, page?.gap || 0, img); sheet.style.width = W + 'px'; sheet.style.height = H + 'px'; fit(); ui();
}

// ---------- controls ----------
const art = { // tool drawings, tips take the current color
  marker: '<path class="b" d="M0 10H46V34H0Z"/><path class="m" d="M46 13L58 16V28L46 31Z"/><path class="t" d="M58 17L70 19V27L58 27Z"/>',
  crayon: '<path class="t" d="M0 11H50L68 19V25L50 33H0Z"/><path class="b" d="M0 11H40V33H0Z"/><path class="t" d="M30 11H35V33H30Z"/>',
  pencil: '<path class="t" d="M0 13H48V31H0Z"/><path class="w" d="M48 13L72 22L48 31Z"/><path class="t" d="M64 19L72 22L64 25Z"/>',
  water: '<path class="b" d="M0 18H40V26H0Z"/><path class="m" d="M38 15H52V29H38Z"/><path class="t" d="M52 14C62 12 68 18 76 23C68 27 60 32 52 30Z"/>',
  soft: '<path class="m" d="M0 9H40V35H0Z"/><path class="b" d="M40 14H50V30H40Z"/><g class="t"><circle cx="58" cy="22" r="3"/><circle cx="66" cy="15" r="3"/><circle cx="66" cy="29" r="3"/><circle cx="74" cy="22" r="3"/></g>',
  eraser: '<path class="b" d="M0 10H36V34H0Z"/><path class="e" d="M36 10H58Q66 10 66 18V26Q66 34 58 34H36Z"/>',
  fill: '<path class="m" d="M20 16L42 4L58 28L36 41Z"/><path class="t" d="M23 22L54 22L58 28L36 41Z"/><path class="t" d="M66 26C72 34 72 40 66 40S60 34 66 26Z"/>',
  pick: '<path class="t" d="M22 36L20 40L25 39L46 22L40 16Z"/><path class="b" d="M38 12L50 24L54 20L42 8ZM46 12C52 2 62 8 56 16L50 20Z"/>' };
$('tools').innerHTML = Object.entries(TOOLS).map(([k, t]) => `<button data-tool="${k}"><svg viewBox="0 0 80 44" aria-hidden="true">${art[k]}</svg><span>${t.name}</span></button>`).join('');
const sw = c => `<button data-c="${c}" style="background:${c}" aria-label="Color ${c}"></button>`; $('swatches').innerHTML = COLORS.map(sw).join('');
function buttons() { $('undo').disabled = !E.undos.length; $('redo').disabled = !E.redos.length; }
function ui() {
  const t = prefs.tool, c = cfg(t); document.documentElement.style.setProperty('--c', prefs.color); $('custom').value = prefs.color;
  document.querySelectorAll('[data-tool]').forEach(b => b.ariaPressed = b.dataset.tool === t); document.querySelectorAll('[data-c]').forEach(b => b.ariaPressed = b.dataset.c === prefs.color);
  $('recent').innerHTML = prefs.recent.filter(c => /^#[0-9a-f]{6}$/i.test(c)).map(sw).join(''); $('size').value = Math.sqrt(c.size); $('alpha').value = c.alpha; $('size').disabled = !TOOLS[t].size; $('alpha').disabled = t === 'pick';
  $('sizeOut').textContent = TOOLS[t].size ? Math.round(c.size) : ''; $('alphaOut').textContent = t === 'pick' ? '' : c.alpha + '%';
  if (proj) { $('stay').ariaPressed = proj.guard; $('free').ariaPressed = !proj.guard; } $('quiet').ariaPressed = prefs.quiet; $('finger').textContent = prefs.finger ? 'Finger draws' : 'Finger moves page'; buttons(); store.set('prefs', prefs);
}
const setColor = c => { prefs.color = c; if (['eraser', 'pick'].includes(prefs.tool)) prefs.tool = prefs.last || 'marker'; ui(); };
const used = () => { if (!COLORS.includes(prefs.color) && !prefs.recent.includes(prefs.color)) { prefs.recent = [prefs.color, ...prefs.recent].slice(0, 6); ui(); } };
const setTool = t => { if (!['eraser', 'pick'].includes(t)) prefs.last = t; prefs.tool = t; ui(); };
$('tools').onclick = e => { const b = e.target.closest('button'); if (b) setTool(b.dataset.tool); };
$('colors').onclick = e => { const b = e.target.closest('[data-c]'); if (b) setColor(b.dataset.c); };
$('custom').oninput = e => setColor(e.target.value);
$('size').oninput = e => { cfg(prefs.tool).size = e.target.value ** 2; ui(); }; $('alpha').oninput = e => { cfg(prefs.tool).alpha = +e.target.value; ui(); };
const guard = g => { proj.guard = g; ui(); if (E.undos.length) changed(); };
$('stay').onclick = () => guard(true); $('free').onclick = () => guard(false); $('finger').onclick = () => { prefs.finger = !prefs.finger; ui(); };
const undo = () => { if (E.undo()) changed(); }, redo = () => { if (E.redo()) changed(); };
// Quiet mode: once you start coloring the buttons fade away. The page itself never moves.
const hush = on => $('editor').classList.toggle('hush', on && prefs.quiet && prefs.tool !== 'pick');
$('quiet').onclick = () => { prefs.quiet = !prefs.quiet; ui(); }; $('wake').onclick = () => hush(false); $('editor').addEventListener('click', e => { if (e.target === $('editor')) hush(false); });
$('undo').onclick = undo; $('redo').onclick = redo; $('back').onclick = gallery; $('fit').onclick = () => fit(); $('clear').onclick = async () => { if (!await ask('clear this page?', 'undo works until you leave the page.', 'clear')) return; E.clear(); changed(); };
// Only for things that failed. When something works, the screen itself shows it.
const oops = (text, title = 'that didn\'t work') => { if (!$('ask').open) ask(title, text, 'ok', true); };
addEventListener('keydown', e => { if (!proj || document.querySelector('dialog[open]')) return; const k = e.key.toLowerCase(); if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); } else if (k === '[' || k === ']') { const c = cfg(prefs.tool); if (c.size) { c.size = Math.max(2, Math.min(256, c.size * (k === ']' ? 1.2 : 1 / 1.2))); ui(); } } });

// ---------- save as image ----------
let outBlob = null, outUrl = ''; // On an ordinary website the browser's own share sheet or a download does this job.
const canShare = navigator.maxTouchPoints > 1 && !!navigator.canShare?.({ files: [new File([''], 'a.png', { type: 'image/png' })] }); // iPad's share sheet: photos, messages, X...
const web = { async save({ filename, data }) { const f = new File([data], filename, { type: 'image/png' }); if (canShare) { try { await navigator.share({ files: [f] }); } catch (e) { if (e.name !== 'AbortError') throw e; } } else { const a = document.createElement('a'); a.href = outUrl; a.download = filename; a.click(); } } };
const dl = window.claude?.use ? claude.use('downloads').catch(() => null) : Promise.resolve(web); dl.then(d => { $('download').hidden = !d; if (d === web && canShare) $('download').textContent = 'share'; });
$('save').onclick = async () => { save(); const c = E.flat(); outBlob = await new Promise(r => c.toBlob(r)); c.width = 0; if (!outBlob) return oops("The picture couldn't be made. Try again."); URL.revokeObjectURL(outUrl); $('outImg').src = outUrl = URL.createObjectURL(outBlob); $('shareBox').hidden = !cloud.on; $('shareTplBox').hidden = !ownPage(); $('shareT').value = nameOf(proj); $('out').showModal(); };
$('download').onclick = async () => { const d = await dl; try { await d.save({ filename: 'neenpaint.png', data: outBlob }); } catch { oops('Not saved.'); } }; $('closeOut').onclick = () => $('out').close();

// ---------- page position ----------
const place = () => { const r = stage.getBoundingClientRect(), w = W * view.s, h = H * view.s, m = 90; view.x = Math.max(m - w, Math.min(r.width - m, view.x)); view.y = Math.max(m - h, Math.min(r.height - m, view.y)); sheet.style.transform = `translate(${view.x}px,${view.y}px) scale(${view.s})`; };
const fitS = () => { const r = stage.getBoundingClientRect(); return Math.max(.05, Math.min((r.width - 28) / W, (r.height - 28) / H)); };
let fitted = true; function fit() { const r = stage.getBoundingClientRect(); view.s = fitS(); view.x = (r.width - W * view.s) / 2; view.y = (r.height - H * view.s) / 2; fitted = true; place(); }
const zoom = (k, x, y) => { const s = Math.max(fitS() * .6, Math.min(5, view.s * k)); k = s / view.s; view.x = x - (x - view.x) * k; view.y = y - (y - view.y) * k; view.s = s; fitted = false; };
const ro = new ResizeObserver(() => { box = null; if (!$('editor').hidden) fitted ? fit() : place(); }); ro.observe(stage);
let box = null; const loc = e => { const r = box ||= stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, doc = (x, y) => [(x - view.x) / view.s, (y - view.y) / view.s];
stage.addEventListener('wheel', e => { e.preventDefault(); box = null; const [x, y] = loc(e); if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * .01), x, y); else { view.x -= e.deltaX; view.y -= e.deltaY; fitted = false; } place(); }, { passive: false });

// ---------- pencil, finger, mouse ----------
const touches = new Map(); let act = null, ges = null;
const press = e => e.pointerType === 'pen' ? .3 + 1.1 * Math.min(1, e.pressure || .3) : 1;
// The part of the page on screen, and how many pixels to draw it with: sharp, but never more than about 1.2 million
const inView = () => {
  const r = stage.getBoundingClientRect(), x = Math.max(0, Math.floor(-view.x / view.s)), y = Math.max(0, Math.floor(-view.y / view.s)), w = Math.max(1, Math.min(W, Math.ceil((r.width - view.x) / view.s)) - x), h = Math.max(1, Math.min(H, Math.ceil((r.height - view.y) / view.s)) - y);
  return [x, y, w, h, Math.min(1, view.s * devicePixelRatio, Math.sqrt(1.2e6 / (w * h)))];
};
function start(e) {
  const [x, y] = loc(e), [dx, dy] = doc(x, y), t = prefs.tool; act = { id: e.pointerId, type: e.pointerType, x, y, t0: performance.now(), far: 0, tap: t === 'fill' || t === 'pick' };
  if (!act.tap) { const c = cfg(t); E.begin(dx, dy, press(e), { tool: t, color: prefs.color, size: c.size, alpha: c.alpha / 100, guard: proj.guard, view: inView() }); }
}
function finish(e, cancelled) {
  const a = act; act = null; if (!cancelled) hush(true); if (!a.tap) { cancelled ? E.cancel() : E.end(); if (!cancelled) { if (prefs.tool !== 'eraser') used(); changed(); } return; }
  if (cancelled || a.far > 14) return; const [x, y] = doc(...loc(e));
  if (prefs.tool === 'fill') { if (E.fill(x, y, prefs.color, cfg('fill').alpha / 100)) { used(); changed(); } } else { const c = E.pick(x, y); if (c) setColor(c); }
}
const mid = () => { const p = [...touches.values()].slice(0, 2); return p.length < 2 ? [p[0][0], p[0][1], 0] : [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2, Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1])]; };
stage.addEventListener('pointerdown', e => {
  if (!proj || (e.pointerType === 'mouse' && e.button)) return; e.preventDefault(); if (!act && !ges) box = null; try { stage.setPointerCapture(e.pointerId); } catch {}
  if (e.pointerType !== 'touch') {
    if (e.pointerType === 'pen' && !penSeen) { penSeen = true; if (prefs.finger && !prefs.penKnown) { prefs.finger = false; prefs.penKnown = true; ui(); } }
    if (act) act.type === 'touch' ? finish(e, true) : 0; ges = null; touches.clear(); if (!act) start(e); return;
  }
  if (act && (act.type !== 'touch' || (performance.now() - act.t0 > 300 && act.far > 14))) return; // a resting palm
  touches.set(e.pointerId, loc(e));
  if (touches.size === 1 && prefs.finger) return start(e);
  if (act) finish(e, true);
  ges = { n: Math.max(touches.size, ges?.n || 0), t0: ges?.t0 || performance.now(), far: ges?.far || 0, m: mid() };
});
stage.addEventListener('pointermove', e => {
  if (e.pointerType !== 'touch') ring(e);
  if (act && e.pointerId === act.id) { const [x, y] = loc(e); act.far = Math.max(act.far, Math.hypot(x - act.x, y - act.y)); if (act.far > 12) hush(true); if (act.tap) return; const l = e.getCoalescedEvents?.() || []; for (const c of l.length ? l : [e]) E.move(...doc(...loc(c)), press(c)); return; }
  if (!ges || !touches.has(e.pointerId)) return; touches.set(e.pointerId, loc(e)); const m = mid(), o = ges.m; ges.far += Math.hypot(m[0] - o[0], m[1] - o[1]) + Math.abs(m[2] - o[2]);
  if (ges.far > 8 || ges.n === 1) { view.x += m[0] - o[0]; view.y += m[1] - o[1]; if (o[2] && m[2]) zoom(m[2] / o[2], m[0], m[1]); fitted = false; place(); } ges.m = m;
});
const up = c => e => { touches.delete(e.pointerId); if (act && e.pointerId === act.id) return finish(e, c); if (!ges) return; if (touches.size) { ges.m = mid(); return; } const g = ges; ges = null; if (!c && g.far < 14 && performance.now() - g.t0 < 350) { if (g.n === 2) undo(); if (g.n === 3) redo(); } };
stage.addEventListener('pointerup', up(false)); stage.addEventListener('pointercancel', up(true)); stage.addEventListener('pointerleave', () => { $('ring').hidden = true; });
function ring(e) { const c = cfg(prefs.tool).size * view.s, [x, y] = loc(e), r = $('ring'); r.hidden = !c; r.style.cssText = `width:${c}px;height:${c}px;transform:translate(${x - c / 2}px,${y - c / 2}px)`; }
for (const n of ['touchstart', 'touchmove']) stage.addEventListener(n, e => e.preventDefault(), { passive: false }); for (const n of ['gesturestart', 'dblclick']) $('editor').addEventListener(n, e => e.preventDefault());
// ---------- account ----------
// Coloring needs an account; looking at the shared gallery does not
const locked = () => cloud.on && !cloud.me;
function account() {
  $('mineAll').hidden = locked();
  const u = cloud.me; $('nav').hidden = !cloud.on || tab === 'land'; $('acct').hidden = !cloud.on; $('acct').textContent = u ? u.username : 'log in'; $('bell').hidden = !cloud.on || !u; const n = notes.filter(x => !x.seen).length; $('bell').classList.toggle('new', !!n); $('bell').ariaLabel = n ? `notifications, ${n} new` : 'notifications';
  $('saved').hidden = !cloud.on; $('saved').textContent = cloud.state;
  $('where').textContent = u ? 'private to your account' : 'saved on this device';
}
const say = (id, s) => { $(id).textContent = s; };
// Who sent the invite link this device opened, kept until someone makes an account or logs in
const invite = v => { const k = 'neenpaint-invite'; try { if (v) localStorage.setItem(k, JSON.stringify(v)); else if (v === null) localStorage.removeItem(k); return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
let joining = false, then = null;
function signIn(join, after) { joining = join; then = after || null; $('inH').textContent = join ? 'make an account' : 'log in'; $('inGo').textContent = join ? 'make my account' : 'log in'; $('inSwap').textContent = join ? 'i have an account' : 'i am new here'; $('inMailBox').hidden = !join; $('inPass').autocomplete = join ? 'new-password' : 'current-password'; $('inG').hidden = !cloud.google; const from = join && invite(); $('inPal').hidden = !from; $('inPal').textContent = from ? `you'll be friends with ${from.name}` : ''; if (cloud.google) $('inG').href = cloud.google + (from ? '?i=' + from.code : ''); say('inErr', '');
  if (tab === 'land') return $('landForm').append($('inForm')); $('in').append($('inForm')); if (!$('in').open) $('in').showModal(); }
$('inSwap').onclick = () => signIn(!joining, then); $('inNo').onclick = () => $('in').close();
$('inForm').onsubmit = async e => { e.preventDefault(); $('inGo').disabled = true; try { cloud.me = (await cloud.api('POST', joining ? 'join' : 'login', { username: $('inName').value, password: $('inPass').value, ...(joining ? { email: $('inMail').value, invite: invite()?.code } : {}) })).user; $('inPass').value = $('inMail').value = ''; invite(null); $('in').close(); if (proj) proj.owner ||= cloud.me.id; if (tab === 'land') show('mine'); account(); pals(); news(); await cards(); const next = then; then = null; if (next) { await next(); shared(); } else if (!proj) show('mine'); if (joining) { greet = true; if (!proj) tour(); } cloud.sync(); } catch (x) { say('inErr', x.message); } finally { $('inGo').disabled = false; } };
$('acct').onclick = () => cloud.me ? visit(cloud.me.username) : signIn(!!invite());
const editMe = () => { $('meName').value = cloud.me.username; $('meMail').value = cloud.me.email || ''; $('meG').hidden = !cloud.google || cloud.me.google; if (cloud.google) $('meG').href = cloud.google; $('meTip').textContent = cloud.me.google ? 'google connected' : ''; say('meErr', ''); $('me').showModal(); };
$('meNo').onclick = () => $('me').close();
$('meForm').onsubmit = async e => { e.preventDefault(); try { cloud.me = (await cloud.api('POST', 'profile', { username: $('meName').value, email: $('meMail').value })).user; who = cloud.me.username; account(); $('me').close(); shared(); } catch (x) { say('meErr', x.message); } };
const bye = async () => { cloud.me = null; mates = { friends: [] }; notes = []; tpls = []; $('tpls').replaceChildren(); found = []; $('findT').value = ''; say('findNote', ''); pick(false); posts = []; $('all').replaceChildren(); $('allNote').textContent = 'loading…'; cloud.state = ''; $('me').close(); account(); await gallery(); show('land'); };
$('meOut').onclick = async () => { await cloud.sync(); try { await cloud.api('POST', 'logout'); await bye(); } catch (x) { say('meErr', x.message); } };
$('meDel').onclick = async () => {
  if (!await ask('delete your account?', 'your account, saved pictures and shared posts will be deleted. this can\'t be undone.', 'delete account')) return;
  const id = cloud.me.id; try { while (cloud.busy) await cloud.busy; await cloud.api('POST', 'leave', { username: cloud.me.username }); for (const k of ['picture', 'page']) for (const x of await cloud.app.all(k)) if (x.owner === id) await cloud.app.mark(k, x.id, { owner: undefined, synced: undefined }); await bye(); } catch (x) { say('meErr', x.message); }
};

// ---------- shared gallery ----------
let tab = 'mine', posts = [], look = null, asked = 0;
function show(t) {
  if (t === 'mine' && locked()) t = 'land'; // no account yet: the landing page is where you make one
  if (!touring) guide.stop(); tab = t; const land = t === 'land'; $('gallery').classList.toggle('landing', land); $('gallery').classList.toggle('about', t === 'about'); $('land').hidden = !land; $('nav').hidden = land || !cloud.on; if (land) signIn(true);
  for (const [k, btn, box] of [['mine', 'tabMine', 'myStuff'], ['all', 'tabAll', 'allWrap'], ['about', 'tabAbout', 'aboutWrap'], ['who', '', 'whoWrap']]) { if (btn) $(btn).ariaPressed = t === k; $(box).hidden = t !== k; }
  $('gallery').scrollTop = 0; news(); if (t === 'mine') templates(); if (t === 'all' && !onlyPals) pals(); if (t === 'all' || t === 'who') shared();
}
// ---------- the guide: once after an account is made, and again from the about page ----------
const guide = new Guide($('gallery'), $('hero')); let greet = false, touring = false;
const turnTo = t => { if (tab !== t) { touring = true; show(t); touring = false; } };
const tour = from => { greet = false; guide.start([
  { go: () => turnTo('mine'), at: () => $('upload'), say: 'upload a line drawing here and color it.' },
  { go: () => turnTo('mine'), at: () => $('tplWrap').querySelector('h2'), say: 'templates other people shared. tap one to color it, or save it for later.' },
  { at: () => $('tabAll'), say: 'pictures people posted are in the shared gallery.' },
  { at: () => $('bell'), say: 'friend requests, likes and people using your templates show up here.' },
], from); };
$('petGo').innerHTML = UNICORN; $('petGo').onclick = $('tourGo').onclick = () => cloud.me ? tour($('petGo')) : signIn(true);
$('toAll').onclick = () => show('all'); $('toAbout').onclick = $('tabAbout').onclick = () => show('about'); $('tabMine').onclick = () => show('mine'); $('tabAll').onclick = () => show('all');
const by = (name, more = '') => { const b = document.createElement('button'); b.className = 'by'; b.textContent = 'by ' + name + more; b.onclick = () => visit(name); return b; };
// A picture can show two hearts at once, on its card and in the big view, so both are repainted
const paintHeart = (b, p) => { b.ariaPressed = !!p.liked; b.ariaLabel = `${p.liked ? 'unlike' : 'like'} ${p.title}, ${p.likes} likes`; b.lastChild.textContent = p.likes; };
const heart = p => { const b = document.createElement('button'); b.className = 'like'; b.dataset.like = p.id; b.innerHTML = '<svg viewBox="-2 -2 30 28" aria-hidden="true"><path d="M13 23C-6 10 3-3 13 6C23-3 32 10 13 23Z"/></svg><span></span>'; paintHeart(b, p); b.onclick = () => like(p, !p.liked); return b; };
async function like(p, on) {
  if (!cloud.me) return signIn(true, () => like(p, true)); if (p.busy) return; p.busy = true;
  const was = { liked: p.liked, likes: p.likes }, paint = () => document.querySelectorAll(`[data-like="${p.id}"]`).forEach(b => paintHeart(b, p));
  Object.assign(p, { liked: on, likes: Math.max(0, p.likes + (on === !!p.liked ? 0 : on ? 1 : -1)) }); paint();
  try { Object.assign(p, await cloud.api('POST', 'like', { id: p.id, on })); } catch (x) { Object.assign(p, was); oops(x.message); } p.busy = false; paint();
}
const post = (p, review) => { const li = document.createElement('li'); li.innerHTML = '<button class="card"><img alt=""><span></span></button>'; li.querySelector('img').src = p.thumb; li.querySelector('span').textContent = p.title; const foot = document.createElement('div'); foot.className = 'foot'; foot.append(tab === 'who' ? document.createElement('i') : by(p.by, review ? ` · reported ${p.reports}x` : '')); if (!review) foot.append(heart(p)); li.append(foot); li.children[0].onclick = () => see(p, review); return li; };
// ---------- friends: both people have to agree ----------
let mates = { friends: [] }, notes = [], found = [], onlyPals = false;
async function pals() { if (!cloud.on || !cloud.me) return paintPals(); const id = cloud.me.id; try { const m = await cloud.api('GET', 'friends'); if (cloud.me?.id === id) mates = m; } catch {} paintPals(); }
function paintPals() {
  $('palH').hidden = !mates.friends.length;
  $('palList').replaceChildren(...mates.friends.map(name => { const p = by(name); p.textContent = name; return p; }));
}
// ---------- notifications: kept, and marked as seen when the list is opened ----------
async function news() { if (!cloud.on || !cloud.me) return; const id = cloud.me.id; try { const j = await cloud.api('GET', 'notes'); if (cloud.me?.id === id) notes = j.notes; } catch {} account(); if ($('notes').open) paintNotes(); }
const ago = t => { const m = Math.max(0, Date.now() - t) / 6e4; return m < 1 ? 'now' : m < 60 ? `${m | 0}m` : m < 1440 ? `${m / 60 | 0}h` : `${m / 1440 | 0}d`; };
function paintNotes() {
  $('newsNote').textContent = notes.length ? '' : 'nothing here yet';
  $('news').replaceChildren(...notes.map(x => {
    const li = document.createElement('li'), p = by(x.name), s = document.createElement('span'), t = document.createElement('small'), of = x.title ? ` "${x.title}"` : ''; li.classList.toggle('new', !x.seen); p.textContent = x.name; t.textContent = ago(x.at);
    s.textContent = { joined: 'joined from your link. you\'re friends', ask: x.friend === 'asked' ? 'wants to be friends' : x.friend === 'friends' ? 'sent a friend request. you\'re friends' : 'sent a friend request', like: 'liked your picture' + of, template: 'used your template' + of }[x.kind]; li.append(p, s, t);
    if (x.kind === 'ask' && x.friend === 'asked') { const d = document.createElement('div'); for (const [w, on] of [['accept', true], ['decline', false]]) { const b = document.createElement('button'); b.textContent = w; b.ariaLabel = `${w} ${x.name}`; if (on) b.className = 'hot'; b.onclick = () => befriend(x.name, on); d.append(b); } li.append(d); }
    return li;
  }));
}
$('bell').onclick = async () => { paintNotes(); $('notes').showModal(); await news(); if (notes.some(x => !x.seen)) { try { await cloud.api('POST', 'seen'); } catch { return; } } notes = notes.map(x => ({ ...x, seen: true })); account(); };
$('notesNo').onclick = () => $('notes').close();
function paintFound() {
  $('found').replaceChildren(...found.map(p => {
    const li = document.createElement('li'), n = by(p.name), can = p.friend === 'none' || p.friend === 'asked', b = document.createElement(can ? 'button' : 'span'); n.textContent = p.name;
    b.textContent = { none: 'add friend', asked: 'accept request', sent: 'request sent', friends: 'friends' }[p.friend]; if (can) { b.className = 'hot'; b.ariaLabel = `${b.textContent}: ${p.name}`; b.onclick = () => befriend(p.name, true); } li.append(n, b); return li;
  }));
}
$('findForm').onsubmit = async e => { e.preventDefault(); say('findNote', 'searching…'); try { found = (await cloud.api('GET', 'find?name=' + encodeURIComponent($('findT').value.trim()))).people; say('findNote', found.length ? '' : 'nobody found'); } catch (x) { found = []; say('findNote', x.message); } paintFound(); };
function pick(f) { onlyPals = f; $('pickAll').ariaPressed = !f; $('pickPals').ariaPressed = f; $('pals').hidden = $('finder').hidden = !f; posts = []; $('all').replaceChildren(); $('more').hidden = true; $('allNote').textContent = 'loading…'; }
$('pickAll').onclick = () => { pick(false); shared(); };
$('pickPals').onclick = () => { const go = () => { pick(true); return shared(); }; cloud.me ? go() : signIn(true, go); };
async function befriend(name, on) {
  const bs = document.querySelectorAll('#whoPal button,#news button,#found button'); bs.forEach(b => { b.disabled = true; });
  try {
    const s = (await cloud.api('POST', 'friend', { name, on })).friend, rest = l => l.filter(x => x !== name); mates = { friends: s === 'friends' ? [...rest(mates.friends), name].sort() : rest(mates.friends) };
    for (const p of found) if (p.name === name) p.friend = s; for (const x of notes) if (x.kind === 'ask' && x.name === name) x.friend = s; paintFound(); paintPals(); paintNotes(); if (tab === 'who' && who === name) { paintPal(s, false); standing(s); } else if (tab === 'all' && onlyPals) { pick(true); await shared(); }
  } catch (x) { oops(x.message); pals(); if (tab === 'who') person(); } finally { bs.forEach(b => { b.disabled = false; }); }
}
const standing = s => { $('whoInfo').textContent = [{ friends: 'friends', sent: 'friend request sent', asked: 'wants to be friends' }[s], theirs.length ? '' : 'nothing shared yet'].filter(Boolean).join(' · '); };
function paintPal(s, own) {
  $('whoPal').hidden = own; $('palOn').hidden = s === 'sent' || s === 'friends'; $('palOn').textContent = s === 'asked' ? 'accept request' : 'add friend';
  $('palOff').hidden = !s || s === 'none'; $('palOff').textContent = { sent: 'cancel request', asked: 'decline', friends: 'remove friend' }[s] || ''; $('palOff').dataset.is = s || '';
}
$('palOn').onclick = () => { const name = who, go = () => befriend(name, true); cloud.me ? go() : signIn(true, go); };
$('palOff').onclick = async () => { const name = who; if ($('palOff').dataset.is === 'friends' && !await ask('remove friend?', `${name} will be removed from your friends, and you from theirs.`, 'remove')) return; befriend(name, false); };
// ---------- profiles ----------
let who = '', theirs = [];
function visit(name) { who = name; theirs = []; $('view').close(); $('notes').close(); $('whoAll').replaceChildren(); $('whoUp').disabled = $('whoMore').hidden = $('whoMine').hidden = $('whoPal').hidden = true; $('whoPic').src = 'art/icon-180.png'; $('whoName').textContent = name; $('whoInfo').textContent = 'loading…'; show('who'); $('gallery').scrollTop = 0; }
async function person(more) {
  const n = ++asked; try {
    const j = await cloud.api('GET', 'person?name=' + encodeURIComponent(who) + (more ? '&before=' + theirs.at(-1).at : '')); if (n !== asked) return; const p = j.person, own = cloud.me?.username === p.username; theirs = more ? [...theirs, ...j.posts] : j.posts;
    $('whoPic').src = p.face || 'art/icon-180.png'; $('whoName').textContent = p.username; $('whoMine').hidden = !own; $('whoUp').disabled = !own; $('whoUp').ariaLabel = own ? 'change profile picture' : 'profile picture'; paintPal(j.friend, own);
    standing(j.friend); $('whoAll').replaceChildren(...theirs.map(x => post(x))); $('whoMore').hidden = !j.more;
  } catch (x) { if (n === asked) $('whoInfo').textContent = x.message; }
}
$('whoMore').onclick = () => person(true); $('whoEdit').onclick = () => editMe();
// The link opens the profile in the app and shows the moving preview in messages
$('whoShare').onclick = async () => {
  const url = new URL('./?u=' + cloud.me.username + (cloud.me.invite ? '&i=' + cloud.me.invite : ''), location.href).href, b = $('whoShare');
  const text = `${cloud.me.username} invites you to join neenpaint! it's a free coloring app with no ads. turn any line drawing into a coloring page and color it in your browser. ${url}`; // one text, link last: some apps drop the message when the link is separate
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text); b.textContent = 'link copied'; setTimeout(() => { b.textContent = 'share profile'; }, 2000); } catch { oops(url, 'your link'); }
}; $('whoUp').onclick = () => $('picFile').click();
// Any photo: the middle square is cut out and shrunk here, which also drops hidden details like where it was taken
$('picFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return; let i; try { i = await picture(f); if (!i.naturalWidth) throw 0; } catch { return oops("that file isn't a picture this browser can open."); }
  const c = mk(264, 264), x = c.getContext('2d'), n = Math.min(i.naturalWidth, i.naturalHeight); x.fillStyle = '#fff'; x.fillRect(0, 0, 264, 264); x.imageSmoothingQuality = 'high'; x.drawImage(i, (i.naturalWidth - n) / 2, (i.naturalHeight - n) / 2, n, n, 0, 0, 264, 264);
  $('whoUp').disabled = true; try { await cloud.api('POST', 'face', { pic: c.toDataURL('image/jpeg', .85) }); await shared(); } catch (x) { oops(x.message); } finally { $('whoUp').disabled = false; }
};
async function shared(more) {
  if (cloud.on && tab === 'who') return person();
  if (!cloud.on || tab !== 'all') return; const n = ++asked;
  try { if (onlyPals) await pals(); const j = await cloud.api('GET', 'shared?' + new URLSearchParams({ ...(onlyPals ? { friends: 1 } : {}), ...(more ? { before: posts.at(-1).at } : {}) })), rev = cloud.me?.admin && !onlyPals ? (await cloud.api('GET', 'review')).posts : []; if (n !== asked) return; posts = more ? [...posts, ...j.posts] : onlyPals ? j.posts.slice(0, 10) : j.posts; // friends: just the latest
    $('all').replaceChildren(...posts.map(p => post(p))); $('more').hidden = !j.more || onlyPals; $('allNote').textContent = posts.length ? '' : !onlyPals ? 'nothing here yet' : mates.friends.length ? 'your friends haven\'t posted yet' : 'no friends yet';
    $('revWrap').hidden = !rev.length; $('rev').replaceChildren(...rev.map(p => post(p, true)));
  } catch (x) { if (n === asked) $('allNote').textContent = 'the shared gallery couldn\'t load: ' + x.message; }
}
$('more').onclick = () => shared(true);
function see(p, review) { const own = cloud.me?.username === p.by; look = p; $('viewImg').src = p.thumb; const i = new Image(); i.onload = () => { if (look === p) $('viewImg').src = i.src; }; i.src = 'api/picture?id=' + p.id; $('viewImg').alt = p.title; $('viewT').textContent = p.title; $('viewLike').replaceChildren(...(review ? [] : [heart(p)])); $('viewBy').textContent = 'by ' + p.by; $('viewBy').onclick = () => visit(p.by); $('viewTpl').hidden = own || !!review || !p.src; $('viewRep').hidden = own || !!review; $('viewKeep').hidden = !review; $('viewDel').hidden = !own && !cloud.me?.admin; for (const [k, s] of [['viewRep', 'report'], ['viewDel', 'delete']]) { $(k).textContent = s; delete $(k).dataset.sure; } $('view').showModal(); }
const twice = (id, ask, go) => { $(id).onclick = async () => { const b = $(id); if (!b.dataset.sure && ask) { b.dataset.sure = 1; b.textContent = ask; return; } try { if (await go() === false) return; $('view').close(); shared(); } catch (x) { oops(x.message); } }; };
twice('viewRep', 'report this picture?', async () => { await cloud.api('POST', 'report', { id: look.id }); }); twice('viewDel', '', async () => { if (!await ask('delete this post?', 'this can\'t be undone.', 'delete')) return false; await cloud.api('DELETE', 'share?id=' + look.id); }); twice('viewKeep', '', () => cloud.api('POST', 'keep', { id: look.id })); $('viewNo').onclick = () => $('view').close();
$('viewTpl').onclick = () => { const t = look, go = () => use(t); $('view').close(); cloud.me ? go() : signIn(true, go); };
const painted = () => { const c = mk(64, 64), x = c.getContext('2d'); x.drawImage(E.base, 0, 0, 64, 64); return x.getImageData(0, 0, 64, 64).data.some((v, i) => i % 4 === 3 && v > 8); };
// Only a template the person uploaded is theirs to share
const ownPage = () => { const p = proj?.page && mine.find(p => p.id === proj.page); return !!p && !p.src; };
async function share() {
  if (!cloud.me) return signIn(false, share); if (!painted()) return oops('this page has no color yet.', 'nothing to post');
  $('shareGo').disabled = true; try {
    const k = Math.min(1, 1800 / Math.max(W, H)), big = E.flat(Math.round(W * k), Math.round(H * k)), th = Math.min(360 / W, 360 / H), img = await new Promise(r => big.toBlob(r, 'image/jpeg', .88)), head = new TextEncoder().encode(JSON.stringify({ item: proj.id, page: ownPage() && $('shareTpl').checked ? proj.page : null, title: $('shareT').value.trim() || nameOf(proj), thumb: E.flat(Math.round(W * th), Math.round(H * th)).toDataURL('image/jpeg', .8) })), n = new DataView(new ArrayBuffer(4)); n.setUint32(0, head.length);
    await cloud.api('POST', 'share', new Blob([n.buffer, head, img])); $('out').close(); await gallery(); show('all');
  } catch (x) { oops(x.message); } finally { $('shareGo').disabled = false; }
}
$('shareGo').onclick = share; $('shareT').onchange = () => { if (proj) setName(proj, $('shareT').value).catch(x => oops(x.message || 'the name was not saved')); };

ui(); (async () => {
  try { mine = await tx('readonly', (m, a, g) => g.getAll()); } catch {} await cloud.init(); account(); pals(); news(); await gallery(); show('mine'); cloud.sync();
  const link = new URLSearchParams(location.search), to = link.get('u'), code = link.get('i'); if (to && /^[a-f0-9]{16}$/.test(code) && !cloud.me) invite({ name: to.slice(0, 20), code }); if (to) { history.replaceState(null, '', location.pathname); visit(to); }
  const back = new URLSearchParams(location.search).get('signin'); if (back) { history.replaceState(null, '', location.pathname); if (back === 'new') invite(null); if (back === 'new' && cloud.me) tour(); else if (back !== 'linked') oops(back === 'used' ? 'that google account already has its own neenpaint account.' : 'google login failed. try again.'); }
})();
}
