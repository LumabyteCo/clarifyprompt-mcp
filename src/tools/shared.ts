// Pieces shared by the tool registrations in index.ts and tools/*.ts.

import { z } from "zod";

export const CATEGORY_ENUM = z.enum(["chat", "image", "voice", "video", "music", "code", "document"]);

export const LOOSE = z.object({}).passthrough();

// --- Structured-output helpers (1.7.0) ---------------------------------------
//
// Every tool declares an outputSchema, which makes the SDK require
// `structuredContent` on every non-error return (validated against the schema;
// error returns with `isError: true` skip validation — SDK mcp.js
// validateToolOutput). The text `content` stays byte-compatible with pre-1.7
// consumers: object payloads serialize identically, and the list results
// keep their bare-array text while structuredContent wraps the array in an
// object (the MCP spec requires object-typed structured output).
//
// Output schemas are deliberately permissive — all fields optional, objects
// passthrough, variable leaves typed as unknown. They document the shape for
// hosts without ever rejecting real engine output; the engine's TypeScript
// types remain the source of truth.

export type Payload = Record<string, unknown>;

export function ok(payload: Payload) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

export function okList(key: string, arr: unknown[]) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(arr, null, 2) }],
    structuredContent: { [key]: arr } as Payload,
  };
}

export function fail(payload: Payload) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }],
    isError: true as const,
  };
}
