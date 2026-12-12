import { defineTool, LOCAL_ANNOTATIONS } from "../tool.ts";
import { round } from "../format.ts";

export const obsStats = defineTool(
  {
    name: "obs_stats",
    description:
      "Report CPU, free disk space, render and output frame drops, plus the current video settings.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: {
      title: "OBS performance stats",
      readOnlyHint: true,
      idempotentHint: true,
      ...LOCAL_ANNOTATIONS,
    },
  },
  async (_args, client) => {
    const stats = await client.request<{
      cpuUsage: number;
      memoryUsage: number;
      availableDiskSpace: number;
      activeFps: number;
      renderSkippedFrames: number;
      outputSkippedFrames: number;
    }>("GetStats");
    const video = await client.request<{
      baseWidth: number;
      baseHeight: number;
      outputWidth: number;
      outputHeight: number;
      fpsNumerator: number;
      fpsDenominator: number;
    }>("GetVideoSettings");
    const record = await client.request<{
      outputActive: boolean;
      outputTimecode: string;
    }>("GetRecordStatus");

    return {
      cpuPercent: round(stats.cpuUsage, 2),
      memoryMB: round(stats.memoryUsage, 1),
      diskFreeMB: Math.round(stats.availableDiskSpace),
      activeFps: round(stats.activeFps, 2),
      renderSkippedFrames: stats.renderSkippedFrames,
      outputSkippedFrames: stats.outputSkippedFrames,
      video: {
        base: `${video.baseWidth}x${video.baseHeight}`,
        output: `${video.outputWidth}x${video.outputHeight}`,
        fps: round(video.fpsNumerator / video.fpsDenominator, 2),
      },
      recording: record.outputActive,
      timecode: record.outputTimecode,
    };
  },
);
