// The shape every tool file exports: one definition for `tools/list`, one
// handler for `tools/call`. Keeping them in the same object means a tool cannot
// be advertised without also being callable.

import type { JsonObject, ObsClient } from "./obs_client.ts";
import { ObsError } from "./obs_client.ts";

export interface ToolAnnotations {
  title: string;
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: JsonObject;
  annotations: ToolAnnotations;
}

// Arguments arrive as whatever the host sent: the schema above is the only
// contract, so each tool narrows this once at the top of its handler.
export type ToolArguments = JsonObject;

export type ToolHandler = (args: ToolArguments, client: ObsClient) => Promise<unknown>;

export interface Tool {
  definition: ToolDefinition;
  handler: ToolHandler;
}

export function defineTool<TArgs>(
  definition: ToolDefinition,
  handler: (args: TArgs, client: ObsClient) => Promise<unknown>,
): Tool {
  return { definition, handler: handler as unknown as ToolHandler };
}

// Every tool talks to a local OBS only; that hint is the same everywhere, so it
// is spelled out once here instead of in every tool file.
export const LOCAL_ANNOTATIONS = {
  destructiveHint: false,
  openWorldHint: false,
} as const;

// A missing name is a caller mistake, not an OBS error, so it is rejected before
// any request leaves the process.
export function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new ObsError(`${field} is required`);
  }
  return value;
}
