import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** Bookings in one JSON file. For running on your own computer: online hosts do not keep files. */
export function fileStore(path) {
  let queue = Promise.resolve();
  const read = async () => {
    try { return JSON.parse(await readFile(path, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  };
  // One change at a time, written to a spare file first so a crash cannot leave half a file
  const change = fn => {
    const run = queue.then(async () => {
      const all = await read();
      const out = fn(all);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path + '.tmp', JSON.stringify(all, null, 2));
      await rename(path + '.tmp', path);
      return out;
    });
    queue = run.catch(() => {});
    return run;
  };
  return {
    create: booking => change(all => { all.push(booking); return booking; }),
    get: async ref => (await read()).find(b => b.ref === ref) ?? null,
    list: async () => (await read()).reverse().slice(0, 1000),
    update: (ref, fields) => change(all => Object.assign(all.find(x => x.ref === ref) ?? {}, fields)),
    users: async () => { try { return JSON.parse(await readFile(join(dirname(path), 'staff.json'), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } },
    saveUser: async user => {
      const file = join(dirname(path), 'staff.json');
      let all = [];
      try { all = JSON.parse(await readFile(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      await mkdir(dirname(path), { recursive: true });
      await writeFile(file, JSON.stringify([...all.filter(u => u.username !== user.username), user], null, 2));
    },
    ...fileShipments(path),
    addEvent: (ref, event) => change(all => {
      const b = all.find(x => x.ref === ref);
      if (!b) return null;
      b.events.push(event);
      b.status = event.status;
      return b;
    }),
  };
}

/** Shipments, tracking records and status history, each in its own file beside the bookings. */
function fileShipments(path) {
  let queue = Promise.resolve();
  const at = name => join(dirname(path), name + '.json');
  const read = async name => { try { return JSON.parse(await readFile(at(name), 'utf8')); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } };
  const write = (name, fn) => {
    const run = queue.then(async () => {
      const next = fn(await read(name));
      await mkdir(dirname(path), { recursive: true });
      await writeFile(at(name) + '.tmp', JSON.stringify(next, null, 2));
      await rename(at(name) + '.tmp', at(name));
    });
    queue = run.catch(() => {});
    return run;
  };
  const of = async (name, trackingId) => (await read(name)).filter(r => r.trackingId === trackingId);
  return {
    shipments: () => read('shipments'),
    findShipment: async (key, value) => (value && (await read('shipments')).find(s => s[key] === value)) || null,
    saveShipment: shipment => write('shipments', all => [...all.filter(s => s.trackingId !== shipment.trackingId), shipment]),
    addTracking: record => write('tracking', all => [...all, record]),
    tracking: id => of('tracking', id),
    addHistory: record => write('history', all => [...all, record]),
    history: id => of('history', id),
  };
}

/** The same in Supabase: column names are the field names in snake case. */
function supabaseShipments(call) {
  const snake = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/[A-Z]/g, c => '_' + c.toLowerCase()), v]));
  const camel = o => Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'id').map(([k, v]) => [k.replace(/_(\w)/g, (_, c) => c.toUpperCase()), v]));
  const rows = async query => (await call(query)).map(camel).map(r => (r.at ? { ...r, at: new Date(r.at).toISOString() } : r));
  const insert = (table, record) => call(table, { method: 'POST', body: JSON.stringify(snake(record)) });
  const column = key => Object.keys(snake({ [key]: 1 }))[0];
  return {
    shipments: () => rows('shipments?select=*&order=created_at.desc&limit=1000'),
    findShipment: async (key, value) => (value && (await rows(`shipments?${column(key)}=eq.${encodeURIComponent(value)}&select=*`))[0]) || null,
    saveShipment: s => call('shipments?on_conflict=tracking_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify(snake(s)) }),
    addTracking: r => insert('tracking_records', r),
    tracking: id => rows(`tracking_records?tracking_id=eq.${encodeURIComponent(id)}&select=*`),
    addHistory: r => insert('shipment_status_history', r),
    history: id => rows(`shipment_status_history?tracking_id=eq.${encodeURIComponent(id)}&select=*`),
  };
}

/** Bookings in Supabase, through its REST interface. Tables are in schema.sql. */
export function supabaseStore(url, key, fetcher = fetch) {
  const call = async (path, init = {}) => {
    const res = await fetcher(`${url.replace(/\/$/, '')}/rest/v1/${path}`, {
      ...init,
      headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'return=representation', ...init.headers },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Database returned ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return res.json();
  };
  const shape = row => ({
    ref: row.ref, createdAt: row.created_at, status: row.status, ...row.details,
    events: (row.booking_events ?? []).sort((a, b) => a.id - b.id).map(e => ({ at: e.at, status: e.status, location: e.location, note: e.note })),
  });
  const select = 'select=*,booking_events(*)';
  const get = async ref => {
    const [row] = await call(`bookings?ref=eq.${encodeURIComponent(ref)}&${select}`);
    return row ? shape(row) : null;
  };
  const insertEvent = (ref, e) => call('booking_events', { method: 'POST', body: JSON.stringify({ ref, at: e.at, status: e.status, location: e.location, note: e.note }) });
  return {
    ...supabaseShipments(call),
    get,
    list: async () => (await call(`bookings?${select}&order=created_at.desc&limit=1000`)).map(shape),
    update: async (ref, fields) => {
      const { ref: _, createdAt, status, events, ...details } = { ...await get(ref), ...fields };
      await call(`bookings?ref=eq.${encodeURIComponent(ref)}`, { method: 'PATCH', body: JSON.stringify({ details }) });
    },
    users: () => call('staff_users?select=username,email,role,hash'),
    saveUser: user => call('staff_users?on_conflict=username', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify({ username: user.username, email: user.email, role: user.role, hash: user.hash }) }),
    create: async b => {
      const { ref, createdAt, status, events, ...details } = b;
      await call('bookings', { method: 'POST', body: JSON.stringify({ ref, created_at: createdAt, status, details }) });
      for (const e of events) await insertEvent(ref, e);
      return b;
    },
    addEvent: async (ref, event) => {
      const rows = await call(`bookings?ref=eq.${encodeURIComponent(ref)}`, { method: 'PATCH', body: JSON.stringify({ status: event.status }) });
      if (!rows.length) return null;
      await insertEvent(ref, event);
      return get(ref);
    },
  };
}
