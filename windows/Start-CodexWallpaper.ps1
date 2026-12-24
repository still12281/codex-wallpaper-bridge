[CmdletBinding()]
param([switch]$RestartCurrent,[switch]$WaitForClientExit,[switch]$InspectOnly,[string]$TaskName,[switch]$AfterUpdate,[switch]$AttachOnly,[string]$WarmBinding,[string]$RestoreBinding,[switch]$UseAppAlias)

$ErrorActionPreference = 'Stop'
if($AfterUpdate -and ($RestartCurrent -or $WaitForClientExit -or $TaskName)){throw 'Automatic update mode cannot close clients or wait for their lifetime'}
if($AttachOnly -and ($RestartCurrent -or $WaitForClientExit -or $AfterUpdate -or $TaskName)){throw 'Attach-only recovery cannot close or launch clients'}
if($WarmBinding -and -not $AttachOnly){throw 'A warm binding is only valid for attach-only recovery'}
if($RestoreBinding -and ($AttachOnly -or $InspectOnly -or $RestartCurrent -or $WaitForClientExit -or $AfterUpdate -or $TaskName)){throw 'Window restore requires a standalone entry request'}
$boundOnly=$AttachOnly -or $RestoreBinding
$taskCodeRoot = Split-Path -Parent $PSScriptRoot
. (Join-Path $PSScriptRoot 'Runtime.ps1')
. (Join-Path $PSScriptRoot 'CleanProcess.ps1')
. (Join-Path $PSScriptRoot 'LaunchPolicy.ps1')
. (Join-Path $PSScriptRoot 'StartupHealth.ps1')
$taskRoot = Get-WallpaperDataRoot
Import-WallpaperOptionalRuntimes -Root $taskRoot
$taskNode = Get-WallpaperNode
. (Join-Path $taskCodeRoot 'vendor/codex-dynamic-skin/scripts/common-windows.ps1')
. (Join-Path $PSScriptRoot 'FastTcp.ps1')
$taskStatusPath = Join-Path $taskRoot 'launch-status.json'
$taskStatus = [ordered]@{launchId=[guid]::NewGuid().ToString();startedAt=[DateTimeOffset]::Now.ToString('o');phase='preparing';helperPid=$PID;sessionId=(Get-Process -Id $PID).SessionId;appFilesModified=$false;configModified=$false}
$taskStatus.helperStartedAtUtc=(Get-Process -Id $PID).StartTime.ToUniversalTime().ToString('o')
$taskStatus.lifecycle='one-shot-no-supervisor'
$taskPhaseClock=[Diagnostics.Stopwatch]::StartNew()
$taskStatus.phaseHistory=@()
$taskVerifiedRoot=$null
$taskHost=$null
$taskRootHandlePinned=$false
$taskRequest=$null
$taskPreserveVerifiedClient=$false
$taskBootstrapLock=[Threading.Mutex]::new($false,'Local\CodexWallpaperBridgeBootstrap')
$taskLockOwned=$false
try{$taskLockOwned=$taskBootstrapLock.WaitOne($(if($AttachOnly -or $AfterUpdate -or $InspectOnly){0}else{30000}))}catch [Threading.AbandonedMutexException]{$taskLockOwned=$true}
if(-not $taskLockOwned){$taskBootstrapLock.Dispose();if($AttachOnly -or $AfterUpdate){exit 0};exit 3}
$taskStatus.profileMode='official-default'

