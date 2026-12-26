function Get-WallpaperDataRoot {
  $configured = $env:CODEX_WALLPAPER_DATA_DIR
  if ($configured -and -not [IO.Path]::IsPathFullyQualified($configured)) { throw 'CODEX_WALLPAPER_DATA_DIR must be absolute' }
  $dataRoot = if ($configured) { $configured } else { Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'CodexWallpaperBridge' }
  [void](New-Item -ItemType Directory -Path $dataRoot -Force -ErrorAction Stop)
  return $dataRoot
}
function Get-WallpaperNode {
  if ($env:CODEX_WALLPAPER_NODE) { $nodePath = $env:CODEX_WALLPAPER_NODE } else { $nodePath = (Get-Command node.exe -ErrorAction Stop).Source }
  if (-not (Test-Path -LiteralPath $nodePath -PathType Leaf)) { throw 'Node.js not found' }
  return [IO.Path]::GetFullPath($nodePath)
}
function Get-WallpaperLauncherDirectory([string]$Root,[string]$WindowsDirectory=$PSScriptRoot) {
  $source=Split-Path -Parent $WindowsDirectory
  $release=Split-Path -Leaf $source
  if($release -cmatch '^release-[a-f0-9]{16}$' -and $source -ieq (Join-Path $Root "versions/$release")){
    $folder=Join-Path $Root "launchers/$release"
    if(Test-Path -LiteralPath $folder -PathType Container){return $folder}
  }
  return $Root
}
function Import-WallpaperOptionalRuntimes([string]$Root) {
  $file=Join-Path (Get-WallpaperLauncherDirectory $Root) 'launcher-runtime.json'
  if(-not (Test-Path -LiteralPath $file -PathType Leaf)){return}
  $record=Get-Content -LiteralPath $file -Raw -ErrorAction Stop | ConvertFrom-Json
  foreach($item in @(@{key='ffmpeg';variable='CODEX_WALLPAPER_FFMPEG'},@{key='uv';variable='CODEX_WALLPAPER_UV'})){
    if([Environment]::GetEnvironmentVariable($item.variable,'Process')){continue}
    $property=$record.PSObject.Properties[$item.key]
    if($property -and [IO.Path]::IsPathFullyQualified([string]$property.Value) -and (Test-Path -LiteralPath ([string]$property.Value) -PathType Leaf)){
      [Environment]::SetEnvironmentVariable($item.variable,[string]$property.Value,'Process')
    }
  }
}

function Get-WallpaperLauncherRuntime {
  $buildPowerShell=(Get-Process -Id $PID -ErrorAction Stop).Path
  if($PSVersionTable.PSVersion.Major -lt 7 -or [IO.Path]::GetFileName($buildPowerShell) -ine 'pwsh.exe'){throw 'Build using PowerShell 7 so its actual runtime path can be recorded.'}
  if($env:CODEX_WALLPAPER_PWSH -and (Test-Path -LiteralPath $env:CODEX_WALLPAPER_PWSH -PathType Leaf)){
    $buildPowerShell=[IO.Path]::GetFullPath($env:CODEX_WALLPAPER_PWSH)
  }
  $buildRuntime=[ordered]@{schemaVersion=1;powerShell=$buildPowerShell;node=(Get-WallpaperNode)}
  foreach($optional in @(@{key='ffmpeg';value=$env:CODEX_WALLPAPER_FFMPEG},@{key='uv';value=$env:CODEX_WALLPAPER_UV})){
    if($optional.value){if(-not (Test-Path -LiteralPath $optional.value -PathType Leaf)){throw ('Optional executable not found: '+$optional.key)};$buildRuntime[$optional.key]=[IO.Path]::GetFullPath($optional.value)}
  }
  return $buildRuntime
}
