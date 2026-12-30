// Everything from customers is placed with textContent, never as HTML
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
};
let token = sessionStorage.getItem('staff-token');
let bookings = [], statuses = [], role = '';
const resetToken = location.hash.startsWith('#reset=') ? location.hash.slice(7) : '';

let timer;
const say = text => {
  // An open dialog covers the page, so the message moves inside it
  ($('detail').open ? $('detail') : document.body).append($('message'));
  $('message').textContent = text;
  clearTimeout(timer);
  timer = setTimeout(() => { $('message').textContent = ''; }, 6000);
};
const api = async (path, body) => {
  const res = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  }).catch(() => { throw new Error('Cannot reach the server. Check your connection.'); });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/staff/login') signOut();
  if (!res.ok) throw new Error(data.error || 'Request failed.');
  return data;
};
const show = signedIn => { $('gate').hidden = signedIn; $('app').hidden = !signedIn; };
const signOut = () => { token = null; sessionStorage.removeItem('staff-token'); bookings = []; $('rows').replaceChildren(); $('detail').close(); show(false); };
const when = iso => new Date(iso).toLocaleString();
const badge = s => el('span', { className: `badge ${s.toLowerCase().replaceAll(' ', '-')}`, textContent: s });
const button = (textContent, onclick, className = '') => el('button', { type: 'button', textContent, onclick, className });

const FIELDS = [['name', 'Full name'], ['company', 'Company'], ['email', 'Email'], ['phone', 'Mobile'], ['origin', 'Pickup location'], ['destination', 'Destination port'], ['container', 'Container'], ['cargo', 'Cargo description'], ['weight', 'Cargo weight (kg)'], ['date', 'Shipping date'], ['notes', 'Instructions']];
const CONTAINERS = ['20 ft standard', '40 ft standard', '40 ft high cube', '20 ft reefer', '40 ft reefer', 'LCL (shared container)', 'Not sure'];

async function send(ref, path, body, done) {
  const controls = [...$('detail').querySelectorAll('button')];
  controls.forEach(c => { c.disabled = true; });
  try {
    const { booking, emailed } = await api(`/api/staff/bookings/${ref}/${path}`, body);
    bookings = bookings.map(x => (x.ref === ref ? booking : x));
    render();
    detail(booking);
    say(done + (emailed === undefined ? '' : emailed ? ' Customer emailed.' : ' Email NOT sent: check the email settings.'));
  } catch (err) { say(err.message); controls.forEach(c => { c.disabled = false; }); }
}

function detail(b) {
  const status = el('select', { ariaLabel: 'Status' }, ...statuses.map(s => el('option', { textContent: s, selected: s === b.status })));
  const place = el('input', { maxLength: 120, placeholder: 'Location (optional)', ariaLabel: 'Location' });
  const note = el('textarea', { maxLength: 500, rows: 3, placeholder: 'Note to customer. Required as the reason when rejecting.', ariaLabel: 'Note or reason' });
  const set = value => send(b.ref, 'events', { status: value, location: place.value, note: note.value }, `${b.ref} is now ${value}.`);
  const edit = () => {
    const form = el('form', { className: 'edit' }, ...FIELDS.map(([key, label]) => el('label', {}, label,
      key === 'container'
        ? el('select', { name: key }, ...CONTAINERS.map(c => el('option', { textContent: c, selected: c === b[key] })))
        : el(key === 'notes' || key === 'cargo' ? 'textarea' : 'input', { name: key, value: b[key] ?? '' }))),
      el('button', { className: 'primary', textContent: 'Save changes' }), button('Cancel', () => detail(b)));
    form.onsubmit = e => { e.preventDefault(); send(b.ref, 'edit', Object.fromEntries(new FormData(form)), 'Changes saved.'); };
    $('detail').replaceChildren(el('h2', { textContent: `Edit ${b.ref}` }), form);
  };
  $('detail').replaceChildren(
    el('div', { className: 'head' }, el('h2', { textContent: b.ref }), badge(b.status), button('Close', () => $('detail').close())),
    el('dl', {}, ...[...FIELDS.map(([k, label]) => [label, b[k]]), ['Tracking ID', b.trackingId], ['Received', when(b.createdAt)]].filter(r => r[1]).flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: v })])),
    el('h3', { textContent: 'Decision' }),
    note, place,
    el('div', { className: 'actions' }, button('Approve', () => set('Approved'), 'approve'), button('Reject', () => (note.value.trim() ? set('Rejected') : (say('Write the reason for rejection first.'), note.focus())), 'reject')),
    el('div', { className: 'actions' }, status, button('Change status', () => set(status.value)), role === 'admin' && button('Edit booking', edit)),
    el('h3', { textContent: 'History' }),
    el('ol', {}, ...b.events.map(ev => el('li', { textContent: [when(ev.at), ev.status, ev.location, ev.note].filter(Boolean).join(' · ') }))));
  if (!$('detail').open) $('detail').showModal();
}

