import { defineTool, LOCAL_ANNOTATIONS } from "../tool.ts";

interface StatusResult {
  obsVersion: string;
  websocketVersion: string;
  currentScene: string;
  recording: boolean;
  recordingTimecode: string;
  recordingBytes: number;
}

export const obsStatus = defineTool(
  {
    name: "obs_status",
    description: "Report OBS version, current scene and recording state.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { title: "OBS status", readOnlyHint: true, idempotentHint: true, ...LOCAL_ANNOTATIONS },
  },
  async (_args, client): Promise<StatusResult> => {
    const version = await client.request<{ obsVersion: string; obsWebSocketVersion: string }>(
      "GetVersion",
    );
    const scene = await client.request<{ sceneName: string }>("GetCurrentProgramScene");
    const record = await client.request<{
      outputActive: boolean;
      outputTimecode: string;
      outputBytes: number;
    }>("GetRecordStatus");

    return {
      obsVersion: version.obsVersion,
      websocketVersion: version.obsWebSocketVersion,
      currentScene: scene.sceneName,
      recording: record.outputActive,
      recordingTimecode: record.outputTimecode,
      recordingBytes: record.outputBytes,
    };
  },
);
