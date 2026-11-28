export function messageHref(id: string): string {
  return `/mail/${encodeURIComponent(id)}`;
}
