import { randomInt } from 'node:crypto';
import { loadAdapter } from './integration/adapter.js';
import { syncService } from './integration/sync.js';
import { mailer } from './mail.js';
import { customerView } from './shipments.js';
import { fileStore, supabaseStore } from './store.js';

export const STATUSES = ['Pending', 'Under Review', 'Approved', 'Rejected', 'Shipment Scheduled', 'In Transit', 'Delivered'];
export const CONTAINERS = ['20 ft standard', '40 ft standard', '40 ft high cube', '20 ft reefer', '40 ft reefer', 'LCL (shared container)', 'Not sure'];

/** name: [label, longest allowed, required] */
const FIELDS = {
  name: ['Full name', 100, true], email: ['Email', 160, true], phone: ['Phone', 30, true], company: ['Company', 120, false],
  origin: ['Pickup location', 120, true], destination: ['Destination port', 120, true], cargo: ['Cargo description', 500, true],
  container: ['Container type', 40, true], weight: ['Cargo weight (kg)', 12, true], date: ['Preferred shipping date', 10, true],
  notes: ['Additional instructions', 1000, false],
};

const fail = (status, error, fields) => Object.assign(new Error(error), { status, fields });
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max + 1);
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;

export function validateBooking(body, today = new Date().toISOString().slice(0, 10)) {
  const out = {}, errors = {};
  for (const [key, [label, max, required]] of Object.entries(FIELDS)) {
    out[key] = clean(body[key], max);
    if (required && !out[key]) errors[key] = `${label} is required.`;
    else if (out[key].length > max) errors[key] = `${label} is too long.`;
  }
  if (out.email && !EMAIL.test(out.email)) errors.email = 'Enter a full email address.';
  const digits = out.phone.replace(/\D/g, '').length;
  if (out.phone && (!/^\+?[\d\s().-]+$/.test(out.phone) || digits < 7 || digits > 15)) errors.phone = 'Enter a phone number with 7 to 15 digits.';
  if (out.container && !CONTAINERS.includes(out.container)) errors.container = 'Choose a container type from the list.';
  if (out.weight && !(Number(out.weight) > 0)) errors.weight = 'Enter the weight as a number.';
  // Yesterday is allowed: the visitor's date may be behind the server's
  const earliest = new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10);
  if (out.date && (!/^\d{4}-\d{2}-\d{2}$/.test(out.date) || Number.isNaN(Date.parse(out.date)) || out.date < earliest)) errors.date = 'Choose today or a later date.';
  if (Object.keys(errors).length) throw fail(400, 'Please check the highlighted fields.', errors);
  return out;
}

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const newRef = () => 'SB-' + Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export function createApp(env = process.env, deps = {}) {
  const hosted = !!env.VERCEL;
  const database = env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY;
  // Never fall back to a file online: bookings would vanish without anyone noticing
  const store = deps.store ?? (database ? supabaseStore(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY) : hosted ? null : fileStore(env.DATA_FILE || 'data/bookings.json'));
  const send = deps.send ?? mailer({ key: env.RESEND_API_KEY, from: env.MAIL_FROM });
  const origins = (env.ALLOWED_ORIGINS || 'http://localhost:5173').split(',').map(s => s.trim()).filter(Boolean);

  // Counts live in this process only: an online host running several copies allows more
  const adapter = deps.adapter ?? loadAdapter(env);
  const sync = syncService({ store, send, statusMap: deps.statusMap });
  const hits = new Map();
  const limit = (req, bucket, max) => {
    const ip = (hosted && String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0]) || req.socket.remoteAddress;
    const now = Date.now(), id = bucket + ip;
    const recent = (hits.get(id) ?? []).filter(t => now - t < 600_000);
    if (recent.length >= max) throw fail(429, 'Too many attempts. Please wait a few minutes and try again.');
    recent.push(now);
    hits.set(id, recent);
    if (hits.size > 5000) hits.clear();
  };

  const body = async req => {
    if (!String(req.headers['content-type']).includes('application/json')) throw fail(415, 'Send JSON.');
    let data = req.body; // some hosts read it for us
    if (data === undefined) {
      let text = '';
      for await (const chunk of req) {
        text += chunk;
        if (text.length > 20_000) throw fail(413, 'That request is too large.');
      }
      data = text;
    }
    try { if (typeof data === 'string') data = JSON.parse(data); } catch { throw fail(400, 'That request could not be read.'); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw fail(400, 'That request could not be read.');
    return data;
  };

  const submitted = new Map(); // request id -> booking number, so repeated clicks save once
  const current = b => (b.status === 'Requested' ? { ...b, status: 'Pending' } : b);

  async function route(req, path) {
    const is = (method, p) => req.method === method && path === p;
    if (is('GET', '/api/health')) return [200, { ok: true, database: database ? 'supabase' : store ? 'file' : 'missing' }];
    if (!store) throw fail(503, 'Bookings are not set up yet.');

    if (is('POST', '/api/bookings')) {
      const data = await body(req);
      const requestId = clean(data.requestId, 64);
      const make = async () => {
      if (requestId) {
        const known = (await store.list()).find(b => b.requestId === requestId);
        if (known) return known.ref;
      }
      limit(req, 'book', 5);
      // A field people never see: only scripts fill it in
      if (clean(data.website, 10)) return [201, { ref: newRef() }];
      const fields = validateBooking(data);
      const createdAt = new Date().toISOString();
      const booking = { ref: newRef(), createdAt, status: 'Pending', requestId, ...fields, events: [{ at: createdAt, status: 'Pending', location: '', note: 'Booking request received.' }] };
      await store.create(booking);
      const summary = Object.entries(FIELDS).filter(([k]) => booking[k]).map(([k, [label]]) => `${label}: ${booking[k]}`).join('\n');
      await Promise.all([
        send({ to: booking.email, subject: `Booking request ${booking.ref} received`, text: `Thank you. We have received your booking request.\n\nBooking number: ${booking.ref}\n\n${summary}\n\nThis is a request. Our team will contact you to confirm it.\nTrack it on our website with your booking number and this email address.` }),
        env.STAFF_EMAIL && send({ to: env.STAFF_EMAIL, replyTo: booking.email, subject: `New booking request ${booking.ref}`, text: `${booking.ref}\n\n${summary}` }),
      ]);
      return booking.ref;
      };
      // Claimed before anything is awaited, so a second click that arrives meanwhile gets the same number
      let saving = requestId && submitted.get(requestId);
      if (!saving) {
        saving = make();
        if (requestId) {
          submitted.set(requestId, saving);
          saving.catch(() => submitted.delete(requestId));
        }
      }
      return [201, { ref: await saving }];
    }

    if (is('POST', '/api/track')) {
      limit(req, 'track', 30);
      const data = await body(req);
      const ref = clean(data.ref, 20).toUpperCase(), email = clean(data.email, 160).toLowerCase();
      // One answer for every miss, so nobody can find out which numbers exist
      const missing = () => fail(404, 'We could not find a shipment with those details. Check them and try again.');
      if (!ref) throw fail(400, 'Enter your tracking ID or booking number.');
      let shipment, booking;
      if (ref.startsWith('SBT-')) {
        shipment = await store.findShipment('trackingId', ref);
        booking = shipment && await store.get(shipment.bookingRef);
        if (!booking) throw missing();
      } else {
        if (!email) throw fail(400, 'Enter the email used for the booking.', { email: 'Email is required with a booking number.' });
        booking = await store.get(ref);
        if (!booking || booking.email.toLowerCase() !== email) throw missing();
        shipment = await store.findShipment('bookingRef', ref);
      }
      const history = shipment ? await store.history(shipment.trackingId) : [];
      const tracking = shipment ? await store.tracking(shipment.trackingId) : [];
      return [200, customerView({ shipment, booking: current(booking), history, tracking })];
    }

    // Closed until an adapter that can verify its sender is added in integration/adapter.js
    if (is('POST', '/api/integration/webhook') && adapter?.parseWebhook) {
      limit(req, 'webhook', 600);
      let raw = typeof req.body === 'string' ? req.body : req.body === undefined ? '' : JSON.stringify(req.body);
      if (req.body === undefined) for await (const chunk of req) { raw += chunk; if (raw.length > 500_000) throw fail(413, 'That request is too large.'); }
      let updates;
      try { updates = await adapter.parseWebhook({ headers: req.headers, raw }); } catch (e) { console.error('Webhook refused:', e.message); throw fail(401, 'Not accepted.'); }
      await sync.applyAll(updates);
      return [200, { received: updates.length }];
    }

    throw fail(404, 'Not found.');
  }

  return async function handle(req, res) {
    const path = new URL(req.url, 'http://local').pathname.replace(/\/+$/, '') || '/';
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const reply = (status, payload) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(payload));
    };
    const origin = req.headers.origin;
    if (origin && origins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
      res.setHeader('Vary', 'Origin');
    }
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    try {
      reply(...await route(req, path));
    } catch (e) {
      if (!e.status) console.error(e);
      reply(e.status ?? 500, { error: e.status ? e.message : 'Something went wrong. Please try again.', fields: e.fields });
    }
  };
}
