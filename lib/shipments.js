/** Confirmed shipments, their tracking records and status history. Kept apart from booking requests. */
import { randomInt } from 'node:crypto';

export const CONFIRMED = ['Approved', 'Shipment Scheduled', 'In Transit', 'Delivered'];
const STAGES = ['Pending', 'Under Review', 'Approved', 'Shipment Scheduled', 'In Transit', 'Delivered'];
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
// Long and random: a tracking ID alone opens the tracking page
export const newTrackingId = () => 'SBT-' + Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export function shipmentService(store) {
  let queue = Promise.resolve(); // one at a time, so a booking never gets two tracking IDs
  const serial = fn => { const run = queue.then(fn); queue = run.catch(() => {}); return run; };

  /** The shipment for a booking, created the first time the booking reaches a confirmed status. */
  const ensure = (booking, status, source) => serial(async () => {
    const found = await store.findShipment('bookingRef', booking.ref);
    if (found || !CONFIRMED.includes(status)) return found;
    const shipment = { trackingId: newTrackingId(), bookingRef: booking.ref, externalId: null, status, origin: booking.origin, destination: booking.destination, container: booking.container, createdAt: new Date().toISOString() };
    await store.saveShipment(shipment);
    // Carry over what happened before confirmation
    for (const e of booking.events ?? []) await store.addHistory({ trackingId: shipment.trackingId, at: e.at, status: e.status, location: e.location, note: e.note, externalStatus: null, source });
    return shipment;
  });

  /** A status change made by staff. */
  const record = async (booking, event) => {
    const existed = await store.findShipment('bookingRef', booking.ref);
    const shipment = await ensure(booking, event.status, 'staff');
    if (!shipment) return null;
    if (existed) {
      await store.addHistory({ trackingId: shipment.trackingId, ...event, externalStatus: null, source: 'staff' });
      await store.saveShipment({ ...shipment, status: event.status });
    }
    return shipment;
  };

  return { ensure, record };
}

/** Only what the customer needs: no names, contacts, cargo details or external IDs. */
export function customerView({ shipment, booking, history, tracking }) {
  const events = history.length ? history : booking.events;
  const sorted = [...events].sort((a, b) => a.at.localeCompare(b.at));
  const status = shipment?.status ?? booking.status;
  const latest = key => [...(tracking ?? [])].sort((a, b) => b.at.localeCompare(a.at)).find(r => r[key])?.[key] ?? null;
  const reached = STAGES.indexOf(status);
  return {
    trackingId: shipment?.trackingId ?? null,
    bookingRef: shipment ? shipment.bookingRef : booking.ref,
    status,
    origin: shipment?.origin ?? booking.origin,
    destination: shipment?.destination ?? booking.destination,
    container: shipment?.container ?? booking.container,
    containerNumber: latest('containerNumber'),
    vessel: latest('vessel'),
    voyage: latest('voyage'),
    eta: latest('eta'),
    location: latest('location') ?? [...sorted].reverse().find(e => e.location)?.location ?? null,
    updatedAt: sorted.at(-1)?.at ?? null,
    stages: reached < 0 ? [] : STAGES.map((name, i) => ({ name, done: i <= reached, current: i === reached, at: sorted.find(e => e.status === name)?.at ?? null })),
    history: sorted.reverse().map(({ at, status, location, note }) => ({ at, status, location, note })),
  };
}
