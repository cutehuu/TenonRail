param([ValidateSet('Apply','Restore','Status')][string]$Action='Status',[switch]$TestProject,[string]$Root='')
[Console]::OutputEncoding = [Text.Encoding]::UTF8
if(Get-Variable PSStyle -ErrorAction SilentlyContinue){$PSStyle.OutputRendering='PlainText'}
$ErrorActionPreference='Stop'
$station=Join-Path $env:ProgramData 'TenonRail-Writer'
$project=if($Root){$Root}elseif($TestProject){(Get-Content -Raw (Join-Path $station 'fixture.path')).Trim()}else{'<PROJECT_HOME>'}
$root=[IO.Path]::GetFullPath($project).TrimEnd('\')
# (state 按根决定，见上)
$catalog=Get-Content -Raw -LiteralPath (Join-Path $station 'acl-scope.json') | ConvertFrom-Json
$mainRoot=[IO.Path]::GetFullPath($catalog.root).TrimEnd('\')
if($root -eq $mainRoot){
  $roots=@($catalog.roots)
  if($TestProject){$state=Join-Path $station 'fixture-acl.json'}else{$state=Join-Path $station 'main-acl.json'}
}else{
  $hit=@($catalog.multi) | Where-Object { $_ -and ([IO.Path]::GetFullPath($_.root).TrimEnd('\') -eq $root) } | Select-Object -First 1
  if(-not $hit){throw ('根未在 acl-scope 登记：'+$root)}
  $roots=@($hit.roots)
  $state=Join-Path $station ((Split-Path -Leaf $root)+'-acl.json')
}
if(@($catalog.links).Count){throw '链接核验未通过'}
$section=[Security.AccessControl.AccessControlSections]::Access
function Read-AccessRules([string]$target){
  (Get-Acl -LiteralPath $target).GetSecurityDescriptorSddlForm($section)
}
if($Action -eq 'Status'){
  if(!(Test-Path -LiteralPath $state)){'尚未切换';return}
  $j=Get-Content -Raw -LiteralPath $state | ConvertFrom-Json
  if($j.root -ne $root){throw '恢复记录根目录不符'}
  $drift=@()
  if($j.status -in 'applied','restored'){
    foreach($entry in $j.entries){
      if(!(Test-Path -LiteralPath $entry.path)){$drift+=$entry.path;continue}  # D2: 缺失也报漂移，不能静默算 applied
      $expected=if($j.status -eq 'applied'){$entry.after}else{$entry.before}
      try{$matches=(Read-AccessRules $entry.path) -eq $expected}catch{$matches=$false}
      if(!$matches){$drift+=$entry.path}
    }
  }
  $status=if($drift.Count){'drift'}else{$j.status}
  [PSCustomObject]@{root=$root;status=$status;targets=$j.entries.Count;drift=$drift;state=$state}
  if($drift.Count){exit 3}
  return
}
function Save-Journal($journal){
  $tmp=$state+'.'+[guid]::NewGuid().ToString('N')
  [IO.File]::WriteAllText($tmp,($journal | ConvertTo-Json -Depth 6))
  [IO.File]::Move($tmp,$state,$true)
}
function Undo-Switch($journal){
  if($journal.root -ne $root){throw '恢复记录根目录不符'}
  $entries=@($journal.entries)
  [array]::Reverse($entries)
  foreach($entry in $entries){
    if(!(Test-Path -LiteralPath $entry.path)){continue}  # D2: 目标已不存在，无需回滚 ACL
    $now=Read-AccessRules $entry.path
    if($now -ne $entry.before -and $now -ne $entry.after){throw ('有其他权限修改，尚未开始本次恢复：'+$entry.path)}
  }
  foreach($entry in $entries){
    $acl=Get-Acl -LiteralPath $entry.path
    $now=$acl.GetSecurityDescriptorSddlForm($section)
    if($now -eq $entry.before){continue}
    if($now -ne $entry.after){throw ('ACL 在本轮后有其他修改，保留并联核对：'+$entry.path)}
    $acl.SetSecurityDescriptorSddlForm($entry.before,$section)
    Set-Acl -LiteralPath $entry.path -AclObject $acl
    if((Read-AccessRules $entry.path) -ne $entry.before){throw ('原权限回读不一致：'+$entry.path)}
  }
  $journal.status='restored'
  Save-Journal $journal
}
if($Action -eq 'Restore'){Undo-Switch (Get-Content -Raw -LiteralPath $state | ConvertFrom-Json);return}
if(Test-Path $state){
  $prev=Get-Content -Raw -LiteralPath $state | ConvertFrom-Json
  if($prev.status -ne 'restored'){
    if($prev.status -ne 'applied'){throw '已有切换记录；先查 Status 或从原记录恢复'}
    $allAfter=$true
    foreach($entry in @($prev.entries)){
      if(!(Test-Path -LiteralPath $entry.path)){$allAfter=$false;continue}
      try{if((Read-AccessRules $entry.path) -ne $entry.after){$allAfter=$false}}catch{$allAfter=$false}
    }
    if($allAfter){throw '已有切换记录；先查 Status 或从原记录恢复'}
    # A14e 漂移修复：旧范围已不完整 applied。先归档旧账，只恢复仍精确等于 after 的条目；
    # 已是 before 或未知漂移的条目不动，交给新的整根 Apply 覆盖。
    [IO.File]::Copy($state,($state+'.'+[guid]::NewGuid().ToString('N')+'.drift.bak'))
    $entries=@($prev.entries); [array]::Reverse($entries)
    foreach($entry in $entries){
      if(!(Test-Path -LiteralPath $entry.path)){continue}
      if((Read-AccessRules $entry.path) -ne $entry.after){continue}
      $acl=Get-Acl -LiteralPath $entry.path
      $acl.SetSecurityDescriptorSddlForm($entry.before,$section)
      Set-Acl -LiteralPath $entry.path -AclObject $acl
      if((Read-AccessRules $entry.path) -ne $entry.before){throw ('漂移修复回读不一致：'+$entry.path)}
    }
    $prev.status='restored'
    $prev | Add-Member -NotePropertyName driftRepairedAt -NotePropertyValue ([datetime]::UtcNow.ToString('O')) -Force
    Save-Journal $prev
  }
  [IO.File]::Copy($state,($state+'.'+[guid]::NewGuid().ToString('N')+'.bak'))
}
$writerSid=(Get-Content -Raw -LiteralPath (Join-Path $station 'writer.sid')).Trim()
$ids=@((Get-LocalUser | Where-Object {$_.Enabled -and $_.SID.Value -ne $writerSid}).SID.Value)
$ids+= (Get-LocalGroup -Name 'CodexSandboxUsers').SID.Value
$mask=[Security.AccessControl.FileSystemRights]'WriteData,AppendData,Delete,DeleteSubdirectoriesAndFiles,WriteAttributes,WriteExtendedAttributes'
$journal=@{root=$root;status='applying';started=[datetime]::UtcNow.ToString('O');entries=@();writer=$writerSid;hosts=$ids}
if($root -ne $mainRoot -and ($roots -notcontains '')){throw '非主根保护范围必须覆盖项目根（roots 需包含空字符串）'}
$paths=@(); if($root -eq $mainRoot){$paths=@('')}   # D2: 显式数组，避免 $null+字符串 拼接
foreach($rel in $roots){
  if($null -eq $rel){$rel=''}
  if($rel -ne '' -and ($rel -match '(^|[\\/])\.\.([\\/]|$)' -or $rel -match '^\.(git|agents|aws|codex|worktrees)([/\\]|$)' -or [IO.Path]::IsPathRooted($rel))){throw '目录超出批准范围'}
  $full=if($rel){[IO.Path]::GetFullPath((Join-Path $root $rel))}else{$root}
  if($full -ne $root -and !$full.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)){throw '路径越界'}
  if(!(Test-Path -LiteralPath $full)){throw ('保护范围含不存在的路径：'+$(if($rel){$rel}else{'(项目根)'}))}
  if($paths -notcontains $rel){$paths+=$rel}
}
if($paths.Count -eq 0){throw '保护范围为空'}
try{
  foreach($rel in $paths){
    $full=if($rel){[IO.Path]::GetFullPath((Join-Path $root $rel))}else{$root}
    $item=Get-Item -Force -LiteralPath $full
    if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw ('检测到重解析点：'+$full)}
    $inherit=if($item.PSIsContainer){'ContainerInherit,ObjectInherit'}else{'None'}
    $acl=Get-Acl -LiteralPath $full
    # 2026-12-08 治本：账本污染自检。
    # 病：账本被人工挪开后，下一次 Apply 会把"已经锁着"的 ACL 当成 before 记进账本；
    #     此后 Restore 就是"还原到已锁状态"——报 restored、drift 为空，实际永远解不开。
    # 治：Apply 前若发现目标已带本工具的 DENY，直接拒绝，逼先清账。
    foreach($rule in @($acl.Access)){
      if($rule.AccessControlType -ne 'Deny'){continue}
      try{$rsid=$rule.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value}catch{continue}
      if($ids -contains $rsid){
        throw ('账本已被污染：'+$full+' 已是锁定状态。先清账（挪开 main-acl.json 或手工解锁）再 Apply——否则 before 会记成已锁，Restore 永远解不开。')
      }
    }
    $before=$acl.GetSecurityDescriptorSddlForm($section)
    foreach($id in $ids){
      $rule=[Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new($id),$mask,$inherit,'None','Deny')
      $acl.AddAccessRule($rule)
    }
    $after=$acl.GetSecurityDescriptorSddlForm($section)
    $journal.entries+=@{path=$full;before=$before;after=$after}
    Save-Journal $journal
    Set-Acl -LiteralPath $full -AclObject $acl
    $observed=(Get-Acl -LiteralPath $full).GetSecurityDescriptorSddlForm($section)
    if($observed -ne $after){throw ('DACL 回读不一致：'+$full)}
  }
  $journal.status='applied';Save-Journal $journal
  Write-Output ("Windows 目录权限已切换；目标 "+$journal.entries.Count+" 处；恢复记录 "+$state)
} catch {
  $original=$_.Exception.Message
  try{Undo-Switch $journal}catch{throw ("切换失败："+$original+"；恢复提示："+$_.Exception.Message)}
  throw ("切换失败，已恢复："+$original)
}
