# Keep launch policy independent of package version and of the wallpaper profile.
if(Test-Path -LiteralPath (Join-Path $PSScriptRoot 'StartupSupport.ps1')){. (Join-Path $PSScriptRoot 'StartupSupport.ps1')}
function Get-WallpaperTcpListeners([int]$Port) {
  if(-not ('CodexWallpaperBridge.TcpListeners' -as [type])){
    $cached=(Get-Command Import-WallpaperStartupSupport -ErrorAction SilentlyContinue) -and (Import-WallpaperStartupSupport 'CodexWallpaperBridge.TcpListeners')
    if(-not $cached){Add-Type -Path (Join-Path $PSScriptRoot 'TcpListeners.cs') -ErrorAction Stop}
  }
  # Read fresh IPv4/IPv6 owner tables on EVERY call; never cache listener identity.
  @([CodexWallpaperBridge.TcpListeners]::Read($Port))
}

function Resolve-WallpaperAppAlias($Main,$Install,[scriptblock]$Verify={
  param($Path,$Package)
  if(-not (Get-Command Import-WallpaperCleanProcess -ErrorAction SilentlyContinue)){. (Join-Path $PSScriptRoot 'CleanProcess.ps1')}
  Import-WallpaperCleanProcess
  [WallpaperCleanProcess]::MatchesAppLink($Path,$Package.PackageFamilyName,$Package.AppUserModelId,$Package.Executable)
}){
  $aliases=@(foreach($extension in $Main.Extensions.Extension){
    if($extension.Category -cne 'windows.appExecutionAlias'){continue}
    if($extension.Executable -and $extension.Executable.Replace('/','\') -ine $Main.Executable.Replace('/','\')){continue}
    foreach($item in $extension.AppExecutionAlias.ExecutionAlias){[string]$item.Alias}
  })
  if(!$aliases.Count){return @{state='missing'}}
  if($aliases.Count -ne 1){return @{state='ambiguous'}}
  if($aliases[0] -notmatch '\A[a-z0-9][a-z0-9._-]*\.exe\z'){return @{state='invalid'}}
  $file=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) ('Microsoft\WindowsApps\'+$aliases[0])
  try{if(& $Verify $file $Install){return @{state='verified';path=$file}}}catch{}
  return @{state='unverified'}
}

function Get-WallpaperAppIdentity($Process,$Codex) {
  Import-WallpaperCleanProcess
  $package=$appId=$null
  $packageCode=[WallpaperCleanProcess]::AppIdentity($Process.Handle,$true,[ref]$package)
  $appCode=[WallpaperCleanProcess]::AppIdentity($Process.Handle,$false,[ref]$appId)
  [ordered]@{packageCode=$packageCode;appCode=$appCode;packageMatches=($packageCode -eq 0 -and $package -ceq $Codex.PackageFullName);appMatches=($appCode -eq 0 -and $appId -ceq $Codex.AppUserModelId)}
}

function Get-WallpaperCodexInstalls {
  # App and Skydive can share ChatGPT.exe. Select the main activation ID
  # before the upstream converter checks executable uniqueness and identity.
  $packages=@(Get-AppxPackage -Name 'OpenAI.Codex' -ErrorAction Stop | Sort-Object Version -Descending)
  foreach($package in $packages){
    if($package.PackageFamilyName -cne 'OpenAI.Codex_2p2nqsd0c76g0' -or
       $package.SignatureKind -ne 'Store' -or $package.IsDevelopmentMode){continue}
    try{$manifest=Get-AppxPackageManifest -Package $package -ErrorAction Stop}
    catch{continue}
    $main=@($manifest.Package.Applications.Application | Where-Object {$_.Id -ceq 'App'})
    if($main.Count -ne 1){continue}
    $view=@{Package=@{Applications=@{Application=$main}}}
    $install=ConvertTo-DreamSkinCodexInstall -Package $package -Manifest $view
    if($null -ne $install){
      $install | Add-Member NoteProperty AppAlias (Resolve-WallpaperAppAlias $main[0] $install)
      $install
    }
  }
}
function Get-WallpaperRegisteredCodex {
  $installed=@(Get-WallpaperCodexInstalls | Where-Object {$_.PackageFamilyName -ceq 'OpenAI.Codex_2p2nqsd0c76g0' -and $_.SignatureKind -eq 'Store'})
  if(-not $installed.Count){throw 'The verified official OpenAI.Codex package is not installed for this user.'}
  return $installed[0]
}
function Assert-WallpaperCurrentEntry($Codex,[switch]$UseAppAlias) {
  $current=Get-WallpaperRegisteredCodex
  if($current.PackageFullName -cne $Codex.PackageFullName -or $current.Executable -ine $Codex.Executable -or
     $current.AppUserModelId -cne $Codex.AppUserModelId){throw 'Codex 登记版本或主入口已变更，已停止接入并保留客户端。'}
  if($UseAppAlias -and ($current.AppAlias.state -ne 'verified' -or $Codex.AppAlias.state -ne 'verified' -or
     !$current.AppAlias.path -or $current.AppAlias.path -ine $Codex.AppAlias.path)){
    throw '无法确认官方 Codex 主应用的执行别名。可从开始菜单打开官方应用，壁纸连接可能不可用。'
  }
}
function Test-WallpaperLaunchOwner($Candidate,$Request,[long]$NotBefore,[int]$Port,$Codex){
  if(!$Candidate -or !$Request -or $Candidate.CreationDate.ToUniversalTime().Ticks -lt $NotBefore -or
    $Candidate.ExecutablePath -ine $Codex.Executable -or $Candidate.SessionId -ne $Request.SessionId -or
    $Candidate.CommandLine -match '--type=|--monitor-self'){return $false}
  if($Candidate.ProcessId -eq $Request.Id){return [math]::Abs($Candidate.CreationDate.ToUniversalTime().Ticks-$Request.StartTime.ToUniversalTime().Ticks) -le 10}
  # Keep the intermediary process handle pinned. A concurrent manual launch
  # with the same executable and a newer timestamp is insufficient evidence.
  if($Candidate.ParentProcessId -ne $Request.Id -or
    $Candidate.CreationDate.ToUniversalTime().Ticks+10 -lt $Request.StartTime.ToUniversalTime().Ticks){return $false}
  foreach($argument in Get-WallpaperDebugArguments $Port){
    if($Candidate.CommandLine -notmatch ('(?:^|\s)"?'+[regex]::Escape($argument)+'"?(?=\s|$)')){return $false}
  }
  return $true
}
function Set-WallpaperTrustedPackageRoots([object[]]$Installs) {
  $script:WallpaperTrustedPackageRoots=@($Installs | Where-Object {$_.PackageFamilyName -ceq 'OpenAI.Codex_2p2nqsd0c76g0' -and $_.SignatureKind -eq 'Store'} | ForEach-Object {[IO.Path]::GetFullPath((Split-Path -Parent $_.PackageRoot)).TrimEnd('\')} | Select-Object -Unique)
}
function Get-WallpaperTrustedPackageRoots {
  if(-not (Get-Variable WallpaperTrustedPackageRoots -Scope Script -ErrorAction SilentlyContinue)){
    if(Get-Command ConvertTo-DreamSkinCodexInstall -ErrorAction SilentlyContinue){Set-WallpaperTrustedPackageRoots @(Get-WallpaperCodexInstalls)}
    else{
      $packages=@(Get-AppxPackage -Name OpenAI.Codex -ErrorAction Stop | Where-Object {$_.PackageFamilyName -ceq 'OpenAI.Codex_2p2nqsd0c76g0' -and $_.SignatureKind -eq 'Store' -and -not $_.IsDevelopmentMode} | ForEach-Object {[pscustomobject]@{PackageRoot=$_.InstallLocation;PackageFamilyName=$_.PackageFamilyName;SignatureKind=$_.SignatureKind}})
      Set-WallpaperTrustedPackageRoots $packages
    }
  }
  return $script:WallpaperTrustedPackageRoots
}
function Test-WallpaperOfficialCodexPath([string]$Path) {
  try{
    if(-not [IO.Path]::IsPathFullyQualified($Path)){return $false}
    $full=[IO.Path]::GetFullPath($Path)
    if($full -inotmatch '\\OpenAI\.Codex_\d+\.\d+\.\d+\.\d+_(x64|arm64)__2p2nqsd0c76g0\\app\\ChatGPT\.exe$'){return $false}
    $package=Split-Path -Parent (Split-Path -Parent $full)
    return (Split-Path -Parent $package).TrimEnd('\') -iin @(Get-WallpaperTrustedPackageRoots)
  }catch{return $false}
}

function Test-WallpaperHostScript([string]$CommandLine,[string]$Root,[string]$CodeRoot) {
  $known=@((Join-Path $CodeRoot 'src/video-cdp-host.mjs'),(Join-Path $Root 'app/src/video-cdp-host.mjs'),(Join-Path $Root 'video-cdp-host.mjs')) | ForEach-Object {[IO.Path]::GetFullPath($_)}
  $versionPrefix=[regex]::Escape(([IO.Path]::GetFullPath($Root).TrimEnd('\')+'\versions\'))
  foreach($token in [regex]::Matches($CommandLine,'"([^"]*)"|([^\s"]+)')){
    $value=if($token.Groups[1].Success){$token.Groups[1].Value}else{$token.Groups[2].Value}
    if(-not [IO.Path]::IsPathFullyQualified($value) -or ($value -split '[\\/]') -contains '..'){continue}
    try{$candidate=[IO.Path]::GetFullPath($value)}catch{continue}
    if($candidate -iin $known -or $candidate -imatch ('^'+$versionPrefix+'release-[0-9a-f]{16}\\src\\video-cdp-host\.mjs$')){return $true}
  }
  return $false
}
function Get-WallpaperHostDecision {
  param($Process,$Status,[string]$Root,[string]$CodeRoot,[string]$Node,[string]$BrowserId,[DateTimeOffset]$Now=[DateTimeOffset]::UtcNow)
  if(-not $Process -or [int]$Process.ProcessId -ne [int]$Status.pid -or -not (Test-WallpaperHostScript $Process.CommandLine $Root $CodeRoot)){return 'absent'}
  if($Process.ExecutablePath -ine $Node){return 'conflict'}
  if($Status.phase -eq 'stopped'){return 'conflict'}
  try{$age=($Now-[DateTimeOffset]$Status.updatedAt).TotalSeconds}catch{return 'conflict'}
  if($Status.browserId -ceq $BrowserId -and $age -ge 0 -and $age -lt 12){return 'reuse'}
  return 'conflict'
}
function Select-WallpaperOwnedHosts([object[]]$Processes,[string]$Root,[string]$CodeRoot) {
  @($Processes | Where-Object {$_.Name -ieq 'node.exe' -and (Test-WallpaperHostScript $_.CommandLine $Root $CodeRoot)})
}

function Read-WallpaperRuntimeStatus([string]$Path) {
  $share=[IO.FileShare]::ReadWrite -bor [IO.FileShare]::Delete
  $stream=[IO.File]::Open($Path,[IO.FileMode]::Open,[IO.FileAccess]::Read,$share)
  try{
    $reader=[IO.StreamReader]::new($stream)
    try{return $reader.ReadToEnd() | ConvertFrom-Json -ErrorAction Stop}finally{$reader.Dispose()}
  }finally{$stream.Dispose()}
}

function Get-WallpaperHostState {
  param([object[]]$Processes,[string]$Root,[string]$CodeRoot,[string]$Node,[string]$BrowserId)
  $owned=@(Select-WallpaperOwnedHosts $Processes $Root $CodeRoot)
  if(-not $owned.Count){return [pscustomobject]@{mode='absent';pid=0}}
  $record=$null
  if($owned.Count -eq 1){
    try{
      $record=Read-WallpaperRuntimeStatus (Join-Path $Root 'runtime-status.json')
      if((Get-WallpaperHostDecision $owned[0] $record $Root $CodeRoot $Node $BrowserId) -eq 'reuse'){
        return [pscustomobject]@{mode='reuse';pid=[int]$owned[0].ProcessId}
      }
    }catch{}
  }
  if($owned.Count -eq 1 -and $record.phase -ne 'stopped' -and $owned[0].ExecutablePath -ieq $Node -and
    $owned[0].CommandLine -match ('(?:^|\s)--browser-id\s+"?'+[regex]::Escape($BrowserId)+'"?(?=\s|$)')){
    return [pscustomobject]@{mode='live-unconfirmed';pid=[int]$owned[0].ProcessId}
  }
  [pscustomobject]@{mode='conflict';pid=0}
}

function Wait-WallpaperHostDrain {
  param([scriptblock]$ReadState,[int]$TimeoutMilliseconds=14000,[scriptblock]$Pause={Start-Sleep -Milliseconds 250})
  $clock=[Diagnostics.Stopwatch]::StartNew()
  do{
    $state=& $ReadState
    if($state.mode -notin @('conflict','live-unconfirmed') -or $clock.ElapsedMilliseconds -ge $TimeoutMilliseconds){return $state}
    & $Pause
  }while($true)
}

function Select-WallpaperReadyTargets {
  param([object[]]$Targets,[string]$MainTarget)
  $usable=@($Targets | Where-Object {$_.installed -and ($_.ready -or $_.disabled) -and ($_.mode -ne 'realtime' -or $_.frames -gt 0)})
  $isMain={if($MainTarget){$_.targetId -eq $MainTarget}else{$_.url -eq 'app://-/index.html'}}
  $ready=@($usable | Where-Object $isMain);$deferred=$false
  # This phase is emitted only after the host reads document.hidden=true.
  $hiddenMain=@($Targets | Where-Object $isMain | Where-Object phase -eq 'waiting-for-visible-page')
  if(-not $ready.Count -and $hiddenMain.Count){
    $ready=@($usable | Where-Object {$_.hidden -eq $false -and $_.url -like 'app://-/detached-window.html*'})
    $deferred=$ready.Count -gt 0
  }
  [pscustomobject]@{targets=$ready;mainDeferred=$deferred}
}

function Get-WallpaperNativeProcessSnapshot {
  param($Cim,[scriptblock]$ReadNative={param($Id)
    $process=Get-Process -Id $Id -ErrorAction Stop
    try{
      $process.Refresh();if($process.HasExited){throw 'Process has exited'}
      $result=[pscustomobject]@{id=$process.Id;path=$process.MainModule.FileName;ticks=$process.StartTime.ToUniversalTime().Ticks;session=$process.SessionId}
      $process.Refresh();if($process.HasExited){throw 'Process exited during identity read'}
      return $result
    }finally{$process.Dispose()}
  },[scriptblock]$ReadCurrent={param($Id) Get-CimInstance Win32_Process -Filter "ProcessId = $Id" -ErrorAction Stop})
  $identityChanged=$false
  try{
    $native=& $ReadNative ([int]$Cim.ProcessId)
    if($native.id -ne [int]$Cim.ProcessId -or $native.session -ne [int]$Cim.SessionId -or
      ($Cim.CreationDate -and [math]::Abs($native.ticks-$Cim.CreationDate.ToUniversalTime().Ticks) -gt 9) -or
      ($Cim.ExecutablePath -and $native.path -and $native.path -ine $Cim.ExecutablePath)){$identityChanged=$true;throw 'Process identity changed'}
    if(-not $native.path -or -not $Cim.CreationDate){throw 'Process identity is unreadable'}
    [pscustomobject]@{id=[int]$native.id;path=$native.path;createdAt=([datetime]::new($native.ticks,[DateTimeKind]::Utc)).ToString('o');ticks=$native.ticks;session=$native.session}
  }catch{
    $reason=$_.Exception.Message
    # An exiting renderer may still appear in a CIM enumeration with no path.
    # Ignore it only after a fresh PID query confirms it is gone. A live or
    # reused PID, access denial, or failed query must continue to block launch.
    $current=@(& $ReadCurrent ([int]$Cim.ProcessId))
    if(-not $current.Count){return $null}
    $failure=[InvalidOperationException]::new("无法核验 ChatGPT 进程身份（PID=$($Cim.ProcessId)，native-snapshot）：$reason；已保留进程并停止启动。")
    $sameCim=$current.Count -eq 1 -and $Cim.CreationDate -and $current[0].CreationDate -and
      $current[0].ProcessId -eq $Cim.ProcessId -and $current[0].Name -ieq $Cim.Name -and $current[0].SessionId -eq $Cim.SessionId -and
      $current[0].CreationDate.ToUniversalTime().Ticks -eq $Cim.CreationDate.ToUniversalTime().Ticks
    $failure.Data['WallpaperPathPending']=(-not $identityChanged -and -not $Cim.ExecutablePath -and $sameCim)
    throw $failure
  }
}

function Select-WallpaperCodexProcesses([object[]]$Processes,[int]$SessionId) {
  $resolved=@()
  foreach($candidate in @($Processes | Where-Object {$_.Name -ieq 'ChatGPT.exe' -and [int]$_.SessionId -eq $SessionId})){
    if(-not $candidate.ExecutablePath){
      $native=Get-WallpaperNativeProcessSnapshot $candidate
      if($null -eq $native){continue}
      $candidate=$candidate | Select-Object *
      $candidate.ExecutablePath=$native.path
    }
    if($candidate.ExecutablePath -imatch '\\OpenAI\.Codex_\d+\.\d+\.\d+\.\d+_(x64|arm64)__2p2nqsd0c76g0\\app\\ChatGPT\.exe$' -and -not (Test-WallpaperOfficialCodexPath $candidate.ExecutablePath)){
      throw '已有类似官方 Codex 的进程，但安装根不在当前可信登记中；已保留该进程并停止启动第二份。'
    }
    $resolved+=$candidate
  }
  @($resolved | Where-Object {
    $_.Name -ieq 'ChatGPT.exe' -and [int]$_.SessionId -eq $SessionId -and
    (Test-WallpaperOfficialCodexPath "$($_.ExecutablePath)")
  })
}

function Wait-WallpaperProcessScan {
  param([scriptblock]$Read,[int]$TimeoutMilliseconds=12000,[int]$Checks=48,[scriptblock]$Pause={Start-Sleep -Milliseconds 250})
  $clock=[Diagnostics.Stopwatch]::StartNew()
  for($index=0;$index -le $Checks;$index++){
    try{return @(& $Read)}catch{
      # Only the same still-live, pathless CIM identity may be allowed to
      # settle. Never treat it as absent, and never retry a provider failure,
      # changed identity or untrusted path. This is a bounded entry wait.
      if(-not $_.Exception.Data['WallpaperPathPending'] -or $index -eq $Checks -or $clock.ElapsedMilliseconds -ge $TimeoutMilliseconds){throw}
      & $Pause
    }
  }
}

function Get-WallpaperCodexProcesses([switch]$WaitForTransientExit) {
  $currentSession=(Get-Process -Id $PID -ErrorAction Stop).SessionId
  $read={Select-WallpaperCodexProcesses @(Get-CimInstance Win32_Process -Filter "Name = 'ChatGPT.exe'" -ErrorAction Stop) $currentSession}
  if($WaitForTransientExit){Wait-WallpaperProcessScan -Read $read}else{& $read}
}

function Assert-WallpaperClientAbsent([object[]]$Processes,[int]$AllowedProcessId=0) {
  # Unknown command lines are treated as main processes, rather than ignored.
  $clients=@($Processes | Where-Object {[int]$_.ProcessId -ne $AllowedProcessId -and "$($_.CommandLine)" -notmatch '--type=|--monitor-self'})
  if($clients.Count -gt 0){throw '已有 Codex 主实例（可能来自更新前的版本），已停止启动第二份。请先正常退出当前客户端。'}
}

function Get-WallpaperDebugArguments([int]$Port) {
  # Do not override user-data-dir: ordinary and wallpaper launches must share
  # the official profile and its native single-instance mechanism.
  @('--remote-debugging-address=127.0.0.1',"--remote-debugging-port=$Port")
}

# An explicit entry click can overlap the preceding client's shutdown. Wait a
# bounded number of times without closing anything; a newly appearing main
# process belongs to another activation and must be preserved immediately.
function Wait-WallpaperStartupDrain {
  param([object[]]$Initial,[scriptblock]$ReadSnapshot,[int]$Checks=48,
    [scriptblock]$Pause={Start-Sleep -Milliseconds 250},[int]$TimeoutMilliseconds=12000)
  $clock=[Diagnostics.Stopwatch]::StartNew()
  $identities=@($Initial | ForEach-Object {'{0}|{1}|{2}' -f $_.Id,$_.Created,$_.Path})
  for($index=0;$index -le $Checks;$index++){
    try{$current=@(& $ReadSnapshot)}catch{
      if(-not $_.Exception.Data['WallpaperPathPending'] -or $index -eq $Checks -or $clock.ElapsedMilliseconds -ge $TimeoutMilliseconds){throw}
      & $Pause
      continue
    }
    $mains=@($current | Where-Object {-not $_.PSObject.Properties['IsMain'] -or $_.IsMain})
    $newMains=@($mains | Where-Object {('{0}|{1}|{2}' -f $_.Id,$_.Created,$_.Path) -notin $identities})
    if($newMains.Count){return [pscustomobject]@{reason='new-client-preserved';remaining=$current}}
    if(-not $current.Count){return [pscustomobject]@{reason='exit-completed';remaining=@()}}
    if(-not $mains.Count){return [pscustomobject]@{reason='helpers-only';remaining=$current}}
    if($index -eq $Checks -or $clock.ElapsedMilliseconds -ge $TimeoutMilliseconds){return [pscustomobject]@{reason='client-still-running';remaining=$current}}
    & $Pause
  }
}
function Get-WallpaperCdpProbePorts([string]$Root) {
  $ports=@()
  foreach($name in @('cdp-endpoint.json','runtime-status.json')){
    try{
      $record=if($name -eq 'runtime-status.json'){Read-WallpaperRuntimeStatus (Join-Path $Root $name)}else{Get-Content -LiteralPath (Join-Path $Root $name) -Raw -ErrorAction Stop|ConvertFrom-Json -ErrorAction Stop}
      if($name -eq 'cdp-endpoint.json'){
        if($record.schemaVersion -ne 1 -or $record.address -cne '127.0.0.1'){continue}
        $value=$record.port
      }else{$value=$record.cdpPort}
      if(($value -is [int] -or $value -is [long]) -and $value -ge 9335 -and $value -le 9354){$ports+=[int]$value}
    }catch{}
  }
  @($ports+@(9335)|Select-Object -Unique)
}
function Get-WallpaperVerifiedEndpoint {
  param([int]$Port,$Codex,[switch]$AllowPendingPage,[string]$MainTarget)
  $listeners=@(Get-DreamSkinPortListeners -Port $Port)
  if(-not $listeners.Count -or @($listeners|Where-Object LocalAddress -notin @('127.0.0.1','::1')).Count){return $null}
  $owners=@($listeners.OwningProcess|Select-Object -Unique)
  if($owners.Count -ne 1){return $null}
  $owner=Get-CimInstance Win32_Process -Filter "ProcessId = $([int]$owners[0])" -ErrorAction SilentlyContinue
  $session=(Get-Process -Id $PID -ErrorAction Stop).SessionId
  if(-not $owner -or $owner.SessionId -ne $session -or $owner.CommandLine -match '--type=|--monitor-self' -or
    -not (Test-DreamSkinPathEqual -Left "$($owner.ExecutablePath)" -Right "$($Codex.Executable)")){return $null}
  # A newly created, owned browser can expose CDP before its app page exists.
  # The host waits for the exact app URL; do not delay host startup for UI boot.
  $browser=Get-DreamSkinCdpBrowserIdentity -Port $Port
  if(-not $browser){return $null}
  $targets=if($AllowPendingPage){@()}else{@(Get-DreamSkinCdpTargets -Port $Port)}
  if(-not $AllowPendingPage -and -not $targets.Count){return $null}
  if($MainTarget -and -not @($targets | Where-Object {$_.id -ceq $MainTarget -and $_.url -ceq 'app://-/index.html'}).Count){return $null}
  $identity=[pscustomobject]@{BrowserId=$browser.BrowserId;BrowserWebSocketDebuggerUrl=$browser.WebSocketDebuggerUrl;Browser=$browser.Browser;TargetCount=$targets.Count}
  $afterListeners=@(Get-DreamSkinPortListeners -Port $Port)
  $afterOwners=@($afterListeners.OwningProcess|Select-Object -Unique)
  if(-not $afterListeners.Count -or @($afterListeners|Where-Object LocalAddress -notin @('127.0.0.1','::1')).Count -or
    $afterOwners.Count -ne 1 -or $afterOwners[0] -ne $owners[0]){return $null}
  $fresh=Get-CimInstance Win32_Process -Filter "ProcessId = $([int]$owners[0])" -ErrorAction SilentlyContinue
  if(-not $fresh -or $fresh.CreationDate -ne $owner.CreationDate -or $fresh.SessionId -ne $session -or $fresh.ExecutablePath -ine $owner.ExecutablePath){return $null}
  $native=$null
  try{
    $native=Get-Process -Id ([int]$owners[0]) -ErrorAction Stop
    # CIM timestamps have microsecond precision; native StartTime keeps 100ns.
    if($native.HasExited -or $native.SessionId -ne $session -or $native.MainModule.FileName -ine $owner.ExecutablePath -or [math]::Abs($native.StartTime.ToUniversalTime().Ticks-$owner.CreationDate.ToUniversalTime().Ticks) -gt 10){return $null}
    [pscustomobject]@{BrowserId=$identity.BrowserId;BrowserWebSocketDebuggerUrl=$identity.BrowserWebSocketDebuggerUrl;Browser=$identity.Browser;TargetCount=$identity.TargetCount;RootProcessId=[int]$owners[0];RootCreatedAtUtc=$native.StartTime.ToUniversalTime().ToString('o');RootExecutable=$owner.ExecutablePath;SessionId=$session}
  }catch{return $null}finally{if($native){$native.Dispose()}}
}
function Test-WallpaperPreviousExecutable([string]$Executable,$RegisteredCodex) {
  # Direct launch may have no AppModel identity after Store deregisters the old
  # package. The old protected executable must still have the Store publisher.
  $registeredSignature=Get-AuthenticodeSignature -LiteralPath $RegisteredCodex.Executable -ErrorAction Stop
  $runningSignature=Get-AuthenticodeSignature -LiteralPath $Executable -ErrorAction Stop
  return $registeredSignature.Status -eq 'Valid' -and $runningSignature.Status -eq 'Valid' -and
    $registeredSignature.SignerCertificate.Subject -and
    $runningSignature.SignerCertificate.Subject -ceq $registeredSignature.SignerCertificate.Subject
}

function Get-WallpaperWarmEndpoint([string]$Root,[string]$ExpectedBinding,$RegisteredCodex) {
  try {
    $hint=Read-WallpaperRuntimeStatus (Join-Path $Root 'main-window.json')
    $endpoint=Read-WallpaperRuntimeStatus (Join-Path $Root 'cdp-endpoint.json')
    if($hint.schemaVersion -ne 2 -or $endpoint.schemaVersion -ne 1 -or $endpoint.address -cne '127.0.0.1'){return $null}
    $clientId=[int]$hint.clientId
    $port=[int]$endpoint.port
    $browser=[string]$hint.browserId
    $target=[string]$hint.mainTarget
    $cookie=[long]$hint.cookie
    $handle=[long]$hint.handle
    $started=([DateTimeOffset]$hint.startedAt).UtcTicks
    $exe=[string]$hint.executable
    if($clientId -le 0 -or $port -lt 9335 -or $port -gt 9354 -or $cookie -le 0 -or $handle -le 0 -or
      $browser -notmatch '^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$' -or $target -notmatch '^[0-9a-f]+$' -or
      $endpoint.browserId -cne $browser -or $endpoint.processId -ne $clientId -or $endpoint.executable -ine $exe -or
      $endpoint.sessionId -ne $hint.sessionId -or ([DateTimeOffset]$endpoint.createdAtUtc).UtcTicks -ne $started -or
      -not (Test-WallpaperOfficialCodexPath $exe)){return $null}
    $binding=@($clientId,$started,$handle,$cookie,$port,$browser,$target) -join ':'
    if($ExpectedBinding -and $ExpectedBinding -cne $binding){return $null}
    if(-not ('WallpaperClientWindow' -as [type])){Add-Type -Path (Join-Path $PSScriptRoot 'ClientWindow.cs')}
    $process=Get-Process -Id $clientId -ErrorAction Stop
    try {
      if($process.HasExited -or $process.SessionId -ne (Get-Process -Id $PID).SessionId -or $process.SessionId -ne $hint.sessionId -or
        $process.StartTime.ToUniversalTime().Ticks -ne $started -or $process.MainModule.FileName -ine $exe -or
        -not [WallpaperClientWindow]::Bound($handle,$clientId,$cookie)){return $null}
      $package=[WallpaperClientWindow]::RunningPackageName($process.Handle)
      $folder=Split-Path -Leaf (Split-Path -Parent (Split-Path -Parent $exe))
      if($folder -notmatch '^OpenAI\.Codex_(\d+\.\d+\.\d+\.\d+)_(?:x64|arm64)__2p2nqsd0c76g0$'){return $null}
      $version=$Matches[1]
      if($package -and $package -ine $folder){return $null}
      if(-not $package -and $exe -ine $RegisteredCodex.Executable -and -not (Test-WallpaperPreviousExecutable $exe $RegisteredCodex)){return $null}
      $codex=[pscustomobject]@{Executable=$exe;PackageFullName=$folder;Version=$version}
      $verified=Get-WallpaperVerifiedEndpoint -Port $port -Codex $codex -MainTarget $target
      if(-not $verified -or $verified.BrowserId -cne $browser -or $verified.RootProcessId -ne $clientId -or
        ([DateTimeOffset]$verified.RootCreatedAtUtc).UtcTicks -ne $started -or
        $process.HasExited -or -not [WallpaperClientWindow]::Bound($handle,$clientId,$cookie)){return $null}
      return [pscustomobject]@{port=$port;identity=$verified;reason='verified-warm-binding';Codex=$codex;MainTarget=$target;Handle=$handle;Cookie=$cookie}
    }finally{$process.Dispose()}
  }catch{return $null}
}

function Select-WallpaperCdpEndpoint {
  param([string]$Root,$Codex,[int[]]$Candidates=@(9335..9354),
    [scriptblock]$Probe={param($Port,$Install) Get-WallpaperVerifiedEndpoint -Port $Port -Codex $Install},
    [scriptblock]$Available={param($Port) Test-DreamSkinPortAvailable -Port $Port})
  foreach($port in @(Get-WallpaperCdpProbePorts $Root)){
    if($port -notin $Candidates){continue}
    $identity=& $Probe $port $Codex
    if($identity){return [pscustomobject]@{port=$port;identity=$identity;reason='verified-client-reused'}}
  }
  foreach($port in $Candidates){if(& $Available $port){return [pscustomobject]@{port=$port;identity=$null;reason=$(if($port -eq 9335){'default-port-available'}else{'occupied-port-preserved'})}}}
  throw '壁纸连接候选端口 9335–9354 均不可用；未结束或修改任何占用进程。'
}

# Only for a root already verified by Get-WallpaperVerifiedEndpoint in this
# bootstrap. A retained OS handle keeps identity stable even if a PID is reused.
function Get-WallpaperKnownRootIssue {
  param([Diagnostics.Process]$Process,$Identity,[int]$Port,$Codex)
  try{
    [void]$Process.Handle
    $Process.Refresh()
    if($Process.HasExited){return 'client-exited'}
    $matches=$Process.Id -eq $Identity.RootProcessId -and
      $Process.SessionId -eq $Identity.SessionId -and
      $Process.StartTime.ToUniversalTime().ToString('o') -ceq $Identity.RootCreatedAtUtc -and
      $Process.MainModule.FileName -ieq $Identity.RootExecutable -and
      $Identity.RootExecutable -ieq $Codex.Executable
    if(-not $matches){return 'client-changed'}
    if($Process.HasExited){return 'client-exited'}
  }catch{return 'client-unverified'}
  $rows=@(Get-DreamSkinPortListeners -Port $Port)
  if(-not $rows.Count){return 'listener-unavailable'}
  $owners=@($rows.OwningProcess|Select-Object -Unique)
  if(@($rows|Where-Object LocalAddress -notin @('127.0.0.1','::1')).Count -or
    $owners.Count -ne 1 -or $owners[0] -ne $Identity.RootProcessId){return 'listener-changed'}
}

function Get-WallpaperReverifiedEndpoint {
  param([Diagnostics.Process]$Process,$Identity,[int]$Port,$Codex,[ref]$Failure)
  $reason=Get-WallpaperKnownRootIssue $Process $Identity $Port $Codex
  if(-not $reason){
    $browser=Get-DreamSkinCdpBrowserIdentity -Port $Port
    $reason=Get-WallpaperKnownRootIssue $Process $Identity $Port $Codex
    if(-not $reason){
      if(-not $browser){$reason='browser-probe-unavailable'}
      elseif($browser.BrowserId -cne $Identity.BrowserId){$reason='browser-changed'}
    }
  }
  if($Failure){$Failure.Value=$reason}
  if($reason){return $null}
  return $Identity
}

function Get-WallpaperKnownRootEndpoint {
  param([Diagnostics.Process]$Process,$Identity,[int]$Port,$Codex,[switch]$HasRetainedHandle,[switch]$AllowPendingPage,[ref]$Failure)
  # A less-privileged entry may be able to inspect a process but not retain its
  # full Process.Handle. Keep the original complete verification in that case.
  $reason=$null
  $verified=if($HasRetainedHandle){Get-WallpaperReverifiedEndpoint -Process $Process -Identity $Identity -Port $Port -Codex $Codex -Failure ([ref]$reason)}
    else{Get-WallpaperVerifiedEndpoint -Port $Port -Codex $Codex -AllowPendingPage:$AllowPendingPage}
  if(-not $verified){if($Failure){$Failure.Value=if($reason){$reason}else{'endpoint-unverified'}};return $null}
  if($verified.RootProcessId -ne $Identity.RootProcessId -or
    $verified.RootCreatedAtUtc -cne $Identity.RootCreatedAtUtc -or $verified.RootExecutable -ine $Identity.RootExecutable -or
    $verified.SessionId -ne $Identity.SessionId -or $verified.BrowserId -cne $Identity.BrowserId){if($Failure){$Failure.Value='endpoint-changed'};return $null}
  if($Failure){$Failure.Value=$null}
  return $verified
}
function Wait-WallpaperKnownRootEndpoint {
  param([Diagnostics.Process]$Process,$Identity,[int]$Port,$Codex,[switch]$HasRetainedHandle,[switch]$AllowPendingPage,[scriptblock]$Pause={Start-Sleep -Milliseconds 150})
  for($attempt=1;$attempt -le 3;$attempt++){
    $failure=$null
    $verified=Get-WallpaperKnownRootEndpoint -Process $Process -Identity $Identity -Port $Port -Codex $Codex -HasRetainedHandle:$HasRetainedHandle -AllowPendingPage:$AllowPendingPage -Failure ([ref]$failure)
    if($verified -or $failure -notin @('browser-probe-unavailable','listener-unavailable','endpoint-unverified') -or $attempt -eq 3){
      return [pscustomobject]@{identity=$verified;failure=$failure;attempts=$attempt}
    }
    & $Pause
  }
}
function Get-WallpaperVerifiedEndpointForAnyRegistered([string]$Root) {
  foreach($port in @(Get-WallpaperCdpProbePorts $Root)){
    foreach($install in @(Get-WallpaperCodexInstalls|Where-Object {$_.PackageFamilyName -ceq 'OpenAI.Codex_2p2nqsd0c76g0' -and $_.SignatureKind -eq 'Store'})){
      $identity=Get-WallpaperVerifiedEndpoint -Port $port -Codex $install
      if($identity){return [pscustomobject]@{Identity=$identity;Codex=$install;Port=$port}}
    }
  }
  return $null
}
function Save-WallpaperCdpEndpoint([string]$Root,[int]$Port,$Identity) {
  if($Port -lt 9335 -or $Port -gt 9354 -or -not $Identity.BrowserId -or $Identity.RootProcessId -le 0){throw 'Cannot save an unverified wallpaper endpoint'}
  $record=[ordered]@{schemaVersion=1;address='127.0.0.1';port=$Port;browserId=$Identity.BrowserId;processId=$Identity.RootProcessId;createdAtUtc=$Identity.RootCreatedAtUtc;executable=$Identity.RootExecutable;sessionId=$Identity.SessionId;updatedAt=[DateTimeOffset]::UtcNow.ToString('o')}
  $file=Join-Path $Root 'cdp-endpoint.json';$next=$file+'.next'
  [IO.File]::WriteAllText($next,($record|ConvertTo-Json -Depth 4),[Text.UTF8Encoding]::new($false));[IO.File]::Move($next,$file,$true)
}
