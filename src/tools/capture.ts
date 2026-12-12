import { ObsError } from "../obs_client.ts";
import type { JsonObject, ObsClient } from "../obs_client.ts";
import { defineTool, LOCAL_ANNOTATIONS } from "../tool.ts";
import { currentScene, pickTransform, readTransform, resolveSceneItemId } from "../scene.ts";

interface CaptureArgs {
  action?: "get" | "set" | "options" | "transform";
  source?: string;
  scene?: string;
  settings?: JsonObject;
  transform?: JsonObject;
  property?: string;
}

// Properties that hold a pickable list, per OBS input kind. The names come from
// the OBS UI property names; a kind that is not listed simply has no list.
const KIND_PROPERTIES: Record<string, string[]> = {
  window_capture: ["window", "method"],
  monitor_capture: ["monitor", "method"],
  game_capture: ["window"],
  dshow_input: ["video_device_id", "audio_device_id", "resolution"],
  wasapi_input_capture: ["device_id"],
  wasapi_output_capture: ["device_id"],
  wasapi_process_output_capture: ["window"],
};

interface PropertyItemRow {
  itemName: string;
  itemValue: string;
  itemEnabled?: boolean;
}

async function readPropertyItems(
  client: ObsClient,
  source: string,
  property: string,
): Promise<Array<{ name: string; value: string; enabled: boolean }>> {
  const data = await client.request<{ propertyItems?: PropertyItemRow[] }>(
    "GetInputPropertiesListPropertyItems",
    { inputName: source, propertyName: property },
  );
  return (data.propertyItems ?? []).map((item) => ({
    name: item.itemName,
    value: item.itemValue,
    enabled: item.itemEnabled ?? true,
  }));
}

export const obsCapture = defineTool<CaptureArgs>(
  {
    name: "obs_capture",
    description:
      "Read or change how a source captures (window, display, device) and where its scene item sits.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["get", "set", "options", "transform"] },
        source: { type: "string", description: "Input (source) name" },
        scene: {
          type: "string",
          description: "Scene owning the item, defaults to the program scene",
        },
        property: {
          type: "string",
          description: "Property to list, for action: options (defaults to the kind's pickers)",
        },
        settings: {
          type: "object",
          description: "Input settings to merge, for action: set",
          additionalProperties: true,
        },
        transform: {
          type: "object",
          description:
            "Scene item transform fields to merge, for action: transform (positionX/Y, scaleX/Y, cropLeft/Top/Right/Bottom, rotation, boundsWidth/Height…)",
          additionalProperties: true,
        },
      },
      required: ["action", "source"],
      additionalProperties: false,
    },
    annotations: {
      title: "Inspect or change a capture source",
      readOnlyHint: false,
      idempotentHint: true,
      ...LOCAL_ANNOTATIONS,
    },
  },
  async (args, client) => {
    const action = args.action ?? "get";
    const source = args.source;

    if (!source) {
      throw new ObsError("source is required");
    }

    if (action === "get") {
      const data = await client.request<{ inputKind: string; inputSettings: JsonObject }>(
        "GetInputSettings",
        { inputName: source },
      );
      const result: JsonObject = { source, kind: data.inputKind, settings: data.inputSettings };
      if (args.scene) {
        result.scene = args.scene;
        result.transform = await readTransform(client, args.scene, source);
      }
      return result;
    }

    if (action === "options") {
      const data = await client.request<{ inputKind: string; inputSettings: JsonObject }>(
        "GetInputSettings",
        { inputName: source },
      );
      const defaults = await client.request<{ defaultInputSettings: JsonObject }>(
        "GetInputDefaultSettings",
        { inputKind: data.inputKind },
      );
      const properties = args.property
        ? [args.property]
        : (KIND_PROPERTIES[data.inputKind] ?? []);

      const listed: Record<string, unknown> = {};
      for (const property of properties) {
        try {
          listed[property] = await readPropertyItems(client, source, property);
        } catch {
          // Not every version of a kind has every picker; skip the missing ones.
        }
      }

      return {
        source,
        kind: data.inputKind,
        defaultSettings: defaults.defaultInputSettings,
        properties: listed,
      };
    }

    if (action === "set") {
      if (!args.settings || typeof args.settings !== "object") {
        throw new ObsError("action: set needs a settings object");
      }
      const before = await client.request<{ inputKind: string; inputSettings: JsonObject }>(
        "GetInputSettings",
        { inputName: source },
      );
      await client.request("SetInputSettings", {
        inputName: source,
        inputSettings: args.settings,
        overlay: true,
      });
      const after = await client.request<{ inputKind: string; inputSettings: JsonObject }>(
        "GetInputSettings",
        { inputName: source },
      );

      // OBS accepts unknown keys without a word, so report which of the keys the
      // caller sent actually changed something; an empty list means a no-op.
      const changed = Object.keys(args.settings).filter(
        (key) => JSON.stringify(before.inputSettings[key]) !== JSON.stringify(after.inputSettings[key]),
      );

      return { source, kind: after.inputKind, settings: after.inputSettings, changed };
    }

    if (action === "transform") {
      if (!args.transform || typeof args.transform !== "object") {
        throw new ObsError("action: transform needs a transform object");
      }
      const sceneName = await currentScene(client, args.scene);
      const sceneItemId = await resolveSceneItemId(client, sceneName, source);
      const current = await client.request<{ sceneItemTransform: JsonObject }>(
        "GetSceneItemTransform",
        { sceneName, sceneItemId },
      );

      // OBS replaces the whole struct, so merge instead of sending only the keys
      // the caller asked for — otherwise position and scale get reset.
      const merged = { ...current.sceneItemTransform, ...args.transform };
      await client.request("SetSceneItemTransform", {
        sceneName,
        sceneItemId,
        sceneItemTransform: merged,
      });
      return { scene: sceneName, source, transform: pickTransform(merged) };
    }

    throw new ObsError(`Unknown action: ${action}`);
  },
);
