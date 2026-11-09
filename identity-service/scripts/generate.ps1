param([string]$Protoc = 'protoc', [string]$PluginDirectory = '')
$ErrorActionPreference = 'Stop'
$serviceRoot = Split-Path -Parent $PSScriptRoot
$previousPath = $env:PATH
Push-Location $serviceRoot
try {
    if ($PluginDirectory) { $env:PATH = $PluginDirectory + [IO.Path]::PathSeparator + $env:PATH }
    & $Protoc -I . --go_out=. --go_opt=module=castyar/identity-service --go-grpc_out=. --go-grpc_opt=module=castyar/identity-service api/identity/v1/identity.proto
    if ($LASTEXITCODE -ne 0) { throw 'Identity Protobuf generation failed.' }
} finally { $env:PATH = $previousPath; Pop-Location }
