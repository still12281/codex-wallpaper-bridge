<div align="center">

# Codex Wallpaper Bridge

**Static & animated wallpapers, Wallpaper Engine scenes, and glassmorphic UI theming for the Windows Codex desktop app**

**Stable v0.5.0** · Windows 10 / 11 x64 · MIT License · [Download Setup.exe](https://github.com/still12281/codex-wallpaper-bridge/releases/download/v0.5.0/CodexWallpaperBridge-0.5.0-Setup.exe) · [Release Page](https://github.com/still12281/codex-wallpaper-bridge/releases/latest) · [Changelog](CHANGELOG.md) · [简体中文](README.md)

[Screenshots](#screenshots) · [Features](#features) · [Installation](#installation) · [Quick Start](#quick-start) · [Configuration and Rendering](#configuration-and-rendering) · [Updates and Recovery](#updates-and-recovery) · [Documentation](#documentation)

<br>

<img src="docs/images/01-overview.png" alt="Actual desktop client with an empty new-chat screen and wallpaper" width="900">

<br>

<sub>Independent open-source community project · Connects through the local Chromium debugging interface (127.0.0.1), not an official OpenAI plugin</sub>

</div>

---

> **v0.5.0 Release Highlights** — see [CHANGELOG.md](CHANGELOG.md) for the full change history
> - **Direct External Media Playback**: Compatible local images and MP4 videos (including audio MP4s played muted via `<video muted>`) play directly from registered source paths without duplicating bytes into `media/`; oversized or incompatible formats continue to transcode at `1280 / 24 FPS`, backed by a registered-path security fence, missing-source fallback and rotation skipping, and external-reference backup/restore.
> - **Batch Import & Library Management**: Adds native multi-file local import and catalog batch selection (up to 100 items per batch), saved-library search / pagination / batch delete and clear-all, and batch rotation approval for pending live wallpapers.
> - **Multi-Tier Display & Variant Cleanup**: Five-tab System Settings panel with **2K (2560 / 30 FPS)** and **4K (3840×2160)** display tiers, on-demand tier regeneration with variant cleanup, and first-run live-wallpaper confirmation.

## Screenshots

All 9 captures below are **actual v0.4.1 desktop captures** taken on an empty new-chat screen, with no chat transcripts, personal configurations, or desktop/taskbar shown; see [capture provenance](docs/SCREENSHOTS.zh-CN.md).

<table>
<tr>
<td width="50%" align="center">
<img src="docs/images/02-wallpapers.png" alt="My Wallpapers tab: hero preview card, quick shade slider, and 3-column saved gallery" width="460"><br>
<sub><b>My Wallpapers</b> · 5-tab sidebar, hero preview card, and saved gallery</sub>
</td>
<td width="50%" align="center">
<img src="docs/images/03-appearance.png" alt="Appearance & Shade tab: theme colors, glass material, typography, and parallax" width="460"><br>
<sub><b>Appearance & Shade</b> · Auto palette, glass material, fonts, and parallax</sub>
</td>
</tr>
<tr>
<td width="50%" align="center">
<img src="docs/images/04-playback.png" alt="Quality & Playback tab: 6 display-tier cards, renderer selector, and WebGL parameters" width="460"><br>
<sub><b>Quality & Playback</b> · 6 display tiers (including 2K / 4K) and render modes</sub>
</td>
<td width="50%" align="center">
<img src="docs/images/08-dark-theme.png" alt="Dark-theme appearance panel and main client surface" width="460"><br>
<sub><b>Dark Theme</b> · Glassmorphic main surface and dark control panel</sub>
</td>
</tr>
</table>

<details>
<summary><b>More desktop captures</b>: system media & cursor FX, checkbox rotation, surface adaptation & updates, narrow responsive layout</summary>
<br>
<table>
<tr>
<td width="50%" align="center">
<img src="docs/images/05-effects-media.png" alt="System media integration and cursor effects" width="460"><br>
<sub><b>Effects & Media</b> · System music sync, click effects, and cursor trails</sub>
</td>
<td width="50%" align="center">
<img src="docs/images/06-effects-rotation.png" alt="Checkbox wallpaper rotation list and author properties" width="460"><br>
<sub><b>Rotation & Properties</b> · Checkbox rotation list and scene author properties</sub>
</td>
</tr>
<tr>
<td width="50%" align="center">
<img src="docs/images/07-advanced.png" alt="Adaptation, presets, and version updates" width="460"><br>
<sub><b>Adaptation & Management</b> · Surface scan, appearance presets, and updates</sub>
</td>
<td width="50%" align="center">
<img src="docs/images/09-narrow-panel.png" alt="Responsive narrow panel with top 5-icon navigation" width="460"><br>
<sub><b>Compact Layout</b> · Responsive top 5-icon bar when resized narrow</sub>
</td>
</tr>
</table>
</details>

<sub>Demo wallpaper source: <a href="https://steamcommunity.com/sharedfiles/filedetails/?id=3287715210">Glowing Girl 4K Live Wallpaper</a> (Steam Workshop <code>3287715210</code>). Original wallpaper assets are not distributed in this repository; third-party wallpapers and client trademarks belong to their respective owners and are not licensed under this repository's code license.</sub>

## Features

- **Unified Single Entry**: Create a dedicated `Codex Wallpaper` shortcut or back up and replace identified original Codex shortcuts. One launcher starts both the client and the wallpaper host with the official app icon—no separate console or external control window.
- **Embedded Resizable Panel**: Manage imports, search installed Wallpaper Engine libraries, preview thumbnails, batch-edit saved items, tune playback quality, and run updates directly inside Codex from any resizable edge or maximized panel view.
- **Tailored Render Routes & Caching**: Compatible local images/MP4s play directly from source paths; WebGL scenes render directly on the GPU inside an isolated sandbox without frame-capture overhead, while native capture and AMD hardware H.264 transport preserve full original-engine scenes when needed. Unchanged media, thumbnails, and scene caches are reused automatically.
- **Bounded Surface Adaptation**: Main surfaces, owned plugin guests, and nested documents attach through document creation/load events without continuous DOM polling. Code blocks and terminals can keep native backgrounds; late-loaded surfaces can be rescanned on demand via **扫描适配** (Scan Surfaces), **执行扫描** (Run Scan), or **Ctrl+Alt+Shift+W**.

| Area | Supported Capabilities |
| --- | --- |
| **Local Images & Videos** | JPG, PNG, WebP, GIF, MP4, WebM; direct external playback for compatible files (no duplicate copy), single or multi-file import (up to 100 files) |
| **Wallpaper Engine Library** | Auto-discovery across local disks (Workshop, built-in, custom), search by title/ID, type/rating/hidden/import-status filters, and batch save (up to 100 items) |
| **Scene & Web Renderers** | Sandboxed GPU scenes (WebGL), native Wallpaper Engine capture, native AMD H.264 hardware transport, and experimental headless Chromium Web mode |
| **Playback & Quality** | 6 display tiers (including 2K `2560 / 30 FPS` and 4K `3840×2160`), custom resolution/FPS caps, background pause on blur, WebGL quality, and author properties |
| **Appearance & FX** | Wallpaper-derived palette, shade opacity, glass opacity & blur, brightness, fonts & font sizes, parallax, click ripples, and cursor trails |
| **Library & Maintenance** | Saved-library search / pagination / batch delete & clear-all, checkbox rotation, portable JSON appearance presets, and full backup/restore with external references |
| **System Media Sync** | Opt-in now-playing track info, playback controls, and WebGL audio spectrum updates at 10 / 20 / 30 (default) / 60 / 90 / 120 Hz |

## Installation

**Prerequisites**: Windows 10 / 11 x64 with the official Microsoft Store Codex desktop app installed and signed in, plus an active internet connection for first-run dependency preparation. There are zero production `npm` dependencies; the unified entry uses the built-in Windows .NET Framework C# compiler (verified during setup), and vendored helpers retain their original licenses in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

### Option 1: EXE Installer (Recommended)

1. Download **[CodexWallpaperBridge-0.5.0-Setup.exe](https://github.com/still12281/codex-wallpaper-bridge/releases/download/v0.5.0/CodexWallpaperBridge-0.5.0-Setup.exe)** (verify integrity with the matching `.exe.sha256` asset) and launch the English / Simplified Chinese setup wizard.
2. Choose the program folder (default `%LOCALAPPDATA%\Programs\CodexWallpaperBridge`) and wallpaper data folder (default `%LOCALAPPDATA%\CodexWallpaperBridge`). When upgrading from a previous ZIP setup, point the data folder to your existing wallpaper library.
3. Select shortcut mode, post-update recovery, login startup, and optional local-import or native-capture components, then wait for setup to complete.
4. **Save your work and exit Codex normally**, then launch Codex from your chosen wallpaper entry (the installer never force-closes a running client). You can uninstall the program later via Windows **Installed apps** while keeping your wallpaper library and settings.

> **Multi-user computer note**: Keep the default `%LOCALAPPDATA%` data directory on shared machines so non-system drives (such as `D:` or `E:`) do not inherit write permissions for other local Windows accounts.

### Option 2: PowerShell One-Liner (Optional)

Run the following in Windows PowerShell or PowerShell 7:

```powershell
irm 'https://github.com/still12281/codex-wallpaper-bridge/releases/download/v0.5.0/install.ps1' | iex
```

This downloads the pinned **v0.5.0** release archive, verifies its SHA-256 digest, extracts it, and runs the installer—no Git or manual ZIP download required. Afterward, save work, exit ordinary Codex normally, and open the selected wallpaper entry.

<details>
<summary><b>Option 3: Manual ZIP Deployment & Shortcut Modes</b></summary>

1. Download a versioned `CodexWallpaperBridge-*.zip` archive (and its `.sha256` checksum) from [Releases](https://github.com/still12281/codex-wallpaper-bridge/releases) and extract it to a local folder.
2. Double-click **[`Install.cmd`](Install.cmd)**. Choose **1** for a dedicated `Codex Wallpaper` shortcut (leaving official shortcuts untouched) or **2** to back up and replace verified current-user desktop/Start-menu `.lnk` files (preserving Store registration, custom arguments, and unrelated shortcuts; taskbar pins must be re-pinned manually).
3. Choose whether to enable one graceful reconnect after future client updates and wait for **Installed** (ZIP deployment stores versioned copies and data under `%LOCALAPPDATA%\CodexWallpaperBridge` by default; the extracted download folder can be moved afterward).
4. Save work, exit ordinary Codex normally, and launch from the new wallpaper entry.

Standard setup reuses or installs **PowerShell 7, Node.js 22+, WebWallGL, and the stereo spectrum helper** via WinGet without requiring manual `npm install` or JSON edits. If WinGet is missing, install or update **App Installer** from Microsoft Store first.

</details>

### Optional Components by Feature

| Desired Feature | Additional Requirement or Setup Option |
| --- | --- |
| Play & import local images / videos | Standard setup; enable **Image & video import** (`FFmpeg` / `ffprobe`) in setup for transcoding oversized media and generating thumbnails |
| Browse Wallpaper Engine library / native capture | Steam Wallpaper Engine (launched at least once); enable **Wallpaper Engine native capture** (`uv` + Python 3.12) for original-engine capture |
| Headless Chromium Web mode (experimental) | Local Chrome or Edge installation |
| System music & audio spectrum sync | Stereo helper prepared during standard setup; enable manually in **特效与联动 → 系统音乐联动** (*Effects & Media → System Media*) |

For custom drive paths, CLI switches, shortcut restoration, and troubleshooting, see the **[Installation Guide](docs/INSTALL.zh-CN.md)** · [Security](SECURITY.md) · [Privacy](PRIVACY.md).

## Quick Start

The in-app panel UI is currently labeled in Simplified Chinese; English equivalents are noted below:

1. **Open the panel**: Launch Codex from your wallpaper entry and click **壁纸** (*Wallpaper*) in the top menu bar. Drag the title bar to move, double-click to maximize, or drag any edge/corner to resize.
2. **Import local media**: Under **我的壁纸** (*My Wallpapers*), click **导入本地** (*Import Local*) to pick one or up to 100 image/video files. Compatible images and MP4s play muted directly from their source paths; oversized or incompatible files are converted automatically.
3. **Search Wallpaper Engine or folders**: Click **浏览壁纸库** (*Browse Library*) to search discovered Wallpaper Engine libraries across local drives, or switch to **自选文件夹** (*Custom Folder*) / folder media search.
4. **Import single or batch items**: Select a thumbnail for **导入当前项并应用** (*Import & Apply*) or **仅保存当前项** (*Save Only*), or check up to 100 cards and click **批量保存勾选项** (*Batch Save*) without interrupting the active background (with optional batch run-confirmation for live wallpapers).
5. **Switch & organize**: Click any saved card to preview, then double-click or click **确定切换** (*Apply*). Toggle **批量管理** (*Batch Manage*) to search, paginate, or batch-delete app-owned records and copies (Workshop and external source files are never deleted).

## Configuration and Rendering

All everyday settings are saved directly in the panel without editing JSON files.

### Settings Quick Reference

| Goal | Panel Location & Behavior |
| --- | --- |
| **Resolution & frame rate** | **画质与播放** (*Quality & Playback*): pick from 6 display tiers (2K up to `2560 / 30 FPS`, 4K at `3840×2160`) or expand **自定义播放规格与 WebGL 细节** (*Custom Playback & WebGL Details*, default `1280` wide, `24 FPS`) |
| **Switch render engine** | **画质与播放 → 渲染方式** (*Render Mode*): choose WebGL GPU scene, native capture, native AMD H.264 hardware transport, or experimental Chromium Web |
| **Readability & glass UI** | **外观与遮罩** (*Appearance & Shade*): adjust shade opacity, glass opacity & blur, background brightness, light/dark theme, font family, and font size |
| **Reading mode** | In **外观与遮罩** (*Appearance & Shade*), turn on automatic backdrops for long replies, code, and formulas. Adjust incoming and outgoing Dot bubbles, the composer, and menus separately. Reading mode defaults to off. Press `Ctrl+Alt+Shift+R` to toggle a stronger backdrop for this window only. Presets omit the temporary state. |
| **Per-wallpaper preferences** | In *Appearance & Shade*, choose **此壁纸单独设置** to customize theme, shade, glass, and reading settings for the current wallpaper. You can start from a preset. The home shade slider shows the scope. Audio switches remain global, while WebGL scenes can save a spectrum rate cap. Returning to global settings clears local overrides and keeps each renderer’s quality and frame rate. |
| **Native code/embed surfaces** | **适配与管理** (*Adaptation & Management*): preserve native backgrounds for code/terminal or embedded pages, or click **执行扫描** (*Run Scan*, **Ctrl+Alt+Shift+W**) |
| **Scene author options** | **特效与联动 → 当前壁纸的作者属性** (*Author Properties*): configure per-wallpaper toggles, sliders, and colors |
| **Parallax & cursor FX** | Enable parallax in **外观与遮罩**, and click ripples / cursor trails in **特效与联动** (*Effects & Media*) |
| **Adaptive performance** | Opt in under **Quality & Playback**. Fast scrolling reduces decorative effects. Sustained GPU load temporarily lowers rendering and spectrum delivery limits without changing saved goals or the capture rate. FPS counts renderer submissions. Actual display rates may differ. |
| **Favorites, recent and groups** | Filter **My Wallpapers** by favorites, recent use or group. Batch management lets you create and rename groups or edit their members. Deleting groups keeps your wallpapers. Only successful manual selections update recent use. |
| **Wallpaper rotation** | In **Effects & Media → Rotation**, choose a manual list or group, set the interval and order, and approve pending live wallpapers in batches. A group needs two playable wallpapers. Deleting the active group stops rotation. |
| **System media & spectrum** | **特效与联动 → 系统音乐联动** (*System Media*): enable track display and WebGL spectrum updates (10 / 20 / 30 / 60 / 90 / 120 Hz, default 30) |
| **Presets & cache cleanup** | **适配与管理**: save or import/export appearance presets as JSON, clear switch/conversion caches, or run targeted delete / **清空全部** (*Clear All*) |
| **Storage usage** | Under **适配与管理 → 存储管理**, select **查看占用** to compare file totals with sizes deduplicated by file identity. The read-only scan estimates reclaimable conversion cache and preserves all installed versions. |

> Higher resolutions and frame rates increase CPU/GPU usage; display tiers do not upscale beyond a video source's intrinsic clarity or frame rate. For full library backup, restore, and uninstallation, see [Local Maintenance](docs/MAINTENANCE.zh-CN.md).

### Choosing a Render Mode

| Source Type | Recommended Route | Behavior & Trade-offs |
| --- | --- | --- |
| **Local images / videos** | Direct media playback | Reads compatible external files in place and streams large multi-GB videos from disk without loading full files into RAM; bounded by local decode capability and disk space |
| **Wallpaper Engine scenes** | GPU Scene (WebGL) | Renders directly on the GPU inside a sandboxed iframe without per-frame capture overhead; script and effect compatibility depends on the project |
| **Scenes needing full native fidelity** | Native AMD H.264 (`原版硬件传帧（AMD）`) / Native capture | Uses installed Wallpaper Engine; AMD hardware H.264 requires FFmpeg with `gfxcapture` and `h264_amf`, a compatible AMD driver, and WebCodecs, falling back automatically to native JPEG capture when unavailable |
| **Wallpaper Engine web projects** | Native capture | Preserves original engine web rendering with frame-capture overhead and latency |
| **Local web projects** | Chromium Web (experimental) | Runs project-relative assets and partial WE APIs in an owned headless Chrome/Edge instance; releases the browser when paused and reloads on resume |

Failed GPU scene loads keep the active background intact. See [WebGL](docs/WEBWALLGL.md), [Realtime / Native Capture](docs/REALTIME.md), [Chromium Web](docs/BROWSER-WEB-20261027.zh-CN.md), and [Large Media Limits](docs/LARGE-MEDIA-20261027.zh-CN.md) for detailed limits.

## Updates and Recovery

- **In-App Update Check & One-Click Update**: Under **适配与管理 → 版本与更新** (*Version & Updates*), the panel checks stable GitHub releases (cached for 1 hour, with a manual check button and a top-bar update badge). **一键更新** (*One-Click Update*) downloads and verifies the installer while preserving your data folder, shortcuts, and startup preferences; save work, exit Codex normally, and reopen via the wallpaper entry to activate the new version. *(If v0.3.0 or v0.3.1 reports that the update runner exited early, run the `Setup.exe` installer above once using your existing data folder.)*
- **Automatic Client-Update Reconnect**: When enabled, the [automatic update recovery task](docs/AFTER-UPDATE-RECONNECT.zh-CN.md) runs once per newly installed Codex Store version—reusing a healthy connection, reattaching a missing host, or requesting a graceful exit of the update-spawned client before reopening via the unified entry (without force-killing if refused or timed out).
- **Startup Colors & Tray Restore**: Startup colors apply as soon as the local CDP connection attaches (the earlier native splash frame is drawn by Codex). When Codex stays in the system tray, clicking the taskbar entry restores the existing main window, input focus, active chat, and wallpaper.

### Check wallpaper health on demand

Open **Adaptation & Management → Health check → Check status**. The panel lists issues first. Expand the details to inspect window rendering, frame rates, audio, file references and the startup version. Return to the foreground or play music if a sample is pending. A check never switches wallpapers, installs an update or starts the client.

Use the suggested action to reload the current window's wallpaper, reconnect audio, rescan surfaces or locate an original file. The panel checks the affected item again. If recovery is still unconfirmed, check again later. The copy button includes diagnostic results, counts and versions without private paths, window identifiers or chat content. If the host is offline, follow the steps below and then check the host and window results again.

### Manual Recovery When Wallpaper Disappears

1. **Reload or reattach to the running window**: Click **一键恢复** (*Quick Recover*) in the wallpaper panel's title bar to reload wallpaper and audio. If the host is offline, double-click `Repair.cmd` in your wallpaper data directory (default `%LOCALAPPDATA%\CodexWallpaperBridge\Repair.cmd`).
2. **Graceful exit & reopen**: If the running window was launched without debugging enabled and cannot be attached, save your work, **exit Codex normally**, and reopen it via the wallpaper shortcut or run `Repair.cmd --reopen`.
3. **Windows login startup bypass**: Official Codex login startup can launch before the wallpaper entry. Enable login startup in the EXE setup wizard or run `./Install.cmd -LoginStartup enable` in an extracted release (original startup state is backed up and reversible via `-LoginStartup disable`); see [Login Startup](docs/LOGIN-STARTUP.zh-CN.md) and [Manual Recovery](docs/INSTALL.zh-CN.md#更新后壁纸消失手动恢复).

## Documentation

- **Setup & Maintenance**: [Installation & Configuration Guide](docs/INSTALL.zh-CN.md) · [Configuration Reference](docs/CONFIGURATION.md) · [Backup, Restore & Uninstall](docs/MAINTENANCE.zh-CN.md) · [Post-Update Reconnect](docs/AFTER-UPDATE-RECONNECT.zh-CN.md) · [Login Startup](docs/LOGIN-STARTUP.zh-CN.md)
- **Renderers & Media**: [WebGL Scenes](docs/WEBWALLGL.md) · [Realtime & Hardware Capture](docs/REALTIME.md) · [Headless Chromium Web](docs/BROWSER-WEB-20261027.zh-CN.md) · [System Media Sync](docs/SYSTEM-MEDIA.md) · [Large Media Scope](docs/LARGE-MEDIA-20261027.zh-CN.md)
- **Architecture & Policies**: [Surface Adaptation Policy](docs/SURFACE_POLICY.md) · [Privacy](PRIVACY.md) · [Security](SECURITY.md) · [Third-Party Notices](THIRD_PARTY_NOTICES.md)

## Development

See the [Surface Policy](docs/SURFACE_POLICY.md) for material ownership, local style updates, and regression checks.

```text
src/        Host, local actions, Shadow DOM panel, UI styling, discovery, and conversion
windows/    Unified launcher C# source, setup/build scripts, and native pickers
vendor/     Minimal vendored third-party source with original licenses
test/       Synthetic unit, regression, and isolated integration tests
tools/      Release allowlist, manifest generator, installer builder, and privacy checks
docs/       Configuration, renderer specifications, validation, and release guides
```

When running directly from source, prepare dependencies and renderer assets first, then run `windows/Build-Launcher.ps1` and `windows/Prepare-TaskbarEntry.ps1` (rebuild direct-checkout launchers if the repository path moves). The unified entry records the active loopback debugging port (preferring `9335`, with fallback `9336`–`9354`) in `cdp-endpoint.json` / `runtime-status.json` inside the data directory; for manual host diagnostics against a fallback port, pass `node src/video-cdp-host.mjs --cdp-port <port>` (`npm start` uses only the default `9335` and never attaches to an ordinary non-debug client). Do not expose the debugging port to a network or start a second host alongside the unified entry.

To spawn an unrelated long-running external app from a debug-enabled client without leaking inherited listening handles, use `windows/Start-ExternalApp.ps1 -FilePath <absolute-exe-path>` (exits immediately after launch; see [Endpoint Recovery](docs/ENDPOINT-RECOVERY-20261104.zh-CN.md)).

```powershell
npm test
npm run check:privacy
# Optional: requires local Chrome/Chromium + FFmpeg on an isolated synthetic page
npm run test:integration
```

Tests run exclusively against synthetic fixtures and temporary isolated browser profiles, never attaching to a real Codex session or copying user account data.

## License and Acknowledgements

Original code is licensed under [LICENSE](LICENSE) (MIT); upstream attributions and licenses are documented in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Third-party wallpapers and proprietary client software are excluded from the code license. OpenAI, Codex, Steam, and Wallpaper Engine names belong to their respective owners, and no official affiliation is implied.
