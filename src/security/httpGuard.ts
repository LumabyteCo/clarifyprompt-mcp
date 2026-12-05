// Request guard shared by the two HTTP transports (streamable-http and a2a).
//
// Over stdio the caller is the user's own MCP host. Over HTTP the caller is
// whoever can open a connection, and the tools read local files and spend the
// operator's LLM key, so every request passes two checks:
//
//   1. Host / Origin allowlist (always on). Stops DNS rebinding: a web page that
//      points its own domain at 127.0.0.1 still sends its own name in Host and
//      Origin, so only requests addressed to an allowed name get through.
//      Allowed by default: localhost, 127.0.0.1, [::1], and the bind address when
//      it is a specific address. Add more with CLARIFYPROMPT_ALLOWED_HOSTS.
//   2. Bearer token (CLARIFYPROMPT_HTTP_TOKEN). When set, every request except
//      /health (and the public A2A agent card) must carry
//      `Authorization: Bearer <token>`. Required whenever the server listens on
//      anything other than loopback: the server refuses to start without it.
//
// Env:
//   CLARIFYPROMPT_HTTP_TOKEN     shared secret, at least MIN_TOKEN_LENGTH characters
//   CLARIFYPROMPT_ALLOWED_HOSTS  extra host names accepted in Host/Origin, comma-separated
//                                (a container service name, a proxy's public name, …)

import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { IncomingMessage } from "node:http";

export const MIN_TOKEN_LENGTH = 32;

const LOOPBACK_HOSTNAMES = ["localhost", "127.0.0.1", "[::1]"];
const WILDCARD_BIND_HOSTS = new Set(["0.0.0.0", "::", "[::]"]);

export interface HttpGuardConfig {
  /** Present when CLARIFYPROMPT_HTTP_TOKEN is set. */
  token?: string;
  /** Lower-case host names (IPv6 in brackets, no port) accepted in Host and Origin. */
  allowedHostnames: ReadonlySet<string>;
}

export interface GuardRejection {
  status: 401 | 403;
  message: string;
  headers?: Record<string, string>;
}

/** True for 127.0.0.0/8, ::1 and `localhost`. */
export function isLoopbackHost(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[(.*)\]$/, "$1");
  if (h === "localhost" || h === "::1") return true;
  return isIP(h) === 4 && h.startsWith("127.");
}

/**
 * Normalize `name`, `name:port`, `[v6]:port` or a bare IPv6 address to the
 * form URL.hostname uses (lower case, IPv6 in brackets, no port). Null if it
 * isn't a valid host.
 */
export function normalizeHostname(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  if (isIP(s) === 6) return `[${s.toLowerCase()}]`;
  try {
    const { hostname, username, password, pathname, search, hash } = new URL(`http://${s}`);
    if (!hostname || username || password || pathname !== "/" || search || hash) return null;
    return hostname;
  } catch {
    return null;
  }
}

/**
 * Build the guard config from the environment. Throws (refusing to start) on a
 * token that is too short, an unparseable CLARIFYPROMPT_ALLOWED_HOSTS entry, or
 * a non-loopback bind address without a token.
 */
export function resolveHttpGuardConfig(
  env: NodeJS.ProcessEnv,
  bindHost: string,
  extraHostnames: string[] = [],
): HttpGuardConfig {
  const token = env.CLARIFYPROMPT_HTTP_TOKEN?.trim() || undefined;
  if (token && token.length < MIN_TOKEN_LENGTH) {
    throw new Error(
      `CLARIFYPROMPT_HTTP_TOKEN must be at least ${MIN_TOKEN_LENGTH} characters ` +
      `(generate one with: openssl rand -hex 32).`,
    );
  }
  if (!token && !isLoopbackHost(bindHost)) {
    throw new Error(
      `Refusing to listen on ${bindHost} without CLARIFYPROMPT_HTTP_TOKEN: anyone who can reach ` +
      `that address could call every tool. Set CLARIFYPROMPT_HTTP_TOKEN (generate one with: ` +
      `openssl rand -hex 32) and have clients send "Authorization: Bearer <token>", ` +
      `or bind to 127.0.0.1.`,
    );
  }

  // A wildcard bind address is never a name a legitimate client addresses.
  const isWildcard = (name: string) => WILDCARD_BIND_HOSTS.has(name) || name === "[::]";
  const allowed = new Set<string>(LOOPBACK_HOSTNAMES);
  for (const candidate of [bindHost, ...extraHostnames]) {
    const name = normalizeHostname(candidate);
    if (name && !isWildcard(name)) allowed.add(name);
  }
  for (const entry of (env.CLARIFYPROMPT_ALLOWED_HOSTS ?? "").split(",")) {
    if (!entry.trim()) continue;
    const name = normalizeHostname(entry);
    if (!name || isWildcard(name)) {
      throw new Error(`CLARIFYPROMPT_ALLOWED_HOSTS has an invalid entry: '${entry.trim()}'.`);
    }
    allowed.add(name);
  }
  return { token, allowedHostnames: allowed };
}

function tokenMatches(presented: string, expected: string): boolean {
  // Hash both sides so the comparison is constant-time regardless of length.
  const a = createHash("sha256").update(presented).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Check one request. Returns null when it may proceed, else the rejection to
 * send. `requireToken: false` skips only the token check (for public discovery
 * documents); the Host/Origin check always runs.
 */
export function checkRequest(
  req: IncomingMessage,
  config: HttpGuardConfig,
  opts: { requireToken: boolean } = { requireToken: true },
): GuardRejection | null {
  const hostHeader = req.headers.host;
  const hostname = hostHeader ? normalizeHostname(hostHeader) : null;
  if (!hostname || !config.allowedHostnames.has(hostname)) {
    return {
      status: 403,
      message:
        `Host '${hostHeader ?? ""}' is not allowed. If this server is reached under that name, ` +
        `add it to CLARIFYPROMPT_ALLOWED_HOSTS on the server.`,
    };
  }

  const origin = req.headers.origin;
  if (origin !== undefined) {
    let originHost: string | null = null;
    try {
      const u = new URL(origin);
      if (u.protocol === "http:" || u.protocol === "https:") originHost = u.hostname;
    } catch {
      originHost = null; // includes the opaque origin "null"
    }
    if (!originHost || !config.allowedHostnames.has(originHost)) {
      return {
        status: 403,
        message:
          `Origin '${origin}' is not allowed. Add its host name to CLARIFYPROMPT_ALLOWED_HOSTS ` +
          `on the server to accept browser requests from it.`,
      };
    }
  }

  if (config.token && opts.requireToken) {
    const auth = req.headers.authorization ?? "";
    const m = /^Bearer\s+(.+)$/i.exec(auth.trim());
    if (!m || !tokenMatches(m[1].trim(), config.token)) {
      return {
        status: 401,
        message: "Missing or invalid bearer token. Send 'Authorization: Bearer <CLARIFYPROMPT_HTTP_TOKEN>'.",
        headers: { "WWW-Authenticate": 'Bearer realm="clarifyprompt"' },
      };
    }
  }
  return null;
}

/** One-line description of the guard for the startup banner. */
export function describeGuard(config: HttpGuardConfig): string {
  const hosts = [...config.allowedHostnames].join(", ");
  return config.token
    ? `auth: bearer token; allowed hosts: ${hosts}`
    : `auth: none (loopback only; set CLARIFYPROMPT_HTTP_TOKEN to require a token); allowed hosts: ${hosts}`;
}
