/** Turns updates from the external software into tracking records and history. Vendor independent. */
import { statusEmail } from '../notify.js';
import { shipmentService } from '../shipments.js';
import { mapStatus } from './status-map.js';

const text = (v, max = 120) => String(v ?? '').trim().slice(0, max) || null;

export function syncService({ store, send, statusMap }) {
  const shipments = shipmentService(store);

  /** A booking the external software has accepted becomes a shipment with a tracking ID. */
  const confirm = async (bookingRef, externalId) => {
    const booking = await store.get(bookingRef);
    if (!booking) return null;
    const existing = await store.findShipment('bookingRef', bookingRef);
    const event = { at: new Date().toISOString(), status: 'Approved', location: '', note: '' };
    const shipment = existing ?? await shipments.ensure(booking, event.status, 'external');
    if (externalId) await link(shipment.trackingId, externalId);
    if (!existing) {
      await store.addHistory({ trackingId: shipment.trackingId, ...event, externalStatus: null, source: 'external' });
      await statusEmail(send, await store.addEvent(bookingRef, event), event, shipment.trackingId);
    }
    return shipment.trackingId;
  };

  /** Ties an external shipment ID to our tracking ID. */
  const link = async (trackingId, externalId) => {
    const shipment = await store.findShipment('trackingId', trackingId);
    if (!shipment) return false;
    const other = await store.findShipment('externalId', externalId);
    if (other && other.trackingId !== trackingId) throw new Error(`External ID ${externalId} is already linked to ${other.trackingId}`);
    await store.saveShipment({ ...shipment, externalId });
    return true;
  };

  const apply = async update => {
    const shipment = (update.trackingId && await store.findShipment('trackingId', update.trackingId))
      || (update.externalId && await store.findShipment('externalId', update.externalId));
    if (!shipment) return { applied: false, reason: 'unknown shipment' };
    const at = new Date(update.at ?? Date.now()).toISOString();
    const mapped = mapStatus(update.externalStatus, statusMap);
    if (update.externalStatus && !mapped) console.warn(`No status mapping for "${update.externalStatus}"`);
    const { trackingId } = shipment;
    const history = await store.history(trackingId);
    await store.addTracking({ trackingId, at, location: text(update.location), vessel: text(update.vessel), voyage: text(update.voyage, 40), containerNumber: text(update.containerNumber, 40), eta: text(update.eta, 40), source: 'external' });
    const status = mapped ?? shipment.status;
    // The same news twice adds no history and sends no email
    if (!mapped || history.some(h => h.at === at && h.status === status)) return { applied: true, statusChanged: false };
    const event = { at, status, location: text(update.location) ?? '', note: text(update.note, 500) ?? '' };
    await store.addHistory({ trackingId, ...event, externalStatus: update.externalStatus, source: 'external' });
    // A late-arriving older update belongs in the history but does not move the shipment back
    const changed = status !== shipment.status && !history.some(h => h.at > at);
    if (changed) {
      await store.saveShipment({ ...shipment, status });
      const booking = await store.addEvent(shipment.bookingRef, event);
      if (booking) await statusEmail(send, booking, event, trackingId);
    }
    return { applied: true, statusChanged: changed };
  };

  const applyAll = async updates => { const out = []; for (const u of updates) out.push(await apply(u)); return out; };
  return { confirm, link, apply, applyAll, sync: async adapter => (adapter?.fetchUpdates ? applyAll(await adapter.fetchUpdates()) : []) };
}
