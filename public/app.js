import { WebSession } from '/voice/index.js';
const $ = id => document.getElementById(id);
let session = null, prompt_ = null, busy = false, tick;
const api = async (path, body) => {
  const r = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  const d = await r.json();
  if (!r.ok) throw new Error(d.error);
  return d;
};
const mmss = s => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
const look = v => { document.documentElement.dataset.look = v; $('look').value = v; try { localStorage.look = v; } catch {} };
try { look(localStorage.look || 'orb'); } catch { look('orb'); }
$('look').onchange = e => look(e.target.value);
function show(u) {
  document.body.classList.add('in'); $('auth').hidden = true; $('home').hidden = false; $('msg').textContent = '';
  $('left').textContent = `Time left: ${mmss(u.free + u.paid)}` + (u.paid ? `, valid until ${new Date(u.paidUntil).toLocaleDateString('en-IN')}` : '');
  $('plans').replaceChildren(...Object.entries(u.plans).map(([id, p]) => {
    const b = document.createElement('button'); b.className = 'q';
    b.textContent = `₹${p.price}: ${p.min} minutes for 30 days`; b.onclick = () => buy(id); return b;
  }));
  $('history').replaceChildren(...u.history.map(h => Object.assign(document.createElement('li'), { textContent: `${new Date(h.at).toLocaleString('en-IN')}: ${mmss(h.seconds)}` })));
}
const fail = e => $('msg').textContent = e.message;
const idle = () => {
  session?.stop(); session = null; clearInterval(tick); document.body.classList.remove('speaking');
  $('talk').textContent = 'Start talking'; $('mute').hidden = true; $('state').textContent = '';
  setTimeout(() => api('me').then(show, fail), 1000);
};
$('auth').onsubmit = e => {
  e.preventDefault();
  api(e.submitter.value, { email: $('email').value, password: $('password').value, adult: $('adult').checked }).then(show, fail);
};
$('talk').onclick = async () => {
  if (busy) return;
  if (session) return idle();
  busy = true; $('msg').textContent = ''; $('state').textContent = 'Connecting';
  try {
    const d = await api('talk', {});
    session = new WebSession();
    session.on('transcript', t => { $('said').textContent = t.text; document.body.classList.toggle('speaking', t.role === 'agent' && !t.final); $('state').textContent = t.role === 'agent' ? 'Kavi is speaking' : 'Kavi is listening'; });
    session.on('status', s => { if (s.state === 'ended') idle(); });
    session.on('error', e => { fail(e); idle(); });
    await session.start({ wsUrl: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/call?t=${d.ticket}` });
    let n = 0; $('clock').textContent = mmss(0);
    tick = setInterval(() => { $('clock').textContent = mmss(++n); if (n >= d.seconds) idle(); }, 1000);
    $('talk').textContent = 'End call'; $('mute').hidden = false; $('mute').textContent = 'Mute'; $('state').textContent = 'Kavi is listening';
  } catch (e) { fail(e); idle(); }
  busy = false;
};
$('mute').onclick = () => { const m = $('mute').textContent === 'Mute'; session.mute(m); $('mute').textContent = m ? 'Unmute' : 'Mute'; };
const buy = plan => api('order', { plan }).then(o => new Razorpay({
  key: o.key, order_id: o.order, name: 'Kavi', handler: r => api('verify', r).then(show, fail)
}).open()).catch(fail);
$('out').onclick = () => api('logout', {}).then(() => location.reload());
addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt_ = e; });
navigator.serviceWorker?.register('sw.js');
api('me').then(show, () => {});

fetch('/kavi.apk', { method: 'HEAD' }).then(r => { $('apk').hidden = !r.ok; });

for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => {
  for (const s of document.querySelectorAll('[data-tab]')) s.hidden = s.dataset.tab !== b.dataset.go;
  for (const n of document.querySelectorAll('[data-go]')) n.toggleAttribute('aria-current', n === b);
};
const ua = navigator.userAgent;
const device = /android/i.test(ua) ? 'android' : /iphone|ipad/i.test(ua) || (/mac/i.test(ua) && navigator.maxTouchPoints > 1) ? 'ios' : /mac/i.test(ua) ? 'mac' : 'win';
for (const b of document.querySelectorAll('[data-install]')) b.onclick = () => {
  if (b.dataset.install === device && prompt_) return prompt_.prompt();
  $('hint').textContent = b.dataset.install === device ? 'Follow the steps on this card. If Kavi is already installed, open it from your apps.' : 'Open this website on that device, then tap this button there.';
};
fetch('/downloads').then(r => r.json()).then(d => { for (const a of document.querySelectorAll('.desk')) a.hidden = !d.ready; });
