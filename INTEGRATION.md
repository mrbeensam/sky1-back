# Connecting external shipping software

Nothing is connected yet, and no vendor details are assumed. When the software is chosen:

1. **Credentials:** add them as server environment variables. Never in the frontend or in git.
2. **Adapter:** implement `loadAdapter` in `lib/integration/adapter.js` (`fetchUpdates` and/or `parseWebhook`).
3. **Statuses:** fill `lib/integration/status-map.js` with the vendor's names in lower case. Unmapped ones are logged and do not change the status.
4. **IDs:** `syncService(...).confirm(bookingRef, externalId)` turns a booking into a shipment with a tracking ID; `link(trackingId, externalId)` changes the external ID later. How bookings are matched depends on what the vendor provides.
5. **Synchronisation:** for an API, call `syncService(...).sync(adapter)` from a scheduled job (not built yet). For webhooks, point the vendor at `POST /api/integration/webhook`; it answers 404 until the adapter has `parseWebhook`. If the vendor signs the raw body, check that the host passes it through unchanged.

The website reads only its own records, so the frontend needs no change.

## Records

| Record | Holds |
|---|---|
| bookings, booking_events | Customer requests |
| shipments | Confirmed shipments: tracking ID, booking, external ID |
| tracking_records | Location, vessel, voyage, container number, estimated arrival |
| shipment_status_history | Every status with its time and source |

A shipment and its `SBT-` tracking ID are created by `confirm`. Until the software is connected, bookings stay `Pending` and arrive by email to `STAFF_EMAIL`.
Supabase needs the newer tables in `schema.sql`.

## Public lookup

`POST /api/track` with `{ "ref": "SBT-..." }`, or `{ "ref": "SB-...", "email": "..." }`. Limited to 30 tries in 10 minutes.
