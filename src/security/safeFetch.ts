// Fetch a knowledge pack by URL without reaching private networks.
//
// Used on every transport. Every hop, redirects included, must resolve only to
// public addresses. A stdio user can opt in to private ones (their own pack
// server) with CLARIFYPROMPT_ALLOW_PRIVATE_PACK_URLS=1; link-local and cloud
// metadata addresses stay blocked even then. The address check
// runs inside the socket's DNS lookup, so DNS can't hand back a private address
// after the check has passed. Responses are size-capped and time-limited.

import * as dns from "node:dns";
import * as http from "node:http";
import * as https from "node:https";
import { BlockList, isIP } from "node:net";
import type { LookupFunction } from "node:net";

// Separate lists per family: a BlockList matches IPv4 queries against IPv6
// rules as IPv4-mapped addresses, so one shared list would let ::ffff:0:0/96
// block every IPv4 address.
const blockedV4 = new BlockList();
// "This network", private, CGNAT, loopback, link-local (incl. cloud metadata
// 169.254.169.254), IETF protocol assignments, documentation, benchmarking,
// multicast, reserved and broadcast.
for (const [net, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) {
  blockedV4.addSubnet(net, prefix, "ipv4");
}
const blockedV6 = new BlockList();
// Unspecified, loopback, NAT64 local-use, discard, IETF assignments (Teredo,
// ORCHID, …), documentation, 6to4 (embeds IPv4), unique-local, link-local,
// site-local (deprecated), multicast.
for (const [net, prefix] of [
  ["::", 128], ["::1", 128], ["64:ff9b:1::", 48], ["100::", 64], ["2001::", 23],
  ["2001:db8::", 32], ["2002::", 16], ["fc00::", 7], ["fe80::", 10], ["fec0::", 10],
  ["ff00::", 8],
] as const) {
  blockedV6.addSubnet(net, prefix, "ipv6");
}
// IPv6 forms that carry an IPv4 address in their low 32 bits: IPv4-mapped, and
// the NAT64 well-known prefix DNS64 networks hand out for public hosts.
const embedsV4 = new BlockList();
embedsV4.addSubnet("::ffff:0:0", 96, "ipv6");
embedsV4.addSubnet("64:ff9b::", 96, "ipv6");

/** The IPv4 address in the low 32 bits of an IPv6 address. */
function embeddedIPv4(v6: string): string {
  // URL normalizes to compressed lower-case hex (dotted tails become hex too).
  const groups = new URL(`http://[${v6}]`).hostname.slice(1, -1).split(":");
  const hi = parseInt(groups[groups.length - 2] || "0", 16);
  const lo = parseInt(groups[groups.length - 1] || "0", 16);
  return [hi >> 8, hi & 255, lo >> 8, lo & 255].join(".");
}

/** True when `address` is an IP literal outside every private/reserved range. */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blockedV4.check(address, "ipv4");
  if (family === 6) {
    if (embedsV4.check(address, "ipv6")) return isPublicAddress(embeddedIPv4(address));
    return !blockedV6.check(address, "ipv6");
  }
  return false;
}

// Link-local (cloud metadata lives at 169.254.169.254) plus the metadata
// addresses some clouds put in other ranges (Alibaba, AWS over IPv6).
const metadataV4 = new BlockList();
metadataV4.addSubnet("169.254.0.0", 16, "ipv4");
metadataV4.addAddress("100.100.100.200", "ipv4");
const metadataV6 = new BlockList();
metadataV6.addSubnet("fe80::", 10, "ipv6");
metadataV6.addAddress("fd00:ec2::254", "ipv6");

/** True for any IP literal except link-local and cloud metadata addresses. */
export function isNonMetadataAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !metadataV4.check(address, "ipv4");
  if (family === 6) {
    if (embedsV4.check(address, "ipv6")) return isNonMetadataAddress(embeddedIPv4(address));
    return !metadataV6.check(address, "ipv6");
  }
  return false;
}

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  /** Which addresses may be contacted. Default: isPublicAddress. */
  isAllowedAddress?: (address: string) => boolean;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

function blockedError(host: string): Error {
  return Object.assign(
    new Error(`Refusing to fetch from '${host}': it is (or resolves to) a private or reserved address.`),
    { code: "EADDRBLOCKED" },
  );
}

function guardedLookup(isAllowed: (a: string) => boolean): LookupFunction {
  return ((hostname: string, options: dns.LookupOptions, callback: (...args: unknown[]) => void) => {
    dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err);
      const list = addresses as unknown as dns.LookupAddress[];
      if (list.length === 0 || list.some((a) => !isAllowed(a.address))) {
        return callback(blockedError(hostname));
      }
      if (options.all) callback(null, list);
      else callback(null, list[0].address, list[0].family);
    });
  }) as unknown as LookupFunction;
}

function requestOnce(
  url: URL,
  signal: AbortSignal,
  lookup: LookupFunction,
): Promise<http.IncomingMessage> {
  const mod = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(url, {
      method: "GET",
      agent: false, // no pooled sockets: every connection goes through `lookup`
      lookup,
      signal,
      headers: { "User-Agent": "clarifyprompt-mcp", Accept: "text/markdown, text/plain;q=0.9, */*;q=0.1" },
    });
    req.on("response", resolve);
    req.on("error", reject);
    req.end();
  });
}

async function readCapped(res: http.IncomingMessage, maxBytes: number, source: string): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of res) {
    total += (chunk as Buffer).length;
    if (total > maxBytes) {
      res.destroy();
      throw new Error(`Pack at ${source} is larger than ${maxBytes} bytes.`);
    }
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/** GET `source` as text, following up to `maxRedirects` redirects, allowed addresses only. */
export async function fetchPublicText(source: string, opts: SafeFetchOptions = {}): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? 15_000;
  const maxBytes = opts.maxBytes ?? 5 * 1024 * 1024;
  const maxRedirects = opts.maxRedirects ?? 5;
  const isAllowed = opts.isAllowedAddress ?? isPublicAddress;
  const lookup = guardedLookup(isAllowed);
  const signal = AbortSignal.timeout(timeoutMs);

  let current = new URL(source);
  for (let hop = 0; ; hop++) {
    if (current.protocol !== "http:" && current.protocol !== "https:") {
      throw new Error(`Only http(s) pack URLs are allowed, got '${current.protocol}'.`);
    }
    const literal = current.hostname.replace(/^\[(.*)\]$/, "$1");
    if (isIP(literal) && !isAllowed(literal)) throw blockedError(current.hostname);

    const res = await requestOnce(current, signal, lookup);
    const status = res.statusCode ?? 0;
    if (REDIRECT_STATUSES.has(status)) {
      res.resume();
      const location = res.headers.location;
      if (!location) throw new Error(`HTTP ${status} without a Location header fetching ${source}`);
      if (hop >= maxRedirects) throw new Error(`Too many redirects fetching ${source}`);
      current = new URL(location, current);
      continue;
    }
    if (status < 200 || status >= 300) {
      res.resume();
      throw Object.assign(new Error(`HTTP ${status} fetching pack from ${source}`), { status });
    }
    return readCapped(res, maxBytes, source);
  }
}
