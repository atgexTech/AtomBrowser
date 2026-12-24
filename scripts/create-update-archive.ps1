$ErrorActionPreference = 'Stop'
$root = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$package = [System.IO.File]::ReadAllText((Join-Path $root 'package.json')) | ConvertFrom-Json
$version = [string]$package.version
if ($version -notmatch '^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$') { throw 'Invalid version.' }
$release = Join-Path $root ("release\AtomBrowser-" + $version + "-win-x64")
$archive = Join-Path $root ("release\AtomBrowser-" + $version + "-win-x64.zip")
$temp = $archive + '.tmp-' + [guid]::NewGuid().ToString('N')
if (!(Test-Path -LiteralPath (Join-Path $release 'Atom Browser.exe') -PathType Leaf)) { throw 'Build the Windows package first.' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
try {
  $output = [System.IO.File]::Open($temp, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write)
  try {
    $zip = New-Object System.IO.Compression.ZipArchive($output, [System.IO.Compression.ZipArchiveMode]::Create, $true)
    try {
      foreach ($file in [System.IO.Directory]::EnumerateFiles($release, '*', [System.IO.SearchOption]::AllDirectories)) {
        $relative = $file.Substring($release.Length).TrimStart('\').Replace('\', '/')
        $entry = $zip.CreateEntry($relative, [System.IO.Compression.CompressionLevel]::Optimal)
        $source = [System.IO.File]::OpenRead($file)
        try {
          $destination = $entry.Open()
          try { $source.CopyTo($destination) } finally { $destination.Dispose() }
        } finally { $source.Dispose() }
      }
    } finally { $zip.Dispose() }
  } finally { $output.Dispose() }
  $stream = [System.IO.File]::OpenRead($temp)
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try { $hash = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
  finally { $stream.Dispose(); $sha.Dispose() }
  Move-Item -LiteralPath $temp -Destination $archive -Force
  $utf8 = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText(($archive + '.sha256'), ($hash + '  ' + [System.IO.Path]::GetFileName($archive) + "`n"), $utf8)
  Write-Output $archive
} finally {
  if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force }
}
