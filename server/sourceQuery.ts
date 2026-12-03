import dgram from 'node:dgram';
import net from 'node:net';
import crypto from 'node:crypto';
import { db } from './db.ts';

export interface A2SResult {
  online: boolean;
  name?: string;
  map?: string;
  playersOnline?: number;
  maxPlayers?: number;
  latencyMs?: number;
  error?: string;
}

// SSRF protection: block loopback, link-local, RFC1918 private ranges unless explicitly allowed via env
export function isAllowedServerIp(host: string): boolean {
  if (process.env.ALLOW_PRIVATE_SERVER_PROBES === 'true') return true;
  if (!net.isIP(host)) return false;

  if (net.isIPv4(host)) {
    const parts = host.split('.').map(Number);
    if (parts[0] === 127) return false; // 127.0.0.0/8
    if (parts[0] === 10) return false; // 10.0.0.0/8
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return false; // 172.16.0.0/12
    if (parts[0] === 192 && parts[1] === 168) return false; // 192.168.0.0/16
    if (parts[0] === 169 && parts[1] === 254) return false; // 169.254.0.0/16 metadata
    if (parts[0] === 0) return false;
    return true;
  }

  const lower = host.toLowerCase();
  if (lower === '::1' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
    return false;
  }
  return true;
}

function readCString(buf: Buffer, offset: number): { value: string; nextOffset: number } {
  let end = offset;
  while (end < buf.length && buf[end] !== 0) {
    end++;
  }
  return {
    value: buf.subarray(offset, end).toString('utf8'),
    nextOffset: Math.min(end + 1, buf.length),
  };
}

export async function querySourceA2SInfo(host: string, port: number, timeoutMs = 1200): Promise<A2SResult> {
  if (!isAllowedServerIp(host)) {
    return { online: false, error: 'Host blocked by SSRF policy' };
  }
  if (port < 1 || port > 65535) {
    return { online: false, error: 'Invalid port' };
  }

  return new Promise((resolve) => {
    const socket = dgram.createSocket('udp4');
    const startedAt = Date.now();
    let settled = false;

    const finish = (res: A2SResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.close();
      } catch {
        // ignore close errors
      }
      resolve(res);
    };

    const timer = setTimeout(() => {
      finish({ online: false, error: 'A2S query timed out (server unreachable)' });
    }, timeoutMs);

    const basePayload = Buffer.from('Source Engine Query\0', 'utf8');
    const header = Buffer.from([0xff, 0xff, 0xff, 0xff, 0x54]);
    const initialPacket = Buffer.concat([header, basePayload]);

    socket.on('error', (err) => {
      finish({ online: false, error: err.message });
    });

    socket.on('message', (msg) => {
      const latencyMs = Math.max(1, Date.now() - startedAt);
      if (msg.length < 5) {
        finish({ online: false, error: 'Malformed A2S response' });
        return;
      }

      const type = msg[4];
      // Challenge response (0x41 'A')
      if (type === 0x41 && msg.length >= 9) {
        const challenge = msg.subarray(5, 9);
        const challengePacket = Buffer.concat([header, basePayload, challenge]);
        socket.send(challengePacket, port, host);
        return;
      }

      // Standard A2S_INFO response (0x49 'I')
      if (type === 0x49) {
        try {
          let offset = 6; // skip header(4) + 'I'(1) + protocol(1)
          const nameRes = readCString(msg, offset);
          offset = nameRes.nextOffset;
          const mapRes = readCString(msg, offset);
          offset = mapRes.nextOffset;
          const folderRes = readCString(msg, offset);
          offset = folderRes.nextOffset;
          const gameRes = readCString(msg, offset);
          offset = gameRes.nextOffset;
          offset += 2; // Steam AppID (short)
          const playersOnline = msg[offset] ?? 0;
          const maxPlayers = msg[offset + 1] ?? 10;

          finish({
            online: true,
            name: nameRes.value,
            map: mapRes.value,
            playersOnline,
            maxPlayers,
            latencyMs,
          });
        } catch {
          finish({ online: false, error: 'Failed to parse A2S_INFO packet' });
        }
        return;
      }

      finish({ online: false, error: `Unexpected A2S header 0x${type.toString(16)}` });
    });

    socket.send(initialPacket, port, host);
  });
}

let probeRunning = false;

export async function refreshAllServers(): Promise<number> {
  if (probeRunning) return 0;
  probeRunning = true;
  try {
    const servers = db.prepare('SELECT id, host, port, map FROM servers').all() as Array<{
      id: string;
      host: string;
      port: number;
      map: string;
    }>;

    const updateStmt = db.prepare(
      `UPDATE servers
       SET players_online = ?, max_players = COALESCE(?, max_players), map = COALESCE(?, map),
           latency_ms = ?, status = ?, last_checked_at = ?, query_error = ?
       WHERE id = ?`
    );
    const snapshotStmt = db.prepare(
      `INSERT INTO server_snapshots (id, server_id, players_online, map, latency_ms, status, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );

    const results = await Promise.all(
      servers.map(async (srv) => {
        const res = await querySourceA2SInfo(srv.host, srv.port, 1000);
        const checkedAt = new Date().toISOString();
        const status = res.online ? 'online' : 'offline';
        const players = res.online ? res.playersOnline ?? 0 : 0;
        const map = res.online && res.map ? res.map : srv.map;

        updateStmt.run(
          players,
          res.online ? res.maxPlayers ?? null : null,
          res.online && res.map ? res.map : null,
          res.online ? res.latencyMs ?? null : null,
          status,
          checkedAt,
          res.online ? null : res.error ?? 'Unreachable',
          srv.id
        );

        snapshotStmt.run(
          crypto.randomUUID(),
          srv.id,
          players,
          map,
          res.latencyMs ?? null,
          status,
          checkedAt
        );
        return res.online ? 1 : 0;
      })
    );

    return results.reduce<number>((a, b) => a + b, 0);
  } finally {
    probeRunning = false;
  }
}
