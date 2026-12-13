// Protocol-level smoke tests. The server is spawned as a child process and driven
// over stdio with newline-delimited JSON-RPC, exactly like a real MCP client.
// No OBS instance is required: connection failures are asserted as tool errors.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";

const SERVER_PATH = path.join(import.meta.dirname, "..", "src", "server.ts");
const RESPONSE_TIMEOUT = 5000;
const PACKAGE_VERSION = (createRequire(import.meta.url)("../package.json") as { version: string })
  .version;

interface ToolExpectation {
  readOnlyHint: boolean;
  idempotentHint?: boolean;
}

const EXPECTED_TOOLS: Record<string, ToolExpectation> = {
  obs_status: { readOnlyHint: true },
  obs_list_scenes: { readOnlyHint: true },
  obs_set_scene: { readOnlyHint: false },
  obs_scene: { readOnlyHint: false, idempotentHint: false },
  obs_record: { readOnlyHint: false, idempotentHint: false },
  obs_sources: { readOnlyHint: true },
  obs_set_source: { readOnlyHint: false },
  obs_scene_item: { readOnlyHint: false, idempotentHint: false },
  obs_source: { readOnlyHint: false, idempotentHint: false },
  obs_input_kinds: { readOnlyHint: true },
  obs_stats: { readOnlyHint: true },
  obs_output: { readOnlyHint: false },
  obs_audio: { readOnlyHint: false },
  obs_capture: { readOnlyHint: false },
  obs_screenshot: { readOnlyHint: false },
};

interface RpcResponse {
  jsonrpc: string;
  id: number;
  result?: any;
  error?: { code: number; message: string };
}

interface TestServer {
  request(method: string, params?: unknown): Promise<RpcResponse>;
  stop(): Promise<void>;
}

function startServer(extraEnv: Record<string, string> = {}): TestServer {
  const child = spawn(process.execPath, [SERVER_PATH], {
    env: { ...process.env, ...extraEnv },
    stdio: ["pipe", "pipe", "pipe"],
  });

  const waiters = new Map<number, (message: RpcResponse) => void>();
  let stderr = "";
  let buffer = "";
  let nextId = 1;

  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderr += chunk;
  });

  child.stdout.on("data", (chunk: string) => {
    buffer += chunk;
    let index = buffer.indexOf("\n");
    while (index !== -1) {
      const line = buffer.slice(0, index).trim();
      buffer = buffer.slice(index + 1);
      if (line) {
        let message: RpcResponse;
        try {
          message = JSON.parse(line) as RpcResponse;
        } catch {
          throw new Error(`Server wrote a non-JSON line: ${line}`);
        }
        const waiter = waiters.get(message.id);
        if (waiter) {
          waiters.delete(message.id);
          waiter(message);
        }
      }
      index = buffer.indexOf("\n");
    }
  });

  function request(method: string, params?: unknown): Promise<RpcResponse> {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiters.delete(id);
        reject(new Error(`No response to ${method} within ${RESPONSE_TIMEOUT}ms. stderr: ${stderr}`));
      }, RESPONSE_TIMEOUT);

      waiters.set(id, (message) => {
        clearTimeout(timer);
        resolve(message);
      });

      child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  return {
    request,
    stop() {
      return new Promise((resolve) => {
        if (child.exitCode !== null) {
          resolve();
          return;
        }
        child.once("exit", () => resolve());
        child.stdin.end();
        setTimeout(() => child.kill(), 2000).unref();
      });
    },
  };
}

async function withServer(
  extraEnv: Record<string, string>,
  fn: (server: TestServer) => Promise<void>,
): Promise<void> {
  const server = startServer(extraEnv);
  try {
    await fn(server);
  } finally {
    await server.stop();
  }
}

test("initialize reports protocol version and server info", async () => {
  await withServer({}, async (server) => {
    const response = await server.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "smoke-test", version: "1.0.0" },
    });

    assert.equal(response.jsonrpc, "2.0");
    assert.equal(response.result.protocolVersion, "2024-11-05");
    assert.equal(response.result.serverInfo.name, "obs-studio-mcp");
    assert.equal(
      response.result.serverInfo.version,
      PACKAGE_VERSION,
      "serverInfo.version must match package.json, not a hardcoded string",
    );
    assert.ok(response.result.capabilities.tools, "tools capability must be advertised");
  });
});

test("tools/list exposes every documented tool", async () => {
  await withServer({}, async (server) => {
    const response = await server.request("tools/list", {});
    const names = response.result.tools.map((tool: { name: string }) => tool.name).sort();

    assert.deepEqual(names, Object.keys(EXPECTED_TOOLS).sort());
  });
});

test("every tool carries all four boolean behaviour hints", async () => {
  await withServer({}, async (server) => {
    const response = await server.request("tools/list", {});

    for (const tool of response.result.tools) {
      const annotations = tool.annotations;
      assert.ok(annotations, `${tool.name} is missing annotations`);
      for (const hint of ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"]) {
        assert.equal(typeof annotations[hint], "boolean", `${tool.name}.${hint} must be a boolean`);
      }
      const expected = EXPECTED_TOOLS[tool.name];
      assert.ok(expected, `${tool.name} is not in EXPECTED_TOOLS`);
      assert.equal(
        annotations.readOnlyHint,
        expected.readOnlyHint,
        `${tool.name}.readOnlyHint should describe its handler`,
      );
      if (expected.idempotentHint !== undefined) {
        assert.equal(annotations.idempotentHint, expected.idempotentHint);
      }
      assert.equal(annotations.openWorldHint, false, `${tool.name} only talks to local OBS`);
    }
  });
});

test("every tool has a description and an object input schema", async () => {
  await withServer({}, async (server) => {
    const response = await server.request("tools/list", {});

    for (const tool of response.result.tools) {
      assert.equal(typeof tool.description, "string");
      assert.ok(tool.description.length > 0, `${tool.name} needs a description`);
      assert.equal(tool.inputSchema.type, "object");
    }
  });
});

test("unknown methods are rejected with -32601", async () => {
  await withServer({}, async (server) => {
    const response = await server.request("nope/notAThing", {});

    assert.equal(response.error?.code, -32601);
  });
});

test("unknown tool names are rejected with -32601", async () => {
  await withServer({}, async (server) => {
    const response = await server.request("tools/call", { name: "obs_nope", arguments: {} });

    assert.equal(response.error?.code, -32601);
    assert.match(response.error?.message ?? "", /Unknown tool/);
  });
});

test("tool calls fail gracefully when OBS is unreachable", async () => {
  // Port 1 is never a WebSocket server, so the connect attempt fails fast.
  await withServer({ OBS_WS_URL: "ws://127.0.0.1:1", OBS_WS_PASSWORD: "" }, async (server) => {
    const response = await server.request("tools/call", { name: "obs_status", arguments: {} });

    assert.equal(response.result.isError, true);
    assert.match(response.result.content[0].text, /^Error: /);
  });
});

test("the process exits cleanly when stdin closes", async () => {
  const server = startServer();
  await server.request("ping", {});
  await server.stop();
});
