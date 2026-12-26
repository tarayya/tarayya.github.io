/* The vault: everything Tarayya keeps on this phone goes through here, encrypted.
   A random main key encrypts the records. That key is itself stored locked twice:
   once by the PIN (together with a key this browser will not export), and once by Face ID or fingerprint. */
const rnd = n => crypto.getRandomValues(new Uint8Array(n));
const bytes = s => new TextEncoder().encode(s);
const AES = 'AES-GCM', ROUNDS = 600000;
const fail = (code, more) => Object.assign(Error(code), { code }, more);

export const PIN_LEN = 6;
export const weakPin = p => /^(\d)\1+$/.test(p) || '01234567890'.includes(p) || '09876543210'.includes(p);
/* how long to wait after this many wrong PINs in a row */
export const pause = n => n < 5 ? 0 : [30, 60, 300][n - 5] * 1000 || 900000;

export const vault = name => {
  let db, key = null, rev = 0, half = null;

  const base = () => db ??= new Promise((ok, no) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); db = null }; ok(r.result) };
    r.onerror = () => { db = null; no(r.error) };
  });
  /* all reads and writes in f happen together, or not at all */
  const tx = async (mode, f) => {
    const d = await base();
    return new Promise((ok, no) => {
      const t = d.transaction('kv', mode, { durability: 'strict' }), s = t.objectStore('kv');
      let out, bad;
      t.oncomplete = () => ok(out);
      t.onabort = t.onerror = () => no(bad || t.error || fail('storage'));
      f(s, v => { out = v }, e => { bad = e; t.abort() });
    });
  };
  const get = k => tx('readonly', (s, ok) => { const r = s.get(k); r.onsuccess = () => ok(r.result) });
  const put = (k, v) => tx('readwrite', s => { s.put(v, k) });

  const seal = async (k, data, tag) => { const iv = rnd(12); return { iv, ct: await crypto.subtle.encrypt({ name: AES, iv, additionalData: bytes(tag) }, k, data) } };
  const unseal = (k, box, tag) => crypto.subtle.decrypt({ name: AES, iv: box.iv, additionalData: bytes(tag) }, k, box.ct);
  const mainKey = raw => crypto.subtle.importKey('raw', raw, AES, true, ['encrypt', 'decrypt']);

  const pinKey = async (pin, salt, rounds) => crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds },
    await crypto.subtle.importKey('raw', bytes(pin), 'PBKDF2', false, ['deriveKey']), { name: AES, length: 256 }, false, ['encrypt', 'decrypt']);
  const bioKey = async out => crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: bytes('tarayya face or fingerprint') },
    await crypto.subtle.importKey('raw', out, 'HKDF', false, ['deriveKey']), { name: AES, length: 256 }, false, ['encrypt', 'decrypt']);

  const pinBox = async (pin, dev) => {
    const salt = rnd(16), raw = await crypto.subtle.exportKey('raw', key);
    const inner = await seal(await pinKey(pin, salt, ROUNDS), raw, 'pin');
    const outer = await seal(dev, inner.ct, 'phone');
    return { salt, rounds: ROUNDS, inner: inner.iv, ...outer };
  };
  const pinOpen = async (pin, box, dev) => {
    const ct = await unseal(dev, box, 'phone');
    return unseal(await pinKey(pin, box.salt, box.rounds), { iv: box.inner, ct }, 'pin');
  };
  const read = async k => {
    const d = await get('data');
    if (!d) throw fail('nodata');
    const v = JSON.parse(new TextDecoder().decode(await unseal(k, d, 'records')));
    key = k; rev = d.rev;
    return v;
  };
  /* counts the try before checking it, so closing the app does not give a free guess */
  const tryPin = async pin => {
    let L = await get('lock');
    if (!L) throw fail('nolock');
    if (Date.now() < L.until) throw fail('wait', { until: L.until });
    const tries = L.tries + 1, until = pause(tries) ? Date.now() + pause(tries) : 0;
    await put('lock', L = { ...L, tries, until });
    let raw;
    try { raw = await pinOpen(pin, L.pin, await get('phone')) } catch { throw until ? fail('wait', { until }) : fail('wrong', { left: 5 - tries }) }
    await put('lock', { ...L, tries: 0, until: 0 });
    return raw;
  };

  /* ask Face ID or fingerprint for its secret; the phone gives the same one each time */
  const ask = async ({ id, salt }, signal) => {
    const c = await navigator.credentials.get({ signal, publicKey: { challenge: rnd(32), userVerification: 'required', timeout: 60000, allowCredentials: [{ type: 'public-key', id, transports: ['internal'] }], extensions: { prf: { eval: { first: salt } } } } });
    return c.getClientExtensionResults().prf?.results?.first;
  };
  const told = e => e.code && typeof e.code == 'string' ? e : fail(e.name == 'NotAllowedError' || e.name == 'AbortError' ? 'cancel' : 'fail', { why: e.name });

  return {
    async status() { const L = await get('lock'); return L ? { bio: !!L.bio, until: L.until } : null },
    get isOpen() { return !!key },
    async create(pin, data) {
      if (await get('lock')) throw fail('exists');
      const text = bytes(JSON.stringify(data));
      key = await crypto.subtle.generateKey({ name: AES, length: 256 }, true, ['encrypt', 'decrypt']);
      const dev = await crypto.subtle.generateKey({ name: AES, length: 256 }, false, ['encrypt', 'decrypt']);
      const L = { v: 1, pin: await pinBox(pin, dev), bio: null, tries: 0, until: 0 }, d = await seal(key, text, 'records');
      try { await tx('readwrite', s => { s.add(dev, 'phone'); s.add(L, 'lock'); s.add({ rev: 1, ...d }, 'data') }) } catch (e) { key = null; throw e }
      rev = 1;
      navigator.storage?.persist?.().catch(() => {});
    },
    async openPin(pin) { return read(await mainKey(await tryPin(pin))) },
    async checkPin(pin) { await tryPin(pin) },
    async setPin(pin) {
      const box = await pinBox(pin, await get('phone')), L = await get('lock');
      await put('lock', { ...L, pin: box, tries: 0, until: 0 });
    },
    async bioReady() { try { return !!window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable() } catch { return false } },
    /* some phones need a second tap before they hand over the secret: that is the 'again' answer */
    async addBio() {
      let out;
      try {
        if (!half) {
          const salt = rnd(32), c = await navigator.credentials.create({ publicKey: { challenge: rnd(32), rp: { name: 'Tarayya' }, user: { id: rnd(16), name: 'Tarayya', displayName: 'Tarayya' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], timeout: 60000, attestation: 'none', authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' }, extensions: { prf: { eval: { first: salt } } } } });
          const p = c.getClientExtensionResults().prf;
          if (p?.enabled === false) throw fail('noprf');
          half = { id: new Uint8Array(c.rawId), salt }; out = p?.results?.first;
          if (!out) try { out = await ask(half) } catch { throw fail('again') }
        } else out = await ask(half);
        if (!out) { half = null; throw fail('noprf') }
      } catch (e) { throw told(e) }
      const box = await seal(await bioKey(out), await crypto.subtle.exportKey('raw', key), 'bio'), L = await get('lock');
      await put('lock', { ...L, bio: { ...half, ...box } }); half = null;
    },
    async dropBio() { half = null; const L = await get('lock'); await put('lock', { ...L, bio: null }) },
    async openBio(check, signal) {
      const L = await get('lock'); if (!L?.bio) throw fail('nobio');
      let raw;
      try { const out = await ask(L.bio, signal); if (!out) throw fail('noprf'); raw = await unseal(await bioKey(out), L.bio, 'bio') } catch (e) { throw told(e) }
      if (L.tries || L.until) await put('lock', { ...L, tries: 0, until: 0 });
      return check ? true : read(await mainKey(raw));
    },
    async save(data) {
      if (!key) throw fail('locked');
      const text = bytes(JSON.stringify(data)), was = rev, box = await seal(key, text, 'records');
      await tx('readwrite', (s, ok, no) => { const r = s.get('data'); r.onsuccess = () => r.result?.rev === was ? s.put({ rev: was + 1, ...box }, 'data') : no(fail('elsewhere')) });
      rev = was + 1;
    },
    lock() { key = null; half = null; rev = 0 },
    async erase() {
      key = null; half = null; (await base()).close(); db = null;
      await new Promise((ok, no) => { const r = indexedDB.deleteDatabase(name); r.onsuccess = ok; r.onerror = () => no(r.error); r.onblocked = () => no(fail('elsewhere')) });
    }
  };
};

const ua = navigator.userAgent;
export const BIO = /iPhone|iPad/.test(ua) ? 'Face ID' : /Android/.test(ua) ? 'fingerprint' : 'Touch ID';
export const atHome = () => matchMedia('(display-mode: standalone)').matches || !!navigator.standalone;
