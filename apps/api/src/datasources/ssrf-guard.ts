import dns from 'node:dns';
import net from 'node:net';
import { BadRequestException } from '@nestjs/common';

const MAX_RESPONSE_BYTES = 512 * 1024;
const FETCH_TIMEOUT_MS = 5000;

export function isBlockedIp(ip: string): boolean {
  // Handle IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  const lower = ip.toLowerCase();
  if (lower.startsWith('::ffff:')) {
    const mapped = lower.slice('::ffff:'.length);
    if (net.isIPv4(mapped)) {
      return isBlockedIpv4(mapped);
    }
    const hexParts = mapped.split(':');
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0]!, 16);
      const lo = parseInt(hexParts[1]!, 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        return isBlockedIpv4(ipv4);
      }
    }
    return true;
  }

  if (net.isIPv4(ip)) {
    return isBlockedIpv4(ip);
  }
  if (net.isIPv6(ip)) {
    if (lower === '::1' || lower === '::') return true;
    // Link-local fe80::/10, Unique local fc00::/7
    if (lower.startsWith('fe8') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true;
    }
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    return false;
  }
  return true;
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  return false;
}

export async function assertSafeDatasourceUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new BadRequestException({ code: 'E_SSRF_INVALID_URL', message: 'Invalid datasource URL' });
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BadRequestException({
      code: 'E_SSRF_PROTOCOL',
      message: 'Only http:// and https:// schemes are allowed',
    });
  }

  if (process.env.ALLOW_PRIVATE_DATASOURCE_URLS_FOR_TEST === 'true') {
    return parsed;
  }

  const host = parsed.hostname;
  if (!host) {
    throw new BadRequestException({ code: 'E_SSRF_INVALID_URL', message: 'Missing hostname' });
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new BadRequestException({
        code: 'E_SSRF_BLOCKED',
        message: 'Private, loopback, or link-local IP addresses are blocked',
      });
    }
    return parsed;
  }

  let resolved: dns.LookupAddress[];
  try {
    resolved = await dns.promises.lookup(host, { all: true });
  } catch {
    throw new BadRequestException({
      code: 'E_SSRF_DNS_FAILED',
      message: `Unable to resolve hostname '${host}'`,
    });
  }

  if (resolved.length === 0 || resolved.some((entry) => isBlockedIp(entry.address))) {
    throw new BadRequestException({
      code: 'E_SSRF_BLOCKED',
      message: 'Resolved address is in a blocked private, loopback, or metadata range',
    });
  }

  return parsed;
}

export async function safeFetchDatasourceJson(rawUrl: string): Promise<unknown> {
  const safeUrl = await assertSafeDatasourceUrl(rawUrl);
  const res = await fetch(safeUrl.toString(), {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new BadRequestException({
      code: 'E_DATASOURCE_HTTP',
      message: `Datasource endpoint returned HTTP ${res.status}`,
    });
  }

  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > MAX_RESPONSE_BYTES) {
    throw new BadRequestException({
      code: 'E_DATASOURCE_TOO_LARGE',
      message: 'Datasource response exceeded 512 KB cap',
    });
  }

  try {
    return JSON.parse(buf.toString('utf8')) as unknown;
  } catch {
    throw new BadRequestException({
      code: 'E_DATASOURCE_JSON',
      message: 'Datasource response was not valid JSON',
    });
  }
}
