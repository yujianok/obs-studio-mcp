// Scene item helpers shared by the tools that touch a source's placement.

import type { JsonObject, ObsClient } from "./obs_client.ts";

// Everything OBS reports about a scene item's placement, minus the fields that
// are pure runtime bookkeeping. Reading them back narrow enough to be readable,
// wide enough that a merged write cannot drop something the caller cares about.
const TRANSFORM_FIELDS = [
  "positionX",
  "positionY",
  "scaleX",
  "scaleY",
  "rotation",
  "alignment",
  "cropLeft",
  "cropTop",
  "cropRight",
  "cropBottom",
  "cropToBounds",
  "boundsType",
  "boundsAlignment",
  "boundsWidth",
  "boundsHeight",
  "sourceWidth",
  "sourceHeight",
] as const;

export type SceneTransform = Partial<Record<(typeof TRANSFORM_FIELDS)[number], number | boolean | string>>;

export interface SceneItemTransformResponse {
  sceneItemTransform: JsonObject;
}

export function pickTransform(transform: JsonObject): SceneTransform {
  const picked: SceneTransform = {};
  for (const field of TRANSFORM_FIELDS) {
    if (field in transform) {
      picked[field] = transform[field] as number | boolean | string;
    }
  }
  return picked;
}

export async function resolveSceneItemId(client: ObsClient, sceneName: string, source: string): Promise<number> {
  const data = await client.request<{ sceneItemId: number }>("GetSceneItemId", {
    sceneName,
    sourceName: source,
  });
  return data.sceneItemId;
}

export async function readTransform(
  client: ObsClient,
  sceneName: string,
  source: string,
): Promise<SceneTransform> {
  const sceneItemId = await resolveSceneItemId(client, sceneName, source);
  const data = await client.request<SceneItemTransformResponse>("GetSceneItemTransform", {
    sceneName,
    sceneItemId,
  });
  return pickTransform(data.sceneItemTransform);
}

export async function currentScene(client: ObsClient, requested?: string): Promise<string> {
  if (requested) {
    return requested;
  }
  const data = await client.request<{ sceneName: string }>("GetCurrentProgramScene");
  return data.sceneName;
}
