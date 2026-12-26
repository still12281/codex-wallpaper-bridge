[CmdletBinding()]
param([switch]$NoIcon,[switch]$SupportOnly,[switch]$DeferLaunchScript,[string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Runtime.ps1')
$buildDataRoot = if($OutputDirectory){[IO.Directory]::CreateDirectory($OutputDirectory).FullName}else{Get-WallpaperDataRoot}
if($OutputDirectory -and -not $DeferLaunchScript){throw 'A staged build requires deferred activation.'}
$buildRepoRoot = Split-Path -Parent $PSScriptRoot
$buildCompiler = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
if (-not (Test-Path -LiteralPath $buildCompiler)) { throw '.NET Framework C# compiler not found' }
. (Join-Path $PSScriptRoot 'StartupSupport.ps1')
# Framework csc searches the working directory for references. A setup process
# launched beside pwsh.exe can otherwise pick up .NET Core facade assemblies.
Push-Location -LiteralPath (Split-Path -Parent $buildCompiler)
try{
Build-WallpaperStartupSupport -Root $buildDataRoot
if($SupportOnly){Write-Output "Built optional startup support in $buildDataRoot; entry/client unchanged.";return}
$buildArguments = @('/nologo','/target:winexe','/platform:x64','/reference:System.Web.Extensions.dll','/reference:System.Windows.Forms.dll',('/out:' + (Join-Path $buildDataRoot 'CodexEntry.exe')),(Join-Path $PSScriptRoot 'TaskbarIdentity.cs'))
if (-not $NoIcon) {
  . (Join-Path $buildRepoRoot 'vendor/codex-dynamic-skin/scripts/common-windows.ps1')
  . (Join-Path $PSScriptRoot 'LaunchPolicy.ps1')
  $buildCodex = Get-WallpaperRegisteredCodex
  . (Join-Path $PSScriptRoot 'Official-Icon.ps1')
  $buildIconPath = Join-Path $buildDataRoot 'Codex.ico'
  [void](Copy-WallpaperOfficialIcon $buildCodex $buildIconPath)
  $buildArguments += ('/win32icon:' + $buildIconPath)
}
$buildArguments += (Join-Path $PSScriptRoot 'CleanProcess.cs'),(Join-Path $PSScriptRoot 'ClientWindow.cs'),(Join-Path $PSScriptRoot 'TcpListeners.cs'),(Join-Path $PSScriptRoot 'CodexEntry.cs')
& $buildCompiler @buildArguments
if ($LASTEXITCODE -ne 0) { throw 'Launcher compilation failed' }
if($OutputDirectory){
  $routerArgs=@('/nologo','/target:winexe','/platform:x64','/reference:System.Windows.Forms.dll',('/out:'+(Join-Path $buildDataRoot 'EntryRouter.exe')),(Join-Path $PSScriptRoot 'EntryRouter.cs'))
  if(-not $NoIcon){$routerArgs+=('/win32icon:'+$buildIconPath)}
  & $buildCompiler @routerArgs
  if($LASTEXITCODE -ne 0){throw 'Entry router compilation failed'}
}
& $buildCompiler /nologo /target:exe /platform:x64 /reference:System.Web.Extensions.dll ('/out:' + (Join-Path $buildDataRoot 'Align-Taskbar.exe')) (Join-Path $PSScriptRoot 'TaskbarIdentity.cs') (Join-Path $PSScriptRoot 'ClientWindow.cs') (Join-Path $PSScriptRoot 'Align-Taskbar.cs')
if ($LASTEXITCODE -ne 0) { throw 'Taskbar helper compilation failed' }
Get-WallpaperLauncherRuntime | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $buildDataRoot 'launcher-runtime.json') -Encoding utf8 -ErrorAction Stop
if(-not $DeferLaunchScript){
  [IO.File]::WriteAllText((Join-Path $buildDataRoot 'launch-script.txt'),(Join-Path $PSScriptRoot 'Start-CodexWallpaper.ps1'),[Text.UTF8Encoding]::new($false))
}
Write-Output "Built launcher in $buildDataRoot. No shortcut was changed and no app was started."
}finally{Pop-Location}
