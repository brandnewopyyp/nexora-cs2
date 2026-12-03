# Deployment & Integration Guide — NEXORA CS2

## Environment Variables
Copy `.env.example` to `.env` and configure secrets securely on the server:
- `APP_URL`: Public origin URL (used for Steam OpenID `realm` / `return_to` and Discord `redirect_uri`).
- `SESSION_SECRET`: 32+ byte random string for HMAC session token hashing.
- `ADMIN_PASSCODE` *(optional)*: Overrides first-run UI Owner password claim.
- `STEAM_API_KEY` *(optional)*: Enables Steam persona name and avatar hydration via `ISteamUser/GetPlayerSummaries`.
- `DISCORD_CLIENT_ID` & `DISCORD_CLIENT_SECRET` *(optional)*: Enables Discord account linking.
- `GAMESERVER_SIGNING_SECRET` *(optional)*: Enables HMAC-SHA256 game-server webhook ingestion.
- `HOSTING_PROVIDER_API_URL` *(optional)*: Enables external private server provisioning adapter.

## OAuth Callback URLs
Register the following exact callback URLs in your provider consoles:
- Steam OpenID `return_to`: `<APP_URL>/api/auth/steam/callback`
- Discord OAuth2 Redirect URI: `<APP_URL>/api/auth/discord/callback`

## Docker / PostgreSQL Production Deployment
```bash
docker compose -f docker/docker-compose.yml up -d --build
```
The production stack runs Node.js (`server.ts` + Vite static `dist/`), PostgreSQL 16 (matching `prisma/schema.prisma`), and Redis 7.
