import { ObsError } from "../obs_client.ts";
import type { JsonObject, ObsClient } from "../obs_client.ts";
import { defineTool, LOCAL_ANNOTATIONS, requireString } from "../tool.ts";
import { waitUntil } from "../wait.ts";

interface SourceArgs {
  action?: "create" | "remove" | "rename";
  source?: string;
  newName?: string;
  kind?: string;
  settings?: JsonObject;
  scene?: string;
}

// OBS 33 marks a source removed but keeps the scene items that point at it, and
// the source stays in GetInputList until those items are gone. Removing them
// after the RemoveInput call is what actually makes the source disappear here.
async function removeSceneItemsOf(client: ObsClient, source: string): Promise<void> {
  const scenes = await client.request<{ scenes?: Array<{ sceneName: string }> }>("GetSceneList");

  for (const scene of scenes.scenes ?? []) {
    const data = await client.request<{
      sceneItems?: Array<{ sceneItemId: number; sourceName: string }>;
    }>("GetSceneItemList", { sceneName: scene.sceneName });

    for (const item of data.sceneItems ?? []) {
      if (item.sourceName === source) {
        await client.request("RemoveSceneItem", {
          sceneName: scene.sceneName,
          sceneItemId: item.sceneItemId,
        });
      }
    }
  }
}

async function hasInput(client: ObsClient, source: string): Promise<boolean> {
  const data = await client.request<{ inputs?: Array<{ inputName: string }> }>("GetInputList");
  return (data.inputs ?? []).some((entry) => entry.inputName === source);
}

export const obsSource = defineTool<SourceArgs>(
  {
    name: "obs_source",
    description:
      "Create, remove or rename a source. Creating needs a scene because OBS keeps sources as scene items.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create", "remove", "rename"] },
        source: { type: "string", description: "Input (source) name" },
        newName: { type: "string", description: "New name, for action: rename" },
        kind: {
          type: "string",
          description: "OBS input kind, for action: create (see obs_input_kinds)",
        },
        settings: {
          type: "object",
          description: "Initial input settings, for action: create",
          additionalProperties: true,
        },
        scene: {
          type: "string",
          description: "Scene to create the source in, required for action: create",
        },
      },
      required: ["action", "source"],
      additionalProperties: false,
    },
    annotations: {
      title: "Manage sources",
      readOnlyHint: false,
      idempotentHint: false,
      ...LOCAL_ANNOTATIONS,
      destructiveHint: true,
    },
  },
  async (args, client) => {
    const action = args.action ?? "create";
    const source = requireString(args.source, "source");

    if (action === "create") {
      const kind = requireString(args.kind, "kind");
      // OBS 33 rejects CreateInput without a scene: a source only exists as a
      // scene item here, so the scene is not optional in practice.
      const scene = requireString(args.scene, "scene");
      const created = await client.request<{ inputUuid?: string; sceneItemId?: number }>(
        "CreateInput",
        {
          inputName: source,
          inputKind: kind,
          inputSettings: args.settings ?? {},
          sceneName: scene,
          sceneItemEnabled: true,
        },
      );
      const data = await client.request<{ inputKind: string; inputSettings: JsonObject }>(
        "GetInputSettings",
        { inputName: source },
      );

      return {
        source,
        kind: data.inputKind,
        settings: data.inputSettings,
        scene,
        sceneItemId: created.sceneItemId ?? null,
      };
    }

    if (action === "remove") {
      // A typo would otherwise look identical to "it was already on its way out",
      // so fail before RemoveInput has had a chance to.
      if (!(await hasInput(client, source))) {
        throw new ObsError(`No source named ${source}`);
      }

      let removeError: unknown = null;
      try {
        await client.request("RemoveInput", { inputName: source });
      } catch (error) {
        removeError = error;
      }

      if (removeError) {
        // OBS sometimes rejects RemoveInput for a source that is already being
        // destroyed (removing its scene took it along). If it is really gone,
        // the caller got what they asked for.
        const gone = await waitUntil(async () => !(await hasInput(client, source)));
        if (gone) {
          return { source, removed: true };
        }
        throw removeError;
      }

      // The source is marked removed but stays listed while a scene item still
      // points at it, so those items have to go too before it disappears.
      await removeSceneItemsOf(client, source);
      const removed = await waitUntil(async () => !(await hasInput(client, source)));
      return { source, removed };
    }

    if (action === "rename") {
      const newName = requireString(args.newName, "newName");
      await client.request("SetInputName", { inputName: source, newInputName: newName });
      return { source: newName };
    }

    throw new ObsError(`Unknown action: ${action}`);
  },
);
