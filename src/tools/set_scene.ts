import { defineTool, LOCAL_ANNOTATIONS } from "../tool.ts";

interface SetSceneArgs {
  scene: string;
}

export const obsSetScene = defineTool<SetSceneArgs>(
  {
    name: "obs_set_scene",
    description: "Switch the program (output) scene.",
    inputSchema: {
      type: "object",
      properties: { scene: { type: "string", description: "Scene name" } },
      required: ["scene"],
      additionalProperties: false,
    },
    annotations: {
      title: "Switch program scene",
      readOnlyHint: false,
      idempotentHint: true,
      ...LOCAL_ANNOTATIONS,
    },
  },
  async (args, client) => {
    await client.request("SetCurrentProgramScene", { sceneName: args.scene });
    return { currentScene: args.scene };
  },
);
