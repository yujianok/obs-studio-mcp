import { ObsError } from "../obs_client.ts";
import type { JsonObject, ObsClient } from "../obs_client.ts";
import { defineTool, LOCAL_ANNOTATIONS } from "../tool.ts";
import { round } from "../format.ts";

interface OutputArgs {
  action?: "get" | "set";
  video?: {
    baseWidth?: number;
    baseHeight?: number;
    outputWidth?: number;
    outputHeight?: number;
    fps?: number;
  };
  outputName?: string;
  outputSettings?: JsonObject;
}

interface VideoSettings {
  baseWidth: number;
  baseHeight: number;
  outputWidth: number;
  outputHeight: number;
  fpsNumerator: number;
  fpsDenominator: number;
}

interface OutputRow {
  name: string;
  kind: string;
  active: boolean;
  settings: JsonObject;
}

async function readVideo(client: ObsClient): Promise<{ base: string; output: string; fps: number }> {
  const video = await client.request<VideoSettings>("GetVideoSettings");
  return {
    base: `${video.baseWidth}x${video.baseHeight}`,
    output: `${video.outputWidth}x${video.outputHeight}`,
    fps: round(video.fpsNumerator / video.fpsDenominator, 2),
  };
}

async function readOutputs(client: ObsClient): Promise<OutputRow[]> {
  const data = await client.request<{
    outputs?: Array<{ outputName: string; outputKind: string; outputActive: boolean }>;
  }>("GetOutputList");

  const rows: OutputRow[] = [];
  for (const entry of data.outputs ?? []) {
    let settings: JsonObject = {};
    try {
      const data = await client.request<{ outputSettings: JsonObject }>("GetOutputSettings", {
        outputName: entry.outputName,
      });
      settings = data.outputSettings;
    } catch {
      // Virtual camera and friends answer with an empty or missing settings map.
    }
    rows.push({
      name: entry.outputName,
      kind: entry.outputKind,
      active: entry.outputActive,
      settings,
    });
  }
  return rows;
}

// 29.97 needs 30000/1001; a whole number of frames per second is just n/1.
function fpsFraction(fps: number): { numerator: number; denominator: number } {
  if (Number.isInteger(fps)) {
    return { numerator: fps, denominator: 1 };
  }
  return { numerator: Math.round(fps * 1001), denominator: 1001 };
}

function recordingOutput(rows: OutputRow[], requested?: string): OutputRow {
  if (requested) {
    const row = rows.find((entry) => entry.name === requested);
    if (!row) {
      throw new ObsError(`No output named ${requested}`);
    }
    return row;
  }
  const row = rows.find((entry) => entry.kind.startsWith("ffmpeg"));
  if (!row) {
    throw new ObsError("No recording output found");
  }
  return row;
}

export const obsOutput = defineTool<OutputArgs>(
  {
    name: "obs_output",
    description:
      "Read output resolution, frame rate and every output's settings, or change them (resolution, fps, recording settings).",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["get", "set"] },
        video: {
          type: "object",
          description: "Video settings to merge, for action: set",
          properties: {
            baseWidth: { type: "integer", description: "Canvas width" },
            baseHeight: { type: "integer", description: "Canvas height" },
            outputWidth: { type: "integer", description: "Output (scaled) width" },
            outputHeight: { type: "integer", description: "Output (scaled) height" },
            fps: { type: "number", description: "Frame rate, e.g. 60 or 29.97" },
          },
          additionalProperties: false,
        },
        outputName: {
          type: "string",
          description: "Output to change, defaults to the recording output",
        },
        outputSettings: {
          type: "object",
          description: "Output settings to merge, for action: set",
          additionalProperties: true,
        },
      },
      required: ["action"],
      additionalProperties: false,
    },
    annotations: {
      title: "Read or change output settings",
      readOnlyHint: false,
      idempotentHint: true,
      ...LOCAL_ANNOTATIONS,
    },
  },
  async (args, client) => {
    const action = args.action ?? "get";

    if (action === "set") {
      if (!args.video && !args.outputSettings) {
        throw new ObsError("action: set needs video or outputSettings");
      }

      if (args.video) {
        const current = await client.request<VideoSettings>("GetVideoSettings");
        const fps =
          args.video.fps === undefined
            ? { numerator: current.fpsNumerator, denominator: current.fpsDenominator }
            : fpsFraction(args.video.fps);

        await client.request("SetVideoSettings", {
          baseWidth: args.video.baseWidth ?? current.baseWidth,
          baseHeight: args.video.baseHeight ?? current.baseHeight,
          outputWidth: args.video.outputWidth ?? current.outputWidth,
          outputHeight: args.video.outputHeight ?? current.outputHeight,
          fpsNumerator: fps.numerator,
          fpsDenominator: fps.denominator,
        });
      }

      if (args.outputSettings) {
        const target = recordingOutput(await readOutputs(client), args.outputName);
        // OBS replaces the settings map, so merge instead of sending only the
        // keys the caller asked for — otherwise the path would be dropped.
        const merged = { ...target.settings, ...args.outputSettings };
        await client.request("SetOutputSettings", {
          outputName: target.name,
          outputSettings: merged,
        });
      }
    } else if (action !== "get") {
      throw new ObsError(`Unknown action: ${action}`);
    }

    return { video: await readVideo(client), outputs: await readOutputs(client) };
  },
);
