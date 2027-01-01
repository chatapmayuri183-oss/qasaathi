import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * List filters kept in the address, so a refresh, the back button or a shared link shows the same list.
 * The boxes read their own state, so typing is never held up by the address.
 */
export function useFilters(defaults) {
  const [params, setParams] = useSearchParams();
  const read = () => Object.fromEntries(Object.keys(defaults).map((k) => [k, params.get(k) ?? defaults[k]]));
  const [query, setQuery] = useState(read);
  const written = useRef(params.toString());
  // Back, forward or a link changed the address: follow it.
  useEffect(() => { if (params.toString() !== written.current) { written.current = params.toString(); setQuery(read()); } }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Any change goes back to page 1, unless the change is the page itself. */
  const set = (patch) => {
    const next = { ...query, ...('page' in defaults && { page: 1 }), ...patch };
    const address = new URLSearchParams(Object.entries(next).filter(([k, v]) => String(v) !== String(defaults[k])));
    written.current = address.toString();
    setQuery(next);
    setParams(address, { replace: true, preventScrollReset: true });
  };
  return [query, set, new URLSearchParams(Object.entries(query).filter(([, v]) => v)).toString()];
}

// Codes such as SHOP-BUG-001 start with the project key, so a link says which project it belongs to.
// A release page and a project page have the key in their address: /releases/SHOP/<id>, /projects/SHOP.
export const projectKeyOf = (pathname) => (/^\/releases\/([A-Za-z0-9]+)\//.exec(pathname) || /^\/projects\/([A-Za-z0-9]+)$/.exec(pathname) || /^\/(?:bugs|test-cases|test-runs|sessions|requirements)\/([A-Za-z0-9_]+)-(?:BUG|TC|RUN|SES|REQ)-\d+$/.exec(pathname))?.[1].toUpperCase() || null;
