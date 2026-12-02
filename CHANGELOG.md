# 0.1.0 — release candidate (Stage 18)

### Windows Hotfix 01

- Safely cancel queued IPC from destroyed editor windows or frames; keep live sender and URL checks.
- Stop queued asset thumbnail requests on pagehide; ignore thumbnail calls while closing.
- Guard outgoing notifications after editor destruction.
- Regression tests for IPC lifecycle and the thumbnail queue. Windows native re-test required.

- Production UI copy in RU/EN; development stages and persistent SDK footer removed.
- Windows x64 portable build, PE icon and version stamping, payload hash inventory and strict runtime allowlist.
- Compiler plan generator with approved legal text digest and release QA gates; no publication or signing performed.
- No new dependencies.

## Stage 17 — Release QA (source acceptance candidate)

- Cancel both asset maintenance/application operations and active import when closing the editor. Pass cancellation through brush/alpha/mask decoding and yield while building grayscale images.
- Release checks: locked versions, critical files, all Node tests (no skips accepted), complete local PBR catalog (100+ recipes with matching hashes, original map provenance metadata, actual decoding and previews) and starter utility completeness. No download or production changes.
- Fix native smoke window selection to wait for the actual editor, not the splash. Add an isolated standalone Electron workflow smoke; native execution remains to be verified on Windows.
- Update release instructions and third-party inventory. Public release is still blocked pending actual Windows, asset, license, packaging and signed launcher acceptance.

## Stage 15 — Gudex SDK integration (acceptance candidate)

- Capability-gated main-process SDK commands, metadata registration journal, resource copies, update/navigation controls and completion notifications. No production changes. Signed Windows launcher acceptance pending.

## Stage 14 — Desktop Polish (on review)

- Branded startup splash and renderer readiness gate; native window state and bounded UI zoom.
- Direct recent-project welcome, keyboard menu navigation and empty-state copy.
- 4 new unit tests, Chromium interaction scenario; native Windows checks remain pending.

## Stage 13.6 — Integration & QA

- Full material application replaces the previous channel set atomically (including constant-only materials); single-map assignment remains incremental. Undo restores all previous maps.
- Reject project-level normal convention changes when existing authored normal data would otherwise be silently reinterpreted. Export conversion remains available.
- Prevent generic renderer layer commands from injecting material nodes; correct obsolete 1K notices.
- Add cross-service FBX → bake → generator → paint → recovery → save/reopen → PNG regression and fix the isolated UI test bridge for omitted arguments.
- See `docs/STAGE13-6-INTEGRATION-QA.md` for actual test coverage, limitations and remaining Windows acceptance.

## Stage 13.5 — Dialogs & Preferences

- Categorized preferences, validated configurable editor shortcuts, default brush and new project options, numeric scrubbing and common neutral dialog controls. See `docs/STAGE13-5-PREFERENCES.md` for checks and remaining scope.

## Stage 13.3 — Professional Mesh Import

- Independent static FBX ASCII/binary reader, binary PLY, UV channel selection, import transform options, native FBX/PLY baking sources. See `docs/STAGE13-3.md` for limitations and actual test results.

## Stage 13.1 — 4K groundwork and workspace tabs (partial)

- High-resolution paint/mask coverage and corrected GPU tile addressing; limited single spatial set at 2K/4K.
- Base 4K baking within map budget, 4K export padding, glTF/GLB UDIM, ASCII PLY, optional local Blender FBX bridge.
- Persistent right-inspector tab groups, close/reopen/reorder, vertical resize, preference controls, neutral scrollbar/input styling.
- Full raster PBR 4K, advanced 4K baking, mixed resolutions, cross-UDIM strokes, arbitrary docking and Windows/Blender acceptance remain open. See `docs/STAGE13-1.md`.

## Stage 11 — Smart Materials

- 120 built-in procedural smart materials in 12 categories; 13 smart masks.
- Editable material groups and generator masks, levels, blur, mask anchors, custom compatible recipe saving.
- Project V8; V1–V7 readable. Stage 07–10 functionality retained.
- See `docs/STAGE11-SMART-MATERIALS.md` for constraints and test results.

## Stage 07–08 integration update (after Stage 10)

