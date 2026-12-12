import fs from "node:fs";
import path from "node:path";
import type { JsonObject } from "../obs_client.ts";
import { defineTool, LOCAL_ANNOTATIONS } from "../tool.ts";

interface ScreenshotArgs {
  source: string;
  path: string;
  format?: "png" | "jpg" | "bmp" | "tga";
  width?: number;
  height?: number;
  quality?: number;
}

export const obsScreenshot = defineTool<ScreenshotArgs>(
  {
    name: "obs_screenshot",
    description: "Save a source's current frame straight to a PNG or JPG file.",
    inputSchema: {
      type: "object",
      properties: {
        source: { type: "string", description: "Input (source) name" },
        path: { type: "string", description: "Absolute path to write" },
        format: { type: "string", enum: ["png", "jpg", "bmp", "tga"] },
        width: { type: "integer", description: "Defaults to the source width" },
        height: { type: "integer", description: "Defaults to the source height" },
        quality: { type: "integer", description: "Compression quality, -1 keeps the default" },
      },
      required: ["source", "path"],
      additionalProperties: false,
    },
    annotations: {
      title: "Save a source screenshot",
      readOnlyHint: false,
      idempotentHint: true,
      ...LOCAL_ANNOTATIONS,
    },
  },
  async (args, client) => {
    const file = path.resolve(args.path);
    fs.mkdirSync(path.dirname(file), { recursive: true });

    const request: JsonObject = {
      sourceName: args.source,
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

    return {
      path: file,
      format: request.imageFormat,
      bytes: fs.statSync(file).size,
    };
  },
);
