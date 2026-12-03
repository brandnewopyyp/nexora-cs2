# NEXORA CS2 — Mongolian Counter-Strike 2 Community Platform

NEXORA CS2 is a full-stack Counter-Strike 2 community platform built for Mongolian players (`Asia/Ulaanbaatar` timezone, bilingual **Mongolian** default + **English**), featuring live WebGL liquid-silk themes, an interactive Three.js 3D cosmetic inspect studio, authentic Steam OpenID 2.0 authentication, real UDP Source Engine `A2S_INFO` server probing, SSE live telemetry, HMAC-SHA256 game-server event ingestion, an immutable NEX Points ledger, clan territory warfare, fair-play moderation transparency, and RBAC staff controls.

## Key Capabilities
- **20 Animated Liquid-Silk Themes (`BackgroundShaderCanvas`)**: Cursor-reactive Three.js GLSL shader background (`Obsidian`, `Carbon`, `Pearl`, `Aurora`, `Ember`, `Silk`, `Nebula`, `Lava Lamp`, `Lagoon`, `Eclipse`, `Blood Moon`, `Glacier`, `Midnight`, `Cyberpunk`, `Emerald`, `Void`, `Galaxy`, `Titanium`, `Sakura`, `Solar`) with speed/glow/brightness/FPS controls, `prefers-reduced-motion`, software-WebGL pacing, and CSS fallback.
- **3D Cosmetic Inspect Studio (`ThreeInspectViewer`)**: Procedural composite weapons, knives, gloves, and charms with float wear (`0.00–1.00`), pattern seed (`0–999`), StatTrak™ LED counters, custom Name Tags, camera presets, PNG capture, and CT/T loadout persistence.
- **Real Authentication & RBAC**: Official Steam OpenID 2.0 (`check_authentication` server verification), Discord OAuth2 integration, and `scrypt` first-run Owner password claim/login with `HttpOnly; Secure; SameSite=None; Partitioned` cookies and `Player` -> `Owner` RBAC hierarchy.
- **Authentic Telemetry & Economy**: Real UDP `A2S_INFO` prober with SSRF IP filtering, Server-Sent Events (`/api/stream/telemetry`), signed CS2 server webhook (`/api/integrations/gameserver/events`) with replay protection, and atomic NEX Points ledger (`reward_transactions`).
- **Real-Time V6 Ecosystem (`/ws`)**: Bidirectional WebSocket hub with sequence replay and scope ACLs powering community channels, Clan HQ & officer chat, privacy-gated Direct Messages, Friends & Presence, 5-player Parties, FACEIT-style Matchmaking & Map Veto lobbies, interactive Single/Double/Round-Robin Tournament Brackets, Discord Role Sync rules, 13-module Profile Showcases, and GDPR JSON export/deletion.

## Local Development
```bash
npm install
npm run dev      # Starts Express + Vite middleware on port 3000
npm test         # Runs Vitest test suite
npm run lint     # TypeScript check (tsc --noEmit)
npm run build    # Vite production frontend build
npm start        # Runs Express production server on port 3000
```

## Documentation
- [Architecture Overview](docs/ARCHITECTURE.md)
- [REST & Webhook API Reference](docs/API.md)
- [Deployment & OAuth Setup](docs/DEPLOYMENT.md)
- [Visual & 3D Asset Manifest](docs/ASSETS.md)
- [Contributor & Agent Guide](AGENTS.md)
