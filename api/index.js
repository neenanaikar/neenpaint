// neenpaint's server: accounts, private saves and the shared gallery.
import { neon } from '@neondatabase/serverless';
import { put, get, del } from '@vercel/blob';
import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const APP = process.env.APP_URL || 'https://neena.dev/neenpaint', G_ID = process.env.GOOGLE_CLIENT_ID, G_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const MB = 1048576, PART = 4.2 * MB, SPACE = 100 * MB, ITEMS = 200, DAYS = 90, PER_PAGE = 24;
let db; const sql = (...a) => (db ||= neon(process.env.DATABASE_URL))(...a);
const rnd = (n = 12) => randomBytes(n).toString('hex'), sha = s => createHash('sha256').update(s).digest('hex'), hashPw = promisify(scrypt);

class Oops extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const no = (status, msg) => { throw new Oops(status, msg); };
const json = (o, status = 200, headers = {}) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store', ...headers } });

// ---------- checking what people send ----------
const okId = s => typeof s === 'string' && /^[a-z0-9]{2,32}$/.test(s) ? s : no(400, 'bad id');
const text = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, max);
const okThumb = s => typeof s === 'string' && s.length < 120000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(s) ? s : no(400, 'bad preview');
const okName = s => { s = String(s ?? '').trim().toLowerCase(); return /^[a-z0-9_]{3,20}$/.test(s) ? s : no(400, 'usernames are 3 to 20 letters, numbers or _'); };
const okMail = s => { s = text(s, 201); return !s ? null : s.length < 201 && /^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(s) ? s : no(400, 'that email doesn\'t look right'); };
const okPass = s => typeof s === 'string' && s.length >= 8 && s.length <= 200 ? s : no(400, 'passwords need at least 8 characters');
async function body(req, max = 300000) { const b = Buffer.from(await req.arrayBuffer()); if (b.length > max) no(413, 'too big'); return b; }
async function data(req) { try { const o = JSON.parse(await body(req)); if (o && typeof o === 'object') return o; } catch (e) { if (e instanceof Oops) throw e; } no(400, 'bad request'); }
const ip = req => (req.headers.get('x-forwarded-for') || 'local').split(',')[0].trim();
async function limit(key, max, minutes) {
  const [{ n }] = await sql`select count(*)::int n from hits where key = ${key} and at > now() - ${minutes} * interval '1 minute'`;
  if (n >= max) no(429, 'too many tries. try again later');
  await sql`insert into hits (key) values (${key})`;
  if (Math.random() < .02) await sql`delete from hits where at < now() - interval '2 days'`;
}

// ---------- sessions ----------
const cookie = (req, k) => (req.headers.get('cookie') || '').split(/;\s*/).find(c => c.startsWith(k + '='))?.slice(k.length + 1);
const local = req => /^(localhost|127\.0\.0\.1)$/.test(new URL(req.url).hostname);
const setCookie = (req, k, v, age) => `${k}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${local(req) ? '' : '; Secure'}`;
async function whoami(req) {
  const t = cookie(req, 'neenpaint'); if (!t) return null;
  return (await sql`select u.id, u.username, u.admin, u.email, u.invite, u.pass is not null as haspass, u.google is not null as hasgoogle from sessions s join users u on u.id = s.user_id where s.hash = ${sha(t)} and s.expires > now()`)[0] || null;
}
async function start(req, id) { const t = rnd(32); await sql`insert into sessions values (${sha(t)}, ${id}, now() + ${DAYS} * interval '1 day')`; return setCookie(req, 'neenpaint', t, DAYS * 86400); }
const makePw = async p => { const salt = rnd(16); return salt + ':' + (await hashPw(p, salt, 64)).toString('hex'); };
const checkPw = async (p, saved) => { const [salt, h] = (saved || 'none:' + '0'.repeat(128)).split(':'), a = await hashPw(String(p ?? '').slice(0, 200), salt, 64); return timingSafeEqual(a, Buffer.from(h, 'hex')) && !!saved; };
const taken = e => { if (e.code === '23505') no(409, 'that username is taken'); throw e; };
const show = u => u && { id: u.id, username: u.username, admin: u.admin, email: u.email || '', invite: u.invite, password: u.haspass, google: u.hasgoogle };
const wipe = async keys => { if (keys.length) try { await del(keys); } catch (e) { console.error('blob delete failed', e.message); } };
async function send(key, type, headers) { const f = await get(key, { access: 'private' }); if (f?.statusCode !== 200) no(404, 'not found'); return new Response(f.stream, { headers: { 'content-type': type, 'x-content-type-options': 'nosniff', ...headers } }); }