function Save-TaskPhase([string]$Phase) {
  $taskStatus.phase = $Phase
  $taskStatus.updatedAt = [DateTimeOffset]::Now.ToString('o')
  $taskStatus.phaseHistory=@($taskStatus.phaseHistory | Select-Object -Last 23)+@([ordered]@{phase=$Phase;at=$taskStatus.updatedAt;afterMs=[math]::Round($taskPhaseClock.Elapsed.TotalMilliseconds,1)})
  $taskTemp=$taskStatusPath+'.next'
  $taskStatus | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $taskTemp -Encoding utf8 -ErrorAction Stop
  # PowerShell can marshal $null to an empty backup path for File.Replace.
  # A same-directory overwrite move also handles both first and repeated starts.
  [IO.File]::Move($taskTemp,$taskStatusPath,$true)
  Save-WallpaperStartupHealth -Root $taskRoot -Status $taskStatus
}
function Get-TaskSnapshot([switch]$WaitForTransientExit) {
  @(Get-WallpaperCodexProcesses -WaitForTransientExit:$WaitForTransientExit | ForEach-Object {
    [pscustomobject]@{Id=[int]$_.ProcessId;Parent=[int]$_.ParentProcessId;Created=$_.CreationDate.ToUniversalTime().Ticks;Path="$($_.ExecutablePath)";IsMain=("$($_.CommandLine)" -notmatch '--type=|--monitor-self')}
  })
}
function Get-TaskMatchingProcess($Snapshot) {
  try {
    $taskCandidate = Get-CimInstance Win32_Process -Filter "ProcessId = $([int]$Snapshot.Id)" -ErrorAction Stop
    if ($taskCandidate -and $taskCandidate.CreationDate.ToUniversalTime().Ticks -eq $Snapshot.Created -and
      (Test-WallpaperOfficialCodexPath "$($taskCandidate.ExecutablePath)") -and
      (Test-DreamSkinPathEqual -Left "$($taskCandidate.ExecutablePath)" -Right "$($Snapshot.Path)")) {
      return Get-Process -Id $Snapshot.Id -ErrorAction Stop
    }
  } catch {}
  return $null
}
function Close-TaskSnapshot([object[]]$Snapshots) {
  if($AfterUpdate){throw 'Automatic update bootstrap never closes another client'}
  foreach($taskSnapshot in @($Snapshots | Where-Object IsMain)) {
    $taskProcess = Get-TaskMatchingProcess $taskSnapshot
    if($null -ne $taskProcess) { try { [void]$taskProcess.CloseMainWindow() } finally { $taskProcess.Dispose() } }
  }
  $taskDeadline = [DateTimeOffset]::UtcNow.AddSeconds(20)
  do {
    $taskRemaining = @($Snapshots | Where-Object { $taskProcess=Get-TaskMatchingProcess $_; if($null -ne $taskProcess){$taskProcess.Dispose();$true}else{$false} })
    if($taskRemaining.Count -eq 0) { return }
    Start-Sleep -Milliseconds 250
  } while([DateTimeOffset]::UtcNow -lt $taskDeadline)
  throw 'Codex 未能优雅退出，已停止接入；没有强制终止进程。'
}
function Wait-TaskIdentity([int]$Port,$Request,[long]$NotBefore,[int]$Seconds=25) {
  $taskDeadline=[DateTimeOffset]::UtcNow.AddSeconds($Seconds)
  do {
    $taskIdentity=Get-WallpaperVerifiedEndpoint -Port $Port -Codex $taskCodex -AllowPendingPage
    if($null -ne $taskIdentity){
      $candidate=Get-CimInstance Win32_Process -Filter "ProcessId = $([int]$taskIdentity.RootProcessId)" -ErrorAction Stop
      if($candidate.ProcessId -ne $taskIdentity.RootProcessId -or $candidate.ExecutablePath -ine $taskIdentity.RootExecutable -or
        !(Test-WallpaperLaunchOwner $candidate $Request $NotBefore $Port $taskCodex) -or
        [math]::Abs(([DateTimeOffset]$taskIdentity.RootCreatedAtUtc).UtcTicks-$candidate.CreationDate.ToUniversalTime().Ticks) -gt 10){
        throw '不能证明本地连接属于本次启动请求，已保留客户端并停止接入。'
      }
      $taskStatus.handoff=$candidate.ProcessId -ne $Request.Id
      return $taskIdentity
    }
    Start-Sleep -Milliseconds 150
  }while([DateTimeOffset]::UtcNow -lt $taskDeadline)
  return $null
}

function Confirm-TaskKnownEndpoint([string]$Stage,[switch]$AllowPendingPage) {
  $endpointCodex=if($boundOnly){$taskEndpoint.Codex}else{$taskCodex}
  $result=Wait-WallpaperKnownRootEndpoint -Process $taskVerifiedRoot -Identity $taskIdentity -Port $taskPort -Codex $endpointCodex -HasRetainedHandle:$taskRootHandlePinned -AllowPendingPage:$AllowPendingPage
  $taskStatus.endpointRecheck=[ordered]@{stage=$Stage;attempts=$result.attempts;failure=$result.failure}
  if($result.identity){
    if($boundOnly){
      if(-not @((Get-DreamSkinCdpTargets -Port $taskPort) | Where-Object {$_.id -ceq $taskEndpoint.MainTarget -and $_.url -ceq 'app://-/index.html'}).Count -or
        $taskVerifiedRoot.HasExited -or -not [WallpaperClientWindow]::Bound($taskEndpoint.Handle,$taskIdentity.RootProcessId,$taskEndpoint.Cookie)){
        throw '唤回的 Codex 主页面或窗口绑定已变化，已停止壁纸接入。'
      }
    }
    return
  }
  switch($result.failure){
    'client-exited' {throw 'Codex 已退出，本次壁纸接入已结束。'}
    {$_ -in @('client-changed','listener-changed','browser-changed','endpoint-changed')} {throw '已核对的 Codex 进程或本地连接发生变化，本次壁纸接入已停止。'}
    default {throw '暂时无法复核 Codex 本地连接，已保留客户端。可再次点击 Codex 入口重试。'}
  }
}
function Test-TaskVerifiedRootExited {
  try{return $taskVerifiedRoot.HasExited}catch{return $false}
}

