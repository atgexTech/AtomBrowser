param(
  [Parameter(Mandatory=$true)][string]$BaseArchive,
  [Parameter(Mandatory=$true)][string]$BaseVersion,
  [string]$TargetDirectory = '',
  [string]$TargetVersion = ''
)
$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$package = [System.IO.File]::ReadAllText((Join-Path $root 'package.json')) | ConvertFrom-Json
$version = if ($TargetVersion) { $TargetVersion } else { [string]$package.version }
if ($BaseVersion -notmatch '^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$' -or
    $version -notmatch '^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$') { throw 'Invalid version.' }
$release = if ($TargetDirectory) { [System.IO.Path]::GetFullPath($TargetDirectory) } else { Join-Path $root ("release\AtomBrowser-" + $version + '-win-x64') }
$archive = Join-Path $root ("release\AtomBrowser-" + $version + '-win-x64-from-' + $BaseVersion + '.zip')
$temp = $archive + '.tmp-' + [guid]::NewGuid().ToString('N')
if (!(Test-Path -LiteralPath $BaseArchive -PathType Leaf) -or
    !(Test-Path -LiteralPath (Join-Path $release 'Atom Browser.exe') -PathType Leaf)) { throw 'Base archive or target package is missing.' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
function Get-StreamHash([System.IO.Stream]$Stream) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try { return [BitConverter]::ToString($sha.ComputeHash($Stream)).Replace('-', '').ToLowerInvariant() }
  finally { $sha.Dispose() }
}
$base = [System.IO.Compression.ZipFile]::OpenRead([System.IO.Path]::GetFullPath($BaseArchive))
try {
  $baseEntries = @{}
  foreach ($entry in $base.Entries) {
    if ($entry.FullName.EndsWith('/')) { continue }
    if ($baseEntries.ContainsKey($entry.FullName)) { throw 'Duplicate path in base archive.' }
    $baseEntries[$entry.FullName] = $entry
  }
  $basePackageEntry = $baseEntries['resources/app/package.json']
  if (!$basePackageEntry) { throw 'Base archive has no browser package manifest.' }
  $baseReader = New-Object System.IO.StreamReader($basePackageEntry.Open())
  try { $basePackage = $baseReader.ReadToEnd() | ConvertFrom-Json }
  finally { $baseReader.Dispose() }
  if ($basePackage.version -ne $BaseVersion) { throw 'Base archive version mismatch.' }

  $targetFiles = @{}
  $changed = New-Object 'System.Collections.Generic.List[object]'
  foreach ($file in [System.IO.Directory]::EnumerateFiles($release, '*', [System.IO.SearchOption]::AllDirectories)) {
    $relative = $file.Substring($release.Length).TrimStart('\').Replace('\', '/')
    if ($relative -eq 'atom-update.json' -or !$relative -or $relative -match '(^/|(^|/)\.\.?(/|$)|[\\:\x00-\x1f<>"|?*])') { throw 'Unsafe path in target package.' }
    $targetFiles[$relative] = $true
    $fileInfo = [System.IO.FileInfo]::new($file)
    $targetStream = [System.IO.File]::OpenRead($file)
    try { $targetHash = Get-StreamHash $targetStream }
    finally { $targetStream.Dispose() }
    $baseEntry = $baseEntries[$relative]
    $isSame = $false
    if ($baseEntry -and $baseEntry.Length -eq $fileInfo.Length) {
      $baseStream = $baseEntry.Open()
      try { $isSame = (Get-StreamHash $baseStream) -eq $targetHash }
      finally { $baseStream.Dispose() }
    }
    if (!$isSame) {
      $changed.Add([pscustomobject]@{
        Path = $relative
        FullName = $file
        Size = [long]$fileInfo.Length
        Sha256 = $targetHash
      })
    }
  }
  $deleted = New-Object 'System.Collections.Generic.List[string]'
  foreach ($name in $baseEntries.Keys) {
    if (!$targetFiles.ContainsKey($name)) { $deleted.Add([string]$name) }
  }
  if ($changed.Count -eq 0 -and $deleted.Count -eq 0) { throw 'Differential package is unexpectedly empty.' }

  $manifest = [ordered]@{
    format = 1
    baseVersion = $BaseVersion
    targetVersion = $version
    files = @($changed | ForEach-Object { [ordered]@{ path = $_.Path; size = $_.Size; sha256 = $_.Sha256 } })
    deleted = @($deleted | Sort-Object)
  }
  $manifestBytes = [System.Text.UTF8Encoding]::new($false).GetBytes(($manifest | ConvertTo-Json -Depth 6 -Compress))
  $output = [System.IO.File]::Open($temp, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write)
  try {
    $zip = [System.IO.Compression.ZipArchive]::new($output, [System.IO.Compression.ZipArchiveMode]::Create, $true)
    try {
      $manifestEntry = $zip.CreateEntry('atom-update.json', [System.IO.Compression.CompressionLevel]::Optimal)
      $manifestStream = $manifestEntry.Open()
      try { $manifestStream.Write($manifestBytes, 0, $manifestBytes.Length) }
      finally { $manifestStream.Dispose() }
      foreach ($file in $changed) {
        $entry = $zip.CreateEntry($file.Path, [System.IO.Compression.CompressionLevel]::Optimal)
        $source = [System.IO.File]::OpenRead($file.FullName)
        try {
          $destination = $entry.Open()
          try { $source.CopyTo($destination) }
          finally { $destination.Dispose() }
        } finally { $source.Dispose() }
      }
    } finally { $zip.Dispose() }
  } finally { $output.Dispose() }
  $stream = [System.IO.File]::OpenRead($temp)
  try { $hash = Get-StreamHash $stream }
  finally { $stream.Dispose() }
  Move-Item -LiteralPath $temp -Destination $archive -Force
  $utf8 = [System.Text.UTF8Encoding]::new($false)
  [System.IO.File]::WriteAllText(($archive + '.sha256'), ($hash + '  ' + [System.IO.Path]::GetFileName($archive) + "`n"), $utf8)
  Write-Output ("Differential package: {0:N1} MiB ({1} files changed, {2} removed)" -f ((Get-Item -LiteralPath $archive).Length / 1MB), $changed.Count, $deleted.Count)
  Write-Output $archive
} finally {
  $base.Dispose()
  if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force }
}
