import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export type PinnedDatabaseHost = { address: string; family: 4 | 6; servername: string };
export type DatabaseDnsResolver = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

function ipv4Parts(address: string): [number, number, number, number] | null {
  if (isIP(address) !== 4) return null;
  const parts = address.split('.').map(Number);
  return parts.length === 4 ? parts as [number, number, number, number] : null;
}

function ipv4Public(address: string): boolean {
  const p = ipv4Parts(address);
  if (!p) return false;
  const [a, b, c] = p;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 0) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 88 && c === 99) return false;
  if (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

function ipv4PrivateOrLoopback(address: string): boolean {
  const p = ipv4Parts(address);
  if (!p) return false;
  const [a, b] = p;
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function ipv6Value(address: string): bigint | null {
  if (isIP(address) !== 6 || address.includes('%')) return null;
  const halves = address.toLowerCase().split('::');
  if (halves.length > 2) return null;
  const parseSide = (side: string): number[] => side ? side.split(':').map(x => parseInt(x || '0', 16)) : [];
  const left = parseSide(halves[0]);
  const right = halves.length === 2 ? parseSide(halves[1]) : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return null;
  const words = [...left, ...Array(Math.max(0, missing)).fill(0), ...right];
  if (words.length !== 8 || words.some(x => !Number.isInteger(x) || x < 0 || x > 0xffff)) return null;
  return words.reduce((value, word) => (value << 16n) | BigInt(word), 0n);
}

function inV6Prefix(value: bigint, prefix: bigint, bits: number): boolean {
  return (value >> BigInt(128 - bits)) === (prefix >> BigInt(128 - bits));
}

function ipv6Public(address: string): boolean {
  const value = ipv6Value(address);
  if (value === null) return false;
  // IPv4-mapped addresses inherit the IPv4 policy.
  if (inV6Prefix(value, 0n, 96) && (value >> 32n) === 0xffffn) {
    const v4 = Number(value & 0xffffffffn);
    return ipv4Public([v4 >>> 24, (v4 >>> 16) & 255, (v4 >>> 8) & 255, v4 & 255].join('.'));
  }
  // Only global-unicast space; deny IANA special-purpose, documentation,
  // benchmarking, ORCHID, Teredo and 6to4 allocations conservatively.
  if (!inV6Prefix(value, 0x20000000000000000000000000000000n, 3)) return false;
  if (inV6Prefix(value, 0x20010000000000000000000000000000n, 23)) return false;
  if (inV6Prefix(value, 0x20010db8000000000000000000000000n, 32)) return false;
  if (inV6Prefix(value, 0x20020000000000000000000000000000n, 16)) return false;
  if (inV6Prefix(value, 0x3fff0000000000000000000000000000n, 20)) return false;
  return true;
}

function ipv6PrivateOrLoopback(address: string): boolean {
  const value = ipv6Value(address);
  if (value === null) return false;
  return value === 1n || inV6Prefix(value, 0xfc000000000000000000000000000000n, 7);
}

export function isPublicDatabaseAddress(address: string): boolean {
  const family = isIP(address);
  return family === 4 ? ipv4Public(address) : family === 6 ? ipv6Public(address) : false;
}

function isExplicitlyPermittedPrivateAddress(address: string): boolean {
  return ipv4PrivateOrLoopback(address) || ipv6PrivateOrLoopback(address);
}

/** Resolve once, validate the complete answer set, and pin the connection to a vetted IP. */
export async function resolvePublicDatabaseHost(
  host: string,
  resolver: DatabaseDnsResolver = async hostname => lookup(hostname, { all: true, verbatim: true })
): Promise<PinnedDatabaseHost> {
  const hostname = host.trim().replace(/^\[|\]$/g, '');
  if (!hostname || hostname.length > 255 || /[\s/\\]/.test(hostname)) throw new Error('Invalid source database hostname');
  const literalFamily = isIP(hostname);
  const addresses = literalFamily
    ? [{ address: hostname, family: literalFamily }]
    : await resolver(hostname);
  if (!addresses.length || addresses.some(item => ![4, 6].includes(item.family) || isIP(item.address) !== item.family)) {
    throw new Error('Source database host returned an invalid DNS answer');
  }
  const privateAllowlist = (process.env.SOURCE_DB_ALLOWED_PRIVATE_HOSTS || '')
    .split(',').map(value => value.trim().toLowerCase()).filter(Boolean);
  const explicitlyAllowedPrivateHost = !literalFamily && privateAllowlist.includes(hostname.toLowerCase());
  const publicAnswers = addresses.every(item => isPublicDatabaseAddress(item.address));
  const permittedPrivateAnswers = explicitlyAllowedPrivateHost &&
    addresses.every(item => isExplicitlyPermittedPrivateAddress(item.address));
  if (!publicAnswers && !permittedPrivateAnswers) {
    throw new Error('Source database host must resolve exclusively to permitted public or explicitly allowlisted private IP addresses');
  }
  const selected = addresses[0];
  return { address: selected.address, family: selected.family as 4 | 6, servername: literalFamily ? '' : hostname };
}
