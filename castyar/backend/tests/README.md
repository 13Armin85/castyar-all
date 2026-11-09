# Consumer integration tests

The identity server is outside this checkout. Tests consume its independently
built/released Docker image; they do not read or build a sibling source directory.

Build that image from the standalone identity project once, or provide a released
registry reference through `IDENTITY_TEST_IMAGE` (default locally:
`castyar-identity:dev`). Then run from `backend/`:

```powershell
$env:TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE='/var/run/docker.sock'
$env:IDENTITY_TEST_IMAGE='castyar-identity:dev'
go test -tags=integration -count=1 ./tests/integration/...
```

Tests start isolated identity and application databases and verify the wire
contract, cross-service account/avatar reuse, session isolation and legacy
migration. Avatar tests cover binary round trips above the old 64 KiB RPC limit,
image validation, revision conflicts, user/audience isolation, shared deletion,
disabled import permissions and verified transfer from MinIO to identity.
An explicit `IDENTITY_SOURCE_DIR` can build a particular source checkout for
local contract development; it is never inferred from the application's folder.

CI unit/build/lint checks require no identity source or image. For integration
and browser jobs, configure repository variable `IDENTITY_TEST_IMAGE` or workflow
input `identity_image` with the published image. When it is absent CI emits an
explicit notice and leaves those external-service jobs unselected; it does not
report them as passed. Locally, integration tests fail if their image or Docker
is unavailable. `fixtures/identity.compose.yaml` is only a CI deployment fixture
for that release image, not an identity server implementation.
