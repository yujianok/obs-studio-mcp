// The tool registry. This is the only place that knows the full set of tools:
// server.ts just iterates it, so a new tool is one file in this directory plus
// one line here.

import type { Tool } from "../tool.ts";
import { obsAudio } from "./audio.ts";
import { obsCapture } from "./capture.ts";
import { obsInputKinds } from "./input_kinds.ts";
import { obsListScenes } from "./list_scenes.ts";
import { obsOutput } from "./output.ts";
import { obsRecord } from "./record.ts";
import { obsScene } from "./scene.ts";
import { obsSceneItem } from "./scene_item.ts";
import { obsScreenshot } from "./screenshot.ts";
import { obsSetScene } from "./set_scene.ts";
import { obsSetSource } from "./set_source.ts";
import { obsSource } from "./source.ts";
import { obsSources } from "./sources.ts";
import { obsStats } from "./stats.ts";
import { obsStatus } from "./status.ts";

export const TOOLS: Tool[] = [
  obsStatus,
  obsListScenes,
  obsSetScene,
  obsScene,
  obsRecord,
  obsSources,
  obsSetSource,
  obsSceneItem,
  obsSource,
  obsInputKinds,
  obsStats,
  obsOutput,
  obsAudio,
  obsCapture,
  obsScreenshot,
];
