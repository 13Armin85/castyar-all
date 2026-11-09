param([switch]$NoBuild)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $projectRoot
try {
    if (!(Test-Path -LiteralPath 'backend/.env')) { Copy-Item -LiteralPath 'backend/.env.example' -Destination 'backend/.env' }
    # Identity is an external service. Its source code and private .env are not
    # read, built or deployed by the Castyar application.
    $arguments = @('compose', 'up', '-d', '--wait', '--wait-timeout', '240')
    if (!$NoBuild) { $arguments += '--build' }
    & docker @arguments
    if ($LASTEXITCODE -ne 0) { throw 'Castyar startup failed. Ensure the independent identity service is running and inspect docker compose logs.' }
    Write-Host 'Castyar is healthy and connected to the external identity service. Frontend: http://localhost:13000'
} finally { Pop-Location }
