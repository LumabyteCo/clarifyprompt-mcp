// Path policy for tool inputs that name a local file or folder.
//
// Every transport: a file whose content ends up in memory or in a prompt (a
// knowledge pack, a platform `instructions_file`) must be a Markdown or text
// document, see resolveDocumentPath(). An agent talked into loading `.env` or a
// private key gets an error instead.
//
// stdio: the caller is the user's own MCP host, so tool-supplied paths may point
// at any folder.
//
// HTTP transports (streamable-http, a2a): the caller is a network client, so
// paths it supplies (knowledge-pack files, platform `instructions_file`, and
// the `cwd` scanned for CLAUDE.md / AGENTS.md / .cursorrules / package.json)
// must resolve, after following symlinks, inside an allowed folder:
//
//   CLARIFYPROMPT_ALLOWED_ROOTS  absolute folders, separated by the OS path
//                                delimiter (`:` on macOS/Linux, `;` on Windows)
//
// Callers can add fixed folders per use (the bundled packs/ folder for packs,
// the instructions folder under $CLARIFYPROMPT_HOME for instructions files).
// With no roots configured, every other tool-supplied path is refused. The
// server's own working directory (used when a tool passes no `cwd`) is the
// operator's choice and is not affected. Knowledge-pack URLs are also limited
// to public addresses in HTTP mode (see safeFetch.ts).

import * as fs from "node:fs/promises";
import * as path from "node:path";

interface Root {
  lexical: string;
  real: string;
}

let active = false;
let roots: Root[] = [];

/** Split CLARIFYPROMPT_ALLOWED_ROOTS into entries. */
export function parseAllowedRoots(env: NodeJS.ProcessEnv): string[] {
  return (env.CLARIFYPROMPT_ALLOWED_ROOTS ?? "")
    .split(path.delimiter)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Turn on the HTTP-mode policy. Throws (refusing to start) on a relative or
 * missing root, so a typo can't silently widen or empty the allowlist.
 */
export async function activateHttpPolicy(rawRoots: string[]): Promise<void> {
  const resolved: Root[] = [];
  for (const r of rawRoots) {
    if (!path.isAbsolute(r)) {
      throw new Error(`CLARIFYPROMPT_ALLOWED_ROOTS entries must be absolute paths, got '${r}'.`);
    }
    let real: string;
    try {
      real = await fs.realpath(r);
    } catch {
      throw new Error(`CLARIFYPROMPT_ALLOWED_ROOTS entry '${r}' does not exist.`);
    }
    resolved.push({ lexical: path.resolve(r), real });
  }
  roots = resolved;
  active = true;
}

/** Back to stdio behaviour (tests). */
export function deactivateHttpPolicy(): void {
  active = false;
  roots = [];
}

export function httpPolicyActive(): boolean {
  return active;
}

export function describePolicy(): string {
  return roots.length
    ? `file access limited to: ${roots.map((r) => r.lexical).join(", ")}`
    : "file access: tool-supplied paths refused (set CLARIFYPROMPT_ALLOWED_ROOTS to allow folders)";
}

function isInside(target: string, root: string): boolean {
  const rel = path.relative(root, target);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/**
 * realpath() that also works for paths that don't exist yet: resolves the
 * deepest existing ancestor (following its symlinks) and re-appends the rest.
 */
async function realpathLoose(abs: string): Promise<{ real: string; exists: boolean }> {
  const missing: string[] = [];
  let cur = abs;
  for (;;) {
    try {
      const real = await fs.realpath(cur);
      return { real: path.join(real, ...missing.reverse()), exists: missing.length === 0 };
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" && code !== "ENOTDIR") throw err;
      const parent = path.dirname(cur);
      if (parent === cur) return { real: abs, exists: false };
      missing.push(path.basename(cur));
      cur = parent;
    }
  }
}

async function extraRoot(dir: string): Promise<Root> {
  const lexical = path.resolve(dir);
  const { real } = await realpathLoose(lexical);
  return { lexical, real };
}

/**
 * Check a tool-supplied path against the policy. Outside HTTP mode it returns
 * the path unchanged. In HTTP mode it returns the resolved real path (use that
 * one for the read), or throws if the path leaves the allowed folders. The
 * error is the same whether or not an outside path exists, so callers can't
 * probe the file system.
 */
export async function resolveAllowedPath(
  p: string,
  opts: { what: string; extraRoots?: string[]; allowMissing?: boolean },
): Promise<string> {
  if (!active) return p;

  const allowed = [...roots, ...(await Promise.all((opts.extraRoots ?? []).map(extraRoot)))];
  const abs = path.resolve(p);
  const { real, exists } = await realpathLoose(abs);
  if (!allowed.some((r) => isInside(real, r.real))) {
    throw new Error(
      `${opts.what} '${p}' is outside the folders this server may read. Over HTTP, ClarifyPrompt ` +
      `only reads tool-supplied paths under CLARIFYPROMPT_ALLOWED_ROOTS (set on the server).`,
    );
  }
  if (!exists && !opts.allowMissing) {
    throw new Error(`${opts.what} '${p}' does not exist.`);
  }
  return real;
}

const DOCUMENT_EXTENSIONS = new Set([".md", ".markdown", ".txt"]);

/**
 * Check a tool-supplied path to a document that will be read into memory or a
 * prompt, and return the path to read. Applies the folder policy above (skip it
 * with `anyFolder` for paths from the operator's own config), then requires a Markdown or text extension on both the given name and the file it
 * resolves to, so a symlink called `notes.md` can't stand in for `.env`.
 */
export async function resolveDocumentPath(
  p: string,
  opts: { what: string; extraRoots?: string[]; allowMissing?: boolean; anyFolder?: boolean },
): Promise<string> {
  const allowed = opts.anyFolder ? p : await resolveAllowedPath(p, opts);
  const { real } = await realpathLoose(path.resolve(allowed));
  for (const candidate of [p, real]) {
    if (!DOCUMENT_EXTENSIONS.has(path.extname(candidate).toLowerCase())) {
      throw new Error(
        `${opts.what} '${p}' is not a Markdown or text file. ClarifyPrompt only reads ` +
        `${[...DOCUMENT_EXTENSIONS].join(", ")} files here, because the content is sent to the model.`,
      );
    }
  }
  return real;
}
