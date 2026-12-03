# AGENTS.md — Engineering Guidelines for NEXORA CS2

## Core Principles
1. **Truthful Integrations Only**: Never fabricate player counts, server online statuses, Steam identities, Discord statuses, or hosting IPs. Servers report `unverified` or `offline` until real `A2S_INFO` UDP responses or HMAC-signed game server webhooks arrive.
2. **Security Boundaries**:
   - Auth tokens live in `HttpOnly; Secure; SameSite=None; Partitioned` cookies and optional in-memory React refs (`tokenRef`); never store tokens in `localStorage`.
   - All cookie-authenticated state-changing requests enforce `verifyCsrfForCookieMutation`.
   - Game-server webhooks require `X-Nexora-Signature`, `X-Nexora-Timestamp` (within 300s), and `X-Nexora-Event-Id` stored in `integration_events` for replay prevention.
   - `A2S_INFO` UDP probing blocks loopback, private RFC1918, and cloud metadata IPs (`isAllowedServerIp`) unless `ALLOW_PRIVATE_SERVER_PROBES=true`.
3. **Atomic Economy**: Every NEX Points credit/debit must go through `applyAtomicPointsTransaction` in `server/db.ts` inside a SQLite transaction, enforcing non-negative balances and unique `reference_id` deduplication.
4. **Rendering & Performance**:
   - Never place CSS `backdrop-blur` overlays above the full-viewport WebGL canvas.
   - Keep `pointermove` listeners out of React state; pass pointer coordinates via mutable refs (`useCursorSpotlight`, `BackgroundShaderCanvas`).
   - Guard Three.js `RectAreaLight` and high-DPR shadows on software WebGL contexts.
5. **Verification**: Always run `npm test`, `npm run lint`, and `npm run build` before concluding changes.
