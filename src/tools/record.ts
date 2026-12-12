import { ObsError } from "../obs_client.ts";
import type { JsonObject, ObsClient } from "../obs_client.ts";
import { defineTool, LOCAL_ANNOTATIONS } from "../tool.ts";

const SETTLE_TIMEOUT = 4000;

interface RecordArgs {
  action?: "start" | "stop" | "toggle" | "pause" | "resume" | "status";
}

interface RecordStatus {
  outputActive: boolean;
  outputPaused: boolean;
  outputTimecode: string;
  outputBytes: number;
}

interface RecordSummary {
  recording: boolean;
  paused: boolean;
  timecode: string;
  bytes: number;
}

type RecordActionName = "start" | "pause" | "resume";

// Each action answers from OBS before the output state has actually flipped, so
// the handler waits for either the RecordStateChanged event or, failing that, a
// poll that observes the new state.
const RECORD_ACTIONS: Record<
  RecordActionName,
  {
    request: string;
    event: (data: JsonObject) => boolean;
    state: (record: RecordStatus) => boolean;
  }
> = {
  start: {
    request: "StartRecord",
    event: (data) => data.outputActive === true,
    state: (record) => record.outputActive,
  },
  pause: {
    request: "PauseRecord",
    event: (data) => data.outputState === "OBS_WEBSOCKET_OUTPUT_PAUSED",
    state: (record) => record.outputPaused,
  },
  resume: {
    request: "ResumeRecord",
    event: (data) => data.outputState === "OBS_WEBSOCKET_OUTPUT_RESUMED",
    state: (record) => !record.outputPaused,
  },
};

function recordSummary(record: RecordStatus): RecordSummary {
  return {
    recording: record.outputActive,
    paused: record.outputPaused,
    timecode: record.outputTimecode,
    bytes: record.outputBytes,
  };
}

async function waitForRecordState(
  client: ObsClient,
  matches: (record: RecordStatus) => boolean,
  timeoutMs: number = SETTLE_TIMEOUT,
): Promise<{ record: RecordStatus; settled: boolean }> {
  const deadline = Date.now() + timeoutMs;
  let record = await client.request<RecordStatus>("GetRecordStatus");

  while (!matches(record) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    record = await client.request<RecordStatus>("GetRecordStatus");
  }
  return { record, settled: matches(record) };
}

export const obsRecord = defineTool<RecordArgs>(
  {
    name: "obs_record",
    description:
      "Start, stop, pause, resume or toggle recording. Stopping reports the file OBS wrote.",
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["start", "stop", "toggle", "pause", "resume", "status"],
        },
      },
      required: ["action"],
      additionalProperties: false,
    },
    // `toggle` flips whatever the current state is, so repeated calls differ.
    annotations: {
      title: "Control recording",
      readOnlyHint: false,
      idempotentHint: false,
      ...LOCAL_ANNOTATIONS,
    },
  },
  async (args, client) => {
    const action = args.action ?? "status";

    if (action === "status") {
      return recordSummary(await client.request<RecordStatus>("GetRecordStatus"));
    }

    // Events only arrive on an identified connection, so connect before arming
    // the listener: StartRecord answers before OBS has really started.
    await client.connect();

    if (action === "stop") {
      const stopped = await client.request<{ outputPath?: string }>("StopRecord");
      const { record, settled } = await waitForRecordState(client, (status) => !status.outputActive);
      return { ...recordSummary(record), settled, path: stopped.outputPath ?? null };
    }

    if (action === "toggle") {
      const before = await client.request<RecordStatus>("GetRecordStatus");
      const want = !before.outputActive;
      await client.request("ToggleRecord");
      const { record, settled } = await waitForRecordState(
        client,
        (status) => status.outputActive === want,
      );
      return { ...recordSummary(record), settled };
    }

    const plan = RECORD_ACTIONS[action];
    if (!plan) {
      throw new ObsError(`Unknown action: ${action}`);
    }

    const event = client
      .waitForEvent("RecordStateChanged", plan.event, SETTLE_TIMEOUT)
      .catch(() => null);
    await client.request(plan.request);

    const [changed, polled] = await Promise.all([event, waitForRecordState(client, plan.state)]);

    return { ...recordSummary(polled.record), settled: Boolean(changed) || polled.settled };
  },
);
