import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { WebSocketServer, WebSocket } from 'ws';
import { createRequire } from 'node:module';
const E = process.env;
if (!E.SECRET || E.SECRET.length < 24) throw new Error('Set SECRET (24+ characters) in .env');
const APP = E.APP_NAME || 'Kavi', FREE = Number(E.FREE_SECONDS || 60);
const PLANS = { starter: { price: 199, min: 25 }, plus: { price: 499, min: 70 }, pro: { price: 999, min: 150 } };
const active = new Set(), tickets = new Map();
const DB = (E.DATA_DIR || '.') + '/users.json';
const users = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB)) : {};
const save = () => fs.writeFileSync(DB, JSON.stringify(users));
const hmac = (s, k = E.SECRET) => crypto.createHmac('sha256', k).update(s).digest('hex');
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const app = express();
app.set('trust proxy', 1);
app.use(express.json(), express.static('public'));
app.use('/.well-known', express.static('public/.well-known'));

const hits = new Map();
setInterval(() => hits.clear(), 15 * 60e3);
const limit = (req, res, next) => {
  const n = (hits.get(req.ip) || 0) + 1; hits.set(req.ip, n);
  n > 30 ? res.status(429).json({ error: 'Too many tries. Wait a few minutes.' }) : next();
};
const login = (res, email) => {
  const v = `${Buffer.from(email).toString('base64url')}.${Date.now() + 30 * 864e5}`;
  res.cookie('s', `${v}.${hmac(v)}`, { httpOnly: true, sameSite: 'lax', secure: E.NODE_ENV === 'production', maxAge: 30 * 864e5 });
};
const auth = (req, res, next) => {
  const [e, exp, sig] = (req.headers.cookie?.match(/(?:^|; )s=([^;]+)/)?.[1] || '').split('.');
  if (sig && same(sig, hmac(`${e}.${exp}`)) && exp > Date.now()) req.user = users[Buffer.from(e, 'base64url').toString()];
  req.user ? next() : res.status(401).json({ error: 'Log in first.' });
};
const paidLeft = u => u.paidUntil > Date.now() ? u.paid : 0;
const view = u => ({ app: APP, plans: PLANS, free: u.free, paid: paidLeft(u), paidUntil: u.paidUntil, history: u.history.slice(-10).reverse() });

app.post('/api/:mode(signup|login)', limit, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase(), pass = String(req.body.password || '');
  if (!/^\S+@\S+\.\S+$/.test(email) || pass.length < 8) return res.status(400).json({ error: 'Enter a valid email and a password of 8+ characters.' });
  let u = Object.hasOwn(users, email) ? users[email] : null;
  if (req.params.mode === 'signup') {
    if (u) return res.status(409).json({ error: 'That email already has an account. Log in.' });
    if (!req.body.adult) return res.status(400).json({ error: 'Confirm that you are 18 or older.' });
    const salt = crypto.randomBytes(16).toString('hex');
    u = users[email] = { salt, hash: crypto.scryptSync(pass, salt, 32).toString('hex'), free: FREE, paid: 0, paidUntil: 0, orders: {}, history: [] };
    save();
  } else if (!u || !same(u.hash, crypto.scryptSync(pass, u.salt, 32).toString('hex')))
    return res.status(401).json({ error: 'Wrong email or password.' });
  login(res, email); res.json(view(u));
});
app.get('/api/me', auth, (req, res) => res.json(view(req.user)));
app.post('/api/logout', (req, res) => { res.clearCookie('s'); res.json({}); });

