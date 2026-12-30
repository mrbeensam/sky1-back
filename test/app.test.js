import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createApp } from '../lib/app.js';
import { fileStore, supabaseStore } from '../lib/store.js';

const SITE = 'http://localhost:5173';
const good = { name: 'Test Person', email: 'Test@Example.com', phone: '+91 90000 00000', origin: 'Chennai', destination: 'Dubai', cargo: 'Textiles', container: '20 ft standard', weight: '500', date: '2099-01-01' };
const mails = [];
let dir, server, base;

const start = async env => {
  const s = createServer(createApp(env, { store: fileStore(join(dir, 'b.json')), send: async m => (mails.push(m), true) }));
  await new Promise(r => s.listen(0, r));
  return [s, `http://localhost:${s.address().port}`];
};
const call = async (path, body, headers = {}) => {
  const res = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { Origin: SITE, ...(body && { 'Content-Type': 'application/json' }), ...headers }, body: body && (typeof body === 'string' ? body : JSON.stringify(body)) });
  return { status: res.status, headers: res.headers, data: await res.json().catch(() => null) };
};

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sb-'));
  [server, base] = await start({ STAFF_PASSWORD: 'correct horse', STAFF_EMAIL: 'staff@example.com' });
});
after(async () => { server.close(); await rm(dir, { recursive: true, force: true }); });

test('a booking is saved, tracked, updated by staff and seen by the customer', async () => {
  const made = await call('/api/bookings', good);
  assert.equal(made.status, 201);
  assert.match(made.data.ref, /^SB-[A-Z2-9]{8}$/);
  assert.deepEqual(mails.map(m => m.to), ['Test@Example.com', 'staff@example.com']);
  const ref = made.data.ref;

  const seen = await call('/api/track', { ref: ref.toLowerCase(), email: 'test@example.com' });
  assert.equal(seen.data.status, 'Pending');
  for (const secret of ['name', 'email', 'phone', 'cargo']) assert.equal(seen.data[secret], undefined);

  assert.equal((await call('/api/track', { ref, email: 'other@example.com' })).status, 404);
  assert.equal((await call('/api/staff/bookings')).status, 401);
  assert.equal((await call(`/api/staff/bookings/${ref}/events`, { status: 'Delivered' })).status, 401);
  assert.equal((await call('/api/staff/login', { username: 'admin', password: 'wrong' })).status, 401);

  const { data: { token } } = await call('/api/staff/login', { username: 'admin', password: 'correct horse' });
  const auth = { Authorization: `Bearer ${token}` };
  assert.equal((await call('/api/staff/bookings', null, auth)).data.bookings.length, 1);
  assert.equal((await call(`/api/staff/bookings/${ref}/events`, { status: 'Teleported' }, auth)).status, 400);
  assert.equal((await call(`/api/staff/bookings/SB-AAAAAAAA/events`, { status: 'In Transit' }, auth)).status, 404);
  const updated = await call(`/api/staff/bookings/${ref}/events`, { status: 'In Transit', location: 'Chennai', notify: true }, auth);
  assert.equal(updated.data.emailed, true);

  const after_ = await call('/api/track', { ref, email: 'test@example.com' });
  assert.deepEqual(after_.data.history.map(e => e.status), ['In Transit', 'Pending']);
  assert.equal(after_.data.status, 'In Transit');
  assert.equal((await call('/api/staff/bookings', null, { Authorization: `Bearer ${token.slice(0, -1)}0x` })).status, 401);
});

