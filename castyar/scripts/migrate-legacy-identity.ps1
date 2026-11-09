param([Parameter(Mandatory=$true)][string]$IdentityDirectory, [switch]$NoBuild)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $projectRoot
try {
    $identityRoot = (Resolve-Path -LiteralPath $IdentityDirectory).Path
    if (!(Test-Path -LiteralPath (Join-Path $identityRoot 'compose.yaml'))) { throw 'Choose the standalone identity-service checkout.' }
    foreach ($directory in @('backend', $identityRoot)) {
        $envPath = Join-Path $directory '.env'
        if (!(Test-Path -LiteralPath $envPath)) { Copy-Item -LiteralPath (Join-Path $directory '.env.example') -Destination $envPath }
    }
    function Run-Docker([string[]]$DockerArgs) {
        & docker @DockerArgs
        if ($LASTEXITCODE -ne 0) { throw "Docker command failed (exit $LASTEXITCODE). Inspect the service logs before retrying." }
    }
    $identityCompose = @('compose', '--env-file', (Join-Path $identityRoot '.env'), '-f', (Join-Path $identityRoot 'compose.yaml'))
    $applicationCompose = @('compose')
    if (!$NoBuild) {
        Run-Docker ($identityCompose + @('build'))
        Run-Docker ($applicationCompose + @('build'))
    }
    Run-Docker ($identityCompose + @('up', '-d', '--wait', '--wait-timeout', '240'))
    # Stop HTTP before any schema change; infrastructure and volumes stay intact.
    Run-Docker ($applicationCompose + @('stop', 'frontend', 'api'))
    Run-Docker ($applicationCompose + @('up', '-d', '--wait', 'postgres', 'redis', 'minio'))
    # Keep a binary backup outside frontend/build contexts; never print its contents.
    Run-Docker ($applicationCompose + @('exec', '-T', 'postgres', 'sh', '-c', 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f /tmp/castyar-before-identity.dump'))
    $backupDirectory = Join-Path $projectRoot 'artifacts/backups'
    New-Item -ItemType Directory -Path $backupDirectory -Force | Out-Null
    $backupPath = Join-Path $backupDirectory ('castyar-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.dump')
    Run-Docker ($applicationCompose + @('cp', 'postgres:/tmp/castyar-before-identity.dump', $backupPath))
    Run-Docker ($applicationCompose + @('exec', '-T', 'postgres', 'rm', '-f', '/tmp/castyar-before-identity.dump'))
    Run-Docker ($applicationCompose + @('run', '--rm', '--no-deps', 'init'))
    $migrationCompose = @('compose', '--env-file', 'backend/.env', '-f', 'backend/compose.yaml', '-f', 'backend/compose.identity-migration.yaml')
    $env:IDENTITY_ENV_FILE = Join-Path $identityRoot '.env'
    Run-Docker ($migrationCompose + @('run', '--rm', '--no-deps', 'identity-import'))
    Run-Docker ($applicationCompose + @('run', '--rm', '--no-deps', 'cli', 'app', 'identity-finalize'))
    Run-Docker ($applicationCompose + @('up', '-d', '--wait', '--wait-timeout', '240'))
    Write-Host 'Identity and Castyar are running as separate Docker projects. Frontend: http://localhost:13000'
    Write-Host "Pre-migration database backup: $backupPath"
} finally { Pop-Location }
