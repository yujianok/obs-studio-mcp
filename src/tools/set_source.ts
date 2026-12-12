import { defineTool, LOCAL_ANNOTATIONS } from "../tool.ts";
import { currentScene, resolveSceneItemId } from "../scene.ts";

interface SetSourceArgs {
  scene?: string;
  source: string;
  visible: boolean;
}

export const obsSetSource = defineTool<SetSourceArgs>(
  {
    name: "obs_set_source",
    description: "Show or hide a scene item.",
    inputSchema: {
      type: "object",
      properties: {
        scene: { type: "string", description: "Scene name, defaults to the current program scene" },
        source: { type: "string", description: "Scene item (source) name" },
        visible: { type: "boolean" },
      },
      required: ["source", "visible"],
      additionalProperties: false,
    },
    annotations: {
      title: "Show or hide a source",
      readOnlyHint: false,
      idempotentHint: true,
      ...LOCAL_ANNOTATIONS,
    },
  },
  async (args, client) => {
    const sceneName = await currentScene(client, args.scene);
    const sceneItemId = await resolveSceneItemId(client, sceneName, args.source);
    const visible = Boolean(args.visible);

    await client.request("SetSceneItemEnabled", {
      sceneName,
      sceneItemId,
      sceneItemEnabled: visible,
    });

    return { scene: sceneName, source: args.source, visible };
  },
);
