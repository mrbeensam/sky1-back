/**
 * The only place that will know about the external software. None is connected yet, so this returns null.
 *
 * An adapter is an object with either or both of:
 *   fetchUpdates()                  -> Promise<Update[]>   for API synchronisation
 *   parseWebhook({ headers, raw })  -> Promise<Update[]>   must verify the sender and throw if it cannot
 *
 * Update = { externalId?, trackingId?, externalStatus?, at?, location?, vessel?, voyage?, containerNumber?, eta?, note? }
 * `note` is shown to the customer. Credentials come from server environment variables only.
 */
export function loadAdapter(_env) {
  return null;
}
