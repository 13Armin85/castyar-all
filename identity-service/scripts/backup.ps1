$ErrorActionPreference = 'Stop'
$serviceRoot = Split-Path -Parent $PSScriptRoot
Push-Location $serviceRoot
try {
    New-Item -ItemType Directory -Path 'artifacts/backups' -Force | Out-Null
    $destination = Join-Path $serviceRoot ('artifacts/backups/identity-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.dump')
    & docker compose exec -T identity-postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f /tmp/identity-transfer.dump'
    if ($LASTEXITCODE -ne 0) { throw 'Identity database backup failed.' }
    & docker compose cp identity-postgres:/tmp/identity-transfer.dump $destination
    if ($LASTEXITCODE -ne 0) { throw 'Copying the identity database backup failed.' }
    & docker compose exec -T identity-postgres rm -f /tmp/identity-transfer.dump
    if ($LASTEXITCODE -ne 0) { throw 'Removing the temporary backup failed.' }
    Write-Host "Identity database backup: $destination"
} finally { Pop-Location }
