import { vault, BIO, PIN_LEN, atHome } from '../vault.js';
const $ = i => document.getElementById(i), V = vault('tarayya-unlock-test'), KEY = 'tarayya-unlock-test-log';
const SECRET = 'Pretend groceries, 10';
let log = JSON.parse(localStorage.getItem(KEY) || '[]'), busy = false;
const phone = () => { const u = navigator.userAgent, m = u.match(/(?:iPhone|iPad).*? OS (\d+)|Android (\d+)/); return m ? (m[1] ? 'iPhone, iOS ' + m[1] : 'Android ' + m[2]) : 'computer' };
const note = t => { log.unshift(`${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC, ${phone()}, ${atHome() ? 'home screen' : 'browser'}: ${t}`); log = log.slice(0, 40); localStorage.setItem(KEY, JSON.stringify(log)) };
const say = t => { $('msg').textContent = t };
const draw = async () => {
  const st = await V.status();
  $('s-new').hidden = !!st; $('s-open').hidden = !V.isOpen; $('s-shut').hidden = !st || V.isOpen; $('s-more').hidden = !st;
  $('on').disabled = !!st?.bio; $('on').textContent = st?.bio ? 'It’s on' : 'Turn it on'; $('ubio').disabled = !st?.bio;
  $('log').replaceChildren(...log.map(t => { const li = document.createElement('li'); li.textContent = t; return li }));
};
const WHY = {
  cancel: 'It was closed or didn’t recognise you. Try again.', again: 'Nearly there. Tap the same button once more to finish.',
  noprf: `This phone can’t use ${BIO} to protect the records. The PIN will do it instead.`, nobio: `Turn on ${BIO} first.`, fail: 'Something went wrong. Try again.'
};
const run = (id, name, f) => { $(id).onclick = async () => {
  if (busy) return; busy = true; const t = performance.now();
  try { await f(); note(`${name}: worked (${((performance.now() - t) / 1000).toFixed(1)} s)`) } catch (e) {
    if (e.skip) say(e.message);
    else { say(e.code == 'wrong' ? 'That PIN isn’t right.' : e.code == 'wait' ? `Too many tries. Wait until ${new Date(e.until).toLocaleTimeString()}.` : WHY[e.code] || 'Something went wrong. Try again.'); note(`${name}: ${e.code || e.name}${e.why ? ' ' + e.why : ''}`) }
  }
  busy = false; draw();
} };
const digits = id => { const v = $(id).value; $(id).value = ''; if (!new RegExp(`^\\d{${PIN_LEN}}$`).test(v)) throw Object.assign(Error('Type six digits.'), { skip: 1 }); return v };
const opened = d => { if (d.secret !== SECRET) throw Error('mismatch'); say('Unlocked, and the pretend entry came back correctly.'); $('secret').textContent = 'Unlocked entry: ' + d.secret };
run('make', 'set a PIN', async () => { await V.create(digits('np'), { secret: SECRET }); $('secret').textContent = 'Unlocked entry: ' + SECRET; say(`Saved. Now turn on ${BIO}.`) });
run('on', 'turn on ' + BIO, async () => { say('Follow what your phone shows.'); await V.addBio(); say(`${BIO[0].toUpperCase() + BIO.slice(1)} is on. Now lock it.`) });
run('ubio', 'unlock with ' + BIO, async () => opened(await V.openBio()));
run('upin', 'unlock with the PIN', async () => opened(await V.openPin(digits('up'))));
$('lock').onclick = () => { V.lock(); $('secret').textContent = ''; say('Locked. Unlock it both ways.'); draw() };
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(log.join('\n')); say('Report copied.') } catch { say('Couldn’t copy. Select the report and copy it by hand.') } };
$('erase').onclick = async () => { if (!confirm('Erase the test PIN, the pretend entry and the report?')) return; await V.erase(); localStorage.removeItem(KEY); log = []; say('Erased. You can also delete the Tarayya passkey in your phone’s password settings.'); draw() };
document.querySelectorAll('.bio').forEach(e => { e.textContent = BIO });
const st = await V.status();
if (!st) note(`${BIO} available: ${await V.bioReady() ? 'yes' : 'no'}`);
say(st ? 'Locked. Unlock it both ways.' : 'Ready. Start with step 1.');
draw();
