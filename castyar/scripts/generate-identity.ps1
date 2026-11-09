$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Push-Location $root
try {
    $protoc = Join-Path $root '.cache/protoc/bin/protoc.exe'
    if (!(Test-Path -LiteralPath $protoc)) {
        $protocCommand = Get-Command protoc -ErrorAction SilentlyContinue
        if (!$protocCommand) { throw 'Install protoc 36.2 and Go plugins (protoc-gen-go 1.36.12, protoc-gen-go-grpc 1.6.2) first.' }
        $protoc = $protocCommand.Source
    }
    $previousPath = $env:PATH
    $env:PATH = (Join-Path $root '.cache/bin') + [IO.Path]::PathSeparator + $env:PATH
    # Generate only the consuming application's client from its versioned contract.
    # No identity server checkout is needed or modified.
    & $protoc -I backend/contracts --go_out=backend --go_opt=module=castyar/backend --go_opt=Mapi/identity/v1/identity.proto=castyar/backend/internal/identitypb --go-grpc_out=backend --go-grpc_opt=module=castyar/backend --go-grpc_opt=Mapi/identity/v1/identity.proto=castyar/backend/internal/identitypb api/identity/v1/identity.proto
    if ($LASTEXITCODE -ne 0) { throw 'Identity consumer code generation failed.' }
} finally {
    if ($null -ne $previousPath) { $env:PATH = $previousPath }
    Pop-Location
}
