$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot '../windows/LaunchPolicy.ps1')
function Assert-Policy($Condition,[string]$Message){if(-not $Condition){throw $Message}}
Set-WallpaperTrustedPackageRoots @([pscustomobject]@{PackageFamilyName='OpenAI.Codex_2p2nqsd0c76g0';SignatureKind='Store';PackageRoot='C:\Program Files\WindowsApps\OpenAI.Codex_1.0.0.0_x64__2p2nqsd0c76g0'})
& {
  function Get-WallpaperCodexInstalls { @([pscustomobject]@{PackageFamilyName='OpenAI.Codex_other';SignatureKind='Store'},[pscustomobject]@{PackageFamilyName='OpenAI.Codex_2p2nqsd0c76g0';SignatureKind='Store'}) }
  Assert-Policy ((Get-WallpaperRegisteredCodex).PackageFamilyName -ceq 'OpenAI.Codex_2p2nqsd0c76g0') 'Another Store publisher could replace the official package'
}
& {
  . (Join-Path $PSScriptRoot '../vendor/codex-dynamic-skin/scripts/common-windows.ps1')
  $official=[pscustomobject]@{Name='OpenAI.Codex';InstallLocation='C:\Fixture';PackageFullName='OpenAI.Codex_fixture';PackageFamilyName='OpenAI.Codex_2p2nqsd0c76g0';SignatureKind='Store';IsDevelopmentMode=$false;Version=[version]'26.1.0.0'}
  $main=[pscustomobject]@{Id='App';Executable='app/ChatGPT.exe'}
  $secondary=[pscustomobject]@{Id='Skydive';Executable='app\ChatGPT.exe'}
  $entries=@($secondary,$main)
  function Get-AppxPackage {param($Name) $official}
  function Get-AppxPackageManifest {param($Package) @{Package=@{Applications=@{Application=$entries}}}}
  function Test-Path {param($LiteralPath) $LiteralPath -eq 'C:\Fixture\app\ChatGPT.exe'}
  foreach($case in @(@($secondary,$main),@($main,$secondary),@($main))){
    $entries=$case
    $install=Get-WallpaperRegisteredCodex
    Assert-Policy ($install.AppUserModelId -ceq 'OpenAI.Codex_2p2nqsd0c76g0!App') 'Wrong Codex activation ID'
    Assert-Policy ($entries.Count -eq $case.Count) 'The package manifest must stay intact'
  }
  foreach($case in @(@($secondary),@($main,$main),@($secondary,@{Id='App';Executable='other/ChatGPT.exe'}))){
    $entries=$case
    Assert-Policy (@(Get-WallpaperCodexInstalls).Count -eq 0) 'An ambiguous or invalid main entry must be rejected'
  }
  $entries=@($secondary,$main)
  $ext=[pscustomobject]@{Category='windows.appExecutionAlias';Executable='';AppExecutionAlias=@{ExecutionAlias=@(@{Alias='renamed-client.exe'})}}
  $main|Add-Member NoteProperty Extensions @{Extension=$ext}
  $secondary|Add-Member NoteProperty Extensions @{Extension=@{Category='windows.appExecutionAlias';AppExecutionAlias=@{ExecutionAlias=@{Alias='skydive.exe'}}}}
  $verified={param($path,$install) [IO.Path]::GetFileName($path) -ceq 'renamed-client.exe'}
  Assert-Policy ((Resolve-WallpaperAppAlias $main $install $verified).state -eq 'verified') 'Renamed main alias rejected'
  Assert-Policy ((Resolve-WallpaperAppAlias $main $install {return $false}).state -eq 'unverified') 'Unexpected alias mapping accepted'
  $ext.Executable='app\other.exe'
  Assert-Policy ((Resolve-WallpaperAppAlias $main $install $verified).state -eq 'missing') 'Alternate executable accepted'
  $ext.Executable=''
  $ext.AppExecutionAlias.ExecutionAlias+=@{Alias='other.exe'}
  Assert-Policy ((Resolve-WallpaperAppAlias $main $install $verified).state -eq 'ambiguous') 'Ambiguous aliases accepted'
  $ext.AppExecutionAlias.ExecutionAlias=@(@{Alias='..\outside.exe'})
  Assert-Policy ((Resolve-WallpaperAppAlias $main $install {return $true}).state -eq 'invalid') 'Alias path traversal accepted'
  $official.IsDevelopmentMode=$true
  Assert-Policy (@(Get-WallpaperCodexInstalls).Count -eq 0) 'Development package accepted'
  $official.IsDevelopmentMode=$false
  $official.SignatureKind='Enterprise'
  Assert-Policy (@(Get-WallpaperCodexInstalls).Count -eq 0) 'Non-Store package accepted'
  $official.SignatureKind='Store'
  $official.PackageFamilyName='OpenAI.Codex_other'
  Assert-Policy (@(Get-WallpaperCodexInstalls).Count -eq 0) 'Different publisher accepted'
}
function Client($Version,$Id,$Session=1,$Command=''){
  [pscustomobject]@{Name='ChatGPT.exe';ExecutablePath="C:\Program Files\WindowsApps\OpenAI.Codex_${Version}_x64__2p2nqsd0c76g0\app\ChatGPT.exe";ProcessId=$Id;SessionId=$Session;CommandLine=$Command}
}
$old=Client '26.1016.8622.0' 101
$new=Client '26.1021.3705.0' 102
$child=Client '26.1021.3705.0' 103 1 '--type=renderer'
$foreign=Client '26.1021.3705.0' 104 2
$untrusted=[pscustomobject]@{Name='ChatGPT.exe';ExecutablePath='C:\Downloads\ChatGPT.exe';ProcessId=105;SessionId=1;CommandLine=''}
$selected=@(Select-WallpaperCodexProcesses @($old,$new,$child,$foreign,$untrusted) 1)
Assert-Policy ($selected.Count -eq 3) 'Cross-version/session/path selection failed'
Assert-Policy ($selected.ProcessId -contains 101 -and $selected.ProcessId -contains 102) 'Old/new root omitted'
foreach($client in @($old,$new)){
  $blocked=$false;try{Assert-WallpaperClientAbsent @($client)}catch{$blocked=$true}
  Assert-Policy $blocked 'Existing main process was not blocked'
}
Assert-WallpaperClientAbsent @($child)
Assert-WallpaperClientAbsent @()
Assert-WallpaperClientAbsent @($old,$child) 101
$blocked=$false;try{Assert-WallpaperClientAbsent @($old,$new,$child) 101}catch{$blocked=$true}
Assert-Policy $blocked 'CDP owner reuse hid a second root'
$unknown=Client '26.1021.3705.0' 106
$unknown.ExecutablePath=$null
$unknown.ProcessId=$PID # A live unreadable/mismatched identity must block; a gone fixture PID may now drain safely.
$blocked=$false;try{Select-WallpaperCodexProcesses @($unknown) 1}catch{$blocked=$true}
Assert-Policy $blocked 'Unreadable identity was ignored'
$arguments=@(Get-WallpaperDebugArguments 9335)
Assert-Policy ($arguments.Count -eq 2 -and -not ($arguments -match '--user-data-dir')) 'Independent profile reintroduced'
Assert-Policy (-not (Test-WallpaperOfficialCodexPath 'E:\user-project\WindowsApps\OpenAI.Codex_unrelatedpublisher\app\ChatGPT.exe')) 'Imitation package path was trusted'
Assert-Policy (-not (Test-WallpaperOfficialCodexPath 'E:\user-project\WindowsApps\OpenAI.Codex_26.1.1.1_x64__2p2nqsd0c76g0\app\ChatGPT.exe')) 'Imitation WindowsApps root was trusted'
Assert-Policy (-not (Test-WallpaperOfficialCodexPath 'C:\Program Files\WindowsApps\OpenAI.Codex_26.1.1.1_x64__unrelatedpublisher\app\ChatGPT.exe')) 'Unknown publisher was trusted'
$ambiguous=Client '26.1.1.1' 107;$ambiguous.ExecutablePath='E:\OtherRoot\WindowsApps\OpenAI.Codex_26.1.1.1_x64__2p2nqsd0c76g0\app\ChatGPT.exe'
$blocked=$false;try{Select-WallpaperCodexProcesses @($ambiguous) 1|Out-Null}catch{$blocked=$true}
Assert-Policy $blocked 'An ambiguous old install root would permit a second client'
$data=Join-Path ([IO.Path]::GetTempPath()) 'cwb-policy-fixture';$code=Join-Path $data 'versions/release-aaaaaaaaaaaaaaaa';$node='C:\Runtime\node.exe';$now=[DateTimeOffset]::UtcNow
$oldHost=Join-Path $data 'versions/release-bbbbbbbbbbbbbbbb/src/video-cdp-host.mjs'
$process=[pscustomobject]@{ProcessId=123;ExecutablePath=$node;CommandLine=('"'+$node+'" --expose-gc "'+$oldHost+'" --cdp-port 9335')}
$status=[pscustomobject]@{pid=123;browserId='current-browser';updatedAt=$now.ToString('o')}
Assert-Policy ((Get-WallpaperHostDecision $process $status $data $code $node 'current-browser' $now) -eq 'reuse') 'Healthy previous-version host would be duplicated'
$status.updatedAt=$now.AddSeconds(-30).ToString('o')
Assert-Policy ((Get-WallpaperHostDecision $process $status $data $code $node 'current-browser' $now) -eq 'conflict') 'Stale previous-version host would be duplicated'
$status.updatedAt=$now.ToString('o');$process.ExecutablePath='C:\OldRuntime\node.exe'
Assert-Policy ((Get-WallpaperHostDecision $process $status $data $code $node 'current-browser' $now) -eq 'conflict') 'Old Node runtime host would be duplicated'
$unreported=[pscustomobject]@{Name='node.exe';CommandLine=$process.CommandLine}
Assert-Policy (@(Select-WallpaperOwnedHosts @($unreported) $data $code).Count -eq 1) 'Missing status would hide the old host'
foreach($bad in @(($data+'-foreign\versions\release-bbbbbbbbbbbbbbbb\src\video-cdp-host.mjs'),($oldHost+'.backup'),($data+'\versions\release-bbbbbbbbbbbbbbbb\..\src\video-cdp-host.mjs'))){
  Assert-Policy (-not (Test-WallpaperHostScript ('node.exe "'+$bad+'"') $data $code)) 'Host path boundary failed'
}
Write-Output 'PASS: old/new roots blocked; renderer allowed; foreign session/path excluded; official default profile retained.'

