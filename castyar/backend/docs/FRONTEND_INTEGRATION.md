# Current frontend integration

The prototype is connected through Chi v5 and a same-origin Nginx proxy.
See [the project guide](../../README.md) for startup and browser tests, and
[the API contract](API.md) for implemented routes and payloads.

`frontend/` contains only browser assets. `docker/frontend/` owns Nginx and the
frontend image. The root Compose file includes the backend Compose project so
either working directory uses the same infrastructure, initialization and volumes.

The supplied prototype currently provides account/profile forms, images and an
acting specialty wizard. Domain forms and gallery/specialty files persist in
normalized Castyar PostgreSQL tables and MinIO. The global avatar is stored in
the independent users database and managed through gRPC AvatarService; frontend
crop/upload/delete use `/api/v1/avatar` through the Chi proxy.
Drafts are saved on step transitions. Email/password authentication is delegated
via gRPC to the independent identity service and its own database. Browser API
payloads remain compatible. See [data ownership](DATA_MODEL.md).
Other specialty categories and dashboard/job/project/group/history/plan pages
remain unfinished. An unconnected identity provider returns 501, never a false
verification. Notifications start empty and read flags persist when real records
are added by future workflows. Payment and reviewer integrations remain future
work; no purchase or approval is simulated.
