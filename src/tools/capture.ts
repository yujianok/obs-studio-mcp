import { ObsError } from "../obs_client.ts";
import type { JsonObject } from "../obs_client.ts";
import { defineTool, LOCAL_ANNOTATIONS } from "../tool.ts";
import { currentScene, pickTransform, readTransform, resolveSceneItemId } from "../scene.ts";

interface CaptureArgs {
  action?: "get" | "set" | "transform";
  source?: string;
  scene?: string;
  settings?: JsonObject;
  transform?: JsonObject;
}

export const obsCapture = defineTool<CaptureArgs>(
  {
    name: "obs_capture",
    description:
      "Read or change how a source captures (window, display, device) and where its scene item sits.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["get", "set", "transform"] },
        source: { type: "string", description: "Input (source) name" },
        scene: {
          type: "string",
          description: "Scene owning the item, defaults to the program scene",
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

    if (action === "set") {
      if (!args.settings || typeof args.settings !== "object") {
        throw new ObsError("action: set needs a settings object");
      }
      await client.request("SetInputSettings", {
        inputName: source,
        inputSettings: args.settings,
        overlay: true,
      });
      const data = await client.request<{ inputKind: string; inputSettings: JsonObject }>(
        "GetInputSettings",
        { inputName: source },
      );
      return { source, kind: data.inputKind, settings: data.inputSettings };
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