$snapshot=[pscustomobject]@{Id=201;Created=100;Path='verified-client';IsMain=$true}
$helper=[pscustomobject]@{Id=202;Created=101;Path='verified-client';IsMain=$false}
$script:drainRead=0
$drained=Wait-WallpaperStartupDrain -Initial @($snapshot,$helper) -Checks 4 -Pause {} -ReadSnapshot {
  $script:drainRead++
  if($script:drainRead -eq 1){$snapshot;$helper}elseif($script:drainRead -eq 2){$helper}
}
Assert-Policy ($drained.reason -eq 'helpers-only' -and $drained.remaining[0].Id -eq $helper.Id -and $script:drainRead -eq 2) 'An exited root still waited for a lingering helper'
$drained=Wait-WallpaperStartupDrain -Initial @($snapshot) -Pause {throw 'Must not wait after all processes have exited'} -ReadSnapshot {}
Assert-Policy ($drained.reason -eq 'exit-completed' -and -not $drained.remaining.Count) 'An empty snapshot did not finish the shutdown drain'
$replacement=[pscustomobject]@{Id=201;Created=200;Path='verified-client';IsMain=$true}
$drained=Wait-WallpaperStartupDrain -Initial @($snapshot) -Pause {throw 'Must not wait for another activation'} -ReadSnapshot {$replacement}
Assert-Policy ($drained.reason -eq 'new-client-preserved') 'PID reuse hid a new main process'
$drained=Wait-WallpaperStartupDrain -Initial @($helper) -Checks 1 -Pause {} -ReadSnapshot {$helper}
Assert-Policy ($drained.reason -eq 'helpers-only') 'A lingering renderer was classified as a live client root'
$drained=Wait-WallpaperStartupDrain -Initial @($snapshot) -Checks 1 -Pause {} -ReadSnapshot {$snapshot}
Assert-Policy ($drained.reason -eq 'client-still-running') 'An ordinary client was allowed to be replaced'
$start=[datetime]::UtcNow
$request=@{Id=101;SessionId=1;StartTime=$start}
$candidate=@{ProcessId=102;ParentProcessId=101;SessionId=1;ExecutablePath=$new.ExecutablePath;CreationDate=$start;CommandLine=$arguments -join ' '}
$install=@{Executable=$new.ExecutablePath}
Assert-Policy (Test-WallpaperLaunchOwner $candidate $request $start.Ticks 9335 $install) 'Verified handoff rejected'
foreach($change in @{ParentProcessId=103;SessionId=2;CreationDate=$start.AddSeconds(-1);CommandLine='--remote-debugging-port=93350';ExecutablePath=$old.ExecutablePath}.GetEnumerator()){
  $wrong=$candidate.Clone();$wrong[$change.Key]=$change.Value
  Assert-Policy (!(Test-WallpaperLaunchOwner $wrong $request $start.Ticks 9335 $install)) ('False handoff: '+$change.Key)
}
$candidate.ProcessId=101;$candidate.CreationDate=$start.AddSeconds(1)
Assert-Policy (!(Test-WallpaperLaunchOwner $candidate $request $start.Ticks 9335 $install)) 'PID reuse ignored'
Write-Output 'PASS: bounded drain, handoff attribution and new-main/PID-reuse preservation.'
$script:slowReads=0
$drained=Wait-WallpaperStartupDrain -Initial @($snapshot) -TimeoutMilliseconds 1 -Pause {throw 'Deadline was ignored'} -ReadSnapshot {
  $script:slowReads++;Start-Sleep -Milliseconds 5;$snapshot
}
Assert-Policy ($drained.reason -eq 'client-still-running' -and $script:slowReads -eq 1) 'Slow snapshot costs were excluded from the shutdown deadline'
