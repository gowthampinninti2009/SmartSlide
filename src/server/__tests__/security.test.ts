import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  checkPiiBlocklist,
  detectImageMimeFromBytes,
  hashPassword,
  resolvePrivateUploadPath,
  savePrivateUpload,
  signImageUrl,
  signSessionToken,
  stripImageMetadata,
  verifyPassword,
  verifySessionToken,
  verifySignedImageToken,
} from '../security.ts';

describe('security utilities unit tests', () => {
  it('hashes and verifies passwords with timing-safe comparison', () => {
    const hash = hashPassword('CampusSecret99!');
    expect(hash).toContain(':');
    expect(verifyPassword('CampusSecret99!', hash)).toBe(true);
    expect(verifyPassword('WrongPassword', hash)).toBe(false);
    expect(verifyPassword('Anything', 'invalid-format')).toBe(false);
  });

  it('signs and verifies session tokens and rejects tampering or invalid structures', () => {
    const token = signSessionToken({ userId: 42, uid: 'u-42', role: 'STAFF' });
    const parsed = verifySessionToken(token);
    expect(parsed).not.toBeNull();
    expect(parsed?.userId).toBe(42);
    expect(parsed?.role).toBe('STAFF');

    expect(verifySessionToken('invalid.token')).toBeNull();
    expect(verifySessionToken(`${token}tampered`)).toBeNull();

    const parts = token.split('.');
    const expiredPayload = Buffer.from(
      JSON.stringify({ userId: 1, uid: 'u', role: 'USER', exp: Date.now() - 1000 }),
    ).toString('base64url');
    expect(verifySessionToken(`sf1.${expiredPayload}.${parts[2]}`)).toBeNull();
  });

  it('signs and verifies short-lived image URLs', () => {
    const url = signImageUrl(12, 88, 300);
    const parsed = new URL(`http://localhost${url}`);
    const exp = parsed.searchParams.get('exp')!;
    const sig = parsed.searchParams.get('sig')!;

    expect(verifySignedImageToken(12, 88, exp, sig)).toBe(true);
    expect(verifySignedImageToken(13, 88, exp, sig)).toBe(false);
    expect(verifySignedImageToken(12, 88, String(Math.floor(Date.now() / 1000) - 10), sig)).toBe(false);
    expect(verifySignedImageToken(12, 88, exp, 'bad-sig')).toBe(false);
  });

  it('detects and blocks sensitive PII patterns while allowing safe item details', () => {
    expect(checkPiiBlocklist('Card number 4111 1111 1111 1111')).toMatch(/Payment card/);
    expect(checkPiiBlocklist('SSN 123-45-6789')).toMatch(/SSN or national ID/);
    expect(checkPiiBlocklist('PIN: 4829')).toMatch(/PIN or passcode/);
    expect(checkPiiBlocklist('Blue hydro flask with panda sticker on base')).toBeNull();
  });

  it('detects JPEG, PNG, and WebP magic bytes and rejects unknown/short buffers', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const webp = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.from([0x20, 0, 0, 0]),
      Buffer.from('WEBP'),
    ]);

    expect(detectImageMimeFromBytes(jpeg)).toBe('image/jpeg');
    expect(detectImageMimeFromBytes(png)).toBe('image/png');
    expect(detectImageMimeFromBytes(webp)).toBe('image/webp');
    expect(detectImageMimeFromBytes(Buffer.from([1, 2, 3]))).toBeNull();
    expect(detectImageMimeFromBytes(Buffer.alloc(16, 0))).toBeNull();
  });

  it('strips EXIF/comment segments from JPEG, PNG, and WebP buffers', () => {
    // JPEG with APP1 EXIF segment + SOS image data
    const jpegWithExif = Buffer.concat([
      Buffer.from([0xff, 0xd8]),
      Buffer.from([0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66]),
      Buffer.from([0xff, 0xda, 0x00, 0x02, 0x01, 0x02]),
    ]);
    const cleanJpeg = stripImageMetadata(jpegWithExif, 'image/jpeg');
    expect(cleanJpeg.length).toBeLessThan(jpegWithExif.length);
    expect(cleanJpeg.includes(Buffer.from('Exif'))).toBe(false);

    // PNG with eXIf chunk + IEND chunk
    const exifChunk = Buffer.from([
      0, 0, 0, 4, // len 4
      0x65, 0x58, 0x49, 0x66, // eXIf
      1, 2, 3, 4,
      0, 0, 0, 0, // crc
    ]);
    const iendChunk = Buffer.from([
      0, 0, 0, 0,
      0x49, 0x45, 0x4e, 0x44, // IEND
      0xae, 0x42, 0x60, 0x82,
    ]);
    const pngWithExif = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      exifChunk,
      iendChunk,
    ]);
    const cleanPng = stripImageMetadata(pngWithExif, 'image/png');
    expect(cleanPng.length).toBeLessThan(pngWithExif.length);
    expect(cleanPng.includes(Buffer.from('eXIf'))).toBe(false);

    // WebP with EXIF chunk + VP8 chunk
    const vp8Chunk = Buffer.concat([
      Buffer.from('VP8 '),
      Buffer.from([4, 0, 0, 0]),
      Buffer.from([1, 2, 3, 4]),
    ]);
    const webpExifChunk = Buffer.concat([
      Buffer.from('EXIF'),
      Buffer.from([4, 0, 0, 0]),
      Buffer.from([9, 9, 9, 9]),
    ]);
    const webpHeader = Buffer.alloc(12);
    webpHeader.write('RIFF', 0, 'ascii');
    webpHeader.writeUInt32LE(4 + vp8Chunk.length + webpExifChunk.length, 4);
    webpHeader.write('WEBP', 8, 'ascii');
    const webpBuf = Buffer.concat([webpHeader, webpExifChunk, vp8Chunk]);
    const cleanWebp = stripImageMetadata(webpBuf, 'image/webp');
    expect(cleanWebp.length).toBeLessThan(webpBuf.length);
    expect(cleanWebp.includes(Buffer.from('EXIF'))).toBe(false);
    expect(cleanWebp.includes(Buffer.from('VP8 '))).toBe(true);
  });

  it('saves and resolves private uploads safely without path traversal', () => {
    const key = `test-upload-${Date.now()}.jpg`;
    const saved = savePrivateUpload(`../nested/${key}`, Buffer.from('test-image-bytes'));
    expect(saved).toBe(key);

    const resolved = resolvePrivateUploadPath(saved);
    expect(resolved).not.toBeNull();
    expect(fs.existsSync(resolved!)).toBe(true);

    // Cleanup temporary test artifact
    fs.unlinkSync(resolved!);
    expect(resolvePrivateUploadPath('does-not-exist-file.jpg')).toBeNull();
  });
});
