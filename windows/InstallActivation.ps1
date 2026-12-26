# Installation owns the install mutex. A plan is bound to one data root, payload and
# setup invocation. Only the pointer selects the active entry and its runtime.
function Write-WallpaperInstallFile([string]$Path,[byte[]]$Bytes) {
  $next=$Path+'.'+[guid]::NewGuid().ToString('N')+'.next'
  $stream=[IO.File]::Open($next,'CreateNew','Write','None')
  try{$stream.Write($Bytes,0,$Bytes.Length);$stream.Flush($true)}finally{$stream.Dispose()}
  [IO.File]::Move($next,$Path,$true)
}
function Write-WallpaperInstallText([string]$Path,[string]$Value) {
  Write-WallpaperInstallFile $Path ([Text.Encoding]::UTF8.GetBytes($Value))
}
function Get-WallpaperInstallHash([string]$Path) {
  if((Get-Item -LiteralPath $Path -Force -ErrorAction Stop).Attributes -band [IO.FileAttributes]::ReparsePoint){throw "Linked installation file preserved: $Path"}
  (Get-FileHash -LiteralPath $Path -Algorithm SHA256 -ErrorAction Stop).Hash.ToLowerInvariant()
}
function Get-WallpaperInstallPointer([string]$Root) {
  $path=Join-Path $Root 'launch-script.txt'
  if(Test-Path -LiteralPath $path){return [IO.File]::ReadAllText($path).Trim()}
  return ''
}
function Set-WallpaperInstallPhase($Plan,[string]$Phase) {
  $Plan.phase=$Phase
  Write-WallpaperInstallText (Join-Path $Plan.root 'install-transaction.json') ($Plan|ConvertTo-Json -Depth 6)
}
function Assert-WallpaperInstallSource([string]$Root,[string]$Script,[string]$Node) {
  $directory=Split-Path -Parent (Split-Path -Parent $Script)
  $release=Split-Path -Leaf $directory
  if($release -cnotmatch '^release-[0-9a-f]{16}$' -or $Script -ine (Join-Path $Root "versions/$release/windows/Start-CodexWallpaper.ps1")){
    throw 'Unknown previous launcher path. The existing installation was preserved.'
  }
  $null=& $Node (Join-Path $PSScriptRoot '../tools/install-source.mjs') --verify-installed $directory
  if($LASTEXITCODE -ne 0){throw 'Installed version failed verification. The entry was preserved.'}
}
function Get-WallpaperBundleHashes([string]$Folder) {
  $hashes=[ordered]@{}
  foreach($file in 'EntryRouter.exe','CodexEntry.exe','Align-Taskbar.exe','startup-support/StartupSupport.dll','startup-support/cache.json'){
    $hashes[$file]=Get-WallpaperInstallHash (Join-Path $Folder $file)
  }
  $hashes
}
function Assert-WallpaperBundle([string]$Folder,$Expected) {
  if((Get-Item -LiteralPath $Folder -Force -ErrorAction Stop).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked launcher directory preserved.'}
  $actual=Get-WallpaperBundleHashes $Folder
  foreach($name in $actual.Keys){if($Expected.$name -cne $actual[$name]){throw "Changed launcher component preserved: $name"}}
}
function New-WallpaperInstallPlan {
  param([string]$Root,[string]$Source,[string]$Id,[string]$UpdateId,$Policy,$Status)
  $candidate=Join-Path $Source 'windows/Start-CodexWallpaper.ps1'
  $previous=Get-WallpaperInstallPointer $Root
  $release=Split-Path -Leaf $Source
  $parent=[IO.Directory]::CreateDirectory((Join-Path $Root 'launchers')).FullName
  if((Get-Item -LiteralPath $parent -Force).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Linked launcher directory preserved.'}
  $bundle=Join-Path $parent $release
  $runtime=Get-WallpaperLauncherRuntime | ConvertTo-Json
  $journal=Join-Path $Root 'install-transaction.json'
  $phase='prepared'
  $previousRuntime=$null
  if(Test-Path -LiteralPath $journal){
    $interrupted=Get-Content -LiteralPath $journal -Raw -ErrorAction Stop|ConvertFrom-Json
    if($interrupted.root -ieq $Root -and $previous -ieq $interrupted.candidate){
      # A fresh setup may itself stop before finalization. Carry the unverified
      # state across every retry, including the original rollback target.
      if($interrupted.phase -in @('activating','checking')){
        if($previous -ine $candidate){throw 'Resume the interrupted version before installing a different release.'}
        $previous=$interrupted.previous
        $previousRuntime=$interrupted.previousRuntime
        $phase='checking'
      }
      elseif($previous -ieq $candidate -and $interrupted.phase -in @('activated','shortcuts','reconnect','login','integrated')){
        $phase='activated'
      }
      if($phase -ne 'prepared' -and -not $UpdateId -and $interrupted.panelUpdateId){
        $UpdateId=$interrupted.panelUpdateId
      }
    }
  }
  if(Test-Path -LiteralPath $bundle){
    $hashes=Get-Content -LiteralPath (Join-Path $bundle 'build.json') -Raw -ErrorAction Stop|ConvertFrom-Json
    Assert-WallpaperBundle $bundle $hashes
  }else{
    $stage=Join-Path $parent ('.building-'+$Id)
    if(Test-Path -LiteralPath $stage){throw 'Installation build ID is already in use.'}
    & $env:CODEX_WALLPAPER_PWSH -NoProfile -ExecutionPolicy Bypass -File (Join-Path $Source 'windows/Build-Launcher.ps1') -DeferLaunchScript -OutputDirectory $stage | Out-Host
    if($LASTEXITCODE -ne 0){throw 'Entry build failed; existing launcher preserved.'}
    $hashes=Get-WallpaperBundleHashes $stage
    Write-WallpaperInstallText (Join-Path $stage 'build.json') ($hashes|ConvertTo-Json)
    [IO.Directory]::Move($stage,$bundle)
  }
  $plan=[ordered]@{schemaVersion=1;id=$Id;root=$Root;previous=$previous;candidate=$candidate;panelUpdateId=$UpdateId
    manifest=Get-WallpaperInstallHash (Join-Path $Source 'release-manifest.json');hashes=$hashes;runtime=$runtime
    policy=$Policy;status=$Status;phase=$phase;previousRuntime=$previousRuntime}
  Set-WallpaperInstallPhase $plan $phase
  return $plan
}
function Publish-WallpaperRouter($Plan,[string]$Bundle) {
  $root=$Plan.root
  $entry=Join-Path $root 'CodexEntry.exe'
  $router=Join-Path $Bundle 'EntryRouter.exe'
  $previous=$Plan.previous
  $legacy=$oldBundle=$null
  $ownership=Join-Path $root 'launchers/router.json'
  $current=$null
  if($previous -and $previous -ine $Plan.candidate){
    $oldRelease=Split-Path -Leaf (Split-Path -Parent (Split-Path -Parent $previous))
    $oldBundle=Join-Path $root "launchers/$oldRelease"
    if(Test-Path -LiteralPath $oldBundle){
      Assert-WallpaperBundle $oldBundle (Get-Content -LiteralPath (Join-Path $oldBundle 'build.json') -Raw -ErrorAction Stop|ConvertFrom-Json)
    }else{
      # Older entries read the root pointer themselves. Keep the original managed
      # executable and exact script name available across the first router swap.
      $legacy=Join-Path $root 'launchers/legacy'
      if(-not (Test-Path -LiteralPath $legacy)){
        $stage=[IO.Directory]::CreateDirectory((Join-Path $root ('launchers/.legacy-'+[guid]::NewGuid()))).FullName
        [void][Reflection.AssemblyName]::GetAssemblyName($entry)
        [IO.File]::Copy($entry,(Join-Path $stage 'CodexEntry.exe'))
        Write-WallpaperInstallText (Join-Path $stage 'launch-script.txt') $previous
        [IO.Directory]::Move($stage,$legacy)
      }
      if((Get-WallpaperInstallPointer $legacy) -ine $previous){throw 'Previous entry backup belongs to another release.'}
    }
  }
  if(Test-Path -LiteralPath $entry){
    $current=Get-WallpaperInstallHash $entry
    if($current -ceq $Plan.hashes.'EntryRouter.exe'){return}
    $record=if(Test-Path -LiteralPath $ownership){Get-Content -LiteralPath $ownership -Raw -ErrorAction Stop|ConvertFrom-Json}
    $known=if($oldBundle -and (Test-Path -LiteralPath $oldBundle)){Join-Path $oldBundle 'EntryRouter.exe'}
           elseif($legacy){Join-Path $legacy 'CodexEntry.exe'}
    if($current -cnotin @($record.current,$record.previous) -and (-not $known -or (Get-WallpaperInstallHash $known) -cne $current)){throw 'Unrecognized fixed entry preserved.'}
  }
  if((Get-WallpaperInstallPointer $root) -in @($previous,$Plan.candidate)){
    Write-WallpaperInstallText $ownership (@{previous=$current;current=$Plan.hashes.'EntryRouter.exe'}|ConvertTo-Json)
    Write-WallpaperInstallFile $entry ([IO.File]::ReadAllBytes($router))
  }else{throw 'Launcher changed before publication.'}
}
function Invoke-WallpaperEntryCheck([string]$Root) {
  $info=[Diagnostics.ProcessStartInfo]::new((Join-Path $Root 'CodexEntry.exe'),'--check-runtime')
  $info.WorkingDirectory=$Root;$info.UseShellExecute=$false;$info.CreateNoWindow=$true;$info.WindowStyle='Hidden'
  foreach($name in 'CODEX_WALLPAPER_PWSH','CODEX_WALLPAPER_NODE'){[void]$info.Environment.Remove($name)}
  $process=[Diagnostics.Process]::Start($info)
  try{
    if(-not $process.WaitForExit(55000) -or $process.ExitCode -ne 0){throw 'Installed entry failed its runtime check.'}
    $result=Get-Content -LiteralPath (Join-Path $Root 'entry-runtime-check.json') -Raw -ErrorAction Stop|ConvertFrom-Json
    if($result.entryPid -ne $process.Id -or $result.script -ine (Get-WallpaperInstallPointer $Root) -or
      $result.inspectOnly -ne $true -or $result.exitCode -ne 0){throw 'Runtime check identity mismatch.'}
  }finally{$process.Dispose()}
}
function Switch-WallpaperInstallVersion($Plan,[string]$Node) {
  $root=$Plan.root
  $pointer=Join-Path $root 'launch-script.txt'
  $candidate=$Plan.candidate
  $previous=$Plan.previous
  $actual=Get-WallpaperInstallPointer $root
  if($actual -ine $previous -and $actual -ine $candidate){throw 'Another launcher is active. Stale installation preserved.'}
  Assert-WallpaperInstallSource $root $candidate $Node
  if($previous -and $previous -ine $candidate){Assert-WallpaperInstallSource $root $previous $Node}
  $source=Split-Path -Parent (Split-Path -Parent $candidate)
  $bundle=Join-Path $root ('launchers/'+(Split-Path -Leaf $source))
  Assert-WallpaperBundle $bundle $Plan.hashes
  Publish-WallpaperRouter $Plan $bundle
  $runtime=Join-Path $bundle 'launcher-runtime.json'
  if($previous -ieq $candidate -and -not $Plan.previousRuntime){
    $Plan.previousRuntime=[Convert]::ToBase64String([IO.File]::ReadAllBytes($runtime))
  }
  Set-WallpaperInstallPhase $Plan 'activating'
  if((Get-WallpaperInstallPointer $root) -ine $actual){throw 'Launcher changed during installation.'}
  Write-WallpaperInstallText $runtime $Plan.runtime
  if($actual -ine $candidate){Write-WallpaperInstallText $pointer $candidate}
  try{
    Set-WallpaperInstallPhase $Plan 'checking'
    Invoke-WallpaperEntryCheck $root
  }catch{
    if((Get-WallpaperInstallPointer $root) -ieq $candidate){
      if($previous -and $previous -ine $candidate){Write-WallpaperInstallText $pointer $previous}
      elseif($previous){Write-WallpaperInstallFile $runtime ([Convert]::FromBase64String($Plan.previousRuntime))}
      else{[IO.File]::Move($pointer,($pointer+'.'+[guid]::NewGuid().ToString('N')+'.failed'))}
      Set-WallpaperInstallPhase $Plan $(if($previous){'rolled-back'}else{'check-failed'})
    }
    throw
  }
  Set-WallpaperInstallPhase $Plan 'activated'
  # Compatibility files for standalone maintenance tools and older integrations.
  Write-WallpaperInstallText (Join-Path $root 'launcher-runtime.json') $Plan.runtime
  Write-WallpaperInstallFile (Join-Path $root 'Repair.cmd') ([IO.File]::ReadAllBytes((Join-Path $source 'Repair.cmd')))
}

function Complete-WallpaperInstallation([string]$Root,[string]$Id,[string]$Node,[string]$PowerShell,$Codex) {
  $plan=Get-Content -LiteralPath (Join-Path $Root 'install-transaction.json') -Raw -ErrorAction Stop|ConvertFrom-Json
  $manifest=[IO.File]::ReadAllText((Join-Path $PSScriptRoot '../release-manifest.json')).Replace("`r`n","`n")
  $expected=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($manifest))).ToLowerInvariant()
  if($plan.schemaVersion -ne 1 -or $plan.id -cne $Id -or $plan.root -ine $Root -or
    $plan.manifest -cne $expected){throw 'Stale setup transaction. The installed entry was preserved.'}
  $installDirectory=Join-Path $Root ('versions/release-'+$plan.manifest.Substring(0,16))
  if($plan.candidate -ine (Join-Path $installDirectory 'windows/Start-CodexWallpaper.ps1')){throw 'Invalid installation candidate.'}
  $installPolicy=$installChoices=$plan.policy
  $LoginStartup=$plan.status.loginStartup
  $installDataRoot=$env:CODEX_WALLPAPER_DATA_DIR=$Root
  $installResolved=@{pwsh=$PowerShell}
  $installCodex=$Codex
  $installPolicyPath=Join-Path $root 'installation.json'
  $installPrevious=if(Test-Path -LiteralPath $installPolicyPath){Get-Content -LiteralPath $installPolicyPath -Raw -ErrorAction Stop|ConvertFrom-Json}
  if($plan.panelUpdateId){
    if($plan.panelUpdateId -cnotmatch '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'){throw 'Invalid panel operation.'}
    $update=Join-Path $Root ('updates/'+$plan.panelUpdateId)
    $request=Get-Content -LiteralPath (Join-Path $update 'request.json') -Raw -ErrorAction Stop|ConvertFrom-Json
    $version=(Get-Content -LiteralPath (Join-Path $PSScriptRoot '../package.json') -Raw|ConvertFrom-Json).version
    if($request.id -cne $plan.panelUpdateId -or $request.dataDirectory -ine $Root -or
      $request.installer -ine (Join-Path $update "CodexWallpaperBridge-$version-Setup.exe")){throw 'Panel installation identity mismatch.'}
  }
  if($plan.phase -in @('integrated','complete')){
    # Receipt-only recovery must still describe the files actually installed.
    Assert-WallpaperInstallSource $Root $plan.candidate $Node
    $bundle=Join-Path $Root ('launchers/'+(Split-Path -Leaf $installDirectory))
    Assert-WallpaperBundle $bundle $plan.hashes
    $installed=Get-Content -LiteralPath (Join-Path $Root 'install-status.json') -Raw -ErrorAction Stop|ConvertFrom-Json
    if(-not $installed.installed -or $installed.source -ine $installDirectory -or
      (Get-WallpaperInstallHash (Join-Path $Root 'CodexEntry.exe')) -cne $plan.hashes.'EntryRouter.exe'){
      throw 'Installation changed before completion. The receipt was withheld.'
    }
  }else{
    Switch-WallpaperInstallVersion $plan $Node
    & $installResolved.pwsh -NoProfile -ExecutionPolicy Bypass -File (Join-Path $installDirectory 'windows/Prepare-TaskbarEntry.ps1')
    if($LASTEXITCODE -ne 0){throw 'Shortcut preparation failed; see the message above.'}
    $installEntry=Join-Path $installDataRoot 'CodexEntry.exe';$installLink=Join-Path $installDataRoot 'Codex.lnk'
    if($installChoices.shortcutMode -eq 'separate' -and $installPrevious.shortcutMode -eq 'replace'){
      $restored=@(& (Join-Path $installDirectory 'windows/Restore-Shortcuts.ps1') -Root $installDataRoot)
      if(@($restored|Where-Object error).Count){throw 'Could not restore all original shortcuts. Inspect Restore-Shortcuts.ps1 output before switching modes.'}
      if(@($restored|Where-Object reason -eq 'shortcut-modified-preserved').Count){Write-Warning 'User-modified shortcuts were preserved while switching to separate mode.'}
    }
    Write-WallpaperInstallText $installPolicyPath ($installPolicy|ConvertTo-Json)
    Set-WallpaperInstallPhase $plan 'shortcuts'
    if($installChoices.shortcutMode -eq 'separate'){
      $installDesktop=Join-Path ([Environment]::GetFolderPath('Desktop')) 'Codex Wallpaper.lnk'
      $installMenu=Join-Path ([Environment]::GetFolderPath('Programs')) 'Codex Wallpaper Bridge/Codex Wallpaper.lnk'
      Publish-WallpaperInstallShortcut $installLink $installDesktop $installEntry
      Publish-WallpaperInstallShortcut $installLink $installMenu $installEntry
    }
    elseif($installChoices.shortcutMode -eq 'replace'){
      . (Join-Path $installDirectory 'windows/StartupHealth.ps1')
      $replacement=Install-WallpaperReplacementShortcuts -Root $installDataRoot -CodexAppId $installCodex.AppUserModelId
      if($replacement.createdFallback){Write-Host 'No original or existing managed .lnk found. Created a desktop Codex shortcut; Store registration and taskbar pins remain unchanged.'}
    }
    Set-WallpaperInstallPhase $plan 'reconnect'
    if($installChoices.updateReconnect -in @('enable','disable')){
      $updateArguments=@('-NoProfile','-ExecutionPolicy','Bypass','-File',(Join-Path $installDirectory 'windows/Install-UpdateReconnect.ps1'),'-Root',$installDataRoot)
      if($installChoices.updateReconnect -eq 'disable'){$updateArguments+='-Uninstall'}
      & $installResolved.pwsh @updateArguments
      if($LASTEXITCODE -ne 0){throw 'Base installation completed, but the update-recovery task could not be changed. See docs/INSTALL.zh-CN.md.'}
    }
    Set-WallpaperInstallPhase $plan 'login'
    if($LoginStartup -ne 'keep'){
      & $installResolved.pwsh -NoProfile -ExecutionPolicy Bypass -File (Join-Path $installDirectory 'windows/Set-LoginStartup.ps1') -Root $installDataRoot -Mode $LoginStartup
      if($LASTEXITCODE -ne 0){throw 'Base installation completed, but login startup could not be changed. See docs/LOGIN-STARTUP.zh-CN.md.'}
    }
    Write-WallpaperInstallText (Join-Path $Root 'install-status.json') ($plan.status|ConvertTo-Json)
    Set-WallpaperInstallPhase $plan 'integrated'
  }
  if((Get-WallpaperInstallPointer $Root) -ine $plan.candidate){throw 'The launch pointer changed before completion.'}
  if($plan.panelUpdateId){Write-WallpaperInstallText (Join-Path $update 'setup-complete') $plan.panelUpdateId}
  Set-WallpaperInstallPhase $plan 'complete'
}