- Embedded spatial Fill Layer maps, editable UV/triplanar transforms, texture asset application. Project v7 preserves v6 baking records.
- Brush/alpha/mask preset application, two starter presets, visible 3D clone/smudge sampling, RGBE HDR environment import and IBL.
- Added integration and regression tests; fixed isolated Chromium generator export parsing. See `docs/STAGE07-08-UPDATE.md` for test results and limitations.

# Changelog

## 0.1.0-alpha — Foundation candidate
- Added isolated Electron shell and compact RU/EN workspaces.
- Added persisted preference service, workspace splitters, view modes and layouts.
- Added original Gudex SDK adapter and local protocol tests.
- Added browser-only preview, isolated DOM tests, ADR and acceptance report.
- Pending: dependency install/lock, native Windows tests, full scaling, splash, renderer stack approval.

### Foundation 01 — visual revision
- Integrated the approved GPT Image engraved Patina icon (PNG, multi-resolution ICO, window and titlebar).
- Replaced copper selected-button tint/border with solid neutral gray, including hover; retained accessible neutral keyboard focus.
- No layout, SDK or stage 02 changes.

## 0.1.0-alpha — Project Engine 02
- Added strict v1 `.patina` metadata schema, UUID, validated encode/decode and bounded reversible history.
- Added local native-dialog controller for new/open/save/save as/close/recent, unsaved prompts and recovery startup prompt.
- Added separate autosave journal, previous `.bak`, SHA-256 conflict checks, bounded UTF-8 file reads, same-directory fsync/commit and path checks.
- Added project settings and status/dirty indicator, recent dialog, RU/EN file commands and shortcuts while preserving approved icon and neutral selection.
- Added tests for file roundtrip, corrupt inputs, history, recovery, cancellation, external changes and actual filesystem operations driven from Chromium.
- Native Electron/Windows, dependency lock, full DPI and splash remain pending. No mesh/texture implementation, no production changes.

### Project Engine 02 — Windows path hotfix 01
- Replaced raw realpath string equality with guarded canonical path resolution on Windows, including short-name aliases and case differences when filesystem identity matches.
- Check each directory prefix with lstat; reject symbolic links/junctions, nonregular files, multiple hard links, explicit UNC/device/ADS and ambiguous trailing Windows filename characters.
- Added seven path regression tests (six simulated Windows policy cases and one actual filesystem case). Linux: 37/37 Node tests, syntax and isolated Chromium project flow pass. Native Windows rerun required.
- No changes to dependencies, project format, approved UI, SDK or user data.

## 0.1.0-alpha — Mesh Import 03
- Added bounded worker importer for static OBJ, glTF 2.0 (local/embedded buffers) and GLB; scene transforms, negative-scale winding, normal transforms, UV0 and per-material triangle assignment.
- Added embedded v2 mesh documents, stable texture-set UUIDs, import undo/redo and recovery. Metadata-only v1 projects remain readable. Project byte limit raised from 1 to 32 MiB; bounded reads no longer preallocate the whole limit.
- Added geometry/UV CPU inspection canvases, checker grid, neutral texture-set selection and UV diagnostics. PBR and interactive camera are stage 04. No asset texture import or material graph yet.
- Added procedural cube/glTF/GLB fixtures, 12 additional Node tests and Chromium file-backed workflow. All 49 Node tests and two isolated UI scenarios pass on Linux. Native Windows and real Electron IPC remain unverified.

## 0.1.0-alpha — Stage 04 GPU Viewport (pending Windows acceptance)
- Replaced CPU 3D inspection with a WebGL2 renderer, real depth buffer, GGX split-sum PBR, procedural HDR studio, exposure, rotation, shader channel modes and wireframe/solo.
- Added orbit/pan/dolly, framing, orthographic and camera presets, UV pan/zoom, explicit context error/restoration handling.
- Preserved approved neutral selection styling, branding, SDK and v2 document format; no new dependencies.
- 56 Node tests passed; native software GLES shader draw and isolated UI paths passed. Actual WebGL2/Electron GPU checks remain unverified in this environment.