function render() {
  const count = s => bookings.filter(b => b.status === s).length;
  $('stats').replaceChildren(...[['Total bookings', bookings.length], ['Pending', count('Pending')], ['Approved', count('Approved')], ['Rejected', count('Rejected')], ['Completed shipments', count('Delivered')]]
    .map(([label, n]) => el('li', {}, el('span', { textContent: label }), el('strong', { textContent: n }))));
  const q = $('search').value.trim().toLowerCase(), s = $('status').value, from = $('from').value, to = $('to').value;
  const found = bookings.filter(b => (!q || `${b.ref} ${b.name}`.toLowerCase().includes(q)) && (!s || b.status === s) && (!from || b.date >= from) && (!to || b.date <= to));
  const cell = (label, child) => { const td = el('td', {}, child); td.dataset.label = label; return td; };
  $('rows').replaceChildren(...(found.length ? found.map(b => el('tr', {},
    cell('Booking ID', b.ref), cell('Customer', b.name), cell('Destination', b.destination), cell('Container', b.container), cell('Shipping date', b.date), cell('Status', badge(b.status)), cell('Action', button('View', () => detail(b)))))
    : [el('tr', {}, el('td', { colSpan: 7, textContent: 'No bookings to show.' }))]));
  for (const nav of document.querySelectorAll('[data-view]')) nav.setAttribute('aria-pressed', nav.dataset.view === s);
}

async function load() {
  try {
    const data = await api('/api/staff/bookings');
    ({ bookings, statuses, role } = data);
    const chosen = $('status').value;
    $('status').replaceChildren(el('option', { value: '', textContent: 'All statuses' }), ...statuses.map(s => el('option', { textContent: s })));
    $('status').value = chosen;
    $('who').textContent = `${data.username} (${role})`;
    show(true);
    render();
  } catch (err) { say(err.message); }
}

const submit = (id, run) => {
  $(id).onsubmit = async e => {
    e.preventDefault();
    const control = e.submitter;
    control.disabled = true;
    try { await run(Object.fromEntries(new FormData(e.target)), e.target); } catch (err) { say(err.message); }
    control.disabled = false;
  };
};
submit('login', async (values, form) => {
  ({ token } = await api('/api/staff/login', values));
  sessionStorage.setItem('staff-token', token);
  form.reset();
  await load();
});
submit('reset', async values => {
  say((await api('/api/staff/reset', { ...values, token: resetToken })).message);
  history.replaceState(null, '', '/admin/login');
  $('reset').hidden = true;
  $('login').hidden = false;
});
$('forgot').onclick = async () => {
  const username = $('login').elements.username.value.trim();
  if (!username) return say('Enter your email or username first.');
  try { say((await api('/api/staff/forgot', { username })).message); } catch (err) { say(err.message); }
};
$('out').onclick = signOut;
$('refresh').onclick = load;
for (const id of ['search', 'status', 'from', 'to']) $(id).oninput = render;
for (const nav of document.querySelectorAll('[data-view]')) nav.onclick = () => { $('status').value = nav.dataset.view; render(); };

if (resetToken) { $('login').hidden = true; $('reset').hidden = false; show(false); }
else if (token) load();
else show(false);
