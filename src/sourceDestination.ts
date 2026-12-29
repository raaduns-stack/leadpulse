import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

const blockedV4 = new BlockList();
const blockedV6 = new BlockList();
for (const range of [
  '0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16',
  '172.16.0.0/12','192.0.0.0/24','192.0.2.0/24','192.88.99.0/24','192.168.0.0/16',
  '198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/4','240.0.0.0/4',
]) blockedV4.addSubnet(range.split('/')[0], Number(range.split('/')[1]), 'ipv4');
for (const range of ['::/128','::1/128','::ffff:0:0/96','64:ff9b::/96','64:ff9b:1::/48','100::/64','2001::/23','2001:db8::/32','2002::/16','fc00::/7','fe80::/10','ff00::/8']) {
  blockedV6.addSubnet(range.split('/')[0], Number(range.split('/')[1]), 'ipv6');
}

function normalizeAddress(address: string): { address: string; family: 4 | 6 } {
  const mapped = /^::ffff:(\\d+\\.\\d+\\.\\d+\\.\\d+)$/i.exec(address);
  if (mapped) return { address: mapped[1], family: 4 };
  const family = isIP(address);
  if (family !== 4 && family !== 6) throw new Error('DNS returned an invalid address');
  return { address, family };
}

function isBlocked(address: string): boolean {
  const normalized = normalizeAddress(address);
  return normalized.family === 4
    ? blockedV4.check(normalized.address, 'ipv4')
    : blockedV6.check(normalized.address, 'ipv6');
}

function privateAllowlist(): Set<string> {
  return new Set((process.env.SOURCE_CONNECTOR_PRIVATE_ALLOWLIST ?? '')
    .split(',').map(value => value.trim().toLowerCase()).filter(Boolean));
}

export interface ResolvedSourceDestination {
  address: string;
  family: 4 | 6;
  servername?: string;
}
export type SourceDnsResolver = (hostname: string, options: { all: true; verbatim: true }) => Promise<Array<{address:string;family:number}>>;

/** Resolve afresh per attempt; validate every answer and return one immutable pinned address. */
export async function resolveSourceDestination(host: string, resolver: SourceDnsResolver = lookup): Promise<ResolvedSourceDestination> {
  const normalizedHost = host.replace(/^\\[|\\]$/g, '').toLowerCase().replace(/\\.$/, '');
  const allowlist = privateAllowlist();
  const hostAllowed = allowlist.has(normalizedHost);
  const literalFamily = isIP(normalizedHost);
  const records = literalFamily
    ? [{ address: normalizedHost, family: literalFamily }]
    : await resolver(normalizedHost, { all: true, verbatim: true });
  if (records.length === 0) throw new Error('Source host did not resolve');
  for (const record of records) {
    const address = normalizeAddress(record.address);
    if (isBlocked(address.address) && !hostAllowed && !allowlist.has(address.address)) {
      throw new Error('Private source destination is not allowlisted');
    }
  }
  const selected = normalizeAddress(records[0].address);
  return { address: selected.address, family: selected.family, ...(literalFamily ? {} : { servername: normalizedHost }) };
}
