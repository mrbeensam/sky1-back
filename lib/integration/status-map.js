/** External status name -> one of this website's statuses. Fill in from the vendor's documentation.
 *  Empty on purpose: nothing is assumed about software that has not been chosen. */
export const STATUS_MAP = {};

export const mapStatus = (external, map = STATUS_MAP) => map[String(external ?? '').trim().toLowerCase()] ?? null;
