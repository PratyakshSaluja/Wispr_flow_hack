/** Same path, one query param set or removed. Used for the order panel, paging and non-filter params. */
export function withParam(pathname: string, search: string, key: string, value: string | null): string {
  const p = new URLSearchParams(search);
  if (value === null) p.delete(key);
  else p.set(key, value);
  const q = p.toString();
  return q ? `${pathname}?${q}` : pathname;
}
