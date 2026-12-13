#!/usr/bin/env node
// Minimal MCP server (stdio transport) for OBS Studio.
// Each JSON-RPC message is one line of stdout/stdin; no Content-Length framing.

import readline from "node:readline";
import { createRequire } from "node:module";
import { EVENT_SUBSCRIPTION, ObsClient, ObsError } from "./obs_client.ts";
import type { JsonObject } from "./obs_client.ts";
import { TOOLS } from "./tools/index.ts";
import type { ToolHandler } from "./tool.ts";

const PROTOCOL_VERSION = "2024-11-05";
// Read the version from package.json: a release bump must not leave the handshake
// advertising the previous one. `dist/server.js` sits one level below the root.
const { version: SERVER_VERSION } = createRequire(import.meta.url)("../package.json") as {
  version: string;
};
const SERVER_INFO = { name: "obs-studio-mcp", version: SERVER_VERSION };

// Only output state changes are needed: they are what tells a record/pause call
// that OBS actually flipped, instead of just having accepted the command.
const client = new ObsClient({ eventSubscriptions: EVENT_SUBSCRIPTION.OUTPUTS });

// `tools/list` and `tools/call` are answered from the same registry, so a tool
// can never be advertised without also being callable. Adding a tool means
// writing one file under src/tools/ and adding it to that list.
const DEFINITIONS = TOOLS.map((tool) => tool.definition);
const HANDLERS = new Map<string, ToolHandler>(
  TOOLS.map((tool) => [tool.definition.name, tool.handler]),
);

type RequestId = string | number;

interface RequestMessage {
  id?: RequestId | null;
  method?: string;
  params?: JsonObject;
}

function send(message: JsonObject): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function reply(id: RequestId, result: unknown): void {
  send({ jsonrpc: "2.0", id, result });
}

function replyError(id: RequestId, code: number, message: string): void {
  send({ jsonrpc: "2.0", id, error: { code, message } });
}

async function handleRequest(message: RequestMessage): Promise<void> {
  const { id, method, params } = message;
  if (id === undefined || id === null) {
    return;
  }

  if (method === "initialize") {
    reply(id, {
      protocolVersion: (params?.protocolVersion as string) || PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: SERVER_INFO,
    });
    return;
  }

  if (method === "ping") {
    reply(id, {});
    return;
  }

  if (method === "tools/list") {
    reply(id, { tools: DEFINITIONS });
    return;
  }

  if (method === "tools/call") {
    const name = params?.name as string | undefined;
    const args = (params?.arguments as JsonObject | undefined) ?? {};
    const handler = name === undefined ? undefined : HANDLERS.get(name);

    if (!handler) {
      replyError(id, -32601, `Unknown tool: ${name}`);
      return;
    }

    try {
      const result = await handler(args, client);
      reply(id, {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        isError: false,
      });
    } catch (error) {
      const text =
        error instanceof ObsError
          ? error.message
          : String((error as Error | null)?.message ?? error);
      reply(id, {
        content: [{ type: "text", text: `Error: ${text}` }],
        isError: true,
      });
    }
    return;
  }

  replyError(id, -32601, `Unknown method: ${method}`);
}

function main(): void {
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

  rl.on("line", (line) => {
    const trimmed = line.trim();
    if (!trimmed) {
      return;
    }

    let message: RequestMessage;
    try {
      message = JSON.parse(trimmed) as RequestMessage;
    } catch {
      return;
    }

    // Notifications (no id) need no response.
    if (message.id === undefined || message.id === null) {
      return;
    }

    handleRequest(message).catch((error: unknown) => {
      replyError(message.id as RequestId, -32603, String((error as Error | null)?.message ?? error));
    });
  });

  rl.on("close", () => {
    client.close();
    process.exit(0);
  });
}

main();
