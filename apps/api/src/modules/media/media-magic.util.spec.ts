import { detectImageMimeFromMagicBytes, isAllowedImageMime } from './media-magic.util';

describe('Media Magic Bytes & MIME Validation (Unit)', () => {
  it('accepts valid JPEG, PNG, and WebP magic byte headers', () => {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const webp = Buffer.from([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50,
    ]);

    expect(detectImageMimeFromMagicBytes(jpeg)).toBe('image/jpeg');
    expect(detectImageMimeFromMagicBytes(png)).toBe('image/png');
    expect(detectImageMimeFromMagicBytes(webp)).toBe('image/webp');
  });

  it('rejects SVG, HTML, AVI/RIFF, empty, and spoofed binaries', () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    const html = Buffer.from('<!DOCTYPE html><html></html>');
    const avi = Buffer.from([
      0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x41, 0x56, 0x49, 0x20,
    ]);
    const empty = Buffer.alloc(0);

    expect(detectImageMimeFromMagicBytes(svg)).toBeNull();
    expect(detectImageMimeFromMagicBytes(html)).toBeNull();
    expect(detectImageMimeFromMagicBytes(avi)).toBeNull();
    expect(detectImageMimeFromMagicBytes(empty)).toBeNull();
  });

  it('strictly blocks image/svg+xml in allowed MIME check', () => {
    expect(isAllowedImageMime('image/jpeg')).toBe(true);
    expect(isAllowedImageMime('image/png')).toBe(true);
    expect(isAllowedImageMime('image/webp')).toBe(true);
    expect(isAllowedImageMime('image/svg+xml')).toBe(false);
    expect(isAllowedImageMime('image/gif')).toBe(false);
  });
});