// How two people stand, as the first one sees it: friends, sent (I asked), asked (they asked) or none
const between = async (me, id) => { const [f] = await sql`select ok, from_id from friends where (from_id = ${me.id} and to_id = ${id}) or (from_id = ${id} and to_id = ${me.id})`; return !f ? 'none' : f.ok ? 'friends' : f.from_id === me.id ? 'sent' : 'asked'; };

// A new account made from someone's invite link starts out as their friend
const invited = async (code, id) => { if (/^[a-f0-9]{16}$/.test(code || '')) await sql`insert into friends (from_id, to_id, ok) select id, ${id}, true from users where invite = ${code} and id <> ${id} on conflict do nothing`.then(() => sql`insert into notes (user_id, kind, from_id) select id, 'joined', ${id} from users where invite = ${code} and id <> ${id} on conflict do nothing`); };
// Tells someone what another person did, once per person and thing
const note = async (to, kind, from, ref = '') => { if (to !== from) await sql`insert into notes (user_id, kind, from_id, ref) values (${to}, ${kind}, ${from}, ${ref}) on conflict do nothing`; };

// A template is named by a key that doesn't give away whose files it points to
const keyed = ({ o, pg, ...r }) => ({ ...r, src: pg ? sha(o + '/' + pg).slice(0, 16) : null });
// The template behind a post, if it is still shared
const template = async id => (await sql`select p.user_id as o, i.id as pg, i.name, i.gap, i.thumb, i.ver, i.parts from posts p join items i on i.user_id = p.user_id and i.id = p.page and i.kind = 'page' where p.id = ${okId(id)} and not p.hidden and not i.hidden and i.src is null`)[0] || no(404, 'that template isn\'t shared any more');

