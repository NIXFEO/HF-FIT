import { isIP } from 'node:net';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);
const WILDCARD_HOSTS = new Set(['0.0.0.0', '::']);

/**
 * Normalise un nom d'hote ou un bind : hostname, host:port, [IPv6]:port.
 * Retourne null si la valeur ne peut pas etre un Host HTTP valide.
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
 * Politique Host anti DNS-rebinding.
 * - les noms loopback restent acceptes pour l'usage local ;
 * - les hotes supplementaires viennent de HFFIT_ALLOWED_HOSTS ;
 * - un bind non wildcard autorise aussi sa propre adresse ;
 * - un bind wildcard (0.0.0.0 / ::) exige une allowlist pour les acces LAN.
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
    // Les requetes HTTP/1.0 sans Host ne portent pas de nom exploitable
    // par une attaque de DNS rebinding.
    if (hostHeader == null || hostHeader === '') return true;
    const hostname = normalizeHostname(hostHeader);
    return hostname ? allowed.has(hostname) : false;
  };
}