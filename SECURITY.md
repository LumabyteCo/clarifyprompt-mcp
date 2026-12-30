# Security Policy

## Supported versions

We actively maintain the latest minor version line. Older minor versions receive critical security fixes only.

| Version | Supported |
|---------|-----------|
| Latest minor (1.21.x at the time of writing) | ✅ actively maintained |
| Older 1.x minors | 🟡 critical security fixes only |
| < 1.0   | ❌ no support |

## Reporting a vulnerability

**Please do NOT open a public GitHub issue for security bugs.** Report privately so we can coordinate a fix before disclosure.

- **Preferred:** [GitHub Security Advisory](https://github.com/LumabyteCo/clarifyprompt-mcp/security/advisories/new) — encrypted, tracked, notifies all maintainers.
- **Backup:** email `ar@lumabyte.co` with the subject line `[SECURITY] clarifyprompt-mcp — <short summary>`.

What to include:
- A clear description of the issue + the impact (privilege escalation? data exfiltration? denial of service?).
- Affected versions.
- A minimal reproducer — the prompt / tool call / config that triggers it.
- Your assessment of exploitability (local only, network, requires a specific MCP host, etc.).
- (Optional) a suggested fix.

## Response targets

| Severity | Acknowledge within | Fix or mitigation within |
|----------|--------------------|--------------------------|
| Critical (unauthenticated RCE, key exfiltration) | 48h | 7 days |
| High (authenticated data leak, privilege escalation) | 72h | 14 days |
| Medium / Low | 7 days | 30 days or next scheduled release |

Maintainer availability is best-effort — this is Apache-2.0 open source, not a paid support contract. We will communicate if a target will slip.

## Disclosure

We follow **coordinated disclosure**: once a fix is available and released, we document it in [CHANGELOG.md](./CHANGELOG.md) with:
- What was affected, and in which versions.
- The fixed version, and anything you need to change when upgrading.
- Credit to the reporter unless they request anonymity.

For high-severity issues we may also publish a GitHub Security Advisory and request a CVE.

## Threat model (what ClarifyPrompt trusts and doesn't)

Useful context when deciding if something is a vulnerability:

### What ClarifyPrompt trusts
- **The local filesystem (over stdio).** We read `CLAUDE.md`, `AGENTS.md`, `.cursorrules`, `package.json`, and file excerpts you pass in. You control what's on disk; we treat it as authoritative. Files a tool call names for loading (knowledge packs, `instructions_file`) must be `.md`, `.markdown` or `.txt`, with symlinks followed first, so an assistant can't be talked into loading `.env` or a private key. A secret saved in a Markdown or text file is not protected by this. Over the HTTP transports this trust is narrowed; see below.
- **`$CLARIFYPROMPT_HOME`.** The memory DB, traces, and loaded packs are yours. We don't encrypt at rest — treat the directory like any other sensitive config directory (home-only perms).
- **The LLM endpoint you configure via `LLM_API_URL`.** We send prompts, system messages, and (for reflection) fragments of past interactions. If you don't trust the endpoint, don't point ClarifyPrompt at it.
- **The embedding endpoint via `EMBED_API_URL`.** Same contract.

### What ClarifyPrompt does NOT trust by default
- **Inline knowledge packs from arbitrary URLs.** `load_knowledge_pack` fetches any public http(s) URL you give it; there's no signature verification. Load packs only from sources you trust. URLs that are, resolve to or redirect to private addresses are refused. Over stdio you can allow your own private pack server with `CLARIFYPROMPT_ALLOW_PRIVATE_PACK_URLS=1`; cloud metadata addresses stay blocked.
- **Callers of the HTTP transports.** With `CLARIFYPROMPT_TRANSPORT=streamable-http` or `a2a`, the caller is whoever can open a connection, not the local user. Every request except `/health` (and the public A2A agent card) must be addressed to an allowed host name (`localhost`, `127.0.0.1`, `[::1]`, the bind address, or `CLARIFYPROMPT_ALLOWED_HOSTS`) and come from no foreign browser origin. This blocks DNS rebinding. When `CLARIFYPROMPT_HTTP_TOKEN` is set, requests also need `Authorization: Bearer <token>`. The server refuses to start on a non-loopback address without a token. Paths that callers pass to tools must resolve inside `CLARIFYPROMPT_ALLOWED_ROOTS` (plus the bundled packs and `$CLARIFYPROMPT_HOME/instructions/`), and pack URLs, redirects included, must resolve to public addresses.
- **Outbound network calls beyond the configured endpoints.** We do *not* phone home, collect telemetry, or make callbacks to any LumabyteCo infrastructure. If you see unexpected network traffic from a ClarifyPrompt process, that's a vulnerability — report it.
- **Untrusted optimized-prompt content.** ClarifyPrompt can be asked to optimize a prompt that contains adversarial instructions. We don't execute those instructions ourselves — but the downstream LLM you route the optimized prompt to might. Sandbox accordingly.

### Known non-vulnerabilities
- ClarifyPrompt writes traces by default to `$CLARIFYPROMPT_HOME/traces/`. Those traces contain the prompts you sent. The file name comes from the date, never from a tool call, and a day's file stops at 50 MB. Set `CLARIFYPROMPT_TRACE=off` if that's a problem in your environment. Not a bug.
- The memory DB is a single SQLite file. Anyone with read access to `$CLARIFYPROMPT_HOME/memory/memory.db` can read everything ClarifyPrompt has learned. Same mitigation — directory perms.

## Scope

In scope:
- Remote code execution via malicious prompt / tool-call
- Reaching the HTTP transports' tools without a valid token, from a foreign host name or origin (e.g. DNS rebinding), or reading files outside the allowed folders through them
- Data exfiltration from `$CLARIFYPROMPT_HOME` via prompt injection
- Unintended outbound network calls
- Dependency-chain vulnerabilities in ClarifyPrompt's direct deps (we triage and fix; transitive deps we forward upstream)
- Misuse of `better-sqlite3` / `sqlite-vec` that allows SQL injection in *our* code

Out of scope:
- Vulnerabilities in the LLM or embedding endpoint you configure (report those to the upstream provider).
- MCP host bugs (Claude Desktop / Cursor / etc. — report to their vendors).
- Social-engineering scenarios where the attacker already has arbitrary filesystem or network access to your machine.

## Signing

Signed releases via [sigstore/cosign](https://github.com/sigstore/cosign) are planned for 1.4. Today, trust is anchored in the npm publish provenance attestation (enabled in CI on tag push) and the GitHub-verified commit signatures.
