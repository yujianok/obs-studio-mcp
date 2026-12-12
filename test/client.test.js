"use strict";

// Unit tests for ObsClient against a fake WebSocket, so they run without OBS.
// The point of the fake is to observe how many sockets get opened: calls that
// arrive during the handshake must share it instead of racing a second one.

const test = require("node:test");
const assert = require("node:assert/strict");

const OP = { HELLO: 0, IDENTIFY: 1, IDENTIFIED: 2, REQUEST: 6, REQUEST_RESPONSE: 7 };

class FakeSocket {
  static instances = [];

  constructor(url) {
    this.url = url;
    this.listeners = new Map();
    this.sent = [];
    FakeSocket.instances.push(this);
    // OBS greets as soon as the socket is open; a macrotask keeps connect()
    // pending long enough for a second call to land while it is in flight.
    setTimeout(() => this.emit("message", { op: OP.HELLO, d: { rpcVersion: 1 } }), 5);
  }

  addEventListener(type, listener) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, []);
    }
    this.listeners.get(type).push(listener);
  }

  emit(type, data) {
    for (const listener of this.listeners.get(type) || []) {
      listener({ data: data === undefined ? undefined : JSON.stringify(data), code: 1000 });
    }
  }

  send(payload) {
    const message = JSON.parse(payload);
    this.sent.push(message);

    if (message.op === OP.IDENTIFY) {
      setTimeout(() => this.emit("message", { op: OP.IDENTIFIED, d: {} }), 5);
      return;
    }

    if (message.op === OP.REQUEST) {
      setTimeout(() => {
        this.emit("message", {
          op: OP.REQUEST_RESPONSE,
          d: {
            requestType: message.d.requestType,
            requestId: message.d.requestId,
            requestStatus: { result: true, code: 100 },
            responseData: { requestType: message.d.requestType },
          },
        });
      }, 5);
    }
  }

  close() {
    this.emit("close", undefined);
  }
}

function withFakeSocket(fn) {
  return async () => {
    const original = global.WebSocket;
    FakeSocket.instances = [];
    global.WebSocket = FakeSocket;
    try {
      await fn();
    } finally {
      global.WebSocket = original;
    }
  };
}

test(
  "concurrent connect() calls share one socket",
  withFakeSocket(async () => {
    const { ObsClient } = require("../src/obs_client");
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
    const { ObsClient } = require("../src/obs_client");
    const client = new ObsClient({ url: "ws://fake", password: "" });

    const types = ["GetVersion", "GetSceneList", "GetRecordStatus"];
    const responses = await Promise.all(types.map((type) => client.request(type)));

    assert.equal(FakeSocket.instances.length, 1);
    assert.deepEqual(responses.map((data) => data.requestType), types);
    client.close();
  }),
);
