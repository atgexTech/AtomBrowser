param(
  [Parameter(Mandatory=$true)][string]$InstallDir,
  [Parameter(Mandatory=$true)][string]$Archive,
  [Parameter(Mandatory=$true)][string]$Sha256,
  [Parameter(Mandatory=$true)][string]$Version,
  [string]$BaseVersion = '',
  [Parameter(Mandatory=$true)][string]$UpdatesDir,
  [Parameter(Mandatory=$true)][int]$ParentPid,
  [string]$Handshake = '',
  [switch]$NoRestart
)
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Write-JsonFile([string]$File, $Value) {
  [System.IO.File]::WriteAllText($File, ($Value | ConvertTo-Json -Depth 4), $utf8)
}
function Move-WithRetry([string]$From, [string]$To) {
  for ($i = 0; $i -lt 30; $i++) {
    try { [System.IO.Directory]::Move($From, $To); return }
    catch { if ($i -eq 29) { throw }; Start-Sleep -Seconds 1 }
  }
}
function Remove-OwnedStage([string]$Dir, [string]$Parent, [string]$Prefix) {
  if ([System.IO.Path]::GetDirectoryName($Dir) -eq $Parent -and
      [System.IO.Path]::GetFileName($Dir).StartsWith($Prefix) -and
      (Test-Path -LiteralPath $Dir -PathType Container)) {
    Remove-Item -LiteralPath $Dir -Recurse -Force
  }
}
function Get-SafeRelativePath([string]$Name) {
  if (!$Name -or $Name.Length -gt 240 -or $Name -match '[\\:\x00-\x1f<>"|?*]' -or $Name.StartsWith('/')) { throw 'Unsafe archive path.' }
  $relative = $Name.TrimEnd('/')
  foreach ($part in $relative.Split('/')) {
    if (!$part -or $part -eq '.' -or $part -eq '..' -or $part -match '[. ]$' -or
        $part -match '^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)') { throw 'Unsafe archive path.' }
  }
  return $relative
}
function Get-StagePath([string]$Relative, [string]$StagePrefix) {
  $dest = [System.IO.Path]::GetFullPath((Join-Path $stage ($Relative.Replace('/', '\'))))
  if (!$dest.StartsWith($StagePrefix, [StringComparison]::OrdinalIgnoreCase)) { throw 'Archive path escaped staging directory.' }
  return $dest
}
function Get-FileHashHex([string]$File) {
  $stream = [System.IO.File]::OpenRead($File)
  $hash = [System.Security.Cryptography.SHA256]::Create()
  try { return [BitConverter]::ToString($hash.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
  finally { $stream.Dispose(); $hash.Dispose() }
}
function Copy-InstallAsHardLinks([string]$Source, [string]$Destination, [string]$StagePrefix) {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class AtomUpdateHardLink {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CreateHardLink(string newFileName, string existingFileName, IntPtr securityAttributes);
}
'@
  $pendingDirectories = New-Object 'System.Collections.Generic.Stack[string]'
  $pendingDirectories.Push($Source)
  while ($pendingDirectories.Count -gt 0) {
    $currentDirectory = $pendingDirectories.Pop()
    foreach ($item in [System.IO.Directory]::EnumerateFileSystemEntries($currentDirectory)) {
      $attributes = [System.IO.File]::GetAttributes($item)
      if ($attributes -band [System.IO.FileAttributes]::ReparsePoint) { throw 'Installation contains a reparse point.' }
      $relative = $item.Substring($Source.TrimEnd('\').Length).TrimStart('\')
      $destinationPath = Get-StagePath $relative $StagePrefix
      if ($attributes -band [System.IO.FileAttributes]::Directory) {
        [System.IO.Directory]::CreateDirectory($destinationPath) | Out-Null
        $pendingDirectories.Push($item)
      } else {
        [System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($destinationPath)) | Out-Null
        if (![AtomUpdateHardLink]::CreateHardLink($destinationPath, $item, [IntPtr]::Zero)) {
          [System.IO.File]::Copy($item, $destinationPath, $false)
        }
      }
    }
  }
}
if ($Sha256 -notmatch '^[a-fA-F0-9]{64}$' -or $Version -notmatch '^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$') { exit 2 }
$install = [System.IO.Path]::GetFullPath($InstallDir).TrimEnd('\')
$parent = [System.IO.Path]::GetDirectoryName($install)
$leaf = [System.IO.Path]::GetFileName($install)
if (!$parent -or !$leaf -or $install -eq [System.IO.Path]::GetPathRoot($install)) { exit 2 }
$prefix = '.' + $leaf + '.atom-stage-'
$stage = Join-Path $parent ($prefix + [guid]::NewGuid().ToString('N'))
$backup = Join-Path $parent ('.' + $leaf + '.atom-backup-' + [guid]::NewGuid().ToString('N'))
$mutex = $null; $locked = $false; $swapped = $false; $parentExited = $false
try {
  $hash = [System.Security.Cryptography.SHA256]::Create()
  $mutexId = [BitConverter]::ToString($hash.ComputeHash($utf8.GetBytes($install.ToLowerInvariant()))).Replace('-', '')
  $hash.Dispose()
  $mutex = New-Object System.Threading.Mutex($false, ('Local\AtomBrowserUpdate-' + $mutexId))
  try { $locked = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $locked = $true }
  if (!$locked) { exit 3 }
  if ($Handshake) { [System.IO.File]::WriteAllText($Handshake, 'ready', $utf8) }
  if ($ParentPid -gt 0) {
    try { $process = [System.Diagnostics.Process]::GetProcessById($ParentPid) }
    catch [System.ArgumentException] { $process = $null }
    if ($process -and !$process.WaitForExit(90000)) { throw 'Browser did not exit in time.' }
  }
  $parentExited = $true
  if (!(Test-Path -LiteralPath (Join-Path $install 'Atom Browser.exe') -PathType Leaf)) { throw 'Invalid installation directory.' }
  if ((Get-Item -LiteralPath $install).Attributes -band [System.IO.FileAttributes]::ReparsePoint) { throw 'Installation directory is a link.' }
  $archiveStream = [System.IO.File]::OpenRead($Archive)
  $archiveHash = [System.Security.Cryptography.SHA256]::Create()
  try { $actualHash = [BitConverter]::ToString($archiveHash.ComputeHash($archiveStream)).Replace('-', '') }
  finally { $archiveStream.Dispose(); $archiveHash.Dispose() }
  if ($actualHash -ne $Sha256) { throw 'Archive checksum mismatch.' }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [System.IO.Compression.ZipFile]::OpenRead($Archive)
  try {
    $manifestEntry = $zip.GetEntry('atom-update.json')
    $delta = $null
    $deltaFiles = @{}
    $deltaDeletes = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
    if ($manifestEntry) {
      if (!$BaseVersion -or $manifestEntry.Length -gt 4MB) { throw 'Invalid differential update manifest.' }
      $manifestReader = New-Object System.IO.StreamReader($manifestEntry.Open())
      try { $delta = $manifestReader.ReadToEnd() | ConvertFrom-Json }
      finally { $manifestReader.Dispose() }
      if ($delta.format -ne 1 -or $delta.baseVersion -ne $BaseVersion -or $delta.targetVersion -ne $Version -or
          !$delta.files -or $delta.files.Count -gt 30000 -or $delta.deleted.Count -gt 30000) { throw 'Differential update version mismatch.' }
      foreach ($file in $delta.files) {
        if ([string]$file.path -match '/$') { throw 'Invalid differential file record.' }
        $relative = Get-SafeRelativePath ([string]$file.path)
        $fileSize = [long]0
        if ($relative.EndsWith('/') -or $deltaFiles.ContainsKey($relative) -or
            ![long]::TryParse([string]$file.size, [ref]$fileSize) -or
            $fileSize -lt 0 -or $fileSize -gt 700MB -or $file.sha256 -notmatch '^[a-fA-F0-9]{64}$') { throw 'Invalid differential file record.' }
        $file.size = $fileSize
        $deltaFiles[$relative] = $file
      }
      foreach ($file in $delta.deleted) {
        if ([string]$file -match '/$') { throw 'Invalid differential delete record.' }
        $relative = Get-SafeRelativePath ([string]$file)
        if (!$deltaDeletes.Add($relative) -or $deltaFiles.ContainsKey($relative)) { throw 'Invalid differential delete record.' }
      }
      $installedPackage = Join-Path $install 'resources\app\package.json'
      if (!(Test-Path -LiteralPath $installedPackage -PathType Leaf) -or
          ([System.IO.File]::ReadAllText($installedPackage) | ConvertFrom-Json).version -ne $BaseVersion) { throw 'Installed browser version does not match differential update base.' }
      [System.IO.Directory]::CreateDirectory($stage) | Out-Null
      $stagePrefix = [System.IO.Path]::GetFullPath($stage) + '\'
      Copy-InstallAsHardLinks $install $stage $stagePrefix
    } elseif ($BaseVersion) {
      throw 'Differential update manifest is missing.'
    } else {
      [System.IO.Directory]::CreateDirectory($stage) | Out-Null
      $stagePrefix = [System.IO.Path]::GetFullPath($stage) + '\'
    }
    & (Join-Path $env:SystemRoot 'System32\icacls.exe') $stage '/grant' '*S-1-15-2-1:(OI)(CI)(RX)' '/T' '/C' | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not configure Windows sandbox access for the update.' }
    $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
    $appliedDeltaFiles = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
    $total = [long]0; $count = 0
    foreach ($entry in $zip.Entries) {
      $name = $entry.FullName
      $isDir = $name.EndsWith('/')
      $relative = Get-SafeRelativePath $name
      if (!$seen.Add($relative) -or (++$count) -gt 30000 -or
          (($entry.ExternalAttributes -shr 16) -band 0xF000) -eq 0xA000 -or
          $entry.Length -gt 700MB -or ($total += $entry.Length) -gt 2GB) { throw 'Invalid archive entry.' }
      if ($delta -and $relative -eq 'atom-update.json') { continue }
      if ($delta -and (!$deltaFiles.ContainsKey($relative) -or [long]$deltaFiles[$relative].size -ne $entry.Length)) { throw 'Unexpected differential archive entry.' }
      $dest = Get-StagePath $relative $stagePrefix
      if ($isDir) { [System.IO.Directory]::CreateDirectory($dest) | Out-Null; continue }
      [System.IO.Directory]::CreateDirectory([System.IO.Path]::GetDirectoryName($dest)) | Out-Null
      if ($delta -and [System.IO.File]::Exists($dest)) { [System.IO.File]::Delete($dest) }
      $inputStream = $entry.Open()
      try {
        $outputStream = [System.IO.File]::Open($dest, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write)
        try { $inputStream.CopyTo($outputStream) } finally { $outputStream.Dispose() }
      } finally { $inputStream.Dispose() }
      if ($delta) {
        if ((Get-FileHashHex $dest) -ne ([string]$deltaFiles[$relative].sha256).ToLowerInvariant()) { throw 'Differential file checksum mismatch.' }
        [void]$appliedDeltaFiles.Add($relative)
      }
    }
    if ($delta) {
      if ($appliedDeltaFiles.Count -ne $deltaFiles.Count) { throw 'Differential archive is missing declared files.' }
      foreach ($relative in $deltaDeletes) {
        $dest = Get-StagePath $relative $stagePrefix
        if ([System.IO.File]::Exists($dest)) { [System.IO.File]::Delete($dest) }
      }
    }
  } finally { $zip.Dispose() }
  $packageFile = Join-Path $stage 'resources\app\package.json'
  if (!(Test-Path -LiteralPath (Join-Path $stage 'Atom Browser.exe') -PathType Leaf) -or
      !(Test-Path -LiteralPath (Join-Path $stage 'resources\app\src\main.cjs') -PathType Leaf) -or
      !(Test-Path -LiteralPath (Join-Path $stage 'resources\app\dist\index.html') -PathType Leaf) -or
      !(Test-Path -LiteralPath $packageFile -PathType Leaf)) { throw 'Incomplete browser package.' }
  $package = [System.IO.File]::ReadAllText($packageFile) | ConvertFrom-Json
  if ($package.name -ne 'atom-browser' -or $package.version -ne $Version) { throw 'Package version mismatch.' }
  $uninstaller = Join-Path $install 'Uninstall Atom Browser.exe'
  $stagedUninstaller = Join-Path $stage 'Uninstall Atom Browser.exe'
  if ([System.IO.File]::Exists($uninstaller) -and ![System.IO.File]::Exists($stagedUninstaller)) {
    [System.IO.File]::Copy($uninstaller, $stagedUninstaller, $false)
  }
  Move-WithRetry $install $backup
  try { Move-WithRetry $stage $install; $swapped = $true }
  catch { Move-WithRetry $backup $install; throw }
  if (!$NoRestart) {
    try { Start-Process -FilePath (Join-Path $install 'Atom Browser.exe') -WorkingDirectory $install }
    catch {
      $failed = Join-Path $parent ($prefix + [guid]::NewGuid().ToString('N'))
      Move-WithRetry $install $failed
      Move-WithRetry $backup $install
      $swapped = $false
      Remove-OwnedStage $failed $parent $prefix
      throw
    }
  }
  Write-JsonFile (Join-Path $UpdatesDir 'applied.json') @{ version = $Version; backup = $backup; at = [DateTime]::UtcNow.ToString('o') }
  Remove-Item -LiteralPath (Join-Path $UpdatesDir 'pending.json') -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath (Join-Path $UpdatesDir 'failure.json') -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $Archive -Force -ErrorAction SilentlyContinue
} catch {
  $message = $_.Exception.Message
  try {
    Write-JsonFile (Join-Path $UpdatesDir 'failure.json') @{ message = $message; version = $Version; at = [DateTime]::UtcNow.ToString('o') }
    Remove-Item -LiteralPath (Join-Path $UpdatesDir 'pending.json') -Force -ErrorAction SilentlyContinue
  } catch {}
  if ($parentExited -and !$swapped -and !$NoRestart -and (Test-Path -LiteralPath (Join-Path $install 'Atom Browser.exe'))) {
    try { Start-Process -FilePath (Join-Path $install 'Atom Browser.exe') -WorkingDirectory $install } catch {}
  }
  exit 1
} finally {
  try { Remove-OwnedStage $stage $parent $prefix } catch {}
  if ($locked) { try { $mutex.ReleaseMutex() } catch {} }
  if ($mutex) { $mutex.Dispose() }
}
