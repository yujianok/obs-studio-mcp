// Minimal OBS WebSocket v5 client.
// Protocol: https://github.com/obsproject/obs-websocket/blob/master/docs/generated/protocol.md
// Handshake: Hello (op 0) -> Identify (op 1) -> Identified (op 2).
// Requests: op 6, responses: op 7, events: op 5.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const OP = {
  HELLO: 0,
  IDENTIFY: 1,
  IDENTIFIED: 2,
  EVENT: 5,
  REQUEST: 6,
  REQUEST_RESPONSE: 7,
} as const;

const DEFAULT_URL = "ws://127.0.0.1:4455";
const DEFAULT_TIMEOUT = 5000;

// Bitmask from the obs-websocket docs. Events are opt-in: OBS only sends what
// the Identify payload asked for, so the server subscribes to just what it needs.
export const EVENT_SUBSCRIPTION = {
  GENERAL: 1 << 0,
  CONFIG: 1 << 1,
  SCENES: 1 << 2,
  INPUTS: 1 << 3,
  TRANSITIONS: 1 << 4,
  FILTERS: 1 << 5,
  OUTPUTS: 1 << 6,
  SCENE_ITEMS: 1 << 7,
} as const;

export type JsonObject = Record<string, unknown>;

export class ObsError extends Error {
  details?: unknown;

  constructor(message: string, details?: unknown) {
    super(message);
    this.name = "ObsError";
    this.details = details;
  }
}

export interface ObsClientOptions {
  url?: string;
  password?: string;
  timeout?: number;
  eventSubscriptions?: number;
}

interface ObsEvent {
  eventType?: string;
  eventIntent?: number;
  eventData?: JsonObject;
}

interface PendingRequest {
  resolve: (value: JsonObject) => void;
  reject: (error: Error) => void;
}

// OBS stores its WebSocket password in plain text here; reading it locally avoids
// having to duplicate the secret into environment variables.
function nonEmpty(value: string | undefined): string | undefined {
  return value === undefined || value.length === 0 ? undefined : value;
}

function readObsPassword(): string {  const appData = process.env.APPDATA;
  if (!appData) {
    return "";
  }
  const configPath = path.join(appData, "obs-studio", "plugin_config", "obs-websocket", "config.json");
  try {
    const config = JSON.parse(fs.readFileSync(configPath, "utf8")) as { server_password?: unknown };
    return typeof config.server_password === "string" ? config.server_password : "";
  } catch {
    return "";
  }
}

export class ObsClient {
  private readonly url: string;
  private readonly password: string;
  private readonly timeout: number;
  private readonly eventSubscriptions: number;

  private socket: WebSocket | null = null;
  private connecting: Promise<ObsClient> | null = null;
  private identified = false;
  private nextRequestId = 1;
  private pending = new Map<string, PendingRequest>();
  private listeners = new Set<(event: ObsEvent) => void>();

  constructor(options: ObsClientOptions = {}) {
    // A host that substitutes an unset placeholder (OpenCode writes
    // `{env:OBS_WS_PASSWORD}`) leaves the variable defined but empty. An empty
    // value is treated as absent so the local OBS config still applies.
    this.url = options.url ?? nonEmpty(process.env.OBS_WS_URL) ?? DEFAULT_URL;
    this.password = options.password ?? nonEmpty(process.env.OBS_WS_PASSWORD) ?? readObsPassword();
    this.timeout = options.timeout ?? DEFAULT_TIMEOUT;
    this.eventSubscriptions = options.eventSubscriptions ?? 0;
  }

