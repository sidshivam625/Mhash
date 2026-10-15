// The Content-Security-Policy sent with every response. Kept in one function so the rules can be tested, and so the few
// external hosts the page may talk to are an explicit, configured list rather than a loosened policy.
//
// Map tiles are the only external content the app loads: MapLibre fetches tile images from a tile host and runs its
// parser in a blob: web worker. Hosts come from WEB_MAP_HOSTS (config.js); nothing else is allowed.
const HOST = /^https:\/\/(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d{1,5})?$/i;

export function checkHosts(hosts) {
  for (const host of hosts) if (!HOST.test(host)) throw new Error(`WEB_MAP_HOSTS entry "${host}" must look like https://tiles.example.com or https://*.example.com.`);
  return hosts;
}

export function contentSecurityPolicy({ sockets = '', mapHosts = [] } = {}) {
  const tiles = mapHosts.join(' ');
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    `img-src 'self' data: blob: ${tiles}`.trim(),
    `connect-src 'self' ${sockets} ${tiles}`.replace(/\s+/g, ' ').trim(),
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'"
  ].join('; ');
}
