# External identity wire contract

`api/identity/v1/identity.proto` is the versioned contract consumed by this
application. `internal/identitypb` contains generated wire messages and RPC
client stubs; `internal/identity` contains the connection adapter. These are
consumer code, not a user server, password store or identity implementation.

The identity server is a separate checkout and independently released Docker
image. Castyar never imports its Go module, reads its private `.env`, or needs
its source files to build or start. Update this contract from an approved
identity release, then run `scripts/generate-identity.ps1` from the application
root. The generator changes only this application's client stubs.