app.post('/api/talk', auth, limit, async (req, res) => {
  const u = req.user;
  if (u.free + paidLeft(u) < 1) return res.status(402).json({ error: 'Your time is used up. Choose a plan to keep talking.' });
  if (active.has(u)) return res.status(409).json({ error: 'You already have a call open.' });
  try {
    const r = await fetch('https://omnidim.io/api/v1/sessions/create', {
      method: 'POST', headers: { Authorization: `Bearer ${E.OMNIDIM_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent_id: Number(E.AGENT_ID), type: 'voice' })
    });
    const d = await r.json();
    if (!r.ok || !d.ws_url) throw new Error(JSON.stringify(d));
    const t = crypto.randomBytes(24).toString('hex');
    tickets.set(t, { u, url: d.ws_url }); setTimeout(() => tickets.delete(t), 6 * 60e3);
    res.json({ ticket: t, seconds: Math.min(300, u.free + paidLeft(u)) });
  } catch (err) { console.error(err.message); res.status(502).json({ error: `${APP} is busy right now. Try again in a minute.` }); }
});

const rzp = () => 'Basic ' + Buffer.from(`${E.RAZORPAY_KEY_ID}:${E.RAZORPAY_KEY_SECRET}`).toString('base64');
app.post('/api/order', auth, limit, async (req, res) => {
  try {
    const plan = String(req.body.plan);
    if (!Object.hasOwn(PLANS, plan)) return res.status(400).json({ error: 'Choose a plan.' });
    const r = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST', headers: { Authorization: rzp(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: PLANS[plan].price * 100, currency: 'INR' })
    });
    const o = await r.json();
    if (!r.ok) throw new Error(JSON.stringify(o));
    req.user.orders[o.id] = plan; save();
    res.json({ key: E.RAZORPAY_KEY_ID, order: o.id });
  } catch (err) { console.error(err.message); res.status(502).json({ error: 'Payment could not start. Try again.' }); }
});
app.post('/api/verify', auth, (req, res) => {
  const { razorpay_order_id: o, razorpay_payment_id: p, razorpay_signature: s } = req.body, u = req.user;
  if (!E.RAZORPAY_KEY_SECRET || !Object.hasOwn(u.orders, o) || !same(String(s), hmac(`${o}|${p}`, E.RAZORPAY_KEY_SECRET)))
    return res.status(400).json({ error: 'Payment could not be verified.' });
  u.paid = paidLeft(u) + PLANS[u.orders[o]].min * 60; delete u.orders[o];
  u.paidUntil = Date.now() + 30 * 864e5;
  save(); res.json(view(u));
});
const FILES = { win: 'Kavi-Setup.exe', mac: 'Kavi.dmg' };
app.get('/download/:os', (req, res) => E.DOWNLOAD_BASE && Object.hasOwn(FILES, req.params.os) ? res.redirect(`${E.DOWNLOAD_BASE}/${FILES[req.params.os]}`) : res.status(404).send('Not available yet.'));
app.get('/downloads', (req, res) => res.json({ ready: !!E.DOWNLOAD_BASE }));
const sdk = createRequire(import.meta.url).resolve('@omnidim-ai/client');
app.use('/voice', express.static(sdk.replace(/[^/\\]+$/, '')));
const server = app.listen(E.PORT || 3000, () => console.log(`${APP} running`));
// Audio passes through this server: users never see the provider, and the time limit cannot be skipped.
const wss = new WebSocketServer({ server, path: '/call' });
wss.on('connection', (client, req) => {
  const t = tickets.get(new URL(req.url, 'http://x').searchParams.get('t'));
  if (!t || active.has(t.u)) return client.close();
  const u = t.u, left = Math.min(300, u.free + paidLeft(u));
  if (left < 1) return client.close();
  active.add(u);
  const up = new WebSocket(t.url), queue = [];
  let start = 0, timer, done = false;
  const end = () => {
    if (done) return; done = true; clearTimeout(timer); active.delete(u);
    if (start) {
      const used = Math.min(left, Math.ceil((Date.now() - start) / 1000)), f = Math.min(u.free, used);
      u.free -= f; u.paid = Math.max(0, u.paid - (used - f));
      u.history.push({ at: start, seconds: used }); save();
    }
    client.close(); up.close();
  };
  up.on('open', () => { start = Date.now(); timer = setTimeout(end, left * 1000); queue.splice(0).forEach(([d, b]) => up.send(d, { binary: b })); });
  client.on('message', (d, b) => up.readyState === 1 ? up.send(d, { binary: b }) : queue.length < 200 && queue.push([d, b]));
  up.on('message', (d, b) => client.readyState === 1 && client.send(d, { binary: b }));
  for (const x of [client, up]) { x.on('close', end); x.on('error', end); }
});
