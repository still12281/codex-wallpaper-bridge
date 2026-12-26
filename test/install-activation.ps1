$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot '../windows/InstallActivation.ps1')
. (Join-Path $PSScriptRoot '../windows/Runtime.ps1')
$root=Join-Path ([IO.Path]::GetTempPath()) ('cwb-activation-'+[guid]::NewGuid())
$node=(Get-Command node.exe -ErrorAction Stop).Source
$pwsh=(Get-Process -Id $PID).Path
$pointer=Join-Path $root 'launch-script.txt'
[void][IO.Directory]::CreateDirectory($root)
$settings=Join-Path $root 'settings.json'
Write-WallpaperInstallText $settings 'private fixture'
function New-TestRelease([string]$Name,[int]$Code) {
  $script="param([switch]`$InspectOnly)`r`nif(-not `$InspectOnly){exit 99}`r`nWrite-Output '$Name'`r`nexit $Code`r`n"
  $bytes=[Text.Encoding]::UTF8.GetPreamble()+[Text.Encoding]::UTF8.GetBytes($script)
  $sha=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData([byte[]]$bytes)).ToLowerInvariant()
  $repair=[Text.Encoding]::UTF8.GetBytes('fixture')
  $repairHash=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($repair)).ToLowerInvariant()
  $manifest=Join-Path $root ($Name+'.json')
  Write-WallpaperInstallText $manifest (@{schemaVersion=2;files=@(@{path='windows/Start-CodexWallpaper.ps1';utf8Bytes=$bytes.Length;sha256=$sha},@{path='Repair.cmd';utf8Bytes=7;sha256=$repairHash})}|ConvertTo-Json -Depth 5 -Compress)
  $source=Join-Path $root ('versions/release-'+(Get-WallpaperInstallHash $manifest).Substring(0,16))
  [void][IO.Directory]::CreateDirectory((Join-Path $source 'windows'))
  [IO.File]::Copy($manifest,(Join-Path $source 'release-manifest.json'))
  [IO.File]::WriteAllBytes((Join-Path $source 'Repair.cmd'),$repair)
  $file=Join-Path $source 'windows/Start-CodexWallpaper.ps1'
  [IO.File]::WriteAllBytes($file,$bytes)
  return $file
}
function Assert-Active([string]$Script) {
  if((Get-WallpaperInstallPointer $root) -ine $Script -or [IO.File]::ReadAllText($settings) -cne 'private fixture'){throw 'Unexpected pointer or data change'}
}
function New-TestPlan([string]$Candidate) {
  $source=Split-Path -Parent (Split-Path -Parent $Candidate)
  $bundle=Join-Path $root ('launchers/'+(Split-Path -Leaf $source))
  Push-Location -LiteralPath (Split-Path -Parent $pwsh)
  try{& $pwsh -NoProfile -File (Join-Path $PSScriptRoot '../windows/Build-Launcher.ps1') -OutputDirectory $bundle -NoIcon -DeferLaunchScript | Out-Host}
  finally{Pop-Location}
  if($LASTEXITCODE){throw 'Fixture build failed'}
  $hashes=Get-WallpaperBundleHashes $bundle
  Write-WallpaperInstallText (Join-Path $bundle 'build.json') ($hashes|ConvertTo-Json)
  $plan=[ordered]@{root=$root;previous=Get-WallpaperInstallPointer $root;candidate=$Candidate;hashes=$hashes;phase='prepared';runtime=[IO.File]::ReadAllText((Join-Path $bundle 'launcher-runtime.json'))}
  Set-WallpaperInstallPhase $plan 'prepared'
  $plan
}
$old=New-TestRelease 'previous' 0
$next=New-TestRelease 'candidate' 0
$failed=New-TestRelease 'failed' 1
Write-WallpaperInstallText $pointer $old
$plan=New-TestPlan $next
Assert-Active $old
$bundle=Join-Path $root ('launchers/'+(Split-Path -Leaf (Split-Path -Parent (Split-Path -Parent $next))))
[IO.File]::Copy((Join-Path $bundle 'CodexEntry.exe'),(Join-Path $root 'CodexEntry.exe'))
Write-WallpaperInstallText (Join-Path $root 'launcher-runtime.json') $plan.runtime
$child=Join-Path $root 'stop.ps1'
Write-WallpaperInstallText $child @'
param($Module,$StopAt,$Node)
$ErrorActionPreference='Stop'
. $Module
$plan=Get-Content -LiteralPath (Join-Path $PSScriptRoot 'install-transaction.json') -Raw|ConvertFrom-Json
$original=${function:Set-WallpaperInstallPhase}
function Set-WallpaperInstallPhase($Plan,[string]$Phase){
  & $original $Plan $Phase
  if($Phase -eq $StopAt){[Environment]::Exit(83)}
}
Switch-WallpaperInstallVersion $plan $Node
'@
foreach($phase in 'activating','checking'){
  & $pwsh -NoProfile -File $child (Join-Path $PSScriptRoot '../windows/InstallActivation.ps1') $phase $node
  if($LASTEXITCODE -ne 83){throw "Did not reach interrupt point $phase"}
  $expected=if($phase -eq 'activating'){$old}else{$next}
  Assert-Active $expected
  Invoke-WallpaperEntryCheck $root
  $output=[IO.File]::ReadAllText((Join-Path $root 'entry-runtime-check.log')).Trim()
  if($output -cne $(if($phase -eq 'activating'){'previous'}else{'candidate'})){throw "Mixed launcher after $phase"}
}
Switch-WallpaperInstallVersion $plan $node
Assert-Active $next
$bad=New-TestPlan $failed
# Interrupt after the switch, then interrupt a fresh setup before it can
# finish the check. Neither retry may promote the untested script to fallback.
& $pwsh -NoProfile -File $child (Join-Path $PSScriptRoot '../windows/InstallActivation.ps1') checking $node
if($LASTEXITCODE -ne 83){throw 'Candidate did not reach inspection'}
Assert-Active $failed
$request=[guid]::NewGuid().ToString()
foreach($attempt in 1,2){
  $bad=New-WallpaperInstallPlan $root (Split-Path -Parent (Split-Path -Parent $failed)) ([guid]::NewGuid().ToString('N')) $request @{} @{}
  if($bad.previous -ine $next -or -not $bad.panelUpdateId){throw "Lost the verified fallback or pending operation on retry $attempt"}
  $request=''
}
try{Switch-WallpaperInstallVersion $bad $node;throw 'Unexpected activation success'}catch{if($_.Exception.Message -notmatch 'failed its runtime check'){throw}}
Assert-Active $next
if($bad.phase -ne 'rolled-back'){throw 'Failed entry did not roll back'}
Invoke-WallpaperEntryCheck $root
if([IO.File]::ReadAllText((Join-Path $root 'entry-runtime-check.log')).Trim() -cne 'candidate'){throw 'Rollback did not restore the prior entry'}
# A runtime-only reinstall uses the same release folder. Preserve the original
# runtime bytes across an abrupt exit and a failed second inspection.
$source=Split-Path -Parent (Split-Path -Parent $next)
$runtime=Join-Path $bundle 'launcher-runtime.json'
$originalHash=Get-WallpaperInstallHash $runtime
$same=New-WallpaperInstallPlan $root $source ([guid]::NewGuid().ToString('N')) '' @{} @{}
$same.runtime='{}'
Set-WallpaperInstallPhase $same 'prepared'
& $pwsh -NoProfile -File $child (Join-Path $PSScriptRoot '../windows/InstallActivation.ps1') checking $node
if($LASTEXITCODE -ne 83 -or (Get-WallpaperInstallHash $runtime) -ceq $originalHash){throw 'Runtime switch not exercised'}
$retry=New-WallpaperInstallPlan $root $source ([guid]::NewGuid().ToString('N')) '' @{} @{}
$retry.runtime='{"fixture":true}'
& {
  function Invoke-WallpaperEntryCheck {throw 'fixture failure'}
  try{Switch-WallpaperInstallVersion $retry $node;throw 'Unexpected same-release success'}catch{if($_.Exception.Message -ne 'fixture failure'){throw}}
}
Assert-Active $next
if((Get-WallpaperInstallHash $runtime) -cne $originalHash){throw 'Runtime rollback did not preserve the original bytes'}
Invoke-WallpaperEntryCheck $root
Write-Output 'PASS: compiled entry, interrupted setup, repeated retries, script and runtime rollback, preserved settings.'
