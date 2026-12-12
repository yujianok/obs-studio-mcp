import { defineTool, LOCAL_ANNOTATIONS } from "../tool.ts";

export const obsListScenes = defineTool(
  {
    name: "obs_list_scenes",
    description: "List all scenes in OBS, in display order.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: {
      title: "List OBS scenes",
      readOnlyHint: true,
      idempotentHint: true,
      ...LOCAL_ANNOTATIONS,
    },
  },
  async (_args, client) => {
    const data = await client.request<{
      currentProgramSceneName: string;
      scenes?: Array<{ sceneName: string }>;
    }>("GetSceneList");

    return {
      currentScene: data.currentProgramSceneName,
      scenes: (data.scenes ?? []).map((entry) => entry.sceneName),
    };
  },
);
