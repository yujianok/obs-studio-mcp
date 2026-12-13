# Changelog

## 0.2.4 — 2026-12-13

### Fixed

- The `initialize` handshake reported a hardcoded version string, so the 0.2.2 and
  0.2.3 tarballs both answered `0.2.1`. It now reads `package.json`, and the smoke
  test fails if the handshake and the package version ever drift apart.

## 0.2.3 — 2026-12-13

Published while the 0.2.2 release was still sitting in npm's staging queue, so it
carries the same code as 0.2.2.

## 0.2.2 — 2026-12-13

### Changed

- Support Node.js 22.18 and newer instead of 24 only. 22.18 is the first release
  that runs the TypeScript sources without a flag, which is what the source
  checkout needs; the published package is plain JavaScript and had no such
  requirement.
- `npm start` now builds and runs `dist/server.js` instead of executing the
  TypeScript sources, so starting from a checkout no longer depends on Node's
  type stripping. `npm run dev` keeps the old source-direct path.

## 0.2.1 — 2026-12-12

### Fixed

- Publish compiled JavaScript instead of the TypeScript sources. Node refuses to
  strip types for files under `node_modules`, so `0.2.0` could be installed but
  never started. `npm publish` now builds to `dist/` first.
- The server reports its name as `obs-studio-mcp`, matching the package and the
  repository.

## 0.2.0 — 2026-12-12

First tagged release. The server covers scenes, sources, capture setup, audio,
recording and screenshots: 15 tools over `obs-websocket` v5.

### Added

- `obs_scene` — create, remove or rename a scene.
- `obs_source` — create, remove or rename a source. Creating needs a scene,
  because OBS keeps sources as scene items.
- `obs_scene_item` — add, remove, duplicate, reorder or lock a source's item
  inside a scene.
- `obs_input_kinds` — list the input kinds a source can be created with.
- `obs_output` — read output resolution, frame rate and every output's settings;
  change resolution, fps or the recording output's settings. In OBS's advanced
  output mode only the muxer settings are exposed, not the encoder.
- `obs_capture action: "options"` — default settings plus the property item lists
  (windows, monitors, devices) for the source's kind.
- `obs_audio` — list inputs with volume and mute state, or set either. Every row
  carries its `kind`, because OBS answers volume queries for video sources too.
- `obs_stats` — CPU, memory, free disk space, skipped frames, video settings and
  the current timecode.
- `obs_screenshot` — save a source's or a scene's current frame to a file.
- `obs_record` — `pause` and `resume`; `stop` returns the file OBS wrote, and
  every action reports `settled` so a command that was accepted but never
  changed the output state is not mistaken for success.

### Changed

- Rewritten in TypeScript, one file per tool. Node runs the sources directly via
  type stripping: no build step and no runtime dependency.
- `obs_capture set` merges input settings and reports which keys actually
  changed, so a key the source ignores is visible instead of silently dropped.
- `obs_capture transform` merges onto the current transform before writing it
  back, because OBS replaces the whole struct.
- `obs_source remove` tolerates a source that is already gone and reports
  `removed: true` instead of failing after the fact.
- `obs_screenshot` takes `scene` instead of `source`, defaults to the program
  scene, and reports whether the source is currently active.

### Notes

- Requires Node.js 24+ and OBS Studio 28+ with the WebSocket server enabled.
- The server subscribes only to `Outputs` events, which is what lets recording
  calls wait for the real state change.
