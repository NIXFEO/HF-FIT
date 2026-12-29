import { isIP } from 'node:net';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);
const WILDCARD_HOSTS = new Set(['0.0.0.0', '::']);

/**
 * Normalizes a host name or a bind address: hostname, host:port, [IPv6]:port.
 * Returns null if the value cannot be a valid HTTP Host.
 */
export function normalizeHostname(value) {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw) return null;
  if (isIP(raw)) return raw.toLowerCase();
  if (/[\s/\\@]/.test(raw)) return null;
  try {
    const hostname = new URL(`http://${raw}`).hostname
      .replace(/^\[|\]$/g, '')
      .replace(/\.$/, '')
      .toLowerCase();
    return hostname || null;
  } catch {
    return null;
  }
}

/**
 * Host policy against DNS rebinding.
 * - loopback names are always accepted for local use;
 * - extra hosts come from HFFIT_ALLOWED_HOSTS;
 * - a non-wildcard bind also allows its own address;
 * - a wildcard bind (0.0.0.0 / ::) requires an allowlist for LAN access.
 */
export function createHostPolicy({ bindHost = '127.0.0.1', allowedHosts = [] } = {}) {
  const bind = normalizeHostname(bindHost) || '127.0.0.1';
  const allowed = new Set(LOOPBACK_HOSTS);
  if (!WILDCARD_HOSTS.has(bind)) allowed.add(bind);
  for (const entry of allowedHosts) {
    const hostname = normalizeHostname(entry);
    if (hostname) allowed.add(hostname);
  }

  return function hostAllowed(hostHeader) {
    // HTTP/1.0 requests without a Host carry no name a DNS rebinding
    // attack could use.
    if (hostHeader == null || hostHeader === '') return true;
    const hostname = normalizeHostname(hostHeader);
    return hostname ? allowed.has(hostname) : false;
  };
}