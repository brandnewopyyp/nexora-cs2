# API & Webhook Reference — NEXORA CS2

## Health & Telemetry
- `GET /api/health` — Returns `{ status, database, timestamp }`.
- `GET /api/stream/telemetry` — Server-Sent Events stream pushing `overview` payloads.
- `GET /api/stats/overview` — Real-time database + server aggregate KPIs.

## Authentication
- `GET /api/auth/me` — Current user profile, `adminClaimed`, `steamApiConfigured`, `discordConfigured`.
- `GET /api/auth/steam/url` & `GET /api/auth/steam/callback` — Steam OpenID 2.0 redirect & server-side `check_authentication`.
- `GET /api/auth/discord/url` & `GET /api/auth/discord/callback` — Discord OAuth2 (returns `503` when unconfigured).
- `POST /api/auth/admin-claim` / `POST /api/auth/admin-login` / `POST /api/auth/logout` — First-run Owner claim (`scrypt`) & session sign-out.

## Community & Economy
- `GET /api/servers`, `POST /api/servers/refresh`, `POST /api/servers/:id/favorite`
- `GET /api/leaderboards?period=overall|weekly|monthly`, `GET /api/matches`
- `GET /api/cosmetics`, `GET /api/loadouts`, `POST /api/loadouts`, `POST /api/presets`
- `GET /api/shop/inventory`, `POST /api/shop/wishlist`, `POST /api/shop/redeem`, `POST /api/shop/code`
- `GET /api/rewards/overview`, `POST /api/rewards/checkin`
- `GET /api/clans`, `POST /api/clans`, `POST /api/clans/:id/apply`
- `GET /api/social/players`, `GET /api/social/feed`, `POST /api/social/reviews`
- `GET /api/fairplay`, `POST /api/fairplay/reports`, `POST /api/fairplay/appeals`
- `GET /api/tickets`, `POST /api/tickets`, `GET /api/staff/directory`
- `GET /api/reservations`, `POST /api/reservations`
- `PATCH /api/profile`, `GET /api/preferences`, `PUT /api/preferences`

## Admin & Game Server Integrations
- `GET /api/admin/overview` (`Helper`+)
- `POST /api/admin/users/:id/role` (`Administrator`+)
- `POST /api/admin/moderation` (`Moderator`+)
- `POST /api/admin/servers` (`Administrator`+)
- `POST /api/admin/articles` (`Moderator`+)
- `POST /api/integrations/gameserver/events` — Signed CS2 webhook:
  - Headers: `X-Nexora-Signature: sha256=<hmac>`, `X-Nexora-Timestamp: <unix_sec>`, `X-Nexora-Event-Id: <uuid>`
  - Signature input: `${timestamp}.${eventId}.${rawBody}` using `GAMESERVER_SIGNING_SECRET`.

## Real-Time V6 Ecosystem
- **WebSocket** (`ws(s)://<host>/ws`) — Cookie or ticket auth, scope subscriptions (`channel:*`, `dm:*`, `clan:*`, `party:*`, `match:*`, `tournament:*`, `user:<id>`), sequence replay (`sinceSeq`), typing indicators, and rate limiting.
- **Community Chat & DMs**: `GET /api/chat/channels`, `GET/POST /api/chat/channels/:id/messages`, reactions/pins/search, `GET/POST /api/dm/conversations`, `GET/POST /api/dm/conversations/:id/messages`, `POST /api/attachments`, `GET /api/attachments/:id` (ACL-enforced).
- **Social, Presence & Blocking**: `POST /api/presence`, `GET /api/friends`, `POST /api/friends/request`, `POST /api/friends/respond`, `POST /api/friends/:id/favorite`, `POST/DELETE /api/users/block`.
- **Parties & Matchmaking**: `GET /api/parties/current`, `POST /api/parties/invite`, `POST /api/parties/respond`, `POST /api/parties/ready`, `GET/POST /api/matchmaking/queues`, `POST /api/matchmaking/scrim`, `GET /api/matchmaking/lobbies/:id`, `POST /api/matchmaking/lobbies/:id/accept|veto`.
- **Tournaments & Brackets**: `GET /api/tournaments`, `POST /api/tournaments` (`Administrator`+), `POST /api/tournaments/:id/register|checkin|generate-bracket|matches/:matchId/report`.
- **Clans HQ, Showcase, Discord & GDPR**: `GET /api/clans/:id/hq`, `PATCH /api/clans/:id`, `POST /api/clans/:id/announcements|applications/:appId/decide|members/:userId/role|leave`, `GET /api/players/:id/showcase`, `PUT /api/profile/showcase`, `GET /api/discord/status`, `PUT /api/discord/preferences`, `DELETE /api/discord/unlink`, `GET /api/account/export`, `POST /api/account/delete`.
- **Admin V6**: `GET /api/admin/v6/overview`, `POST/PATCH /api/admin/channels`, `POST/DELETE /api/admin/chat/mute`, `PATCH /api/admin/chat/reports/:id`, `PATCH /api/admin/matchmaking/queues/:id`, `POST /api/admin/notifications/broadcast`, `POST/DELETE /api/admin/discord/rules`.
