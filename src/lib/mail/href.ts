export function messageHref(id: string): string {
  return `/mail/${encodeURIComponent(id)}`;
}

/** Review page for all recent inbox emails of a sender. */
export function senderHref(address: string): string {
  return `/sender/${encodeURIComponent(address.toLowerCase())}`;
}
