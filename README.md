<div align="center">

# Codex Wallpaper Bridge

**为 Windows 版 Codex 桌面客户端添加静态与动态壁纸、Wallpaper Engine 场景及界面毛玻璃主题**

**正式版 v0.5.0** · Windows 10 / 11 x64 · MIT 许可 · [下载安装程序 Setup.exe](https://github.com/still12281/codex-wallpaper-bridge/releases/download/v0.5.0/CodexWallpaperBridge-0.5.0-Setup.exe) · [Release 页面](https://github.com/still12281/codex-wallpaper-bridge/releases/latest) · [更新记录](CHANGELOG.md) · [English](README.en.md)

[效果展示](#效果展示) · [核心能力](#核心能力) · [快速安装](#快速安装) · [首次使用](#首次使用) · [配置与渲染](#配置与渲染) · [更新与恢复](#更新与恢复) · [相关文档](#相关文档)

<br>

<img src="docs/images/01-overview.png" alt="真实桌面客户端中的空白新对话与壁纸" width="900">

<br>

<sub>独立社区开源项目 · 通过本机 Chromium 调试接口（127.0.0.1）接入客户端，非 OpenAI 官方插件</sub>

</div>

---

> **v0.5.0 更新速览**（完整变更见 [CHANGELOG.md](CHANGELOG.md)）
> - **外部原片直读**：兼容规格的本机图片与 MP4（含带音轨 MP4 静音播放）直接引用原路径，不重复复制文件到 `media/`；超规或不兼容编码按 `1280 / 24 FPS` 转码，配套已登记路径安全围栏、缺失原文件保底与轮播自动跳过、外部引用备份恢复。
> - **批量导入与库管理**：新增本机多选导入与壁纸库批量勾选（单次最多 100 项）、已保存壁纸搜索 / 分页 / 批量删除与一键清空，以及轮播待确认实时壁纸批量授权。
> - **多档画质与变体管理**：五标签控制面板支持 **2K（2560 / 30 FPS）** 与 **4K（3840×2160）** 显示档位，切换档位时按需重生成播放副本并清理旧变体，沿用实时壁纸首次运行确认机制。

## 效果展示

以下均为 **v0.4.1 真实 Codex 桌面端实拍**（仅截取空白新对话窗口，不含聊天记录或系统桌面）；完整采集说明见 [截图索引](docs/SCREENSHOTS.zh-CN.md)。

<table>
<tr>
<td width="50%" align="center">
<img src="docs/images/02-wallpapers.png" alt="我的壁纸标签页：Hero预览卡、快捷遮罩与三列已保存壁纸画廊" width="460"><br>
<sub><b>我的壁纸</b> · 五标签侧栏、Hero 预览卡与已保存壁纸画廊</sub>
</td>
<td width="50%" align="center">
<img src="docs/images/03-appearance.png" alt="外观与遮罩标签页：主题配色、玻璃质感、字体与视差" width="460"><br>
<sub><b>外观与遮罩</b> · 自动取色、毛玻璃质感、字体与视差</sub>
</td>
</tr>
<tr>
<td width="50%" align="center">
<img src="docs/images/04-playback.png" alt="画质与播放标签页：六档显示卡片、渲染方式与WebGL画质参数" width="460"><br>
<sub><b>画质与播放</b> · 六档显示卡片（含 2K / 4K）与渲染方式</sub>
</td>
<td width="50%" align="center">
<img src="docs/images/08-dark-theme.png" alt="深色主题下的外观控制面板与主界面" width="460"><br>
<sub><b>深色主题对比</b> · 深色界面下的毛玻璃与面板观感</sub>
</td>
</tr>
</table>

<details>
<summary><b>展开更多实拍</b>：音乐联动与光标特效、复选框轮播、适配与管理、窄面板自适应布局</summary>
<br>
<table>
<tr>
<td width="50%" align="center">
<img src="docs/images/05-effects-media.png" alt="系统音乐联动与光标特效" width="460"><br>
<sub><b>特效与联动</b> · 系统音乐联动与点击/拖尾特效</sub>
</td>
<td width="50%" align="center">
<img src="docs/images/06-effects-rotation.png" alt="复选框壁纸轮播列表与作者属性" width="460"><br>
<sub><b>壁纸轮播与属性</b> · 复选框轮播列表与壁纸作者属性</sub>
</td>
</tr>
<tr>
<td width="50%" align="center">
<img src="docs/images/07-advanced.png" alt="适配与管理" width="460"><br>
<sub><b>适配与管理</b> · 页面扫描、外观预设与版本更新</sub>
</td>
<td width="50%" align="center">
<img src="docs/images/09-narrow-panel.png" alt="窄面板响应式顶部5图标布局" width="460"><br>
<sub><b>窄面板自适应</b> · 缩放面板时的顶部 5 图标紧凑导航</sub>
</td>
</tr>
</table>
</details>

<sub>演示壁纸来源：<a href="https://steamcommunity.com/sharedfiles/filedetails/?id=3287715210">发光少女 4K动态壁纸</a>（Steam Workshop <code>3287715210</code>）。仓库不提供原壁纸文件；第三方壁纸与客户端品牌的权利归各自权利人，不随本项目代码许可重新授权。</sub>

## 核心能力

- **单一入口启动**：可新建 `Codex Wallpaper` 专用快捷方式，也可备份后替换原 Codex 快捷方式；同一入口同时启动客户端与壁纸宿主，无需额外常驻控制台或独立窗口。
- **客户端内一站式管理**：直接通过顶部菜单栏的「壁纸」打开内嵌可缩放面板，完成本地导入、Wallpaper Engine 库检索、缩略图预览、批量管理、画质调优与应用内更新。
- **按素材分流渲染与缓存复用**：兼容本地图片/MP4 直接引用原文件播放；WebGL 场景在沙箱内由 GPU 直接渲染，避免逐帧抓取开销，需要完整原引擎效果时可切换原版兼容或 AMD 硬件传帧；未变化素材、缩略图与场景缓存自动复用。
- **有界页面适配与可读性保护**：主界面、所属插件与嵌套页面按文档创建/加载事件接入统一样式，无后台轮询或持续 DOM 扫描；代码区与终端可保留原生底色，晚加载的独立组件可通过顶部/弹窗的 **扫描适配** 按钮、面板内的 **执行扫描** 或快捷键 **Ctrl+Alt+Shift+W** 一键补扫。

| 模块 | 支持内容 |
| --- | --- |
| **本地图片与视频** | 支持 JPG、PNG、WebP、GIF、MP4、WebM；兼容原片外部直读（免双份占用），支持单选与多选导入（单次最多 100 项） |
| **Wallpaper Engine 库** | 自动发现各磁盘工坊 / 内置 / 自建项目，支持名称或工坊 ID 检索、类型 / 分级 / 隐藏 / 导入状态筛选及最多 100 项批量保存 |
| **场景与网页渲染** | 沙箱 GPU 直绘（WebGL）、Wallpaper Engine 原版兼容、原版硬件传帧（AMD）及可选本地网页浏览器模式（试验） |
| **画质与播放控制** | 六档显示规格（含 2K `2560 / 30 FPS` 与 4K `3840×2160`）、自定义分辨率与帧率上限、失焦后台暂停、WebGL 画质与壁纸作者属性 |
| **界面外观与特效** | 壁纸自动取色、遮罩浓度、界面毛玻璃不透明度与模糊、背景亮度、字体与字号、视差、点击波纹与光标拖尾 |
| **库管理与本地维护** | 已保存壁纸搜索 / 分页 / 批量删除与清空、复选框壁纸轮播、外观预设 JSON 导入导出、完整库备份恢复与外部引用保留 |
| **系统音乐联动** | 可选当前播放歌曲信息、媒体控制，以及每秒 10 / 20 / 30（默认）/ 60 / 90 / 120 次的 WebGL 频谱音频响应 |

## 快速安装

**前置要求**：Windows 10 / 11 x64，已安装并登录官方 Microsoft Store 版 Codex，首次准备运行依赖需保持联网。

### 方式一：EXE 安装向导（推荐）

1. 下载 **[CodexWallpaperBridge-0.5.0-Setup.exe](https://github.com/still12281/codex-wallpaper-bridge/releases/download/v0.5.0/CodexWallpaperBridge-0.5.0-Setup.exe)**（附同目录 `.exe.sha256` 可核对完整性），双击启动简体中文 / 英文安装向导。
2. 确认程序目录（默认 `%LOCALAPPDATA%\Programs\CodexWallpaperBridge`）与壁纸数据目录（默认 `%LOCALAPPDATA%\CodexWallpaperBridge`）。从旧版 ZIP 升级时，将数据目录指向原壁纸库即可保留已有壁纸与配置。
3. 按需选择快捷方式模式、更新后自动恢复与开机登录启动，以及可选的本地媒体导入 / 原版采集组件，等待安装完成。
4. **保存当前工作并正常退出 Codex**，再从所选壁纸入口重新打开（安装器不会自动关闭正在运行的客户端）。后续可在 Windows「已安装的应用」中卸载程序，个人壁纸数据目录默认保留。

> **多账户电脑目录建议**：在共用电脑上请保持默认的 `%LOCALAPPDATA%` 目录，避免将数据目录放在非系统盘（如 `D:`、`E:`）时因 Windows 默认权限继承向其他本机账户开放写权限。

### 方式二：PowerShell 一键安装（可选）

打开 Windows PowerShell 或 PowerShell 7，执行：

```powershell
irm 'https://github.com/still12281/codex-wallpaper-bridge/releases/download/v0.5.0/install.ps1' | iex
```

脚本会自动下载固定版本 `v0.5.0` 归档、校验内置 SHA-256 摘要、解压并启动安装流程（无需预先安装 Git 或手动下载压缩包）。安装完成后同样保存工作、正常退出原 Codex，再从所选壁纸入口打开。

<details>
<summary><b>方式三：ZIP 手动部署与安装器行为说明</b></summary>

1. 从 [Releases](https://github.com/still12281/codex-wallpaper-bridge/releases) 下载固定版本的 `CodexWallpaperBridge-*.zip`（可配合 `.sha256` 校验），完整解压到本地文件夹后双击 **[`Install.cmd`](Install.cmd)**。
2. 选择 **1：新建 Codex Wallpaper 专用入口**（保留原快捷方式不变），或 **2：备份并替换已识别的原 Codex 快捷方式**（仅处理当前用户桌面/开始菜单中经路径或 Store 身份核验的 `.lnk`，不改写 Store 注册信息与任务栏固定数据；任务栏需手动重新固定新入口）。
3. 按提示选择是否启用更新后一次重连，等待依赖准备完成并出现绿色 **Installed** 提示（安装成功后解压目录可移走；ZIP 部署默认将数据与独立版本副本存放在 `%LOCALAPPDATA%\CodexWallpaperBridge`）。
4. 保存工作并正常退出原 Codex，从新入口启动。

标准安装会自动检测或通过 WinGet 准备 **PowerShell 7、Node.js 22+、WebWallGL 与双声道音频组件**，无需手动执行 `npm install` 或编辑配置文件。若系统提示找不到 WinGet，请先在 Microsoft Store 安装或更新 **App Installer（应用安装程序）**。

</details>

### 按需组件对照

| 使用场景 | 额外所需环境或组件 |
| --- | --- |
| 播放与导入本机图片 / 视频 | 标准安装；转换超规视频或提取缩略图时勾选安装器的「图片与视频导入」（FFmpeg / ffprobe） |
| 浏览 Wallpaper Engine 壁纸库 / 原版兼容采集 | Steam 版 Wallpaper Engine（安装后至少运行过一次）；原版采集勾选「Wallpaper Engine 原版采集」 |
| 本地网页浏览器模式（试验） | 本机已安装 Chrome 或 Edge |
| 系统音乐信息与音频频谱联动 | 标准安装已准备双声道组件，在面板「特效与联动 → 系统音乐联动」中手动开启 |

自定义安装盘、命令行参数、快捷方式还原与排错详见 **[完整安装指南](docs/INSTALL.zh-CN.md)** · [安全边界](SECURITY.md) · [隐私说明](PRIVACY.md)。

## 首次使用

1. **打开控制面板**：从壁纸入口启动 Codex，点击顶部菜单栏的 **壁纸**（面板支持任意边缘缩放、标题栏拖拽与双击最大化）。
2. **导入本机图片 / 视频**：在「我的壁纸」点击 **导入本地**，支持单选或多选文件（单次最多 100 项）。兼容图片与 MP4 直接引用原文件静音播放；超出当前档位规格或不兼容编码的素材会自动转码生成播放副本。
3. **搜索 Wallpaper Engine 或指定目录**：点击 **浏览壁纸库**，默认扫描所有磁盘已发现的 Wallpaper Engine 库；也可切换搜索类型为指定文件夹图片/视频，或改用 **自选文件夹** 定位项目目录。
4. **单项或批量入库**：点击卡片预览后可选 **导入当前项并应用** 或 **仅保存当前项**；勾选多张卡片（单次最多 100 项）可 **批量保存勾选项**，不打断当前背景，包含实时壁纸时可在弹窗中一并授予运行确认。
5. **切换与批量整理**：在「我的壁纸」点击已保存卡片查看预览，双击卡片或点击 **确定切换** 应用；点击 **批量管理** 可按名称搜索、分页浏览与批量删除（仅移除本项目记录与托管副本，绝不删除工坊或外部原文件）。

## 配置与渲染

日常配置均在面板内即时操作并保存，无需手动修改 JSON。

### 常用设置速查

| 想调整什么 | 面板位置与说明 |
| --- | --- |
| **清晰度与帧率** | 「画质与播放」选择六档显示规格（2K 最高 `2560 / 30 FPS`，4K 为 `3840×2160`），或展开「自定义播放规格与 WebGL 细节」（默认 `1280` 宽、`24 FPS`） |
| **切换渲染引擎** | 「画质与播放 → 渲染方式」切换 GPU 直绘（WebGL）、原版兼容、原版硬件传帧（AMD）或网页浏览器（试验） |
| **透明度与文字可读性** | 「外观与遮罩」调整遮罩浓度、界面玻璃不透明度与模糊、背景亮度、主题深浅、字体与字号 |
| **阅读模式** | 「外观与遮罩」中默认关闭。自动模式为长回复、代码和公式加强底色，可分别调节 Dot 收发气泡、输入框和菜单。按 `Ctrl+Alt+Shift+R` 临时加强当前窗口的阅读底色，再按一次恢复。临时状态不写入预设 |
| **单张壁纸偏好** | 在「外观与遮罩」选择「此壁纸单独设置」，可从预设开始。主题、遮罩、玻璃和阅读设置跟随当前壁纸，首页遮罩旁会标明范围。音频开关全局生效，WebGL 可单独保存频谱上限。恢复跟随全局会清除单张差异，保留各渲染版本的画质和帧率 |
| **代码区与内嵌页底色** | 「适配与管理」勾选保留代码与终端 / 内嵌网页原生底色，或点击 **执行扫描**（快捷键 **Ctrl+Alt+Shift+W**）补充适配新打开页面 |
| **壁纸自带参数** | 「特效与联动 → 当前壁纸的作者属性」调整场景开放的自定义开关、滑块与配色 |
| **视差与鼠标特效** | 「外观与遮罩」开启视差，「特效与联动」启用点击特效与光标拖尾（自动跟随壁纸主色） |
| **壁纸定时轮播** | 「特效与联动 → 壁纸轮播」设置切换间隔、顺序并勾选参与轮播的壁纸，支持批量授权待确认实时壁纸 |
| **系统音乐与频谱响应** | 「特效与联动 → 系统音乐联动」开启歌曲显示与 WebGL 频谱更新率（可选 10 / 20 / 30 / 60 / 90 / 120 次/秒，默认 30） |
| **外观预设与库清理** | 「适配与管理」保存、导入/导出外观预设 JSON，清理切换/转换缓存，或执行指定删除与 **清空全部** |
| **存储管理** | 在「适配与管理 → 存储管理」点 **查看占用**，按类别查看文件合计、硬链接去重后的大小和可回收的转换缓存估算。统计只读，当前和历史版本全部保留。详见[统计范围](docs/MAINTENANCE.zh-CN.md#存储管理) |

> 更高分辨率与帧率会相应增加 CPU / GPU 占用；视频档位不会凭空提升原片本身的清晰度或帧率。完整库备份、恢复与迁移见 [本地维护指南](docs/MAINTENANCE.zh-CN.md)。

### 渲染方式选型

| 素材类型 | 优先推荐方式 | 行为与取舍 |
| --- | --- | --- |
| **本地图片 / 视频** | 媒体直接播放 | 兼容原片按路径直读、大视频按文件流式读取，不将整段数 GB 文件装入内存；受限于本机解码能力与磁盘空间 |
| **Wallpaper Engine 场景** | GPU 直绘（WebGL） | 在隔离沙箱内直接调用 GPU 渲染，避免逐帧采集传输开销；复杂脚本或特殊着色器兼容性因素材而异 |
| **需完整原引擎效果的场景** | 原版硬件传帧（AMD）/ 原版兼容 | 调用本机已安装的 Wallpaper Engine 渲染；硬件传帧需支持 `gfxcapture` 与 `h264_amf` 的 FFmpeg、兼容 AMD 驱动及 WebCodecs，不可用时自动回退为同场景原版 JPEG 传帧 |
| **Wallpaper Engine 网页** | 原版兼容模式 | 保留原引擎网页渲染效果；存在画面采集开销与一定延迟 |
| **本地网页项目** | 网页浏览器（试验） | 使用本机受控无头 Chrome / Edge 加载项目相对资源与部分作者 API；失焦暂停时释放浏览器进程，恢复时重新加载 |

GPU 场景加载失败时会保留当前背景，不会白屏中断对话。打包场景资源、图片副本与单次读取预算详见 [大文件支持范围](docs/LARGE-MEDIA-20261027.zh-CN.md)，采集与硬件传帧细节见 [原版传帧说明](docs/REALTIME.md)。

## 更新与恢复

- **面板内检查与一键更新**：在「适配与管理 → 版本与更新」检查 GitHub 正式版（结果缓存 1 小时，可手动点「检查更新」刷新；有新版时顶部入口会提示「有更新」）。点击 **一键更新** 会下载并校验安装包，沿用现有数据目录、快捷方式与启动选项完成升级；保存工作并正常退出 Codex，再从壁纸入口重开即可启用新版。（若旧版 `v0.3.0` / `v0.3.1` 提示「更新执行器提前退出」，请手动运行一次上方 `Setup.exe` 安装包完成过渡。）
- **客户端更新自动恢复**：启用自动更新恢复后，后续 Windows 商店更新 Codex 时会按版本触发一次正常重连——连接正常则直接复用，缺少连接则在核验新版实例后请求正常退出并经统一入口重开；若关闭超时或被拒绝则保留当前窗口不强杀，详见 [更新恢复规则](docs/AFTER-UPDATE-RECONNECT.zh-CN.md)。
- **启动渲染与托盘唤回**：启动配色自 CDP 连接建立后立即生效（更早的原生启动窗体由 Codex 自身绘制）；客户端驻留系统托盘时，点击任务栏入口可直接唤回原主窗口并恢复输入焦点、会话与当前壁纸。

### 壁纸未生效或更新后消失的手动恢复

1. **重新加载或重连当前窗口**：客户端内仍能打开面板时，点击面板标题栏右上角的 **一键恢复**；若宿主离线或顶部没有「壁纸」按钮，双击壁纸数据目录下的 `Repair.cmd`（默认路径 `%LOCALAPPDATA%\CodexWallpaperBridge\Repair.cmd`）尝试重新接入当前窗口。
2. **正常退出重开**：若当前窗口以无调试参数启动无法直接附加，保存工作后通过菜单**正常退出 Codex**，再从壁纸快捷方式打开，或运行 `Repair.cmd --reopen`。
3. **开机自启动被官方入口抢先**：官方登录自启动任务会绕过壁纸入口。可在 EXE 安装向导中启用登录启动，或在已有安装目录执行 `./Install.cmd -LoginStartup enable`（会先备份原自启动状态，支持随时撤销），详见 [登录自启动说明](docs/LOGIN-STARTUP.zh-CN.md) 与 [手动恢复指南](docs/INSTALL.zh-CN.md#更新后壁纸消失手动恢复)。

## 相关文档

- **安装与维护**：[完整安装与配置指南](docs/INSTALL.zh-CN.md) · [配置项说明](docs/CONFIGURATION.md) · [本地备份、恢复与卸载](docs/MAINTENANCE.zh-CN.md) · [更新恢复规则](docs/AFTER-UPDATE-RECONNECT.zh-CN.md) · [登录自启动说明](docs/LOGIN-STARTUP.zh-CN.md)
- **渲染与专题**：[GPU 场景（WebWallGL）](docs/WEBWALLGL.md) · [原版兼容与硬件传帧](docs/REALTIME.md) · [网页浏览器模式](docs/BROWSER-WEB-20261027.zh-CN.md) · [系统音乐联动](docs/SYSTEM-MEDIA.md) · [大文件支持范围](docs/LARGE-MEDIA-20261027.zh-CN.md)
- **架构与合规**：[界面适配策略](docs/SURFACE_POLICY.md) · [隐私说明](PRIVACY.md) · [安全边界](SECURITY.md) · [第三方来源与许可](THIRD_PARTY_NOTICES.md)

## 开发

界面材质所有权、局部样式更新与对应回归检查见 [界面适配策略](docs/SURFACE_POLICY.md)。

直接从源码运行时，先准备依赖和渲染组件，再执行 `windows/Build-Launcher.ps1` 与 `windows/Prepare-TaskbarEntry.ps1`（一键安装器已包含这些步骤；源码目录移动后需重建直接构建的入口）。实际调试端口记录于数据目录的 `cdp-endpoint.json`；`npm start` 仅使用手动开发默认 loopback 端口 `9335`，使用后备端口时需向宿主显式传入实际端口。

若需从带调试连接的客户端代开其它长期运行的应用，可使用 `windows/Start-ExternalApp.ps1 -FilePath <绝对可执行文件路径>`，仅传递目标应用参数，避免监听句柄随普通子进程启动继承传播（启动后即退出，无常驻进程，详见 [句柄继承与端口恢复](docs/ENDPOINT-RECOVERY-20261104.zh-CN.md)）。

```powershell
npm test
npm run check:privacy
npm run test:integration # 可选，需要本机 Chrome/Chromium 与 FFmpeg
```

自动化测试使用合成素材与隔离浏览器页面，不读取真实聊天或账号配置，也不会自动连接正在运行的 Codex 会话。

## 许可与致谢

原创代码遵循 [LICENSE](LICENSE)（MIT），所含上游源码版权与许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。第三方壁纸素材、商业客户端软件及相关品牌名称归各自权利人所有，不属于本项目代码许可范围。
