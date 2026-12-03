import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { UPLOADS_DIR } from './db.ts';

export type UploadKind = 'image' | 'audio';

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  gif: 'image/gif',
};

const AUDIO_MIME: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
  m4a: 'audio/mp4',
};

export function detectImageExtension(buf: Buffer, allowGif = false): string | null {
  if (buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }
  // WEBP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpg';
  }
  // GIF: GIF87a or GIF89a (optional, used for animated profile avatars/banners)
  if (allowGif) {
    const hdr = buf.subarray(0, 6).toString('ascii');
    if (hdr === 'GIF87a' || hdr === 'GIF89a') {
      return 'gif';
    }
  }
  return null;
}

export function detectAudioExtension(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  // OGG: OggS
  if (buf.subarray(0, 4).toString('ascii') === 'OggS') {
    return 'ogg';
  }
  // FLAC: fLaC
  if (buf.subarray(0, 4).toString('ascii') === 'fLaC') {
    return 'flac';
  }
  // WAV: RIFF....WAVE
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return 'wav';
  }
  // M4A / MP4 ISO BMFF: ....ftyp
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    return 'm4a';
  }
  // MP3: ID3 tag or MPEG frame sync (0xFF 0xE0..0xFF)
  if (
    buf.subarray(0, 3).toString('ascii') === 'ID3' ||
    (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)
  ) {
    return 'mp3';
  }
  return null;
}

export function saveValidatedUpload(
  buf: Buffer,
  kind: UploadKind,
  opts?: { allowGif?: boolean; maxBytes?: number }
): { ok: true; filename: string; url: string; mime: string } | { ok: false; error: string } {
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    return { ok: false, error: 'Empty upload payload' };
  }

  if (kind === 'image') {
    const maxBytes = opts?.maxBytes ?? 2 * 1024 * 1024;
    if (buf.length > maxBytes) {
      return { ok: false, error: `Image exceeds ${Math.round(maxBytes / (1024 * 1024))}MB limit` };
    }
    const ext = detectImageExtension(buf, Boolean(opts?.allowGif));
    if (!ext) {
      return {
        ok: false,
        error: opts?.allowGif
          ? 'Unsupported or invalid image signature (PNG, WEBP, JPG, GIF only)'
          : 'Unsupported or invalid image signature (PNG, WEBP, JPG only)',
      };
    }
    const filename = `img_${crypto.randomUUID()}.${ext}`;
    const target = resolveUploadPath(filename);
    if (!target) return { ok: false, error: 'Invalid target path' };
    fs.writeFileSync(target, buf);
    return { ok: true, filename, url: `/api/uploads/${filename}`, mime: IMAGE_MIME[ext] };
  }

  if (buf.length > 15 * 1024 * 1024) {
    return { ok: false, error: 'Audio file exceeds 15MB limit' };
  }
  const ext = detectAudioExtension(buf);
  if (!ext) {
    return { ok: false, error: 'Unsupported or invalid audio signature (MP3, WAV, OGG, M4A, FLAC)' };
  }
  const filename = `aud_${crypto.randomUUID()}.${ext}`;
  const target = resolveUploadPath(filename);
  if (!target) return { ok: false, error: 'Invalid target path' };
  fs.writeFileSync(target, buf);
  return { ok: true, filename, url: `/api/uploads/${filename}`, mime: AUDIO_MIME[ext] };
}

export function resolveUploadPath(filename: string): string | null {
  if (!/^[a-zA-Z0-9_-]+\.(png|webp|jpg|gif|mp3|wav|ogg|flac|m4a)$/.test(filename)) {
    return null;
  }
  const resolvedBase = path.resolve(UPLOADS_DIR);
  const resolvedTarget = path.resolve(resolvedBase, filename);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }
  return resolvedTarget;
}
