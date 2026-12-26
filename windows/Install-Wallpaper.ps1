[CmdletBinding()]
param([string]$DataDirectory,[ValidatePattern('^[a-f0-9]{32}$')][string]$SetupId,[switch]$CompleteSetup,[switch]$CheckOnly,[switch]$SkipDependencyInstall,[switch]$SkipPreparation,[switch]$NoShortcuts,
  [ValidateSet('ask','separate','replace','none')][string]$ShortcutMode='ask',
  [ValidateSet('ask','enable','keep','disable')][string]$UpdateReconnect='ask',
  [ValidateSet('enable','keep','disable')][string]$LoginStartup='keep',
  [switch]$NonInteractive,[switch]$NoPause,[switch]$InstallVideoTools,[switch]$InstallNativeCapture,
  [ValidatePattern('^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$')][string]$PanelUpdateId)
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'InstallSupport.ps1')
$installSourceRoot=Split-Path -Parent $PSScriptRoot
$installDataRoot=if($DataDirectory){$DataDirectory}elseif($env:CODEX_WALLPAPER_DATA_DIR){$env:CODEX_WALLPAPER_DATA_DIR}else{Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'CodexWallpaperBridge'}
$installMutex=$null;$installLockOwned=$false;$prepareComponent=$null
try{
  if(-not $CheckOnly){
    $installMutex=[Threading.Mutex]::new($false,'Local\CodexWallpaperBridge.Install')
    try{$installLockOwned=$installMutex.WaitOne(0)}catch [Threading.AbandonedMutexException]{$installLockOwned=$true}
    if(-not $installLockOwned){throw 'Another wallpaper installation is running. Finish or close it before trying again.'}
  }
  if(-not [Environment]::Is64BitOperatingSystem -or $env:OS -ne 'Windows_NT'){throw 'Windows x64 is required.'}
  if($env:PROCESSOR_ARCHITECTURE -ne 'AMD64' -and $env:PROCESSOR_ARCHITEW6432 -ne 'AMD64'){throw 'This launcher targets Windows x64.'}
  if(-not [IO.Path]::IsPathRooted($installDataRoot) -or $installDataRoot -match '^[A-Za-z]:[^\\/]'){throw 'DataDirectory must be absolute.'}
  $installDataRoot=[IO.Path]::TrimEndingDirectorySeparator([IO.Path]::GetFullPath($installDataRoot))
  # Discover only; do not activate, close or change the official client.
  . (Join-Path $installSourceRoot 'vendor/codex-dynamic-skin/scripts/common-windows.ps1')
  . (Join-Path $PSScriptRoot 'LaunchPolicy.ps1')
  $installCodex=Get-WallpaperRegisteredCodex
  . (Join-Path $PSScriptRoot 'InstallActivation.ps1')
  if($CompleteSetup){
    if(-not $SetupId -or $CheckOnly){throw 'Missing setup transaction ID.'}
    Complete-WallpaperInstallation $installDataRoot $SetupId (Get-WallpaperInstallDependency 'node') (Get-Process -Id $PID).Path $installCodex
    exit 0
  }
  $installPolicyPath=Join-Path $installDataRoot 'installation.json';$installPrevious=$null
  if(Test-Path -LiteralPath $installPolicyPath){$installPrevious=Get-Content -LiteralPath $installPolicyPath -Raw -ErrorAction Stop|ConvertFrom-Json}
  if($NoShortcuts){$ShortcutMode='none'}
  $installChoices=Resolve-WallpaperInstallChoices -ShortcutMode $ShortcutMode -UpdateReconnect $UpdateReconnect -Existing $installPrevious -NonInteractive:($NonInteractive -or $CheckOnly)
  . (Join-Path $PSScriptRoot 'Runtime.ps1')
  Import-WallpaperOptionalRuntimes -Root $installDataRoot
  $previousStatusPath=Join-Path $installDataRoot 'install-status.json'
  $previousStatus=if(Test-Path -LiteralPath $previousStatusPath){Get-Content -LiteralPath $previousStatusPath -Raw -ErrorAction Stop|ConvertFrom-Json}
  $legacyCapture=$installPrevious -and $null -eq $installPrevious.nativeCapture -and $previousStatus.preparationSkipped -eq $false
  $videoTools=$InstallVideoTools -or $installPrevious.videoTools -eq $true
  $nativeCapture=$InstallNativeCapture -or $installPrevious.nativeCapture -eq $true -or $legacyCapture
  $installSpecs=@(
    @{name='pwsh';package='Microsoft.PowerShell'},
    @{name='node';package='OpenJS.NodeJS.LTS'},
    @{name='ffmpeg';package='Gyan.FFmpeg';optional=(-not $videoTools)},
    @{name='uv';package='astral-sh.uv';optional=(-not $nativeCapture)}
  )
  $installResolved=@{};$installMissing=@()
  foreach($spec in $installSpecs){
    $executable=$null
    try{$executable=Get-WallpaperInstallDependency $spec.name}
    catch{if(-not $spec.optional){throw};Write-Warning $_.Exception.Message}
    if($executable){$installResolved[$spec.name]=$executable}
    elseif(-not $spec.optional){$installMissing+=$spec}
  }
  if($CheckOnly){
    [ordered]@{checkOnly=$true;codex="$($installCodex.Version)";dataDirectory=$installDataRoot;dependencies=$installResolved;missing=@($installMissing|ForEach-Object package);choices=$installChoices;loginStartup=$LoginStartup;willStartClient=$false} | ConvertTo-Json -Depth 4
    if($installMissing.Count){exit 2};exit 0
  }
  if($installMissing.Count -and ($SkipDependencyInstall -or $PanelUpdateId)){throw ('Missing dependencies: '+(($installMissing|ForEach-Object package)-join ', '))}
  if($installMissing.Count){
    $installWinget=Get-Command winget.exe -ErrorAction SilentlyContinue
    if(-not $installWinget){throw 'WinGet is unavailable. Install App Installer from Microsoft Store, then run Install.cmd again. Manual commands: docs/INSTALL.zh-CN.md'}
    foreach($spec in $installMissing){
      Write-Host ('Installing '+$spec.package+' ...')
      & $installWinget.Source install --id $spec.package --exact --source winget --architecture x64 --silent --accept-package-agreements --accept-source-agreements --disable-interactivity
      if($LASTEXITCODE -ne 0){throw ('WinGet failed for '+$spec.package+' (exit '+$LASTEXITCODE+'). See docs/INSTALL.zh-CN.md.')}
      Update-WallpaperInstallPath
      $executable=Get-WallpaperInstallDependency $spec.name
      if(-not $executable){throw ('Cannot resolve '+$spec.name+' after installation. Set its CODEX_WALLPAPER executable override; see docs/INSTALL.zh-CN.md.')}
      $installResolved[$spec.name]=$executable
    }
  }
  $env:CODEX_WALLPAPER_DATA_DIR=$installDataRoot
  $env:CODEX_WALLPAPER_PWSH=$installResolved.pwsh;$env:CODEX_WALLPAPER_NODE=$installResolved.node
  $env:CODEX_WALLPAPER_FFMPEG=$installResolved.ffmpeg;$env:CODEX_WALLPAPER_UV=$installResolved.uv
  Write-Host 'Checking release files ...'
  & $installResolved.node (Join-Path $installSourceRoot 'tools/check-release.mjs')
  if($LASTEXITCODE -ne 0){throw 'Release file verification failed. Extract a clean copy and retry.'}
  if(-not $SkipPreparation){
    $prepareComponent='spectrum'
    Write-Host 'Preparing the stereo spectrum component ...'
    & $installResolved.node (Join-Path $installSourceRoot 'tools/prepare-media-bridge.mjs')
    if($LASTEXITCODE -ne 0){throw 'Stereo media preparation failed; check the connection and rerun Install.cmd.'}
    $prepareComponent=$null
  }
  $installCopy=& $installResolved.node (Join-Path $installSourceRoot 'tools/install-source.mjs') --data-dir $installDataRoot
  if($LASTEXITCODE -ne 0){throw 'Source installation failed; existing settings and versions were preserved.'}
  $installDirectory=($installCopy|ConvertFrom-Json).directory
  if(-not $SkipPreparation){
    $prepareComponent='gpu'
    Write-Host 'Preparing GPU scene runtime ...'
    & $installResolved.node (Join-Path $installDirectory 'tools/prepare-webwallgl.mjs')
    if($LASTEXITCODE -ne 0){throw 'GPU runtime download failed; rerun Install.cmd when the network is available.'}
    if($nativeCapture){
      $prepareComponent='capture'
      Write-Host 'Preparing native capture (Python 3.12 and locked dependencies) ...'
      & $installResolved.pwsh -NoProfile -ExecutionPolicy Bypass -File (Join-Path $installDirectory 'windows/Prepare-Realtime.ps1')
      if($LASTEXITCODE -ne 0){throw 'Native capture preparation failed. See the capture error above.'}
    }
    $prepareComponent=$null
  }
  Write-Host 'Building the unified entry ...'
  $installEntry=Join-Path $installDataRoot 'CodexEntry.exe'
  $installPolicy=[ordered]@{schemaVersion=1;shortcutMode=$installChoices.shortcutMode;updateReconnect=$installChoices.updateReconnect;videoTools=[bool]$videoTools;nativeCapture=[bool]$nativeCapture}
  $status=[ordered]@{installed=$true;source=$installDirectory;videoTools=[bool]$installResolved.ffmpeg;nativeCapturePrepared=($nativeCapture -and -not $SkipPreparation);entry=$installEntry;dataDirectory=$installDataRoot;shortcutMode=$installChoices.shortcutMode;updateReconnect=$installChoices.updateReconnect;loginStartup=$LoginStartup;preparationSkipped=[bool]$SkipPreparation;clientStarted=$false}
  $transactionId=if($SetupId){$SetupId}else{[guid]::NewGuid().ToString('N')}
  $null=New-WallpaperInstallPlan $installDataRoot $installDirectory $transactionId $PanelUpdateId $installPolicy $status
  if($SetupId){Write-Host 'Entry prepared. Awaiting setup completion.';exit 0}
  Complete-WallpaperInstallation $installDataRoot $transactionId $installResolved.node $installResolved.pwsh $installCodex
  Write-Host ''
  Write-Host 'Installed. Save drafts, exit ordinary Codex normally, then open the selected wallpaper entry.' -ForegroundColor Green
  Write-Host ('Entry: '+$installEntry)
  Write-Host ('Data:  '+$installDataRoot)
  exit 0
}catch{
  $installError=$_
  if($PanelUpdateId -and $prepareComponent){
    try{[IO.File]::WriteAllText((Join-Path $installDataRoot ('updates/'+$PanelUpdateId+'/setup-failure-component')),$prepareComponent)}
    catch{Write-Warning 'Could not record the failed preparation step.'}
  }
  Write-Error $installError -ErrorAction Continue
  exit 1
}
finally{if($installLockOwned){$installMutex.ReleaseMutex()};if($installMutex){$installMutex.Dispose()}}