try {
  $taskCodex=Get-WallpaperRegisteredCodex
  Set-WallpaperTrustedPackageRoots @($taskCodex)
  $taskStatus.codexVersion="$($taskCodex.Version)"
  $taskStatus.packageFullName="$($taskCodex.PackageFullName)"
  if(-not $InspectOnly){Save-TaskPhase 'package-resolved'}
  $taskPort=9335
  $taskInitial=@(Get-TaskSnapshot -WaitForTransientExit:(-not $InspectOnly -and -not $AttachOnly))
  $taskStatus.initialProcessIds=@($taskInitial | ForEach-Object Id)
  $taskStatus.initialMainProcessIds=@($taskInitial | Where-Object IsMain | ForEach-Object Id)
  $taskStatus.startupCheck=Get-WallpaperStartupCheck -Root $taskRoot -Codex $taskCodex -Processes $taskInitial
  $taskStatus.aliasState=$taskCodex.AppAlias.state
  if($InspectOnly){$taskStatus.phase='inspect-only';$taskStatus.updatedAt=[DateTimeOffset]::UtcNow.ToString('o');$taskStatus | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $taskRoot 'entry-inspect-status.json') -Encoding utf8 -ErrorAction Stop;$taskStatus | ConvertTo-Json -Depth 8;exit 0}
  $taskEndpoint=if($boundOnly){Get-WallpaperWarmEndpoint -Root $taskRoot -ExpectedBinding ($RestoreBinding ? $RestoreBinding : $WarmBinding) -RegisteredCodex $taskCodex}else{Select-WallpaperCdpEndpoint -Root $taskRoot -Codex $taskCodex}
  if(-not $taskEndpoint){throw '无法复核任务栏唤回的 Codex 窗口与本地连接，已保留客户端。'}
  if($boundOnly -and -not $taskEndpoint.identity){throw '无法确认已绑定的客户端，已停止接入。'}
  $taskPort=[int]$taskEndpoint.port
  $taskStatus.cdpPort=$taskPort
  $taskStatus.endpointSelection=$taskEndpoint.reason
  $taskIdentity=$taskEndpoint.identity
  $taskReuseExisting=$null -ne $taskIdentity
  $taskStatus.startupCheck=Get-WallpaperStartupCheck -Root $taskRoot -Codex $taskCodex -Processes $taskInitial -HasVerifiedCdp $taskReuseExisting
  # Shortcut maintenance belongs after the first frame, not before the window.
  Save-TaskPhase 'startup-checked'
  if($null -eq $taskIdentity) {
    if($taskInitial.Count -gt 0 -and $WaitForClientExit) {
      $taskInitialIds=@($taskInitial.Id)
      $taskRoots=@($taskInitial | Where-Object {$_.Parent -notin $taskInitialIds})
      if($taskRoots.Count -eq 0){throw '无法确认应等待的 Codex 主实例，未启动等待。'}
      $taskRootHandles=@()
      foreach($taskRootSnapshot in $taskRoots){
        $taskHandle=Get-TaskMatchingProcess $taskRootSnapshot
        if($null -ne $taskHandle){$taskRootHandles += $taskHandle}
      }
      $taskStatus.waitRootProcessIds=@($taskRoots.Id)
      $taskStatus.waitExpiresAt=$null
      Save-TaskPhase 'waiting-for-user-to-exit-client'
      try {
        $taskHeartbeat=[DateTimeOffset]::UtcNow
        while(@($taskRootHandles | Where-Object {-not $_.HasExited}).Count -gt 0){
          foreach($taskHandle in $taskRootHandles){if(-not $taskHandle.HasExited){[void]$taskHandle.WaitForExit(1000)}}
          if(([DateTimeOffset]::UtcNow-$taskHeartbeat).TotalSeconds -ge 10){
            Save-TaskPhase 'waiting-for-user-to-exit-client'
            $taskHeartbeat=[DateTimeOffset]::UtcNow
          }
        }
      } finally {foreach($taskHandle in $taskRootHandles){$taskHandle.Dispose()}}
      Save-TaskPhase 'observed-current-root-exit'
      $taskDrainDeadline=[DateTimeOffset]::UtcNow.AddSeconds(20)
      do {
        $taskRemainingAfterExit=@(Get-TaskSnapshot)
        if($taskRemainingAfterExit.Count -eq 0){break}
        $taskRemainingIds=@($taskRemainingAfterExit.Id)
        $taskProcessTypes=@(Get-WallpaperCodexProcesses)
        $taskNewMainIds=@($taskProcessTypes | Where-Object {$_.CommandLine -notmatch '--type=' -and $_.CommandLine -notmatch '--monitor-self'} | ForEach-Object {[int]$_.ProcessId})
        $taskNewRoots=@($taskRemainingAfterExit | Where-Object {$_.Id -in $taskNewMainIds -and $_.Id -notin $taskInitialIds})
        if($taskNewRoots.Count -gt 0){throw '用户已经另行启动新的 Codex，已保留该实例，未替换它。'}
        Start-Sleep -Milliseconds 250
      }while([DateTimeOffset]::UtcNow -lt $taskDrainDeadline)
      $taskRemainingMain=@(Get-WallpaperCodexProcesses | Where-Object {$_.CommandLine -notmatch '--type=' -and $_.CommandLine -notmatch '--monitor-self'})
      if($taskRemainingMain.Count -gt 0){throw '检测到仍运行的主实例，保留它并停止替换。'}
      $taskStatus.preservedOrphanProcessIds=@((Get-TaskSnapshot).Id)
      $taskInitial=@()
    }
    if($taskInitial.Count -gt 0 -and -not $WaitForClientExit -and -not $RestartCurrent -and -not $AfterUpdate){
      Save-TaskPhase 'waiting-for-previous-client-shutdown'
      $taskDrain=Wait-WallpaperStartupDrain -Initial $taskInitial -ReadSnapshot {Get-TaskSnapshot}
      $taskStatus.shutdownDrain=$taskDrain.reason
      $taskInitial=@($taskDrain.remaining)
      if($taskDrain.reason -eq 'new-client-preserved'){throw '退出清理期间出现新的 Codex 主实例，已保留该实例；未关闭或重新打开它。'}
      $taskStatus.preservedOrphanProcessIds=@($taskInitial | Where-Object {-not $_.IsMain} | ForEach-Object Id)
    }
    if(@($taskInitial | Where-Object IsMain).Count -gt 0) {
      if(-not $RestartCurrent){throw '检测到普通 Codex 已在运行，未开放壁纸连接；更新自动重开也可能进入此状态。请正常退出后再从现有 Codex 一体入口打开，将自动识别新版并恢复已保存壁纸；当前客户端和配置已保留。'}
      Save-TaskPhase 'closing-existing-client-gracefully'
      Close-TaskSnapshot $taskInitial
      if(@(Get-TaskSnapshot).Count -gt 0){throw '检测到新出现或仍存在的 Codex 实例，已保留，不进行再次关闭。'}
    }
    # Store may have registered an update while an older client was exiting.
    if($taskStatus.shutdownDrain -or $WaitForClientExit -or $RestartCurrent){$taskCodex=Get-WallpaperRegisteredCodex;Set-WallpaperTrustedPackageRoots @($taskCodex)}
    $taskStatus.codexVersion="$($taskCodex.Version)"
    $taskStatus.packageFullName="$($taskCodex.PackageFullName)"
    $taskStatus.startupCheck=Get-WallpaperStartupCheck -Root $taskRoot -Codex $taskCodex -Processes @()
    if(-not (Test-DreamSkinPortAvailable -Port $taskPort)){
      $taskEndpoint=Select-WallpaperCdpEndpoint -Root $taskRoot -Codex $taskCodex
      if($taskEndpoint.identity){throw '准备期间已有新的 Codex 连接，已保留该客户端，未启动第二份。'}
      $taskPort=[int]$taskEndpoint.port;$taskStatus.cdpPort=$taskPort;$taskStatus.endpointSelection=$taskEndpoint.reason
    }
    $taskArguments=@(Get-WallpaperDebugArguments $taskPort)
    $taskStatus.aliasState=$taskCodex.AppAlias.state
    $taskStatus.launchStrategy=if($UseAppAlias){'verified-app-alias'}else{'validated-store-executable'}
    Save-TaskPhase 'launching-registered-package-with-cdp'
    Assert-WallpaperCurrentEntry $taskCodex -UseAppAlias:$UseAppAlias
    Assert-WallpaperClientAbsent @(Get-WallpaperCodexProcesses)
    if(-not (Test-DreamSkinPortAvailable -Port $taskPort)){throw '所选壁纸连接端口在启动前被占用，已保留占用者，请重新点击入口。'}
    $taskLaunchNotBefore=[DateTime]::UtcNow.Ticks
    $taskStatus.requestOffsetMs=[math]::Round($taskPhaseClock.Elapsed.TotalMilliseconds,1)
    $entryFile=if($UseAppAlias){$taskCodex.AppAlias.path}else{Assert-DreamSkinCodexDirectLaunchTarget -Codex $taskCodex;$taskCodex.Executable}
    $taskRequest=Start-WallpaperCleanProcess -FilePath $entryFile -ArgumentList $taskArguments
    $taskStatus.requestPid=$taskRequest.Id
    Save-TaskPhase 'client-requested'
    $requestInfo=@{Id=$taskRequest.Id;StartTime=$taskRequest.StartTime;SessionId=$taskStatus.sessionId}
    $taskIdentity=Wait-TaskIdentity -Port $taskPort -Request $requestInfo -NotBefore $taskLaunchNotBefore
    if(!$taskIdentity){
      $taskStatus.packageArgumentStatus=Get-DreamSkinCodexDebugArgumentStatus -Processes @(Get-DreamSkinCodexProcesses -Codex $taskCodex) -Port $taskPort
      throw '官方客户端未开放已验证的壁纸连接，已保留客户端，不再重复启动。'
    }
    Assert-WallpaperCurrentEntry $taskCodex -UseAppAlias:$UseAppAlias
  }
  $taskStatus.browserId="$($taskIdentity.BrowserId)"
  $taskStatus.debugRootPid=$taskIdentity.RootProcessId
  Assert-WallpaperClientAbsent @(Get-WallpaperCodexProcesses) $taskStatus.debugRootPid
  $taskVerifiedRoot=Get-Process -Id $taskStatus.debugRootPid -ErrorAction Stop
  try{[void]$taskVerifiedRoot.Handle;$taskRootHandlePinned=$true}catch{$taskStatus.rootHandleFallback=$_.Exception.Message}
  $taskStatus.rootStartedAtUtc=$taskVerifiedRoot.StartTime.ToUniversalTime().ToString('o')
  $taskStatus.rootExecutable=$taskVerifiedRoot.MainModule.FileName
  if($taskIdentity.RootProcessId -ne $taskStatus.debugRootPid -or $taskIdentity.RootCreatedAtUtc -ne $taskStatus.rootStartedAtUtc -or $taskIdentity.RootExecutable -ine $taskStatus.rootExecutable){throw '壁纸连接的客户端身份在验证后发生变化，已保留客户端。'}
  # Once the browser is available, host/setup failures must never close it or
  # reopen an ordinary client if the user exits while setup is pending.
  $taskPreserveVerifiedClient=$true
  $taskStatus.appIdentity=Get-WallpaperAppIdentity $taskVerifiedRoot $taskCodex
  if(!$taskReuseExisting -and $UseAppAlias -and (!$taskStatus.appIdentity.packageMatches -or !$taskStatus.appIdentity.appMatches)){
    throw '客户端已打开，但 Windows 未确认主应用身份。已保留窗口并停止接入。'
  }
  try{Save-WallpaperCdpEndpoint -Root $taskRoot -Port $taskPort -Identity $taskIdentity}catch{$taskStatus.endpointRecordWarning=$_.Exception.Message}
  if($AttachOnly -or ($AfterUpdate -and $taskReuseExisting)){
    $taskStatus.mainTargetId=$taskEndpoint.MainTarget
    if($AttachOnly){
      $taskStatus.codexVersion=$taskEndpoint.Codex.Version
      $taskStatus.packageFullName=$taskEndpoint.Codex.PackageFullName
    }
    $taskStatus.existingMainWindowReopened=$false
  }elseif($taskReuseExisting){
    if(-not (Test-DreamSkinPathEqual -Left $taskStatus.rootExecutable -Right "$($taskCodex.Executable)")){throw '现有客户端与已注册包版本不同，保留现有客户端并停止跨版本激活。'}
    if(-not ('WallpaperClientWindow' -as [type])){Add-Type -Path (Join-Path $PSScriptRoot 'ClientWindow.cs')}
    [void][WallpaperClientWindow]::GrantForeground($taskStatus.debugRootPid)
    $activationScript=Join-Path $taskCodeRoot 'src/activate-client.mjs'
    $activationArgs=@('--cdp-port',"$taskPort",'--browser-id',"$($taskIdentity.BrowserId)")
    $restoreTarget=$null
    if($RestoreBinding){
      $restoreTarget=$taskEndpoint.MainTarget
    }else{
      $taskActivationResult=& $taskNode $activationScript @activationArgs --no-wait --show-current
      if($LASTEXITCODE -eq 2){
        $taskStatus.reactivationPid=Start-DreamSkinCodex -Codex $taskCodex -Arguments @()
        Start-Sleep -Milliseconds 500
        $taskActivationResult=& $taskNode $activationScript @activationArgs --show-current
      }
      if($LASTEXITCODE -eq 3){$restoreTarget=($taskActivationResult|ConvertFrom-Json).mainTarget}
    }
    if($restoreTarget){
      # Recent clients no longer handle open-current-main-window. Deliver a
      # navigation-free launch to the verified Store package only on a click.
      Confirm-TaskKnownEndpoint 'before-package-restore'
      if($restoreTarget -notmatch '^[a-f0-9]+$' -or -not @((Get-DreamSkinCdpTargets -Port $taskPort) | Where-Object {$_.id -ceq $restoreTarget -and $_.url -ceq 'app://-/index.html' -and $_.type -eq 'page'}).Count -or $taskVerifiedRoot.HasExited){throw '主页面已变化，已停止唤回。'}
      # A visible native frame can still contain a hidden Electron document.
      # A bound fallback means that the direct path did not dispatch a launch.
      $taskStatus.reactivationPid=Start-DreamSkinCodex -Codex $taskCodex -Arguments @('codex://launch')
      $taskActivationResult=& $taskNode $activationScript @activationArgs --main-target $restoreTarget --wait-visible --no-wait
    }
    if($LASTEXITCODE -eq 2){throw '原 Codex 主页面已不存在，已有客户端已保留。'}
    if($LASTEXITCODE -eq 4){throw 'Codex 主页面仍处于隐藏状态，已有客户端已保留。'}
    if($LASTEXITCODE -ne 0){throw '未能确认 Codex 页面响应，已有客户端已保留。'}
    # activate-client already verifies the exact app target and BrowserId; bind
    # its result back to the retained root without repeating CIM discovery.
    Confirm-TaskKnownEndpoint 'after-activation'
    $taskMain=$taskActivationResult|ConvertFrom-Json
    if($restoreTarget -and ($taskMain.mainTarget -cne $restoreTarget -or $taskMain.nativeRestore.hidden -ne $false)){throw '未确认原页面恢复显示，已保留客户端。'}
    if($restoreTarget){$taskStatus.restoreTransport='package-launch'}
    $taskStatus.mainTargetId=$taskMain.mainTarget
    $boundWindow=if($RestoreBinding){$taskEndpoint}
    $taskStatus.nativeActivation=& (Join-Path $PSScriptRoot 'Activate-ClientWindow.ps1') -Root $taskRoot -ClientId $taskStatus.debugRootPid -StartedAt $taskStatus.rootStartedAtUtc -Executable $taskStatus.rootExecutable -BrowserId $taskIdentity.BrowserId -MainTarget $taskMain.mainTarget -GeometryJson ($taskMain.geometry|ConvertTo-Json -Compress) -BoundWindow $boundWindow
    Assert-WallpaperClientAbsent @(Get-WallpaperCodexProcesses) $taskStatus.debugRootPid
    $taskStatus.existingMainWindowReopened=$true
  }
  Save-TaskPhase 'cdp-verified-starting-wallpaper-host'
  $taskRuntime=Join-Path $taskRoot 'runtime-status.json'
  $taskReadHost={
    if(Test-TaskVerifiedRootExited){throw 'Codex 已退出，本次壁纸接入已结束。'}
    Get-WallpaperHostState -Processes @(Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction Stop) -Root $taskRoot -CodeRoot $taskCodeRoot -Node $taskNode -BrowserId $taskIdentity.BrowserId
  }
  $taskHostState=& $taskReadHost
  if($taskHostState.mode -in @('conflict','live-unconfirmed')){
    Save-TaskPhase $(if($taskHostState.mode -eq 'live-unconfirmed'){'live-wallpaper-host-status-unconfirmed'}else{'waiting-for-previous-wallpaper-host-exit'})
    $taskHostState=Wait-WallpaperHostDrain -ReadState $taskReadHost
  }
  if($taskHostState.mode -eq 'live-unconfirmed'){throw '壁纸宿主仍在运行，但状态快照未更新；未重复启动宿主。'}
  if($taskHostState.mode -eq 'conflict'){throw '旧壁纸宿主尚未完成退出，已保留当前 Codex；未重复启动宿主或关闭客户端。'}
  Save-TaskPhase 'wallpaper-host-slot-ready'
  $taskHostAlreadyRunning=$taskHostState.mode -eq 'reuse'
  if(-not $taskReuseExisting -and -not $taskHostAlreadyRunning -and $taskRootHandlePinned -and
     -not (Get-WallpaperKnownRootIssue $taskVerifiedRoot $taskIdentity $taskPort $taskCodex)){
    # The newly started host checks this exact browser ID before connecting.
    $taskStatus.endpointRecheck=[ordered]@{stage='before-host-start';attempts=0;failure=$null;browserVerification='wallpaper-host'}
    Save-TaskPhase 'wallpaper-host-listener-reverified'
  }else{
    Confirm-TaskKnownEndpoint 'before-host-start' -AllowPendingPage
    Save-TaskPhase 'wallpaper-host-endpoint-reverified'
  }
  if(-not $taskHostAlreadyRunning){
    $taskHost=Start-WallpaperCleanProcess -FilePath $taskNode -ArgumentList @('--expose-gc','--max-old-space-size=64','--max-semi-space-size=4',(Join-Path $taskCodeRoot 'src/video-cdp-host.mjs'),'--cdp-port',"$taskPort",'--browser-id',"$($taskIdentity.BrowserId)",'--client-pid',"$($taskIdentity.RootProcessId)",'--launch-id',$taskStatus.launchId,'--client-started',$taskStatus.rootStartedAtUtc,'--client-package',$taskStatus.packageFullName) -Hidden -StandardOutput (Join-Path $taskRoot 'video-output.log') -StandardError (Join-Path $taskRoot 'video-error.log')
    $taskStatus.hostPid=$taskHost.Id
    $taskStatus.hostLaunchId=$taskStatus.launchId
  }
  else {$taskStatus.hostPid=[int]$taskHostState.pid}
  Save-TaskPhase 'wallpaper-host-started'
  $taskFrameClock=[Diagnostics.Stopwatch]::StartNew()
  $taskWatcher=$null
  try{
    try{$taskWatcher=[IO.FileSystemWatcher]::new($taskRoot,'runtime-status.json')}catch{}
    $taskFrame=Wait-WallpaperFirstFrame -Elapsed {$taskFrameClock.ElapsedMilliseconds} -Pause {
      param($delay)
      if($taskWatcher){
        try{[void]$taskWatcher.WaitForChanged([IO.WatcherChangeTypes]::Renamed,$delay);return}catch{}
      }
      Start-Sleep -Milliseconds $delay
    } -Read {
      if(Test-TaskVerifiedRootExited){throw 'Codex 已退出，本次壁纸接入已结束。'}
      if($taskHost -and $taskHost.HasExited){throw "壁纸宿主在首帧就绪前退出（退出码 $($taskHost.ExitCode)）。请查看 video-error.log。"}
      try{
        $sample=Read-WallpaperRuntimeStatus $taskRuntime
        $frame=Get-WallpaperFrameState $taskStatus $sample
        if($frame.state -notin @('mismatch','stale')){
          $frame.hostLaunchId=$sample.startup.launchId
          $frame.selection=$sample.startup.selection
        }
        return $frame
      }catch{return @{state='unreadable'}}
    }
  }finally{if($taskWatcher){$taskWatcher.Dispose()}}
  $taskStatus.frameWaitMs=[math]::Round($taskFrameClock.Elapsed.TotalMilliseconds,1)
  $taskStatus.frameState=$taskFrame.state
  $taskRendered=$taskFrame.state -eq 'ready'
  if($taskRendered){
    $taskReadyTargets=@($taskFrame.choice.targets)
    $taskStatus.mainTargetDeferred=$taskFrame.choice.mainDeferred
    $taskStatus.readyTargetId=$taskReadyTargets[0].targetId
    $taskStatus.readyTargetUrl=$taskReadyTargets[0].url
    $taskStatus.firstFrameObservedMs=[math]::Round($taskPhaseClock.Elapsed.TotalMilliseconds,1)
    if(!$taskReuseExisting){$taskStatus.requestToFrameMs=$taskStatus.firstFrameObservedMs-$taskStatus.requestOffsetMs}
  }elseif($taskFrame.state -eq 'loading' -and $taskFrame.hostLaunchId -and $taskFrame.selection){
    Confirm-TaskKnownEndpoint 'first-frame-timeout' -AllowPendingPage
    if(!$taskHost -and (& $taskReadHost).pid -ne $taskStatus.hostPid){throw '原壁纸宿主已变化，客户端已保留。'}
    $taskStatus.hostLaunchId=$taskFrame.hostLaunchId
    $taskStatus.selection=$taskFrame.selection
    $taskStatus.error='等待首帧超时，Codex 已保留，壁纸仍在加载。'
    $taskStatus.timedOutAt=[DateTimeOffset]::UtcNow.ToString('o')
    Save-TaskPhase 'first-frame-timeout'
    exit 4
  }
  if($taskRendered -and -not $taskReuseExisting){
    try{
      $taskHint=@($taskReadyTargets | Where-Object {$_.url -ceq 'app://-/index.html' -and $_.hidden -eq $false -and $_.windowGeometry})
      if($taskHint.Count -eq 1){$taskStatus.mainWindowHint=& (Join-Path $PSScriptRoot 'Activate-ClientWindow.ps1') -Root $taskRoot -ClientId $taskStatus.debugRootPid -StartedAt $taskStatus.rootStartedAtUtc -Executable $taskStatus.rootExecutable -BrowserId $taskIdentity.BrowserId -MainTarget $taskHint[0].targetId -GeometryJson ($taskHint[0].windowGeometry|ConvertTo-Json -Compress) -RememberOnly}
    }catch{$taskStatus.mainWindowHintError=$_.Exception.Message}
  }
  if(-not $taskRendered){throw 'Codex 已打开，但壁纸首帧未就绪；客户端已保留，请检查壁纸宿主日志。'}
  if(-not $boundOnly){
    try{$taskStatus.shortcutChecks=@(Repair-WallpaperEntryShortcuts -Root $taskRoot -CodexAppId $taskCodex.AppUserModelId)}catch{$taskStatus.shortcutChecks=@([ordered]@{changed=$false;error=$_.Exception.Message})}
  }
  Save-TaskPhase 'background-rendered'
  if($taskLockOwned){$taskBootstrapLock.ReleaseMutex();$taskLockOwned=$false}
  if($TaskName -and $taskRendered -and $taskStatus.hostPid){Wait-Process -Id $taskStatus.hostPid -ErrorAction SilentlyContinue}
}catch {
  if($InspectOnly){Write-Error -Message $_.Exception.Message -ErrorAction Continue;exit 1}
  $taskStatus.error=$_.Exception.Message
  Save-TaskPhase 'failed'
  try {
    if($AfterUpdate){$taskStatus.recovery='after-update-no-close-no-retry';Save-TaskPhase 'failed';exit 1}
    if($taskPreserveVerifiedClient){$taskStatus.recovery='client-preserved-after-cdp';Save-TaskPhase 'failed';exit 1}
    $taskStatus.recovery=if($taskRequest){'request-preserved-no-retry'}elseif(@(Get-TaskSnapshot).Count){'existing-client-preserved'}else{'no-client-started-before-failure'}
  }catch{$taskStatus.recovery='client-left-available-or-close-not-confirmed';$taskStatus.recoveryError=$_.Exception.Message}
  Save-TaskPhase 'failed'
  exit 1
}finally {
  if($null -ne $taskRequest){$taskRequest.Dispose()}
  if($null -ne $taskHost){$taskHost.Dispose()}
  if($null -ne $taskVerifiedRoot){$taskVerifiedRoot.Dispose()}
  if($taskLockOwned){$taskBootstrapLock.ReleaseMutex()}
  $taskBootstrapLock.Dispose()
  if($TaskName){try{Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction Stop|Out-Null}catch{}}
}
