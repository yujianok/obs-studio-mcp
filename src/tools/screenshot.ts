import fs from "node:fs";
import path from "node:path";
import type { JsonObject } from "../obs_client.ts";
import { defineTool, LOCAL_ANNOTATIONS } from "../tool.ts";

interface ScreenshotArgs {
  source?: string;
  scene?: string;
  path: string;
  format?: "png" | "jpg" | "bmp" | "tga";
  width?: number;
  height?: number;
  quality?: number;
}

export const obsScreenshot = defineTool<ScreenshotArgs>(
  {
    name: "obs_screenshot",
    description:
      "Save a source's or scene's current frame straight to a PNG or JPG file. Defaults to the program scene.",
    inputSchema: {
      type: "object",
      properties: {
        source: {
          type: "string",
          description: "Input (source) name, defaults to the program scene",
        },
        scene: { type: "string", description: "Scene to render when no source is given" },
        path: { type: "string", description: "Absolute path to write" },
        format: { type: "string", enum: ["png", "jpg", "bmp", "tga"] },
        width: { type: "integer", description: "Defaults to the source width" },
        height: { type: "integer", description: "Defaults to the source height" },
        quality: { type: "integer", description: "Compression quality, -1 keeps the default" },
      },
      required: ["path"],
      additionalProperties: false,
    },
    annotations: {
      title: "Save a source or scene screenshot",
      readOnlyHint: false,
      idempotentHint: true,
      ...LOCAL_ANNOTATIONS,
    },
  },
  async (args, client) => {
    // Scenes are sources internally, so one request covers both cases.
    const target =
      args.source ??
      args.scene ??
      (
        await client.request<{ sceneName: string }>("GetCurrentProgramScene")
      ).sceneName;

    const file = path.resolve(args.path);
    fs.mkdirSync(path.dirname(file), { recursive: true });

    const request: JsonObject = {
      sourceName: target,
      imageFormat: args.format ?? "png",
      imageFilePath: file,
      imageCompressionQuality: Number.isInteger(args.quality) ? (args.quality as number) : -1,
    };
    if (args.width) {
      request.imageWidth = args.width;
    }
    if (args.height) {
      request.imageHeight = args.height;
    }

    // The response also carries the image as base64; only the file matters here,
    // so it is dropped instead of being sent through the MCP channel.
    await client.request("SaveSourceScreenshot", request);

    // A source that is not in the active scene still saves a file, just a black
    // one. Say so instead of letting the caller wonder.
    let active: boolean | null = null;
    try {
      const state = await client.request<{ videoActive: boolean }>("GetSourceActive", {
        sourceName: target,
      });
      active = state.videoActive;
    } catch {
      // GetSourceActive only knows sources and scenes; anything else reports null.
    }

    return {
      source: target,
      path: file,
      format: request.imageFormat,
      bytes: fs.statSync(file).size,
      active,
    };
  },
);
