# obs-studio-mcp

[![M8ven Score](https://m8ven.ai/badge/mcp/yujianok/obs-studio-mcp)](https://m8ven.ai/mcp/yujianok/obs-studio-mcp?s=readme)

A minimal [MCP](https://modelcontextprotocol.io) server for OBS Studio, built on `obs-websocket` v5.

Written in TypeScript and published as plain JavaScript — there is no build step
at install and no runtime dependency: the client uses the built-in `WebSocket` and
`node:crypto`. `typescript` and `@types/node` are dev-only, used by `npm run build`
and `npm run typecheck`.

## Requirements

- Node.js 22.18 or newer (tested on 24.20). 22.18 is the first release that runs
  the TypeScript sources without a flag, which the source checkout relies on.
- OBS Studio 28+ with the built-in WebSocket server enabled (tested on 33.0.3,
  obs-websocket 5.7.6)

## Install

```bash
npx -y obs-studio-mcp
```

Or install it globally and run the command directly:

```bash
npm install -g obs-studio-mcp
obs-studio-mcp
```

The package ships JavaScript compiled from the TypeScript sources at publish
time, so installing it needs no build step. Node 22.18 or newer is required at
runtime.

## From source

```bash
npm install
npm run build   # tsc -p tsconfig.build.json -> dist/
npm start       # node dist/server.js
```

`npm start` builds first and then runs the compiled output, so it works on any
supported Node. To run the TypeScript sources directly, use `npm run dev`.

## OBS setup

1. Open OBS → **Tools → WebSocket Server Settings**
2. Tick **Enable WebSocket server**
3. Note the port (default `4455`)
4. Either keep **Enable Authentication** on and set a password, or turn it off

## Command line check

Before wiring it into an MCP client, verify the connection works:

```bash
npm run check   # node src/obs_client.ts GetVersion
```

It runs the TypeScript source directly, so it needs Node 22.18+ rather than a build.

Expected output is the JSON payload from OBS:

```json
{
  "obsVersion": "33.0.1",
  "obsWebSocketVersion": "5.6.2",
  ...
}
```

If OBS is not running you get:

```text
ObsError: Cannot reach OBS at ws://127.0.0.1:4455 (is OBS running with WebSocket enabled?)
```

## MCP client configuration

Remote-free local server over stdio. Example for OpenCode (`opencode.json`):

```jsonc
{
  "mcp": {
    "servers": {
      "obs": {
        "type": "local",
        "command": ["npx", "-y", "obs-studio-mcp"],
        "environment": {
          "OBS_WS_URL": "ws://127.0.0.1:4455",
          "OBS_WS_PASSWORD": "{env:OBS_WS_PASSWORD}"
        }
      }
    }
  }
}
```

Example for Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "obs": {
      "command": "npx",
      "args": ["-y", "obs-studio-mcp"],
      "env": {
        "OBS_WS_URL": "ws://127.0.0.1:4455",
        "OBS_WS_PASSWORD": "your-password"
      }
    }
  }
}
```

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `OBS_WS_URL` | `ws://127.0.0.1:4455` | WebSocket endpoint |
| `OBS_WS_PASSWORD` | empty | Password from OBS WebSocket settings |

When `OBS_WS_PASSWORD` is not set, the client reads `server_password` from the local
OBS config (`%APPDATA%\obs-studio\plugin_config\obs-websocket\config.json`) so the
same secret does not have to be configured twice. Set the variable to override it.

## Layout

One file per tool. `server.ts` only speaks MCP (stdio JSON-RPC) and never names a
tool; the ordered list in `src/tools/index.ts` is the single registry.

```text
src/
├─ server.ts          # initialize / ping / tools/list / tools/call
├─ tool.ts            # Tool contract, defineTool(), shared annotations
├─ obs_client.ts      # obs-websocket v5 client: handshake, requests, events
├─ scene.ts           # scene item lookup and transform helpers
├─ wait.ts            # poll until OBS's listings catch up
├─ format.ts          # number rounding
└─ tools/
   ├─ index.ts        # registry consumed by server.ts
   ├─ status.ts       # obs_status
   ├─ list_scenes.ts  # obs_list_scenes
   ├─ set_scene.ts    # obs_set_scene
   ├─ scene.ts        # obs_scene
   ├─ record.ts       # obs_record
   ├─ sources.ts      # obs_sources
   ├─ set_source.ts   # obs_set_source
   ├─ scene_item.ts   # obs_scene_item
   ├─ source.ts       # obs_source
   ├─ input_kinds.ts  # obs_input_kinds
   ├─ stats.ts        # obs_stats
   ├─ output.ts       # obs_output
   ├─ audio.ts        # obs_audio
   ├─ capture.ts      # obs_capture
   └─ screenshot.ts   # obs_screenshot
```

Each tool file exports one object built with `defineTool`: the `definition` that
`tools/list` returns and the `handler` that `tools/call` runs. They travel
together, so a tool cannot be advertised without a handler.

To add one: write `src/tools/<name>.ts`, add it to `TOOLS` in
`src/tools/index.ts`, and add its name and hints to `EXPECTED_TOOLS` in
`test/smoke.test.ts`.

## Tools

| Tool | Arguments | OBS requests |
|---|---|---|
| `obs_status` | — | `GetVersion`, `GetCurrentProgramScene`, `GetRecordStatus` |
| `obs_list_scenes` | — | `GetSceneList` |
| `obs_set_scene` | `scene` | `SetCurrentProgramScene` |
| `obs_scene` | `action`: `create` / `remove` / `rename`; `scene`, `newName` | `CreateScene`, `RemoveScene`, `SetSceneName` |
| `obs_record` | `action`: `start` / `stop` / `toggle` / `pause` / `resume` / `status` | `StartRecord`, `StopRecord`, `ToggleRecord`, `PauseRecord`, `ResumeRecord`, `GetRecordStatus` |
| `obs_sources` | `scene` (optional) | `GetSceneItemList` |
| `obs_set_source` | `scene` (optional), `source`, `visible` | `GetSceneItemId`, `SetSceneItemEnabled` |
| `obs_scene_item` | `action`: `add` / `remove` / `duplicate` / `move` / `lock`; `scene`, `source`, `sceneItemId`, `index`, `locked` | `CreateSceneItem`, `RemoveSceneItem`, `DuplicateSceneItem`, `SetSceneItemIndex`, `SetSceneItemLocked`, `GetSceneItemId`, `GetSceneItemList` |
| `obs_source` | `action`: `create` / `remove` / `rename`; `source`, `newName`, `kind`, `settings`, `scene` | `CreateInput`, `RemoveInput`, `SetInputName`, `GetInputSettings`, `GetInputList`, `GetSceneList`, `GetSceneItemList` |
| `obs_input_kinds` | — | `GetInputKindList` |
| `obs_stats` | — | `GetStats`, `GetVideoSettings`, `GetRecordStatus` |
| `obs_output` | `action`: `get` / `set`; `video` (`baseWidth`, `baseHeight`, `outputWidth`, `outputHeight`, `fps`), `outputName`, `outputSettings` | `GetVideoSettings`, `SetVideoSettings`, `GetOutputList`, `GetOutputSettings`, `SetOutputSettings` |
| `obs_audio` | `action`: `list` / `mute` / `unmute` / `volume`; `source`, `volumeDb` | `GetInputList`, `GetInputVolume`, `GetInputMute`, `SetInputMute`, `SetInputVolume` |
| `obs_capture` | `action`: `get` / `set` / `options` / `transform`; `source`, `scene`, `settings`, `transform`, `property` | `GetInputSettings`, `SetInputSettings`, `GetInputDefaultSettings`, `GetInputPropertiesListPropertyItems`, `GetSceneItemId`, `GetSceneItemTransform`, `SetSceneItemTransform` |
| `obs_screenshot` | `source` (optional), `scene` (optional), `path`, `format`, `width`, `height`, `quality` | `SaveSourceScreenshot`, `GetSourceActive`, `GetCurrentProgramScene` |

`obs_record stop` returns `path`, the file OBS just closed. Every recording action
also returns `settled`, which is `false` when OBS accepted the command but the
output state had not flipped within four seconds.

### Tool annotations

Every tool declares all four MCP behaviour hints, so hosts can warn before invoking:

| Tool | `readOnlyHint` | `destructiveHint` | `idempotentHint` | `openWorldHint` |
|---|---|---|---|---|
| `obs_status` | `true` | `false` | `true` | `false` |
| `obs_list_scenes` | `true` | `false` | `true` | `false` |
| `obs_set_scene` | `false` | `false` | `true` | `false` |
| `obs_scene` | `false` | `true` | `false` | `false` |
| `obs_record` | `false` | `false` | `false` | `false` |
| `obs_sources` | `true` | `false` | `true` | `false` |
| `obs_set_source` | `false` | `false` | `true` | `false` |
| `obs_scene_item` | `false` | `true` | `false` | `false` |
| `obs_source` | `false` | `true` | `false` | `false` |
| `obs_input_kinds` | `true` | `false` | `true` | `false` |
| `obs_stats` | `true` | `false` | `true` | `false` |
| `obs_output` | `false` | `false` | `true` | `false` |
| `obs_audio` | `false` | `false` | `true` | `false` |
| `obs_capture` | `false` | `false` | `true` | `false` |
| `obs_screenshot` | `false` | `false` | `true` | `false` |

`obs_record` is not idempotent because `action: "toggle"` flips the current state.
`openWorldHint` is `false` everywhere: the only peer is a local OBS instance.
`obs_audio`, `obs_capture`, `obs_output` and `obs_screenshot` are not read-only
because they can change OBS or write to disk, but repeating the same call lands on
the same state.
`obs_scene`, `obs_source` and `obs_scene_item` are destructive because their
`remove` actions drop things, and not idempotent because creating an existing name
or renaming to the same name is an OBS error.

## Tests

Built-in test runner. No OBS instance needed — the suite spawns the server and
speaks JSON-RPC over stdio, while the client tests drive a fake WebSocket.

```bash
npm test          # node --test test/*.test.ts
npm run typecheck # tsc --noEmit, the only thing the dev dependencies are for
```

## Behavior notes

- The connection is established lazily on the first call and reused afterwards.
- If OBS is closed, tools return `isError: true` with a readable message instead of crashing the server.
- No background reconnect loop: nothing happens until you call a tool again.
- Recording calls arm a `RecordStateChanged` listener before sending the command,
  then race it against a status poll, because OBS answers `StartRecord` before the
  output is really running.
- `obs_audio` lists every input OBS answers a volume query for, including captures
  that never produce audio (a game capture reports 0 dB). Each row carries `kind`
  so a microphone (`wasapi_input_capture`) is easy to tell from a video source.
- `obs_capture action: "transform"` reads the current transform, merges the keys you
  passed and writes the whole struct back: OBS replaces the object, so a partial
  write would reset position and scale.
- `obs_capture action: "options"` returns `defaultInputSettings` plus the pickable
  lists for the kind (`window` and `method` for window capture, `monitor`, device
  ids…). The defaults name the keys OBS really honours — window capture uses
  `cursor`, not `capture_cursor` — and `set` returns `changed`, the keys whose value
  actually moved, so a silently ignored key shows up as an empty list.
- `obs_output set` merges `video` onto the current resolution/fps, and merges
  `outputSettings` onto the recording output's current map. In advanced output mode
  OBS exposes only the muxer path (`path`, `muxer_settings`); encoder and bitrate
  live on the encoder, which obs-websocket does not surface.
- `obs_screenshot` drops the base64 copy OBS returns and reports only the file size.
  Give `source`, `scene`, or nothing (program scene); it also reports `active`, and a
  source with no live frame still writes a file — just a black one.
- `obs_source create` requires `scene`: OBS 33 rejects `CreateInput` without one,
  because a source only exists as a scene item. `obs_input_kinds` lists the `kind`
  values it accepts.
- `obs_scene remove` and `obs_source remove` poll for up to two seconds and answer
  `removed: false` if OBS still lists the name. OBS 33 marks a source removed but
  keeps the scene items that point at it, so `obs_source remove` deletes those
  items too; the name only leaves `GetInputList` once they are gone. An unknown
  name fails before `RemoveInput`, and a `RemoveInput` rejection is treated as
  success when the source has already vanished on its own (removing its scene can
  do that).
- `obs_scene_item move` uses the order `obs_sources` returns, where index `0` is the
  first entry. When one source appears several times in a scene, pass `sceneItemId`
  as well: a name lookup resolves to the first matching item.

## Protocol notes

- Transport: JSON-RPC 2.0 over stdio, one message per line, no `Content-Length` header.
- OBS handshake: `Hello` (op 0) → `Identify` (op 1) → `Identified` (op 2).
- Authentication (when enabled by OBS): `base64(sha256(base64(sha256(password + salt)) + challenge))`.
- Requests are op 6, responses op 7, matched by `requestId`; events are op 5.
- `Identify` subscribes to the **Outputs** category only (`eventSubscriptions: 64`).
  That is all the server needs and it keeps OBS from streaming scene and input
  events nobody reads.

## License

MIT — see [LICENSE](./LICENSE).