  connect(): Promise<ObsClient> {
    if (this.socket && this.identified) {
      return Promise.resolve(this);
    }
    // Calls that arrive while the handshake is in flight share it: opening a
    // second socket would leave the first one's `identified` flag describing a
    // connection nobody sends on any more.
    if (this.connecting) {
      return this.connecting;
    }

    const socket = new WebSocket(this.url);
    this.socket = socket;

    const connecting = new Promise<ObsClient>((resolve, reject) => {
      let settled = false;

      const timer = setTimeout(() => {
        fail(new ObsError(`Timed out connecting to OBS at ${this.url} (is OBS running?)`));
      }, this.timeout);

      const fail = (error: Error): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        if (this.socket === socket) {
          this.socket = null;
        }
        try {
          socket.close();
        } catch {
          // ignore
        }
        reject(error);
      };

      socket.addEventListener("message", (event) => {
        let message: { op?: number; d?: JsonObject };
        try {
          message = JSON.parse(String(event.data)) as { op?: number; d?: JsonObject };
        } catch {
          return;
        }

        if (message.op === OP.HELLO && !this.identified) {
          try {
            this.sendIdentify(message.d);
          } catch (error) {
            fail(error as Error);
          }
          return;
        }

        if (message.op === OP.IDENTIFIED) {
          this.identified = true;
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(this);
          }
          return;
        }

        this.handleMessage(message);
      });

      socket.addEventListener("error", () => {
        fail(new ObsError(`Cannot reach OBS at ${this.url} (is OBS running with WebSocket enabled?)`));
      });

      socket.addEventListener("close", (event) => {
        this.identified = false;
        this.rejectPending(new ObsError("OBS closed the WebSocket connection"));
        if (!settled) {
          fail(new ObsError(`OBS closed the connection (code ${event.code})`));
        } else if (this.socket === socket) {
          this.socket = null;
        }
      });
    });

    this.connecting = connecting.finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private sendIdentify(hello: JsonObject | undefined): void {
    const payload: JsonObject = { rpcVersion: 1, eventSubscriptions: this.eventSubscriptions };

    const auth = (hello ?? {}).authentication as
      | { salt?: string; challenge?: string }
      | undefined;
    if (auth) {
      if (!this.password) {
        throw new ObsError("OBS requires a password but OBS_WS_PASSWORD is empty");
      }
      payload.authentication = computeAuth(this.password, auth.salt ?? "", auth.challenge ?? "");
    }

    if (!this.socket) {
      throw new ObsError("Not connected to OBS");
    }
    this.socket.send(JSON.stringify({ op: OP.IDENTIFY, d: payload }));
  }

  private handleMessage(message: { op?: number; d?: JsonObject }): void {
    if (message.op === OP.EVENT) {
      const event = (message.d ?? {}) as ObsEvent;
      for (const listener of [...this.listeners]) {
        listener(event);
      }
      return;
    }

    if (message.op !== OP.REQUEST_RESPONSE) {
      return;
    }

    const data = (message.d ?? {}) as {
      requestId?: string;
      requestType?: string;
      requestStatus?: { result?: boolean; code?: number; comment?: string };
      responseData?: JsonObject;
    };
    const handler = data.requestId === undefined ? undefined : this.pending.get(data.requestId);
    if (!handler) {
      return;
    }

    this.pending.delete(data.requestId as string);

    const status = data.requestStatus ?? {};
    if (status.result) {
      handler.resolve(data.responseData ?? {});
      return;
    }

    handler.reject(
      new ObsError(
        `OBS rejected ${data.requestType}: ${status.comment ?? `code ${status.code}`}`,
        status,
      ),
    );
  }

  private rejectPending(error: Error): void {
    for (const [, handler] of this.pending) {
      handler.reject(error);
    }
    this.pending.clear();
  }

  // Resolves with the event payload of the first matching event. The timeout is
  // deliberate: OBS only sends an event when something actually changes, so a
  // caller that already missed the transition would otherwise hang forever.
  waitForEvent(
    eventType: string,
    predicate: (data: JsonObject) => boolean = () => true,
    timeoutMs: number = this.timeout,
  ): Promise<JsonObject> {
    return new Promise((resolve, reject) => {
      const listener = (event: ObsEvent): void => {
        if (event.eventType !== eventType || !predicate(event.eventData ?? {})) {
          return;
        }
        clearTimeout(timer);
        this.listeners.delete(listener);
        resolve(event.eventData ?? {});
      };

      const timer = setTimeout(() => {
        this.listeners.delete(listener);
        reject(new ObsError(`Timed out waiting for OBS event ${eventType}`));
      }, timeoutMs);

      this.listeners.add(listener);
    });
  }

  async request<T = JsonObject>(requestType: string, requestData: JsonObject = {}): Promise<T> {
    await this.connect();

    const socket = this.socket;
    if (!socket) {
      throw new ObsError("Not connected to OBS");
    }

    const requestId = String(this.nextRequestId++);

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new ObsError(`OBS request ${requestType} timed out`));
      }, this.timeout);

      this.pending.set(requestId, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value as T);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });

      try {
        socket.send(
          JSON.stringify({ op: OP.REQUEST, d: { requestType, requestId, requestData } }),
        );
      } catch (error) {
        this.pending.delete(requestId);
        clearTimeout(timer);
        reject(error as Error);
      }
    });
  }

  close(): void {
    this.rejectPending(new ObsError("OBS client closed"));
    this.listeners.clear();
    if (this.socket) {
      try {
        this.socket.close();
      } catch {
        // ignore
      }
    }
    this.socket = null;
    this.identified = false;
  }
}

function computeAuth(password: string, salt: string, challenge: string): string {
  const secret = crypto.createHash("sha256").update(password + salt).digest("base64");
  return crypto.createHash("sha256").update(secret + challenge).digest("base64");
}

// Standalone debugging: node src/obs_client.ts GetVersion
if (process.argv[1] === import.meta.filename) {
  const requestType = process.argv[2] || "GetVersion";
  const client = new ObsClient();
  client
    .request(requestType)
    .then((data) => {
      console.log(JSON.stringify(data, null, 2));
      client.close();
    })
    .catch((error: unknown) => {
      console.error(`${(error as Error).name}: ${(error as Error).message}`);
      client.close();
      process.exitCode = 1;
    });
}
