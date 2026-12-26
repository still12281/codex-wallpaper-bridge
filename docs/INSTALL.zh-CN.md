# Windows 安装与配置

## 推荐：EXE 安装向导

适用于 Windows 10/11 x64。先安装并登录官方 Microsoft Store 版 Codex，下载并双击 [CodexWallpaperBridge-0.5.0-Setup.exe](https://github.com/still12281/codex-wallpaper-bridge/releases/download/v0.5.0/CodexWallpaperBridge-0.5.0-Setup.exe)。

1. 选择安装程序文件的位置，默认 `%LOCALAPPDATA%\Programs\CodexWallpaperBridge`。
2. 确认壁纸数据目录，默认 `%LOCALAPPDATA%\CodexWallpaperBridge`。向导优先沿用已有 EXE 安装记录，也会识别环境变量或现有壁纸快捷方式指向的数据目录。旧 ZIP 自选目录未被识别时，在此选择原目录。
3. 选择独立入口、备份替换原快捷方式或不创建快捷方式；更新恢复和登录启动默认沿用现有设置。
4. 保持联网，等待依赖与运行组件准备完成。安装结束后保存工作，正常退出 Codex，再从壁纸入口打开。

从新版 EXE 升级时再次运行安装向导，沿用原数据目录。 如果 v0.3.0 或 v0.3.1 的一键更新提示「更新执行器提前退出」，也使用上方安装包过渡一次。

从 v0.3.2 起，标准安装支持播放已有的图片和视频，包含 WebWallGL 场景和音乐联动。导入本地图片或视频可加装「图片与视频导入」；使用原版实时采集可加装「Wallpaper Engine 原版采集」。以后可重新运行同一安装器选择组件，用原数据目录继续安装。命令行安装可传入 `-InstallVideoTools` 或 `-InstallNativeCapture`。v0.3.1 的安装包采用完整依赖配置。

数据迁移使用壁纸库备份恢复工具；程序目录与数据目录必须分开。Windows“已安装的应用”提供卸载入口；卸载撤销经过归属核验的快捷方式、登录启动和更新任务，保留用户修改的集成及整个数据目录。依赖组件独立保留。

安装日志：`%LOCALAPPDATA%\CodexWallpaperBridge-setup.log`；卸载日志：`%LOCALAPPDATA%\CodexWallpaperBridge-uninstall.log`。这两项可能含本机路径，报告问题前请脱敏。

## 命令行一键部署

适用于 Windows 10/11 x64；先安装并登录官方 Microsoft Store 版 Codex。打开 PowerShell，执行：

```powershell
irm 'https://github.com/still12281/codex-wallpaper-bridge/releases/download/v0.5.0/install.ps1' | iex
```

命令下载固定版本引导脚本；脚本从同一 Release 下载 ZIP，按内置 SHA-256 校验后解压，再调用 `Install.cmd`。无需 Git、手动下载 ZIP 或先安装 PowerShell 7。依赖、快捷方式和更新重连选项与下面的双击安装一致；不会关闭或重启当前 Codex。

默认安装到 `%LOCALAPPDATA%\CodexWallpaperBridge`。想指定其它盘，可先在同一个 PowerShell 中设置 `$env:CODEX_WALLPAPER_DATA_DIR = 'D:\CodexWallpaperBridge'`，再执行上面的远程命令；升级时使用同一目录。下载及解压缓存留在终端显示的 `%TEMP%\CodexWallpaperBridge-install-*` 独立文件夹，成功后可自行删除；壁纸库不存放在此缓存中。

每条命令对应固定版本；升级时使用新版 README/Release 提供的命令。脚本或下载被网络拦截时，按下文手动下载，不需要关闭安全软件。希望先审阅脚本，可在 [Release](https://github.com/still12281/codex-wallpaper-bridge/releases/tag/v0.5.0) 下载 `install.ps1` 和对应 `.sha256`；脚本的 `-CheckOnly` 选项只下载校验并检查安装条件，不执行安装。

## ZIP 手动部署

1. 安装官方 Microsoft Store 版 Codex，正常打开一次并登录。
2. 从仓库 [Releases](https://github.com/still12281/codex-wallpaper-bridge/releases) 下载固定版本的 `CodexWallpaperBridge-*.zip` 和对应 `.sha256`，解压到本地文件夹。不要在压缩包预览中直接运行。
3. 双击根目录的 **`Install.cmd`**。选择新建专用入口或替换原快捷方式，并选择是否启用更新后一次重连。保持联网，按 Windows 提示允许依赖安装。
4. 出现绿色 **Installed** 后，保存工作并正常退出原来的 Codex。若客户端仍在后台运行，从其退出菜单结束会话。
5. 专用模式打开 **Codex Wallpaper**；替换模式使用原名称的 Codex 入口。以后从所选入口启动带壁纸的 Codex，需要时将它固定到任务栏。

不需要安装 Git、手动执行 npm install 或配置环境变量。安装器不会替你安装/登录商业客户端，也不会关闭正在使用的 Codex。

安装器自动完成：

| 步骤 | 具体内容 |
| --- | --- |
| 检查客户端 | 识别当前用户已注册的官方 Codex 安装包 |
| 准备基础依赖 | 检测 PowerShell 7 和 Node.js 22+，必要时通过 WinGet 安装。识别可运行的 MSI 和 MSIX 安装 |
| 准备渲染组件 | 准备经过校验的 WebWallGL 与双声道组件。选择原版采集时加装 uv、Python 3.12 和锁定的采集依赖 |
| 安装程序 | 按发布清单校验并复制到数据目录的独立版本子目录 |
| 生成入口 | 使用已安装 Codex 的官方图标，按选择新建专用入口或备份后替换已识别的原快捷方式 |
| 保留用户数据 | 保留已有壁纸库、设置和旧版本；安装不启动/关闭 Codex，只在明确选择启用时安装更新事件任务，无自有常驻监控 |

首次安装需要下载依赖，耗时取决于网络。依赖安装使用 [WinGet 标准安装命令](https://learn.microsoft.com/en-us/windows/package-manager/winget/install)，会接受指定依赖及软件源的安装协议；需要提升权限的系统安装步骤会请求管理员授权。

## 快捷方式怎么选

| 模式 | 行为 |
| --- | --- |
| `separate` / 安装时选 1 | 创建桌面与开始菜单的 Codex Wallpaper，原入口保持原样；以后启动也不自动替换原快捷方式 |
| `replace` / 安装时选 2 | 备份并替换当前用户桌面/开始菜单中已识别的 Codex/ChatGPT `.lnk`，保留名称；没有可替换文件时创建桌面 Codex |
| `none` | 只生成数据目录里的 CodexEntry.exe / Codex.lnk，保留所有外部快捷方式 |

识别使用官方包路径或准确的 Store 应用身份，不会仅凭文件名替换其它软件，也不丢弃自定义文件/深链参数。Store 自身的注册入口、其它用户/公共桌面入口与任务栏固定数据不直接改写；任务栏请手动取消旧固定项后固定新的壁纸入口。已保存的模式会用于后续启动和升级。

从替换模式改选专用模式时，安装器先按备份恢复未被你另行修改的原快捷方式，再创建专用入口。

### 恢复被替换的原快捷方式

在 PowerShell 7 中运行以下命令；自定义安装时将 `$root` 改为自己的数据目录：

```powershell
$root = Join-Path $env:LOCALAPPDATA 'CodexWallpaperBridge'
$script = (Get-Content -LiteralPath (Join-Path $root 'launch-script.txt') -Raw).Trim()
& (Join-Path (Split-Path -Parent $script) 'Restore-Shortcuts.ps1') -Root $root
```

恢复前会核对原备份和当前快捷方式哈希；你后来改过的快捷方式会保留并提示，不直接覆盖。恢复同时关闭后续启动的自动替换。需要额外的壁纸入口时，再以 `-ShortcutMode separate` 运行安装器。

## 系统和可选软件

- **Windows 10/11 x64**，官方 Microsoft Store 版 Codex。
- **WinGet**：用于自动安装缺失依赖。若提示找不到 WinGet，在 Microsoft Store 安装或更新“应用安装程序 / App Installer”，再双击安装。
- **Wallpaper Engine**：浏览其壁纸库和使用“原版兼容”时需要；导入普通图片/视频不需要。先在 Steam 安装，并至少运行一次以完成初始化。
- **Chrome 或 Edge**：仅“网页浏览器（试验）”需要，使用本机已安装的浏览器。
- **GitHub CLI**：仅可选的系统音乐组件准备需要，基础安装不需要。

## 安装位置

默认数据目录：

```text
%LOCALAPPDATA%\CodexWallpaperBridge\
  CodexEntry.exe          一体启动入口
  Repair.cmd              手动恢复入口，不依赖自动更新任务
  Codex.lnk               带官方图标的快捷方式
  launcher-runtime.json   已检测到的依赖路径
  launch-script.txt       当前安装版本的位置
  install-transaction.json 安装步骤、原入口和候选入口
  launchers\release-...\  当前及历史版本的启动组件
  settings.json          首次运行后生成的壁纸库和设置
  media\                 本项目管理的壁纸副本
  engines\               GPU / 音乐组件
  capture-cache\         Python / 原版采集依赖缓存
  versions\release-...\  按发布清单区分的程序版本
```

程序会复制到安装目录。安装成功后，下载的 ZIP 和解压文件夹可以移走；不要移动正在使用的安装目录。升级时重新下载、解压并运行 `Install.cmd`，继续使用原数据目录。安装器保留旧版本，不自动清理你的数据。

安装器在独立目录校验并构建新版本。入口切换后先自检，失败时恢复上一个已核验的启动指针。若安装在更新快捷方式、登录启动或重连任务时中断，已通过自检的入口仍可用。请使用相同版本和原数据目录重新运行安装程序，核对原先选择的选项。安装器会保留手动修改过的快捷方式。遇到版本文件被修改的提示，请保留现场并备份修改，避免直接覆盖版本目录。

升级后保存工作、正常退出 Codex，再从壁纸入口重新打开，使新程序版本生效。安装器不会结束正在使用的客户端或旧宿主；同一 Windows 会话同时运行两个安装器时会明确停止后启动的那个。

## 更新后壁纸消失：手动恢复

1. **点击壁纸面板右上角的「一键恢复」。** 它会重新加载当前壁纸并重新连接系统音频。宿主离线时，双击数据目录的 `Repair.cmd` 补接。默认路径是 `%LOCALAPPDATA%\CodexWallpaperBridge\Repair.cmd`。
2. **窗口无法附加时，保存内容并正常退出 Codex。** 然后点击壁纸入口，或运行 `Repair.cmd --reopen` 并按提示重新打开。数据目录的 `CodexEntry.exe` 和 `Codex.lnk` 也可以直接打开。
3. **依赖或安装文件缺失时，用原数据目录重新安装。** 壁纸库和配置会保留。

错误可查看数据目录的 `entry-error.log`、`launch-status.json` 和 `video-error.log`。分享前隐藏个人路径和内容。

### 更换安装盘

在解压目录的 PowerShell 7 中运行：

```powershell
./windows/Install-Wallpaper.ps1 -DataDirectory 'D:\CodexWallpaperBridge'
```

这会安装到指定目录并生成指向它的快捷方式。后续升级仍传相同目录。已有安装的库迁移请使用[备份和恢复](MAINTENANCE.zh-CN.md)，不要直接覆盖其它安装的设置。

> **多账户电脑注意**：数据目录中同时存放 `CodexEntry.exe`、`launch-script.txt` 和已安装脚本。默认 `%LOCALAPPDATA%\CodexWallpaperBridge` 仅当前用户与管理员可写；而 Windows 非系统盘（如 `D:\`、`E:\`）根目录通常会向“已验证用户（Authenticated Users）”继承修改权限。**多账户共用电脑建议使用默认 `%LOCALAPPDATA%` 目录**；确需放在非系统盘时，请手动收紧目标目录写权限。

## 首次设置壁纸

1. 从安装时选择的壁纸入口打开客户端，点击顶部 **壁纸**。
2. 普通图片/视频：点击 **导入图片 / 视频**，选择文件；支持 JPG、PNG、WebP、GIF、MP4、WebM。
3. Wallpaper Engine：点击 **浏览壁纸库**。默认搜索已发现的壁纸库；未发现时，将范围改为 **自选文件夹**，选择包含 `project.json` 的项目目录或它的上级库目录。
4. 点击缩略图预览，选择 **导入当前项并应用**，或 **仅保存当前项**。勾选多张后可 **批量保存**，保持当前背景。
5. 在 **我的壁纸** 中浏览已保存的项目，点击 **确定切换** 才应用。

无需手写 JSON。分辨率、FPS、渲染方式、玻璃、字体、点击特效和轮播都在内嵌面板调整并保存。

| 使用目标 | 在面板中选择 |
| --- | --- |
| 常规使用 | 先用默认 1280 宽、24 FPS；按效果和占用调整 |
| 更清晰 | 选择 1920 / 2560 / 4K；4K 输出为 3840×2160 |
| 场景直接渲染 | GPU 场景（WebGL），在沙箱中运行场景 |
| 使用原引擎效果 | 原版兼容，需要 Wallpaper Engine |
| 自定义透明与阅读效果 | 玻璃、字体与特效；分别调整透明度、遮罩和亮度 |
| 自动切换 | 壁纸轮播，选择间隔、顺序和素材 |

视频按文件读取，支持几百 MB 或数 GB 的素材；准备播放副本仍需要磁盘空间。GPU 场景和图片有各自的资源预算，具体见[大文件说明](LARGE-MEDIA-20261027.zh-CN.md)。

## 可选：系统音乐和音频响应

默认安装会下载并校验双声道组件。歌曲信息和系统音频采集需在壁纸面板 **系统音乐联动** 中分别启用并保存。频谱支持每秒 10、20、30、60、90、120 次，默认 30。详见[音乐联动说明](SYSTEM-MEDIA.md)。

## 可选：登录自启动

官方 Codex 的自启动会绕过壁纸入口。alpha.2 起可在解压目录运行 `./Install.cmd -LoginStartup enable`，将登录启动显式交给壁纸一体入口；默认 `keep` 保持现有设置。已安装后的启用、只读检查、撤销与卸载顺序见[登录自启动说明](LOGIN-STARTUP.zh-CN.md)。配置保留当前客户端。

## 可选：更新后一次重连

安装时选 `y` 即可启用；无需再手动执行本节命令。每次从壁纸入口启动都会重新识别当前注册包。事件任务用于处理更新直接重开客户端、未经过壁纸入口的情况；在后续新版更新事件到达时执行一次正常关闭/重连流程，普通启动不触发此任务。失败后按上面的手动恢复流程处理。

在 PowerShell 7 中运行：

```powershell
$root = Join-Path $env:LOCALAPPDATA 'CodexWallpaperBridge'
$script = (Get-Content -LiteralPath (Join-Path $root 'launch-script.txt') -Raw).Trim()
& (Join-Path (Split-Path -Parent $script) 'Install-UpdateReconnect.ps1') -Root $root
```

自定义安装时将 `$root` 改为你的数据目录。这会注册更新事件任务，在后续新版更新时执行一次正常重连流程，完成后退出。移除时为同一命令加 `-Uninstall`。详见[更新重连说明](AFTER-UPDATE-RECONNECT.zh-CN.md)。

## 安装失败怎么处理

| 提示或现象 | 处理 |
| --- | --- |
| 官方 Codex 包未安装 | 先安装 Microsoft Store 官方版，运行并登录后重试 |
| 找不到 WinGet | 在 Microsoft Store 安装/更新 App Installer；或按下方命令手动准备依赖 |
| 网络下载失败 | 恢复网络后重新运行安装器；已有设置和旧版本会保留 |
| 发布文件校验失败 | 重新下载并解压到干净目录；不要在其中放个人文件或修改源码后直接安装 |
| 同名快捷方式指向其它程序或安装目录 | 重命名或自行移除旧的同名快捷方式后重试；安装器会保留无关入口，不直接覆盖 |
| 普通 Codex 正在运行 | 保存内容并正常退出，再打开 Codex Wallpaper；不用反复点击启动 |
| 找不到自装的 Node / PowerShell / FFmpeg / uv | 使用下方环境变量指定完整可执行文件路径，再运行安装器 |
| FFmpeg 检查失败 | 确认同一文件夹内同时有可运行的 `ffmpeg.exe` 和 `ffprobe.exe`；单独一个可执行文件不满足媒体导入需要 |
| 任务栏打开的仍是普通客户端 | 取消旧固定项，将安装器生成的 Codex Wallpaper 固定到任务栏 |
| Windows 阻止运行下载的脚本 | 核对下载来源和文件后，在文件属性中解除阻止；企业策略限制需由管理员处理 |

手动准备依赖（运行安装器也会自动执行这些安装）：

```powershell
winget install --id Microsoft.PowerShell --exact --source winget
winget install --id OpenJS.NodeJS.LTS --exact --source winget
winget install --id Gyan.FFmpeg --exact --source winget
winget install --id astral-sh.uv --exact --source winget
```

安装后重新打开终端，再运行 `Install.cmd`。若不使用 WinGet，可自行从各项目官网安装，随后在 PowerShell 7 中设置实际路径；以下路径为配置示例，需替换成你已安装的文件：

```powershell
$env:CODEX_WALLPAPER_PWSH = 'D:\Tools\PowerShell\7\pwsh.exe'
$env:CODEX_WALLPAPER_NODE = 'D:\Tools\nodejs\node.exe'
$env:CODEX_WALLPAPER_FFMPEG = 'D:\Tools\ffmpeg\bin\ffmpeg.exe'
$env:CODEX_WALLPAPER_UV = 'D:\Tools\uv\uv.exe'
./windows/Install-Wallpaper.ps1 -SkipDependencyInstall
```

安装器会记录这些路径，无需把它们永久加入系统 PATH。

## 高级命令

```powershell
# 只检查，不安装依赖、不创建快捷方式、不启动客户端
./windows/Install-Wallpaper.ps1 -CheckOnly

# 只使用已经安装的依赖，缺失即报错
./windows/Install-Wallpaper.ps1 -SkipDependencyInstall

# 不创建桌面/开始菜单入口，仍生成数据目录内的入口
./windows/Install-Wallpaper.ps1 -NoShortcuts

# 已自行准备渲染运行时的离线部署，跳过组件下载
./windows/Install-Wallpaper.ps1 -SkipDependencyInstall -SkipPreparation
```

`-CheckOnly` 缺少依赖时退出码为 2，安装失败为 1，成功为 0。`-SkipPreparation` 不会准备缺失的渲染组件，不适用于首次完整安装。

## 升级、备份与卸载

- **升级**：下载新版本并重新双击安装；自定义安装盘时继续传相同 `-DataDirectory`。
- **备份**：使用[本地维护](MAINTENANCE.zh-CN.md)中的完整库备份/恢复；外观预设 JSON 只保存外观。
- **停用**：正常退出 Codex 后，使用原来的官方入口启动。
- **EXE 卸载**：在 Windows“已安装的应用”中选择 Codex Wallpaper Bridge。卸载只移除安装程序管理的文件与经过归属核验的集成，保留数据目录与独立依赖。
- **ZIP 卸载**：先备份需要的内容；若用过替换模式，先恢复原快捷方式。移除自己安装的更新任务和壁纸登录启动，正常退出客户端，删除自己创建的壁纸快捷方式。数据目录由用户按需处理，Node、PowerShell、FFmpeg 和 uv 可继续供其它程序使用。

不要在 Issues 中上传整个数据目录、settings.json、账号 profile 或未经脱敏的日志。
