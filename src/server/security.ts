import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SESSION_SECRET_KEY =
  process.env['SESSION_SECRET'] ||
  crypto
    .createHmac('sha256', 'smartfind-session-fallback-v1')
    .update(
      process.env['SQL_PASSWORD'] ||
        process.env['GEMINI_API_KEY'] ||
        process.env['SQL_DB_NAME'] ||
        'smartfind-dev-key',
    )
    .digest('hex');

const UPLOAD_DIR = path.resolve(process.cwd(), 'private_uploads');

export function ensureUploadDir(): string {
  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }
  return UPLOAD_DIR;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derived.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derived, originalBuf);
}

export interface SessionPayload {
  userId: number;
  uid: string;
  role: string;
  exp: number;
}

export function signSessionToken(payload: Omit<SessionPayload, 'exp'>): string {
  const fullPayload: SessionPayload = {
    ...payload,
    exp: Date.now() + 1000 * 60 * 60 * 12,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET_KEY)
    .update(encoded)
    .digest('base64url');
  return `sf1.${encoded}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'sf1') return null;
  const [, encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET_KEY)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!decoded.exp || decoded.exp < Date.now()) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function signImageUrl(reportId: number, imageId: number, ttlSeconds = 300): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${reportId}:${imageId}:${exp}`;
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET_KEY)
    .update(payload)
    .digest('base64url');
  return `/api/v1/reports/${reportId}/images/${imageId}/content?exp=${exp}&sig=${sig}`;
}

export function verifySignedImageToken(
  reportId: number,
  imageId: number,
  expStr: string,
  sig: string,
): boolean {
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }
  const payload = `${reportId}:${imageId}:${exp}`;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET_KEY)
    .update(payload)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const PII_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Payment card number', regex: /\b(?:\d[ -]*?){13,19}\b/ },
  { label: 'SSN or national ID pattern', regex: /\b\d{3}-\d{2}-\d{4}\b/ },
  { label: 'PIN or passcode literal', regex: /\b(?:pin|passcode|password)\s*[:=is]*\s*\d{4,8}\b/i },
];

export function checkPiiBlocklist(text: string): string | null {
  for (const rule of PII_PATTERNS) {
    if (rule.regex.test(text)) {
      return `Blocked sensitive value (${rule.label}). Never store passwords, PINs, card numbers, or government IDs.`;
    }
  }
  return null;
}

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export type AllowedMime = 'image/jpeg' | 'image/png' | 'image/webp';

export function detectImageMimeFromBytes(buf: Buffer): AllowedMime | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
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
    return 'image/png';
  }
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

/**
 * Strips EXIF/GPS/text metadata chunks from JPEG, PNG, and WebP buffers in pure TypeScript.
 */
export function stripImageMetadata(buf: Buffer, mime: AllowedMime): Buffer {
  if (mime === 'image/jpeg') {
    const out: Buffer[] = [buf.subarray(0, 2)];
    let offset = 2;
    while (offset + 4 <= buf.length) {
      if (buf[offset] !== 0xff) break;
      const marker = buf[offset + 1];
      if (marker === 0xda) {
        out.push(buf.subarray(offset));
        break;
      }
      if (marker === 0xd9) {
        out.push(buf.subarray(offset, offset + 2));
        break;
      }
      if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd8)) {
        out.push(buf.subarray(offset, offset + 2));
        offset += 2;
        continue;
      }
      const segLen = buf.readUInt16BE(offset + 2);
      if (segLen < 2 || offset + 2 + segLen > buf.length) break;
      const isAppExifOrComment =
        (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
      if (!isAppExifOrComment) {
        out.push(buf.subarray(offset, offset + 2 + segLen));
      }
      offset += 2 + segLen;
    }
    return out.length > 1 ? Buffer.concat(out) : buf;
  }

  if (mime === 'image/png') {
    const sig = buf.subarray(0, 8);
    const chunks: Buffer[] = [sig];
    let offset = 8;
    const strippedTypes = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt']);
    while (offset + 12 <= buf.length) {
      const length = buf.readUInt32BE(offset);
      const chunkType = buf.subarray(offset + 4, offset + 8).toString('ascii');
      const totalChunkLen = 12 + length;
      if (offset + totalChunkLen > buf.length) break;
      if (!strippedTypes.has(chunkType)) {
        chunks.push(buf.subarray(offset, offset + totalChunkLen));
      }
      offset += totalChunkLen;
      if (chunkType === 'IEND') break;
    }
    return chunks.length > 1 ? Buffer.concat(chunks) : buf;
  }

  if (mime === 'image/webp') {
    const chunks: Buffer[] = [];
    let offset = 12;
    while (offset + 8 <= buf.length) {
      const fourCC = buf.subarray(offset, offset + 4).toString('ascii');
      const chunkSize = buf.readUInt32LE(offset + 4);
      const paddedSize = chunkSize + (chunkSize % 2);
      const totalLen = 8 + paddedSize;
      if (offset + totalLen > buf.length) break;
      if (fourCC !== 'EXIF' && fourCC !== 'XMP ') {
        chunks.push(buf.subarray(offset, offset + totalLen));
      }
      offset += totalLen;
    }
    if (chunks.length === 0) return buf;
    const body = Buffer.concat(chunks);
    const header = Buffer.alloc(12);
    header.write('RIFF', 0, 'ascii');
    header.writeUInt32LE(4 + body.length, 4);
    header.write('WEBP', 8, 'ascii');
    return Buffer.concat([header, body]);
  }

  return buf;
}

export function savePrivateUpload(
  storageKey: string,
  buffer: Buffer,
): string {
  const baseDir = ensureUploadDir();
  const safeName = path.basename(storageKey);
  const resolved = path.resolve(baseDir, safeName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Invalid upload path.');
  }
  fs.writeFileSync(resolved, buffer);
  return safeName;
}

export function resolvePrivateUploadPath(storageKey: string): string | null {
  const baseDir = ensureUploadDir();
  const safeName = path.basename(storageKey);
  const resolved = path.resolve(baseDir, safeName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  return resolved;
}