test('a confirmed shipment gets a tracking ID and takes updates from connected software', async () => {
  mails.length = 0;
  const own = join(dir, 'x', 'b.json');
  const store = fileStore(own);
  const adapter = { parseWebhook: async ({ headers, raw }) => { if (headers['x-test'] !== 'ok') throw new Error('bad sender'); return JSON.parse(raw); } };
  const s = createServer(createApp({ STAFF_PASSWORD: 'pw-for-tests' }, { store, adapter, statusMap: { sailed: 'In Transit' }, send: async m => (mails.push(m), true) }));
  await new Promise(r => s.listen(0, r));
  const keep = base;
  base = `http://localhost:${s.address().port}`;
  const { data: { ref } } = await call('/api/bookings', good);
  const { data: { token } } = await call('/api/staff/login', { username: 'admin', password: 'pw-for-tests' });
  const { data } = await call(`/api/staff/bookings/${ref}/events`, { status: 'Approved' }, { Authorization: `Bearer ${token}` });
  const id = data.booking.trackingId;
  assert.match(id, /^SBT-[A-Z2-9]{12}$/);
  await store.saveShipment({ ...await store.findShipment('trackingId', id), externalId: 'EXT-1' });
  const update = [{ externalId: 'EXT-1', externalStatus: 'Sailed', at: '2099-01-02T00:00:00Z', location: 'Arabian Sea', vessel: 'Test Vessel', eta: '2099-01-09' }];
  assert.equal((await call('/api/integration/webhook', update)).status, 401);
  assert.equal((await call('/api/integration/webhook', update, { 'x-test': 'ok' })).status, 200);
  const sent = mails.length;
  await call('/api/integration/webhook', update, { 'x-test': 'ok' });
  assert.equal(mails.length, sent);
  const seen = (await call('/api/track', { ref: id })).data;
  assert.deepEqual([seen.status, seen.vessel, seen.eta, seen.location], ['In Transit', 'Test Vessel', '2099-01-09', 'Arabian Sea']);
  assert.deepEqual(seen.history.map(h => h.status), ['In Transit', 'Approved', 'Pending']);
  for (const secret of ['name', 'email', 'phone', 'cargo', 'externalId']) assert.equal(seen[secret], undefined);
  assert.equal((await call('/api/track', { ref: 'SBT-AAAAAAAAAAAA' })).status, 404);
  base = keep;
  s.close();
});

test('bad input is refused with the fields named', async () => {
  const bad = await call('/api/bookings', { ...good, email: 'nope', date: '2001-01-01', container: 'huge', origin: '' });
  assert.equal(bad.status, 400);
  assert.deepEqual(Object.keys(bad.data.fields).sort(), ['container', 'date', 'email', 'origin']);
  assert.equal((await call('/api/bookings', '{oops')).status, 400);
});

test('scripts that fill the hidden field are not saved, floods are stopped, other sites are not allowed', async () => {
  const before_ = mails.length;
  assert.equal((await call('/api/bookings', { ...good, website: 'spam' })).status, 201);
  assert.equal(mails.length, before_);
  let last;
  for (let i = 0; i < 6; i++) last = await call('/api/bookings', good);
  assert.equal(last.status, 429);
  assert.equal((await call('/api/health')).headers.get('access-control-allow-origin'), SITE);
  assert.equal((await call('/api/health', null, { Origin: 'https://elsewhere.example' })).headers.get('access-control-allow-origin'), null);
});

test('online without a database nothing is accepted', async () => {
  const s = createServer(createApp({ VERCEL: '1' }));
  await new Promise(r => s.listen(0, r));
  const res = await fetch(`http://localhost:${s.address().port}/api/bookings`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(good) });
  s.close();
  assert.equal(res.status, 503);
});

test('the database adapter asks for what it should', async () => {
  const seen = [];
  const row = { ref: 'SB-ABCDEFGH', created_at: 'x', status: 'In Transit', details: { email: 'a@b.co' }, booking_events: [{ id: 2, status: 'In Transit' }, { id: 1, status: 'Requested' }] };
  const store = supabaseStore('https://db.example/', 'key', async (url, init) => (seen.push([init.method ?? 'GET', url]), { ok: true, json: async () => [row] }));
  const b = await store.get('SB-ABCDEFGH');
  assert.deepEqual(b.events.map(e => e.status), ['Requested', 'In Transit']);
  assert.equal(b.email, 'a@b.co');
  assert.equal(seen[0][1], 'https://db.example/rest/v1/bookings?ref=eq.SB-ABCDEFGH&select=*,booking_events(*)');
});
