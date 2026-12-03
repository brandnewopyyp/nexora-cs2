# Architecture Overview — NEXORA CS2

## Runtime Stack
- **Entry Point (`server.ts`)**: Express 4 server on port `3000` with `trust proxy`, `cookie-parser`, security headers, session hydration (`attachUser`), CSRF guard, Vite dev middleware in development, and static `dist/` serving in production.
- **Database (`server/db.ts` & `prisma/schema.prisma`)**:
  - Active runtime uses `better-sqlite3` (`data/nexora.db`, WAL + foreign keys) for zero-dependency persistence in sandbox and single-node deployments.
  - `prisma/schema.prisma` mirrors all tables cleanly for PostgreSQL production clusters.
- **Source Engine Probing (`server/sourceQuery.ts`)**:
  - Periodically queries configured CS2 nodes via UDP `A2S_INFO` (`0x54` + challenge `0x41` -> `0x49` parser), records `server_snapshots`, and pushes updates to connected clients via `/api/stream/telemetry`.
- **Frontend (`src/`)**:
  - `NexoraContext.tsx`: Global state, SSE subscription, OAuth popup `postMessage` bridge, i18n (`mn`/`en`), theme persistence, and `Ctrl+K` command palette.
  - `engine/BackgroundShaderCanvas.tsx`: Fullscreen Three.js GLSL shader engine with 20 theme presets (`engine/themes.ts`).
  - `components/cosmetics/ThreeInspectViewer.tsx`: Interactive Three.js 3D inspect studio with procedural PBR weapon/knife/glove/charm geometries, procedural canvas finish textures driven by float & seed, lighting rig, presets, and PNG capture.
