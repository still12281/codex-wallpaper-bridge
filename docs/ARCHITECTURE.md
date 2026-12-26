# Architecture

The Windows entry verifies the client process, session, loopback listener and browser identity before handing the connection to one Node host. The host manages eligible Codex documents, wallpaper layers, the five-page panel, media activity and recovery. The client owns its conversations, input and navigation.

```mermaid
flowchart LR
  Entry[Windows entry] --> Host[Node host]
  Host --> Window[Document and panel bindings]
  Window --> Actions[Wallpaper actions]
  Actions --> Selection[Selection coordinator]
  Actions --> Store[Settings store]
  Selection --> Players[Renderer and first-frame checks]
  Selection --> Store
  Store --> JSON[Private settings.json]
  Store --> Reads[Committed snapshot]
  Maintenance[Offline relocation] --> Store
  Cleanup[Managed file cleanup] --> Lock[Data directory write lock]
  Store --> Lock
```

## Configuration and selection

- `settings-store.mjs` binds each loaded working object to the digest of the original file. A successful replacement publishes a deeply frozen snapshot and advances the in-process revision. Existing JSON fields and backup format v1 remain readable. A stale writer receives `CWB_CONFIG_CONFLICT` and must reload before retrying.
- `data-lock.mjs` uses exclusive OS endpoints keyed by volume and directory identity. The host holds a lifetime lease that excludes offline reference changes. Short write sections serialize configuration replacement and managed file removal. Status timestamps provide diagnostics and a compatibility check for older hosts.
- `selection-coordinator.mjs` coordinates manual choices, rotation, replacement after deletion, imports, relocation and automatic recovery. Renderer preparation uses the working view. The host checks the current request and the originating connection before commit. An older request yields to a newer choice. On a failed save, the coordinator restores the previous settings and requests a repaint across windows. A failed repaint is reported independently. Hidden windows can rejoin on visibility. Windows share one saved choice and may present frames at different times.
- Import jobs and picked files belong to a window and operation. Replacing a window's search results leaves its picked files and other windows' results intact. The host validates paths and picked file identities again before adoption. Controls communicate over a token-checked runtime binding.

## Window recovery and preview reads

- `preview-reader.mjs` runs at most two saved-library reads at once. Each request uses a committed entry and a lease that delays removal of the file until the read ends. A reply belongs to the original document, window, panel token and request ID. Changing the entry invalidates outstanding results. The host records queue, read and thumbnail decode times in `previewReads`. Set `CODEX_WALLPAPER_PARALLEL_PREVIEWS=0` to route these requests through the action queue.
- `window-session.mjs` checks the layer, stylesheet and panel independently. A detached stylesheet can be reinserted with its current rules. A missing panel receives a fresh token. Both operations preserve a healthy renderer. Media activity subscriptions can also be restored separately.
- `window-fallback.mjs` handles an error reported by an already mounted WebGL player in a detached window when the main window still has the selected scene running. The affected window tries up to three eligible images or videos in recovery order, then the native background. The panel identifies the temporary background and the reason. The saved choice remains visible and unchanged. A visible window retries its selected scene once after 15 seconds. The panel's recovery action is also available.
- During temporary playback, the target's `wallpaperId` describes the displayed background and `localFallback.selectedId` holds the shared selection. Primary renderer failures and shared capture failures use the common recovery transaction. Set `CODEX_WALLPAPER_LOCAL_FALLBACK=0` to apply that policy to all windows. Both switches are read from the host environment.

## Playback

| Source | Execution and delivery |
| --- | --- |
| Image or video | Preflight selects direct local playback, copying, remuxing or conversion. Images use a bounded byte transfer. Video can use a file-backed object URL. A new managed copy receives a fresh name before adoption. |
| WebGL scene | Validated scene resources feed the sandboxed WebWallGL player, including supported project scripts and effects. Readiness, cancellation and renderer identity are checked before accepting the scene. |
| Browser web wallpaper | An independent Chromium process loads a constrained local project. The source applies script and resource policies and delivers captured frames. |
| Native compatibility | Wallpaper Engine runs the project. The capture process supplies frames through the JPEG or H.264 path. The host manages source lifetime, pausing and delivery. |

System media and spectrum delivery follow active renderer subscriptions. The panel, native widgets, startup appearance, shell styles and embedded surfaces use the existing document adapters. Project code and web content remain subject to the renderer's own authorization and isolation policies.

## Private data

Generated media, projects, preferences, runtime records, launchers and backups remain separate from distribution sources. Backups include managed assets and keep references to external originals and projects. The manifest bound derives from the saved records and all supported media fields, including custom display variants. Search and request limits do not truncate saved libraries.

Inventory and cleanup share library reference checks. Cleanup retains ambiguous files, checks the current configuration and verifies physical directory and file identity before unlinking. Removing a cache name that shares a hard link does not count as reclaimed bytes. Set `CODEX_WALLPAPER_AUTO_PRUNE=0` in the host environment to suspend creation and automatic eviction of conversion cache entries. Manual cleanup still checks references.

Use synthetic fixtures for regression reports. Local settings, chat content, source paths, media, runtime logs and backup directories are private.
