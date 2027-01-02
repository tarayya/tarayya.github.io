/* Google Drive: each person's phone writes one file in that person's own Drive and only reads the other's.
   The pass Google gives lasts about an hour and stays in memory. Nothing here runs until a person connects Drive. */
export const FILE = 'tarayya-records.json';
const SCOPE = 'https://www.googleapis.com/auth/drive.file', API = 'https://www.googleapis.com/';
const fail = (code, more) => Object.assign(Error(code), { code }, more);
let token = '', until = 0, user = null;
const loads = {};
const script = src => loads[src] ??= new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = src; s.onload = ok;
  s.onerror = () => { delete loads[src]; s.remove(); no(fail('offline')) };
  document.head.append(s);
});
export const warm = () => script('https://accounts.google.com/gsi/client');
export const live = () => !!token && Date.now() < until;
export const forget = () => { token = ''; until = 0; user = null };
/* must run straight from a tap, because it opens Google's window */
export const signIn = async (cfg, other, mail) => {
  if (live()) return;
  await warm();
  await new Promise((ok, no) => google.accounts.oauth2.initTokenClient({
    client_id: cfg.c, scope: SCOPE, prompt: other ? 'select_account' : '', ...(/@/.test(mail || '') && !other ? { login_hint: mail } : {}),
    callback: r => {
      if (r.error) return no(fail(r.error == 'access_denied' ? 'denied' : 'google', { why: r.error }));
      if (!google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return no(fail('denied'));
      user = null; token = r.access_token; until = Date.now() + (r.expires_in - 60) * 1000; ok();
    },
    error_callback: e => no(fail(e.type == 'popup_failed_to_open' ? 'blocked' : e.type == 'popup_closed' ? 'closed' : 'google', { why: e.type }))
  }).requestAccessToken());
};
const call = async (path, o = {}) => {
  let r;
  try { r = await fetch(API + path, { ...o, cache: 'no-store', headers: { Authorization: 'Bearer ' + token, ...o.headers } }) } catch { throw fail('offline') }
  if (r.status == 401) { forget(); throw fail('expired') }
  if (!r.ok) { let why = ''; try { why = (await r.json()).error?.errors?.[0]?.reason || '' } catch {} throw fail('drive', { status: r.status, why }) }
  return r;
};
const json = body => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const at = id => 'drive/v3/files/' + encodeURIComponent(id);
/* which Google account this pass belongs to */
export const who = async () => { if (!user) { const u = (await (await call('drive/v3/about?fields=user(permissionId,emailAddress,displayName)')).json()).user; user = { id: u.permissionId, mail: u.emailAddress || u.displayName || 'an account Google didn’t name' } } return user };
export const list = async () => (await (await call('drive/v3/files?' + new URLSearchParams({ q: `name='${FILE}' and trashed=false`, fields: 'files(id,ownedByMe,shared)', orderBy: 'createdTime' }))).json()).files;
export const read = async id => { const t = await (await call(at(id) + '?alt=media')).text(); if (!t.trim()) return null; try { return tidy(JSON.parse(t)) } catch (e) { throw e.code ? e : fail('badfile') } };
export const make = async () => (await (await call('drive/v3/files?fields=id', { method: 'POST', ...json({ name: FILE, mimeType: 'application/json' }) })).json()).id;
export const write = (id, doc) => call(`upload/${at(id)}?uploadType=media`, { method: 'PATCH', ...json(doc) });
export const share = (id, mail) => call(at(id) + '/permissions?sendNotificationEmail=false', { method: 'POST', ...json({ type: 'user', role: 'reader', emailAddress: mail }) });
/* a partner's file link, or a whole message with the link in it */
export const fileLink = id => `https://drive.google.com/file/d/${id}/view`;
export const fileId = s => { s = String(s).trim(); return (s.match(/\/d\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/) || s.match(/^([\w-]{20,})$/) || [])[1] || '' };
/* with an id, Google shows exactly that file; without one it searches the files shared with this person */
export const pick = async (cfg, id) => {
  await script('https://apis.google.com/js/api.js');
  await new Promise((ok, no) => gapi.load('picker', { callback: ok, onerror: () => no(fail('offline')) }));
  return new Promise(ok => {
    const g = google.picker, v = new g.DocsView(g.ViewId.DOCS).setMode(g.DocsViewMode.LIST);
    id ? v.setFileIds(id) : v.setOwnedByMe(false).setQuery(FILE);
    new g.PickerBuilder().setAppId(cfg.p).setDeveloperKey(cfg.k).setOAuthToken(token).addView(v).setTitle('Choose your partner’s file')
      .setCallback(d => { if (d.action == g.Action.PICKED) ok(d.docs[0].id); if (d.action == g.Action.CANCEL) ok('') }).build().setVisible(true);
  });
};

/* Files from Drive are checked before the app uses them: right shape, real numbers and dates, and no text that could act as page code. */
const KINDS = 'spend give income move save borrow repay lend back take pay send out in debt'.split(' ');
const scrub = v => {
  if (typeof v == 'string') return v.replace(/[<>"]/g, c => ({ '<': '‹', '>': '›', '"': '”' })[c]);
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v == 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => /^[\w@|-]{1,80}$/.test(k) && k != '__proto__').map(([k, x]) => [k, scrub(x)]));
  return v;
};
const need = c => { if (!c) throw fail('badfile') };
const id = x => /^[\w@-]{1,60}$/.test(String(x)), n = Number.isFinite, day = d => /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d), cur = c => c == 'USD' || c == 'NGN', text = x => x == null || typeof x == 'string';
export const tidy = raw => {
  need(raw?.app == 'tarayya' && raw.tab);
  if (raw.v > 4) throw fail('newer');
  const d = scrub(raw), t = d.tab;
  need(n(d.rev) && typeof d.dev == 'string' && typeof d.name == 'string');
  for (const k of ['T', 'B', 'A', 'C', 'Z', 'G', 'people', 'nos']) need(Array.isArray(t[k]));
  for (const k of ['closed', 'none', 'real']) t[k] ??= {};
  for (const k of ['bin', 'asks']) need(Array.isArray(t[k] ??= []));
  t.said ??= {}; t.last ??= {}; t.gk ??= {}; need(Object.values(t.gk).every(n));
  need(t.only == null || cur(t.only)); need(t.B.length > 0 && t.B.length < 600 && n(t.n));
  t.C.forEach(c => need(id(c.id) && text(c.n)));
  const cats = new Set(t.C.map(c => c.id)), acs = new Set(t.A.map(a => a.id)), pots = new Set(t.Z.map(z => z.id)), ac = x => !x || x == '__debt' || acs.has(x);
  t.A.forEach(a => need(id(a.id) && text(a.n) && cur(a.c) && cats.has(a.cat) && n(a.o)));
  t.Z.forEach(z => need(id(z.id) && text(z.n) && acs.has(z.at) && n(z.o)));
  t.B.forEach(b => { need(n(b.rate) && Array.isArray(b.L)); b.L.forEach(l => need(id(l.id) && KINDS.includes(l.k) && cur(l.c) && n(l.p) && typeof l.n == 'string' && text(l.db))) });
  need(Array.isArray(t.O ??= []) && t.O.every(o => o && typeof o.n == 'string' && cur(o.c) && n(o.v)));
  const entry = e => need(id(e.id) && KINDS.includes(e.k) && cur(e.c) && n(e.amt) && day(e.d) && ac(e.ac) && ac(e.ac2) && (!e.pot || pots.has(e.pot)) && (e.rate == null || n(e.rate)) && (e.got == null || n(e.got)) && (e.split == null || Array.isArray(e.split) && e.split.every(p => acs.has(p.ac) && n(p.amt))) && (e.inv == null || id(e.inv) && e.k == 'save') && (e.src == null || Array.isArray(e.src) && ['pay', 'repay', 'move', 'save', 'out', 'send'].includes(e.k) && e.src.every(s => s && n(s.a) && ac(s.ac) && (!s.z || pots.has(s.z) && acs.has(s.ac)) && (!s.l || id(s.l)))) && (e.at == null || n(e.at)) && text(e.to) && text(e.note) && text(e.due));
  t.T.forEach(entry);
  t.asks.forEach(a => need(id(a.id) && id(a.t) && ['edit', 'del'].includes(a.w) && (a.w == 'del' || n(a.amt) && day(a.d) && text(a.note))));
  Object.values(t.closed).forEach(c => need(c.carry && Object.values(c.carry).every(n) && Array.isArray(c.real) && c.real.every(r => cur(r.c) && n(r.v))));
  need(Array.isArray(d.R ??= [])); d.R.forEach(r => need(id(r.id) && cur(r.c) && n(r.m) && [0, 1, 2].includes(r.who) && Array.isArray(r.h) && r.h.length && text(r.br) && r.h.every(h => n(h.v) && day(h.d) && (h.at == null || n(h.at)))));
  if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(d.photo || '')) d.photo = '';
  d.name = d.name.slice(0, 24);
  return d;
};
export const parseSetup = s => { const h = new URLSearchParams(String(s).split('#')[1] || ''), c = { c: h.get('c'), k: h.get('k'), p: h.get('p') }; return okSetup(c) ? c : null };
export const okSetup = c => /^[\w.-]+\.apps\.googleusercontent\.com$/.test(c.c || '') && /^[\w-]{20,}$/.test(c.k || '') && /^\d+$/.test(c.p || '');
