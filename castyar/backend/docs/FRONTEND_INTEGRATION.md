# Current frontend integration

The React frontend uses Next.js App Router and connects through Chi v5 and a same-origin Next.js Route Handler proxy.
See [the project guide](../../README.md) for startup and browser tests, and
[the API contract](API.md) for implemented routes and payloads.

`frontend/` contains the React/TypeScript UI, original CSS/fonts, Next.js pages and HTTP proxy handlers. Domain logic, authentication, PostgreSQL and gRPC remain in Go. `docker/frontend/` builds a Node.js 24 standalone Next.js image. The root Compose file includes the backend Compose project so
either working directory uses the same infrastructure, initialization and volumes.

The UI provides account/profile forms, images and an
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

The browser calls `/api/v1` with its HttpOnly session cookie. The Next.js proxy validates the browser Origin, translates the validated origin for the upstream Host, and streams multipart uploads, avatar responses and byte-range media responses. Next.js does not cache upstream API fetches; backend media cache headers are preserved. `BACKEND_INTERNAL_URL` is a server-only runtime variable; no identity or database credentials reach the frontend container or client bundle. Server rendering reads the saved theme from Go before hydration. Client context keeps account, public-profile and specialty drafts independent. The legacy hash URLs redirect to native Next.js routes.

Run `npm ci`, `npm run lint`, `npm run typecheck` and `npm run build` in `frontend/`. `npm run dev` uses port 3000 and the local Go API on port 18080 by default. Docker keeps the published frontend port 13000 and uses `http://api:8080` internally. Fonts and Lucide 0.469.0 are local; the original CSS import order is unchanged.