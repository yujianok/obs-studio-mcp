// Unit tests for ObsClient against a fake WebSocket, so they run without OBS.
// The point of the fake is to observe how many sockets get opened: calls that
// arrive during the handshake must share it instead of racing a second one.

import assert from "node:assert/strict";
import test from "node:test";
import { EVENT_SUBSCRIPTION, ObsClient } from "../src/obs_client.ts";

const OP = { HELLO: 0, IDENTIFY: 1, IDENTIFIED: 2, EVENT: 5, REQUEST: 6, REQUEST_RESPONSE: 7 };

interface SentMessage {
  op: number;
  d: Record<string, unknown>;
}

type Listener = (event: { data?: string; code?: number }) => void;

class FakeSocket {
  static instances: FakeSocket[] = [];

  readonly url: string;
  readonly sent: SentMessage[] = [];
  private readonly listeners = new Map<string, Listener[]>();

  constructor(url: string) {
    this.url = url;
    FakeSocket.instances.push(this);
    // OBS greets as soon as the socket is open; a macrotask keeps connect()
    // pending long enough for a second call to land while it is in flight.
    setTimeout(() => this.emit("message", { op: OP.HELLO, d: { rpcVersion: 1 } }), 5);
  }

  addEventListener(type: string, listener: Listener): void {
    const bucket = this.listeners.get(type) ?? [];
    bucket.push(listener);
    this.listeners.set(type, bucket);
  }

  emit(type: string, data: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ data: data === undefined ? undefined : JSON.stringify(data), code: 1000 });
    }
  }

  send(payload: string): void {
    const message = JSON.parse(payload) as SentMessage;
    this.sent.push(message);

    if (message.op === OP.IDENTIFY) {
      setTimeout(() => this.emit("message", { op: OP.IDENTIFIED, d: {} }), 5);
      return;
    }

    if (message.op === OP.REQUEST) {
      const request = message.d as { requestType: string; requestId: string };
      setTimeout(() => {
        this.emit("message", {
          op: OP.REQUEST_RESPONSE,
          d: {
            requestType: request.requestType,
            requestId: request.requestId,
            requestStatus: { result: true, code: 100 },
            responseData: { requestType: request.requestType },
          },
        });
      }, 5);
    }
  }

  close(): void {
    this.emit("close", undefined);
  }

  pushEvent(eventType: string, eventData: Record<string, unknown>): void {
    this.emit("message", { op: OP.EVENT, d: { eventType, eventIntent: 64, eventData } });
  }
}

function withFakeSocket(fn: () => Promise<void>): () => Promise<void> {
  return async () => {
    const scope = globalThis as { WebSocket?: unknown };
    const original = scope.WebSocket;
    FakeSocket.instances = [];
    scope.WebSocket = FakeSocket;
    try {
      await fn();
    } finally {
      scope.WebSocket = original;
    }
  };
}

test(
  "concurrent connect() calls share one socket",
  withFakeSocket(async () => {
    const client = new ObsClient({ url: "ws://fake", password: "" });

    const results = await Promise.all([client.connect(), client.connect(), client.connect()]);

    assert.equal(FakeSocket.instances.length, 1);
    for (const result of results) {
      assert.equal(result, client);
    }
    client.close();
  }),
);

test(
  "requests issued together all settle on one socket",
  withFakeSocket(async () => {
    const client = new ObsClient({ url: "ws://fake", password: "" });

    const types = ["GetVersion", "GetSceneList", "GetRecordStatus"];
    const responses = await Promise.all(types.map((type) => client.request(type)));

    assert.equal(FakeSocket.instances.length, 1);
    assert.deepEqual(
      responses.map((data) => data.requestType),
      types,
    );
    client.close();
  }),
);

test(
  "identify asks for the configured event categories",
  withFakeSocket(async () => {
    const client = new ObsClient({
      url: "ws://fake",
      password: "",
      eventSubscriptions: EVENT_SUBSCRIPTION.OUTPUTS,
    });

    await client.connect();

    const identify = FakeSocket.instances[0]?.sent.find((message) => message.op === OP.IDENTIFY);
    assert.ok(identify, "Identify must have been sent");
    assert.equal(identify.d.eventSubscriptions, 64);
    client.close();
  }),
);

test(
  "waitForEvent resolves on the first matching event only",
  withFakeSocket(async () => {
    const client = new ObsClient({ url: "ws://fake", password: "", eventSubscriptions: 64 });
    await client.connect();

    const socket = FakeSocket.instances[0];
    assert.ok(socket, "the client must have opened a socket");
    const waiting = client.waitForEvent(
      "RecordStateChanged",
      (data) => data.outputActive === true,
      2000,
    );

    socket.pushEvent("SceneTransitionStarted", { transitionName: "Fade" });
    socket.pushEvent("RecordStateChanged", { outputActive: false, outputState: "STOPPED" });
    socket.pushEvent("RecordStateChanged", { outputActive: true, outputState: "STARTED" });

    assert.deepEqual(await waiting, { outputActive: true, outputState: "STARTED" });
    client.close();
  }),
);

test(
  "waitForEvent times out instead of hanging",
  withFakeSocket(async () => {
    const client = new ObsClient({ url: "ws://fake", password: "", eventSubscriptions: 64 });
    await client.connect();

    await assert.rejects(
      client.waitForEvent("RecordStateChanged", () => true, 50),
      /Timed out waiting for OBS event RecordStateChanged/,
    );
    client.close();
  }),
);
