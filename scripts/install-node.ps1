# Project-local Windows x64 runtime. No system installation or persistent PATH edit.
# Official release: https://nodejs.org/en/blog/release/v22.23.5
param()
$ErrorActionPreference = 'Stop'

if ([System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64') {
    throw 'This bootstrap installs Windows x64 only. Use the version in .node-version for your platform.'
}

$projectRoot = Split-Path -Parent $PSScriptRoot
$toolsRoot = Join-Path $projectRoot '.tools'
$archiveName = 'node-v22.23.5-win-x64.zip'
$archivePath = Join-Path $toolsRoot $archiveName
$releaseUrl = 'https://nodejs.org/dist/v22.23.5/'
$expectedHash = '4a191082e9706866830379d577d2cc8a50c776fcd9436a8d061b063ed0d9a0e3'

New-Item -ItemType Directory -Force -Path $toolsRoot | Out-Null
if (!(Test-Path -LiteralPath $archivePath)) {
    Invoke-WebRequest ($releaseUrl + $archiveName) -OutFile $archivePath
}
$actualHash = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
if ($actualHash -ne $expectedHash) {
    throw "SHA256 mismatch for $archivePath. Nothing was extracted. Obtain the official archive and retry."
}

Expand-Archive -LiteralPath $archivePath -DestinationPath $toolsRoot -Force
$nodePath = Join-Path $toolsRoot 'node-v22.23.5-win-x64/node.exe'
$version = & $nodePath --version
if ($LASTEXITCODE -ne 0 -or $version -ne 'v22.23.5') {
    throw 'The verified runtime could not be started.'
}
Write-Output "Verified SHA256: $actualHash"
Write-Output "Installed $version in $toolsRoot"
Write-Output 'Run: .\scripts\with-node.ps1 npm ci'
