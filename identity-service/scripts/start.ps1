param([switch]$NoBuild)
$ErrorActionPreference = 'Stop'
$serviceRoot = Split-Path -Parent $PSScriptRoot
Push-Location $serviceRoot
try {
    if (!(Test-Path -LiteralPath '.env')) { Copy-Item -LiteralPath '.env.example' -Destination '.env' }
    $arguments = @('compose', 'up', '-d', '--wait', '--wait-timeout', '240')
    if (!$NoBuild) { $arguments += '--build' }
    & docker @arguments
    if ($LASTEXITCODE -ne 0) { throw 'Identity startup failed; inspect docker compose logs.' }
    Write-Host 'Independent identity project is healthy. Administration: http://localhost:15050'
} finally { Pop-Location }
