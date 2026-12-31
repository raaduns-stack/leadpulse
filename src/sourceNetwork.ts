import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export type PinnedDatabaseHost = { address: string; family: 4 | 6; servername: string };

function ipv4Public(address: string): boolean {
  const [a, b, c] = address.split('.').map(Number);
  if ([a, b, c].some(value => !Number.isInteger(value) || value < 0 || value > 255)) return false;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && (b === 0 || b === 168)) return false;
  if (a === 192 && b === 88 && c === 99) return false;
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

function ipv6Public(address: string): boolean {
  const value = address.toLowerCase().split('%')[0];
  if (value.startsWith('::ffff:')) {
    const mapped = value.slice(7);
    return isIP(mapped) === 4 && ipv4Public(mapped);
  }
  // Permit only globally-routable 2000::/3; reject ULA, link-local,
  // loopback, unspecified, multicast, transition and documentation ranges.
  if (!/^2[0-9a-f]{3}:/i.test(value)) return false;
  if (value.startsWith('2001:db8:') || value.startsWith('2001:10:') || value.startsWith('2002:')) return false;
  return true;
}

export function isPublicDatabaseAddress(address: string): boolean {
  const family = isIP(address);
  return family === 4 ? ipv4Public(address) : family === 6 ? ipv6Public(address) : false;
}

/** Resolve once, reject mixed/private answers, and pin the connection to one vetted IP. */
export async function resolvePublicDatabaseHost(host: string): Promise<PinnedDatabaseHost> {
  const hostname = host.trim().replace(/^\[|\]$/g, '');
  if (!hostname || hostname.length > 255 || /[\s/\\]/.test(hostname)) throw new Error('Invalid source database hostname');
  const literalFamily = isIP(hostname);
  const addresses = literalFamily
    ? [{ address: hostname, family: literalFamily }]
    : await lookup(hostname, { all: true, verbatim: true });
  const privateAllowlist = (process.env.SOURCE_DB_ALLOWED_PRIVATE_HOSTS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
  const explicitlyAllowedPrivateHost = privateAllowlist.includes(hostname.toLowerCase());
  if (!addresses.length || addresses.some(item => !isPublicDatabaseAddress(item.address)) && !explicitlyAllowedPrivateHost) {
    throw new Error('Source database host must resolve exclusively to public IP addresses');
  }
  const selected = addresses[0];
  return { address: selected.address, family: selected.family as 4 | 6, servername: literalFamily ? '' : hostname };
}
