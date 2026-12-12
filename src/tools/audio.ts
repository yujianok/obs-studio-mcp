import { ObsError } from "../obs_client.ts";
import type { JsonObject, ObsClient } from "../obs_client.ts";
import { defineTool, LOCAL_ANNOTATIONS } from "../tool.ts";
import { round } from "../format.ts";

interface AudioArgs {
  action?: "list" | "mute" | "unmute" | "volume";
  source?: string;
  volumeDb?: number;
}

interface AudioInput {
  name: string;
  kind: string;
  volumeDb: number;
  volumeMul: number;
  muted: boolean;
}

// OBS answers volume queries for sources that never produce audio (a game
// capture reports 0 dB), so every row carries its kind and the caller decides
// which ones are actually microphones or desktop audio.
async function readAudioInput(
  client: ObsClient,
  name: string,
  kind: string,
): Promise<AudioInput | null> {
  try {
    const volume = await client.request<{ inputVolumeDb: number; inputVolumeMul: number }>(
      "GetInputVolume",
      { inputName: name },
    );
    const mute = await client.request<{ inputMuted: boolean }>("GetInputMute", {
      inputName: name,
    });
    return {
      name,
      kind,
      volumeDb: round(volume.inputVolumeDb, 2),
      volumeMul: round(volume.inputVolumeMul, 3),
      muted: mute.inputMuted,
    };
  } catch {
    return null;
  }
}

export const obsAudio = defineTool<AudioArgs>(
  {
    name: "obs_audio",
    description:
      "List audio inputs with their volume and mute state, or set one input's mute or volume.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "mute", "unmute", "volume"] },
        source: { type: "string", description: "Input name, required by every action but list" },
        volumeDb: { type: "number", description: "Target volume in dB, for action: volume" },
      },
      required: ["action"],
      additionalProperties: false,
    },
    annotations: {
      title: "Inspect or change audio",
      readOnlyHint: false,
      idempotentHint: true,
      ...LOCAL_ANNOTATIONS,
    },
  },
  async (args, client) => {
    const action = args.action ?? "list";

    if (action === "list") {
      const data = await client.request<{ inputs?: Array<{ inputName: string; inputKind: string }> }>(
        "GetInputList",
      );
      const inputs: AudioInput[] = [];
      for (const entry of data.inputs ?? []) {
        const row = await readAudioInput(client, entry.inputName, entry.inputKind);
        if (row) {
          inputs.push(row);
        }
      }
      return { inputs };
    }

    if (!args.source) {
      throw new ObsError(`action: ${action} needs a source name`);
    }

    if (action === "volume") {
      if (typeof args.volumeDb !== "number") {
        throw new ObsError("action: volume needs volumeDb");
      }
      await client.request("SetInputVolume", {
        inputName: args.source,
        inputVolumeDb: args.volumeDb,
      });
    } else if (action === "mute" || action === "unmute") {
      await client.request("SetInputMute", {
        inputName: args.source,
        inputMuted: action === "mute",
      });
    } else {
      throw new ObsError(`Unknown action: ${action}`);
    }

    const kind = await client
      .request<{ inputs?: Array<{ inputName: string; inputKind: string }> }>("GetInputList")
      .then((data) => (data.inputs ?? []).find((entry) => entry.inputName === args.source)?.inputKind ?? "")
      .catch(() => "");

    return readAudioInput(client, args.source, kind);
  },
);
