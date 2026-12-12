import type { ObsClient } from "../obs_client.ts";
import { ObsError } from "../obs_client.ts";
import { defineTool, LOCAL_ANNOTATIONS, requireString } from "../tool.ts";
import { currentScene, resolveSceneItemId } from "../scene.ts";
import { waitUntil } from "../wait.ts";

interface SceneItemArgs {
  action?: "add" | "remove" | "duplicate" | "move" | "lock";
  scene?: string;
  source?: string;
  sceneItemId?: number;
  index?: number;
  locked?: boolean;
}

interface SceneItemRow {
  sceneItemId: number;
  sceneItemIndex: number;
  sceneItemEnabled: boolean;
  sceneItemLocked: boolean;
}

// Index, enabled and locked are re-read from the list instead of being echoed,
// so the answer describes what OBS actually stored.
async function describe(
  client: ObsClient,
  scene: string,
  source: string,
  sceneItemId: number,
): Promise<{
  scene: string;
  source: string;
  sceneItemId: number;
  index: number | null;
  enabled: boolean | null;
  locked: boolean | null;
}> {
  const data = await client.request<{ sceneItems?: SceneItemRow[] }>("GetSceneItemList", {
    sceneName: scene,
  });
  const item = (data.sceneItems ?? []).find((row) => row.sceneItemId === sceneItemId);

  return {
    scene,
    source,
    sceneItemId,
    index: item?.sceneItemIndex ?? null,
    enabled: item?.sceneItemEnabled ?? null,
    locked: item?.sceneItemLocked ?? null,
  };
}

// Name lookup answers the first item with that source; when a source is used
// twice in one scene, the caller has to pass the id it read from obs_sources.
async function resolveItemId(
  client: ObsClient,
  scene: string,
  source: string,
  requested: number | undefined,
): Promise<number> {
  if (requested === undefined) {
    return resolveSceneItemId(client, scene, source);
  }
  if (!Number.isInteger(requested)) {
    throw new ObsError("sceneItemId must be an integer");
  }
  return requested;
}

export const obsSceneItem = defineTool<SceneItemArgs>(
  {
    name: "obs_scene_item",
    description:
      "Add, remove, duplicate, reorder or lock a source's item inside a scene.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["add", "remove", "duplicate", "move", "lock"] },
        scene: { type: "string", description: "Scene name, defaults to the program scene" },
        source: { type: "string", description: "Source (input) name" },
        sceneItemId: {
          type: "integer",
          description:
            "Scene item id, to pick one when the source appears more than once; defaults to the first match by name",
        },
        index: {
          type: "integer",
          description: "Target position, for action: move (0 is the top entry in obs_sources order)",
        },
        locked: { type: "boolean", description: "Target lock state, for action: lock" },
      },
      required: ["action", "source"],
      additionalProperties: false,
    },
    annotations: {
      title: "Manage scene items",
      readOnlyHint: false,
      idempotentHint: false,
      ...LOCAL_ANNOTATIONS,
      destructiveHint: true,
    },
  },
  async (args, client) => {
    const action = args.action ?? "add";
    const source = requireString(args.source, "source");
    const sceneName = await currentScene(client, args.scene);

    if (action === "add") {
      const created = await client.request<{ sceneItemId: number }>("CreateSceneItem", {
        sceneName,
        sourceName: source,
      });
      return describe(client, sceneName, source, created.sceneItemId);
    }

    const sceneItemId = await resolveItemId(client, sceneName, source, args.sceneItemId);

    if (action === "remove") {
      await client.request("RemoveSceneItem", { sceneName, sceneItemId });
      const removed = await waitUntil(async () => {
        const data = await client.request<{ sceneItems?: SceneItemRow[] }>("GetSceneItemList", {
          sceneName,
        });
        return !(data.sceneItems ?? []).some((row) => row.sceneItemId === sceneItemId);
      });
      return { scene: sceneName, source, sceneItemId, removed };
    }

    if (action === "duplicate") {
      const copy = await client.request<{ sceneItemId: number }>("DuplicateSceneItem", {
        sceneName,
        sceneItemId,
      });
      return describe(client, sceneName, source, copy.sceneItemId);
    }

    if (action === "move") {
      if (!Number.isInteger(args.index)) {
        throw new ObsError("action: move needs an integer index");
      }
      await client.request("SetSceneItemIndex", {
        sceneName,
        sceneItemId,
        sceneItemIndex: args.index,
      });
      return describe(client, sceneName, source, sceneItemId);
    }

    if (action === "lock") {
      if (typeof args.locked !== "boolean") {
        throw new ObsError("action: lock needs a locked boolean");
      }
      await client.request("SetSceneItemLocked", {
        sceneName,
        sceneItemId,
        sceneItemLocked: args.locked,
      });
      return describe(client, sceneName, source, sceneItemId);
    }

    throw new ObsError(`Unknown action: ${action}`);
  },
);