## 0.1.0-alpha — Stage 05 Layer Engine
- Added v3 per-texture-set layer trees, fill/transparent paint/pass-through groups and validated reversible layer commands, recovery and save/reopen.
- Added eight material channels, channel enable/opacity/blending, layer visibility, nesting, drag/drop, duplicate, delete confirmation, rename and context menu.
- Added GPU ping-pong constant map compositor and CPU reference; 3D shader samples output, UV displays reference result. No spatial tiles/brush strokes yet.
- 64 Node tests pass on Linux; software GLES shader/CPU comparison and isolated Chromium file-backed layer workflow pass. Windows/Electron stage 05 acceptance pending. Stage 04 was approved by owner with WebGL2/camera/lighting/channels confirmed.

## 0.1.0-alpha — Stage 06 Brush Core (candidate)
- Applied Stage 05 Windows test-path hotfix. Added CPU worker projected 3D/UV brush, depth/UV seam handling, spacing, pressure, flow, hardness, stroke opacity, per-channel paint and erasure.
- Added v4 stroke records, bounded history, undo/recovery/save/reopen, GPU spatial blend passes and texture-array sampling; CPU reference UV view.
- Added brush toolbar, neutral selected tool states, localized limits. Default new-project resolution 1024; painting currently 256–1024, stroke committed on mouse release. Live preview, dirty tiles, mask editing and hardware validation remain pending.
- 75 Node tests pass on Linux; software GLES shader/CPU comparison, isolated Chromium UV brush and prior UI regression paths pass. Native Windows/Electron not run.

### Stage 06.1 and Stage 07
- Added live 3D/UV stroke previews, dirty tile uploads and asynchronous recovery after a validated single-stroke transaction.
- Added v5 grayscale masks for Fill, Paint and Group layers with editing, bitmap import and solo.
- Added polygon fill, material/mask picker, visible 3D symmetry and PNG/JPEG stencil projection.

## Stage 11 — real PBR library replacement (pending acceptance)
- Added portable texture-backed smart recipes V2 and real-map preview/import path; retained V1 project compatibility.
- Added explicit ambientCG CC0 pack preparation and offline installation; hid legacy mathematical starter materials in the production catalog. Internet download and visual acceptance remain outstanding.

## Stage 12 — Export Textures (candidate)
- Native folder picker, new output directory, preview, set selection, presets, name template, cancellable worker; PNG 8-bit, color transfer, normal convention, packing, baked map export, UV padding.
- No new dependencies, no project schema migration, no SDK/catalog changes.

## Stage 13 — Advanced Document & UDIM (limited scope; acceptance pending)
- Explicit OBJ UDIM import and tile-local Texture Sets, V9 metadata and export token `{udim}`.
- Safe mesh replacement with exact UV remap, baked-map invalidation and triplanar rerasterization.
- Confirmed raster resampling, rolling pre-change backup/restore, SHA-256 original map repair and bounded UTF-8 history accounting.
- 14 new tests; limitations and verification in docs/STAGE13-ADVANCED-DOCUMENT.md.

## Stage 13.2 — Advanced Texture Engine
- Fix dock preference DTO rejected by Electron main; validate known tabs and normalized weights.
- Enable native 2K/4K UV/triplanar fill and textured smart group rasterization, tiled compressed RGB/scalar channels and high-res masks/generators.
- V10 compressed project/recovery container, bounded texture decoder/cache and progressive viewport refresh; retain V1–V9 compatibility.
- Reproject on resize and retain original PBR sources; optimize scalar export buffers. Preserve existing realistic assets. Windows acceptance and multi-set/mixed-resolution optimization pending.

## Stage 13.4 — Professional Workspace (candidate)
- Migrate legacy dock preferences to V2; movable Assets, Texture Sets, Layers, Properties and Baking tabs.
- Four-sided docking, groups, resizable bands, in-window floating panels, keyboard tab navigation, named presets and restore/reset.
- Preserve approved neutral selection, project V10, PBR catalog and dependencies. Native floating windows and arbitrary recursive nesting remain outstanding. Verification: docs/STAGE13-4-WORKSPACE.md.

## Stage 16 — Optimization & Reliability

- Time-budgeted channel-tile presentation, compact projection indices, four 2K spatial slots, GPU slot recycling and allocation rollback.
- Static mesh limit 60k, fewer duplicate UV diagnostics and unnecessary document clones.
- Eight new focused regression tests; 106 passed in Linux and texture UI smoke passed. Windows hardware performance, full suite and signed SDK acceptance remain pending.