// ---------- routes: "METHOD name", + needs an account, ! needs the admin ----------
const routes = {
  'GET me': async ({ me }) => json({ user: show(me), google: G_ID && G_SECRET ? APP + '/api/google' : null }),
  'POST join': async ({ req }) => {
    const d = await data(req), name = okName(d.username), pw = okPass(d.password), email = okMail(d.email); await limit('join:' + ip(req), 30, 60);
    const id = rnd(), pass = await makePw(pw); let u; try { [u] = await sql`insert into users (id, username, pass, email) values (${id}, ${name}, ${pass}, ${email}) returning invite`; } catch (e) { taken(e); }
    await invited(d.invite, id); return json({ user: { id, username: name, admin: false, email: email || '', invite: u.invite, password: true, google: false } }, 200, { 'set-cookie': await start(req, id) });
  },
  'POST login': async ({ req }) => {
    const d = await data(req), name = String(d.username ?? '').trim().toLowerCase().slice(0, 40); await limit('login:' + name, 10, 15);
    const [u] = await sql`select *, pass is not null as haspass, google is not null as hasgoogle from users where username = ${name}`;
    if (!await checkPw(d.password, u?.pass)) no(401, 'that username and password don\'t match');
    await sql`delete from hits where key = ${'login:' + name}`; return json({ user: show(u) }, 200, { 'set-cookie': await start(req, u.id) });
  },
  'POST logout': async ({ req }) => { const t = cookie(req, 'neenpaint'); if (t) await sql`delete from sessions where hash = ${sha(t)}`; return json({}, 200, { 'set-cookie': setCookie(req, 'neenpaint', '', 0) }); },
  'POST profile+': async ({ req, me }) => { const d = await data(req), name = okName(d.username), email = 'email' in d ? okMail(d.email) : me.email; try { await sql`update users set username = ${name}, email = ${email} where id = ${me.id}`; } catch (e) { taken(e); } return json({ user: { ...show(me), username: name, email: email || '' } }); },
  'POST face+': async ({ req, me }) => { const pic = okThumb((await data(req)).pic); await limit('face:' + me.id, 30, 1440); await sql`update users set pic = ${pic} where id = ${me.id}`; return json({}); }, // a small square jpeg made in the browser
  'POST leave+': async ({ req, me }) => { // delete the account and everything in it
    if (String((await data(req)).username) !== me.username) no(400, 'type your username to confirm');
    const keys = [...await sql`select key from files where user_id = ${me.id}`, ...await sql`select key from posts where user_id = ${me.id}`].map(r => r.key);
    await sql`delete from users where id = ${me.id}`; for (let i = 0; i < keys.length; i += 100) await wipe(keys.slice(i, i + 100));
    return json({}, 200, { 'set-cookie': setCookie(req, 'neenpaint', '', 0) });
  },

  // Google: only its anonymous id for the person is kept
  'GET google': async ({ req, q }) => {
    if (!G_ID || !G_SECRET) no(404, 'google sign-in is not set up'); const state = rnd(16), proof = rnd(32);
    const u = new URL('https://accounts.google.com/o/oauth2/v2/auth'); u.search = new URLSearchParams({ client_id: G_ID, redirect_uri: APP + '/api/google-back', response_type: 'code', scope: 'openid', state, code_challenge: createHash('sha256').update(proof).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account' });
    return new Response(null, { status: 302, headers: { location: u.href, 'cache-control': 'no-store', 'set-cookie': setCookie(req, 'neenpaint_g', [state, proof, /^[a-f0-9]{16}$/.test(q.get('i') || '') ? q.get('i') : ''].join('.'), 600) } });
  },
  'GET google-back': async ({ req, q, me }) => {
    const back = (why, extra) => { const h = new Headers({ location: APP + '/' + (why ? '?signin=' + why : ''), 'cache-control': 'no-store' }); h.append('set-cookie', setCookie(req, 'neenpaint_g', '', 0)); if (extra) h.append('set-cookie', extra); return new Response(null, { status: 302, headers: h }); };
    const [state, proof, code] = (cookie(req, 'neenpaint_g') || '').split('.'); if (!state || state !== q.get('state') || !q.get('code')) return back('failed');
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ code: q.get('code'), client_id: G_ID, client_secret: G_SECRET, redirect_uri: APP + '/api/google-back', grant_type: 'authorization_code', code_verifier: proof }) });
    if (!r.ok) { console.error('google token', r.status); return back('failed'); }
    const c = JSON.parse(Buffer.from((await r.json()).id_token.split('.')[1], 'base64url')); // straight from Google over https
    if (c.aud !== G_ID || !c.sub || !/^(https:\/\/)?accounts\.google\.com$/.test(c.iss) || c.exp * 1000 < Date.now()) return back('failed');
    let [u] = await sql`select id from users where google = ${c.sub}`;
    if (me) { if (u && u.id !== me.id) return back('used'); await sql`update users set google = ${c.sub} where id = ${me.id}`; return back('linked'); }
    const isNew = !u; for (let i = 0; !u && i < 5; i++) [u] = await sql`insert into users (id, username, google) values (${rnd()}, ${'unicorn' + (1000 + randomBytes(4).readUInt32BE() % 9e6)}, ${c.sub}) on conflict do nothing returning id`;
    if (isNew && u) await invited(code, u.id);
    return u ? back(isNew ? 'new' : '', await start(req, u.id)) : back('failed');
  },

  // ---------- saved gallery, private to its owner ----------
  'GET items+': async ({ me }) => json({ items: await sql`select id, kind, name, page, gap, guard, hidden, src, at::float8 as at from items where user_id = ${me.id}` }),
  'POST thumbs+': async ({ req, me }) => { const ids = ((await data(req)).ids || []).slice(0, 40).map(okId); return json({ thumbs: Object.fromEntries((await sql`select id, thumb from items where user_id = ${me.id} and id = any(${ids})`).map(r => [r.id, r.thumb])) }); },
  'GET file+': async ({ q, me }) => {
    const id = okId(q.get('id')), part = +q.get('part') || 0, [it] = await sql`select ver, parts from items where user_id = ${me.id} and id = ${id}`; if (!it || part >= it.parts) no(404, 'not found');
    return send(`saved/${me.id}/${id}/${it.ver}-${part}`, 'image/png', { 'cache-control': 'private, no-store', 'x-parts': String(it.parts) });
  },
  'PUT file+': async ({ req, q, me }) => {
    const id = okId(q.get('id')), ver = okId(q.get('ver')), part = Math.min(9, Math.max(0, q.get('part') | 0)), b = await body(req, PART);
    if (!part && b.readUInt32BE(0) !== 0x89504e47) no(400, 'not a picture');
    const [{ used }] = await sql`select coalesce(sum(bytes), 0)::float8 used from files where user_id = ${me.id}`; if (used + b.length > SPACE) no(507, 'your account is full');
    await limit('file:' + me.id, 300, 1440); const key = `saved/${me.id}/${id}/${ver}-${part}`;
    await sql`insert into files values (${key}, ${me.id}, ${id}, ${ver}, ${b.length}) on conflict (key) do update set bytes = excluded.bytes`.catch(e => { if (e.code === '23503') no(401, 'log in first'); throw e; });
    await put(key, b, { access: 'private', contentType: 'image/png', addRandomSuffix: false, allowOverwrite: true });
    if (!(await sql`select 1 from files where key = ${key}`).length) await wipe([key]); return json({}); // the account was deleted meanwhile
  },
  'PUT item+': async ({ req, me }) => { // files first, then this makes them current
    const d = await data(req), id = okId(d.id), ver = okId(d.ver), kind = d.kind === 'page' ? 'page' : 'picture', parts = Math.min(10, Math.max(1, d.parts | 0)), at = Number.isSafeInteger(d.at) && d.at > 0 ? d.at : no(400, 'bad date'), thumb = okThumb(d.thumb);
    const page = d.page ? okId(d.page) : '', name = text(d.name, 60), gap = Math.min(40, Math.max(0, d.gap | 0)), src = /^[a-f0-9]{16}$/.test(d.src || '') ? d.src : null;
    const [{ n }] = await sql`select count(*)::int n from items where user_id = ${me.id} and id <> ${id}`; if (n >= ITEMS) no(507, 'your account is full');
    const [{ f }] = await sql`select count(*)::int f from files where user_id = ${me.id} and item = ${id} and ver = ${ver}`; if (f < parts) no(400, 'the picture did not finish uploading');
    await sql`insert into items (user_id, id, kind, name, page, gap, guard, hidden, at, thumb, ver, parts, src) values (${me.id}, ${id}, ${kind}, ${name}, ${page}, ${gap}, ${d.guard !== false}, ${!!d.hidden}, ${at}, ${thumb}, ${ver}, ${parts}, ${src})
      on conflict (user_id, id) do update set name = excluded.name, page = excluded.page, gap = excluded.gap, guard = excluded.guard, hidden = excluded.hidden, at = excluded.at, thumb = excluded.thumb, ver = excluded.ver, parts = excluded.parts, src = coalesce(items.src, excluded.src)`;
    if (name) await sql`update posts set title = ${name} where user_id = ${me.id} and item = ${id} and title <> ${name}`; // one name everywhere
    await wipe((await sql`delete from files where user_id = ${me.id} and item = ${id} and ver <> ${ver} returning key`).map(r => r.key)); return json({});
  },
  'DELETE item+': async ({ q, me }) => { const id = okId(q.get('id')); await sql`delete from items where user_id = ${me.id} and id = ${id}`; const posted = await sql`delete from posts where user_id = ${me.id} and item = ${id} returning key`; await wipe([...posted, ...await sql`delete from files where user_id = ${me.id} and item = ${id} returning key`].map(r => r.key)); return json({}); },

  // ---------- friends: both people have to agree ----------
  'GET friends+': async ({ me }) => {
    const rows = await sql`select u.username as name, f.ok, f.from_id = ${me.id} as mine from friends f join users u on u.id = case when f.from_id = ${me.id} then f.to_id else f.from_id end where f.from_id = ${me.id} or f.to_id = ${me.id} order by u.username`;
    return json({ friends: rows.filter(r => r.ok).map(r => r.name) });
  },
  'GET notes+': async ({ me }) => json({ notes: await sql`select n.kind, u.username as name, n.seen, (extract(epoch from n.created) * 1000)::float8 as at, coalesce(p.title, i.name, '') as title, case when n.kind = 'ask' then (select case when f.ok then 'friends' when f.to_id = n.user_id then 'asked' end from friends f where (f.from_id = n.from_id and f.to_id = n.user_id) or (f.from_id = n.user_id and f.to_id = n.from_id)) end as friend
    from notes n join users u on u.id = n.from_id left join posts p on n.kind = 'like' and p.id = n.ref left join items i on n.kind = 'template' and i.user_id = n.user_id and i.id = n.ref where n.user_id = ${me.id} order by n.created desc limit 50` }),
  'POST seen+': async ({ me }) => { await sql`update notes set seen = true where user_id = ${me.id} and not seen`; return json({}); },

  // ---------- templates from pictures people posted ----------
  'GET templates+': async ({ q, me }) => {
    const before = Number(q.get('before')) || 9e12, rows = await sql`select * from (select distinct on (p.user_id, p.page) p.id, i.name, i.thumb, u.username as by, p.user_id as o, i.id as pg, (extract(epoch from p.created) * 1000)::float8 as at from posts p join users u on u.id = p.user_id join items i on i.user_id = p.user_id and i.id = p.page and i.kind = 'page' where not p.hidden and not i.hidden and i.src is null and p.user_id <> ${me.id} order by p.user_id, p.page, p.created desc) t where at < ${before} order by at desc limit ${PER_PAGE + 1}`;
    return json({ templates: rows.slice(0, PER_PAGE).map(keyed), more: rows.length > PER_PAGE });
  },
  'GET template+': async ({ q }) => { const t = await template(q.get('id')), part = +q.get('part') || 0; if (part >= t.parts) no(404, 'not found'); return send(`saved/${t.o}/${t.pg}/${t.ver}-${part}`, 'image/png', { 'cache-control': 'private, no-store', 'x-parts': String(t.parts) }); },
  'POST use+': async ({ req, me }) => { // taking a copy, which tells the owner once
    const t = await template((await data(req)).id); await limit('use:' + me.id, 100, 1440);
    await note(t.o, 'template', me.id, t.pg);
    const { name, gap, thumb, src } = keyed(t); return json({ name, gap, thumb, src });
  },
  'GET find+': async ({ q, me }) => { // look people up by username
    const s = String(q.get('name') ?? '').toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20); if (s.length < 2) no(400, 'type at least 2 characters'); await limit('find:' + me.id, 200, 60);
    const rows = await sql`select u.username as name, f.ok, f.from_id = ${me.id} as mine from users u left join friends f on (f.from_id = ${me.id} and f.to_id = u.id) or (f.to_id = ${me.id} and f.from_id = u.id) where u.id <> ${me.id} and strpos(u.username, ${s}) > 0 order by strpos(u.username, ${s}), length(u.username), u.username limit 10`;
    return json({ people: rows.map(r => ({ name: r.name, friend: r.ok === null ? 'none' : r.ok ? 'friends' : r.mine ? 'sent' : 'asked' })) });
  },
  'POST friend+': async ({ req, me }) => { // on: ask, or accept if they asked first. off: cancel, decline or remove
    const d = await data(req), [u] = await sql`select id from users where username = ${String(d.name ?? '').toLowerCase().slice(0, 40)}`; if (!u) no(404, 'nobody has that username'); if (u.id === me.id) no(400, 'that\'s your own profile');
    if (d.on) {
      await limit('friend:' + me.id, 60, 1440); const [asked] = await sql`insert into friends (from_id, to_id) values (${me.id}, ${u.id}) on conflict do nothing returning ok`;
      if (asked) await sql`insert into notes (user_id, kind, from_id) values (${u.id}, 'ask', ${me.id}) on conflict (user_id, kind, from_id, ref) do update set seen = false, created = now()`;
      await sql`update friends set ok = true where from_id = ${u.id} and to_id = ${me.id}`;
    } else {
      const [f] = await sql`delete from friends where (from_id = ${me.id} and to_id = ${u.id}) or (from_id = ${u.id} and to_id = ${me.id}) returning ok, from_id`;
      if (f && !f.ok && f.from_id === me.id) await sql`delete from notes where user_id = ${u.id} and kind = 'ask' and from_id = ${me.id}`; // a request taken back
    }
    return json({ friend: await between(me, u.id) });
  },

  // ---------- shared gallery, public ----------
  'GET shared': async ({ q, me }) => {
    const all = !q.get('friends'); if (!all && !me) no(401, 'log in first');
    const before = Number(q.get('before')) || 9e12, rows = await sql`select p.id, p.title, p.thumb, u.username as by, (extract(epoch from p.created) * 1000)::float8 as at, (select count(*)::int from likes where post_id = p.id) as likes, exists(select 1 from likes where post_id = p.id and user_id = ${me?.id ?? ''}) as liked, p.user_id as o, (select i.id from items i where i.user_id = p.user_id and i.id = p.page and i.kind = 'page' and not i.hidden and i.src is null) as pg from posts p join users u on u.id = p.user_id where not p.hidden and p.created < to_timestamp(${before / 1000}) and (${all}::boolean or exists(select 1 from friends f where f.ok and ((f.from_id = ${me?.id ?? ''} and f.to_id = p.user_id) or (f.to_id = ${me?.id ?? ''} and f.from_id = p.user_id)))) order by p.created desc limit ${PER_PAGE + 1}`;
    return json({ posts: rows.slice(0, PER_PAGE).map(keyed), more: rows.length > PER_PAGE });
  },
  'GET person': async ({ q, me }) => { // a public profile: only what they posted
    const before = Number(q.get('before')) || 9e12, [u] = await sql`select u.id, u.username, u.pic as face from users u where u.username = ${String(q.get('name') ?? '').toLowerCase().slice(0, 40)}`;
    if (!u) no(404, 'nobody has that username'); const { id, ...person } = u;
    const rows = await sql`select p.id, p.title, p.thumb, ${u.username} as by, (extract(epoch from p.created) * 1000)::float8 as at, (select count(*)::int from likes where post_id = p.id) as likes, exists(select 1 from likes where post_id = p.id and user_id = ${me?.id ?? ''}) as liked, p.user_id as o, (select i.id from items i where i.user_id = p.user_id and i.id = p.page and i.kind = 'page' and not i.hidden and i.src is null) as pg from posts p where p.user_id = ${id} and not p.hidden and p.created < to_timestamp(${before / 1000}) order by p.created desc limit ${PER_PAGE + 1}`;
    return json({ person, friend: me && me.id !== id ? await between(me, id) : null, posts: rows.slice(0, PER_PAGE).map(keyed), more: rows.length > PER_PAGE });
  },
  'GET picture': async ({ q, me }) => {
    const [p] = await sql`select key, hidden, user_id from posts where id = ${okId(q.get('id'))}`; if (!p || (p.hidden && !me?.admin)) no(404, 'not found');
    return send(p.key, 'image/jpeg', { 'cache-control': p.hidden ? 'private, no-store' : 'public, max-age=300' });
  },
  'POST share+': async ({ req, me }) => {
    const b = await body(req, PART), n = b.length > 8 ? b.readUInt32BE(0) : 0; // [length][json][jpeg]
    if (!n || n > 200000 || n + 4 > b.length) no(400, 'bad request'); let d; try { d = JSON.parse(b.subarray(4, 4 + n)); } catch { no(400, 'bad request'); }
    const img = b.subarray(4 + n), thumb = okThumb(d.thumb), title = text(d.title, 60) || 'untitled'; if (img[0] !== 0xff || img[1] !== 0xd8 || img[2] !== 0xff) no(400, 'not a picture');
    await limit('share:' + me.id, 20, 1440); const id = rnd(8), key = `shared/${id}`;
    await put(key, img, { access: 'private', contentType: 'image/jpeg', addRandomSuffix: false });
    await sql`insert into posts (id, user_id, title, thumb, key, item, page) values (${id}, ${me.id}, ${title}, ${thumb}, ${key}, ${d.item ? okId(d.item) : null}, ${d.page ? okId(d.page) : null})`; return json({ id });
  },
  'DELETE share+': async ({ q, me }) => { const [p] = await sql`delete from posts where id = ${okId(q.get('id'))} and (user_id = ${me.id} or ${me.admin}) returning key`; if (!p) no(404, 'not found'); await wipe([p.key]); return json({}); },
  'POST like+': async ({ req, me }) => { // one like per person per picture
    const d = await data(req), id = okId(d.id); await limit('like:' + me.id, 600, 60);
    if (d.on) { const [p] = await sql`select user_id from posts where id = ${id} and not hidden`; if (!p) no(404, 'not found'); await sql`insert into likes (post_id, user_id) values (${id}, ${me.id}) on conflict do nothing`; await note(p.user_id, 'like', me.id, id); }
    else { await sql`delete from likes where post_id = ${id} and user_id = ${me.id}`; await sql`delete from notes where kind = 'like' and from_id = ${me.id} and ref = ${id}`; }
    return json((await sql`select count(*)::int as likes, coalesce(bool_or(user_id = ${me.id}), false) as liked from likes where post_id = ${id}`)[0]);
  },
  // A report hides the post until the admin looks. One already reviewed stays up, but is listed again.
  'POST report': async ({ req, me }) => { const id = okId((await data(req)).id); await limit('report:' + (me?.id || ip(req)), 30, 1440); await sql`update posts set reports = reports + 1, hidden = not reviewed where id = ${id}`; return json({}); },
  'GET review!': async () => json({ posts: await sql`select p.id, p.title, p.thumb, p.reports, u.username as by from posts p join users u on u.id = p.user_id where p.reports > 0 order by p.created desc limit 100` }),
  'POST keep!': async ({ req }) => { await sql`update posts set hidden = false, reviewed = true, reports = 0 where id = ${okId((await data(req)).id)}`; return json({}); },
};

export async function handle(req) {
  try {
    const u = new URL(req.url), name = u.searchParams.get('p') || u.pathname.split('/').pop(), k = req.method + ' ' + name, find = s => Object.hasOwn(routes, s) && routes[s], fn = find(k) || find(k + '+') || find(k + '!');
    if (!fn) no(404, 'not found');
    if (req.method !== 'GET' && req.headers.get('x-neenpaint') !== '1') no(403, 'not allowed'); // other sites can't send this header
    const me = await whoami(req); if (find(k) !== fn && !me) no(401, 'log in first'); if (find(k + '!') === fn && !me.admin) no(403, 'not allowed');
    return await fn({ req, me, q: u.searchParams });
  } catch (e) { if (e instanceof Oops) return json({ error: e.message }, e.status); console.error(e); return json({ error: 'something went wrong. try again' }, 500); }
}
export default { fetch: handle };
