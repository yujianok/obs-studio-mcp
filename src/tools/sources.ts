import { defineTool, LOCAL_ANNOTATIONS } from "../tool.ts";
import { currentScene } from "../scene.ts";

interface SourcesArgs {
  scene?: string;
}

export const obsSources = defineTool<SourcesArgs>(
  {
    name: "obs_sources",
    description: "List scene items of a scene (defaults to the current program scene).",
    inputSchema: {
      type: "object",
      properties: { scene: { type: "string" } },
      additionalProperties: false,
    },
    annotations: {
      title: "List scene sources",
      readOnlyHint: true,
      idempotentHint: true,
      ...LOCAL_ANNOTATIONS,
    },
  },
  async (args, client) => {
    const sceneName = await currentScene(client, args.scene);
    const data = await client.request<{
      sceneItems?: Array<{ sceneItemId: number; sourceName: string; sceneItemEnabled: boolean }>;
    }>("GetSceneItemList", { sceneName });

    return {
      scene: sceneName,
      items: (data.sceneItems ?? []).map((item) => ({
        id: item.sceneItemId,
        name: item.sourceName,
        enabled: item.sceneItemEnabled,
      })),
    };
  },
);
