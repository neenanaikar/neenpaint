// Accounts and syncing. Pictures always save on this device first; logged in, they are copied to the account too.
// Records on this device carry `owner` (whose account) and `synced` (the version the account has).
const newId = k => k + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
class Cloud {
  constructor(app) { this.app = app; this.user = null; this.on = false; this.google = null; this.busy = null; this.again = false; this.state = ''; }
  async api(method, path, data) {
    const raw = data instanceof Blob || data instanceof ArrayBuffer; let r;
    try { r = await fetch('api/' + path, { method, headers: { 'x-neenpaint': '1', ...(data && !raw ? { 'content-type': 'application/json' } : {}) }, body: raw ? data : data && JSON.stringify(data) }); } catch { throw Error('no connection'); }
    const j = await r.json().catch(() => null); if (!r.ok || !j) { if (r.status === 401 && this.me) this.me = null; throw Object.assign(Error(j?.error || 'something went wrong'), { status: r.status }); } return j;
  }
  // Remembered on the device, so a logged-in person can still color with no internet
  get me() { return this.user; }
  set me(u) { this.user = u; try { u ? localStorage.setItem('neenpaint-me', JSON.stringify(u)) : localStorage.removeItem('neenpaint-me'); } catch {} }
  async init() { try { const j = await this.api('GET', 'me'); this.on = true; this.me = j.user; this.google = j.google; } catch (e) { this.on = !e.status || e.status >= 500; if (this.on) try { this.user = JSON.parse(localStorage.getItem('neenpaint-me')); } catch {} } }
  sees(x) { return !x.owner || x.owner === this.me?.id; } // someone else's account on a shared iPad stays out of sight
  dels(v) { const k = 'coloring-dels'; try { if (v) localStorage.setItem(k, JSON.stringify(v)); return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } }
  // Even one that never finished saving may have been posted, so the account is always told
  forget(x) { if (x.owner) { this.dels([...this.dels(), { id: x.id, owner: x.owner }]); this.sync(); } }

  // The file behind a record that only the account has so far
  async file(id, path = 'file') {
    const got = []; for (let i = 0, n = 1; i < n; i++) { const r = await fetch(`api/${path}?id=${id}&part=${i}`); if (!r.ok) throw Error('missing'); n = +r.headers.get('x-parts'); got.push(await r.arrayBuffer()); }
    return new Blob(got).arrayBuffer();
  }
  async push(kind, x, buf) {
    const MAX = 4e6, ver = newId('v'), parts = Math.ceil(buf.byteLength / MAX);
    for (let i = 0; i < parts; i++) await this.api('PUT', `file?id=${x.id}&ver=${ver}&part=${i}`, buf.slice(i * MAX, (i + 1) * MAX));
    await this.api('PUT', 'item', { id: x.id, kind, name: x.name, page: x.page, gap: x.gap, guard: x.guard, hidden: x.hidden, at: x.at, thumb: x.thumb, src: x.src, ver, parts });
    await this.app.mark(kind, x.id, { synced: x.at });
  }
  // One sync at a time; asking during one runs another after it.
  sync() { if (this.busy) { this.again = true; return this.busy; } return this.busy = this.run().finally(() => { this.busy = null; if (this.again) { this.again = false; this.sync(); } }); }
  async run() {
    if (!this.on || !this.me) return; const id = this.me.id, app = this.app; this.say('saving to your account…');
    try {
      for (const d of this.dels()) if (d.owner === id) { await this.api('DELETE', 'item?id=' + d.id); this.dels(this.dels().filter(x => x.id !== d.id)); }
      const there = new Map((await this.api('GET', 'items')).items.map(i => [i.id, i])), gone = new Set(this.dels().map(d => d.id)); let failed = null;
      for (const kind of ['page', 'picture']) {
        const here = await app.all(kind), pull = [];
        for (const x of here) {
          if (x.owner && x.owner !== id) continue; const open = app.isOpen(x.id), r = there.get(x.id);
          if (!x.owner) { x.owner = id; await app.mark(kind, x.id, { owner: id }); }
          const clean = x.synced === x.at;
          if (r && r.at === x.at) { if (!clean || (r.name || '') !== (x.name || '')) await app.mark(kind, x.id, { synced: x.at, name: r.name }); continue; }
          if (clean) { if (!open) r ? pull.push(r) : await app.remove(kind, x.id); continue; } // changed or deleted on another device
          let y = x; if (r && r.at !== x.synced) { if (open) continue; y = await app.copy(kind, x); pull.push(r); } // changed in both places: keep both
          const buf = await app.bytes(kind, y); if (buf) try { await this.push(kind, y, buf); } catch (e) { if (!e.status || e.status === 401) throw e; failed = e; }
        }
        const known = new Set(here.map(x => x.id)); for (const r of there.values()) if (r.kind === kind && !known.has(r.id) && !gone.has(r.id)) pull.push(r);
        for (let i = 0; i < pull.length; i += 20) { const some = pull.slice(i, i + 20), { thumbs } = await this.api('POST', 'thumbs', { ids: some.map(r => r.id) }); for (const r of some) if (thumbs[r.id]) await app.keep(kind, { ...r, thumb: thumbs[r.id], owner: id, synced: r.at }); }
      }
      this.say(failed ? failed.message : 'saved to your account');
    } catch (e) { this.say(this.me ? 'not backed up yet: ' + e.message : ''); }
    app.changed();
  }
  say(s) { this.state = s; this.app.status(); }
}
