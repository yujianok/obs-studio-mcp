import { ObsError } from "../obs_client.ts";
import { defineTool, LOCAL_ANNOTATIONS, requireString } from "../tool.ts";
import { waitUntil } from "../wait.ts";

interface SceneArgs {
  action?: "create" | "remove" | "rename";
  scene?: string;
  newName?: string;
}

export const obsScene = defineTool<SceneArgs>(
  {
    name: "obs_scene",
    description: "Create, remove or rename a scene. Removing is not undoable.",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["create", "remove", "rename"] },
        scene: { type: "string", description: "Scene name the action applies to" },
        newName: { type: "string", description: "New name, for action: rename" },
      },
      required: ["action", "scene"],
      additionalProperties: false,
    },
    // remove drops the scene, and none of the three actions is repeatable:
    // creating an existing name, renaming to the same name or removing twice
    // all come back as OBS errors.
    annotations: {
      title: "Manage scenes",
      readOnlyHint: false,
      idempotentHint: false,
      ...LOCAL_ANNOTATIONS,
      destructiveHint: true,
    },
  },
  async (args, client) => {
    const action = args.action ?? "create";
    const scene = requireString(args.scene, "scene");

    if (action === "create") {
      await client.request("CreateScene", { sceneName: scene });
      return { scene, created: true };
    }

    if (action === "remove") {
      await client.request("RemoveScene", { sceneName: scene });
      const removed = await waitUntil(async () => {
        const data = await client.request<{ scenes?: Array<{ sceneName: string }> }>(
          "GetSceneList",
        );
        return !(data.scenes ?? []).some((entry) => entry.sceneName === scene);
      });
      return { scene, removed };
    }

    if (action === "rename") {
      const newName = requireString(args.newName, "newName");
      await client.request("SetSceneName", { sceneName: scene, newSceneName: newName });
      return { scene: newName };
    }

    throw new ObsError(`Unknown action: ${action}`);
  },
);
