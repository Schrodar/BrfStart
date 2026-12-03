# Run a command with the verified project-local Node runtime, restoring PATH after it.
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$CommandArgs)
$ErrorActionPreference = 'Stop'

if (!$CommandArgs -or $CommandArgs.Count -eq 0) {
    throw 'Usage: .\scripts\with-node.ps1 npm run typecheck (or node --version).'
}
$projectRoot = Split-Path -Parent $PSScriptRoot
$runtimeDir = Join-Path $projectRoot '.tools/node-v22.23.5-win-x64'
$nodePath = Join-Path $runtimeDir 'node.exe'
if (!(Test-Path -LiteralPath $nodePath)) {
    throw 'Project-local Node is missing. Run .\scripts\install-node.ps1, then retry. No global installation is needed.'
}
$version = & $nodePath --version
if ($LASTEXITCODE -ne 0 -or $version -ne 'v22.23.5') {
    throw 'Unexpected local Node version. Run .\scripts\install-node.ps1 to install the pinned runtime.'
}

$previousPath = $env:PATH
$commandExitCode = 1
try {
    $env:PATH = $runtimeDir + [IO.Path]::PathSeparator + $previousPath
    $commandName = $CommandArgs[0]
    if ($commandName -eq 'npm') { $commandName = 'npm.cmd' }
    if ($commandName -eq 'npx') { $commandName = 'npx.cmd' }
    $commandPath = (Get-Command $commandName -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
    $remainingArgs = @($CommandArgs | Select-Object -Skip 1)
    & $commandPath @remainingArgs
    $commandExitCode = $LASTEXITCODE
} finally {
    $env:PATH = $previousPath
}
exit $commandExitCode
