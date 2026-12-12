import { defineTool, LOCAL_ANNOTATIONS } from "../tool.ts";

// The kinds a source can be created with: the `kind` argument of
// `obs_source action: create`. Versioned ids (`color_source_v3`) are what OBS
// actually accepts, so the unversioned alias list is not requested.
export const obsInputKinds = defineTool(
  {
    name: "obs_input_kinds",
    description: "List the OBS input kinds a source can be created with.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: {
      title: "List input kinds",
      readOnlyHint: true,
      idempotentHint: true,
      ...LOCAL_ANNOTATIONS,
    },
  },
  async (_args, client) => {
    const data = await client.request<{ inputKinds?: string[] }>("GetInputKindList", {
      unversioned: false,
    });
    return { inputKinds: data.inputKinds ?? [] };
  },
);
