export const ALLOWED_IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type AllowedImageMime = (typeof ALLOWED_IMAGE_MIMES)[number];

export const MEDIA_MAX_SIZE_BY_PURPOSE = {
  AVATAR: 2 * 1024 * 1024, // 2 MB
  DECK_COVER: 5 * 1024 * 1024, // 5 MB
  ROADMAP_COVER: 5 * 1024 * 1024, // 5 MB
} as const;

export const MIME_TO_EXTENSION: Record<AllowedImageMime, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;

/**
 * Inspects the raw leading bytes (magic numbers) of an uploaded file and returns
 * the true allowed raster image MIME type, or `null` if invalid / spoofed / SVG.
 *
 * - JPEG: FF D8 FF
 * - PNG:  89 50 4E 47 0D 0A 1A 0A
 * - WebP: "RIFF" (0..3) + "WEBP" (8..11)
 *
 * SVG, HTML, XML, PDF, and arbitrary binaries ALWAYS return `null`.
 */
export function detectImageMimeFromMagicBytes(bytes: Uint8Array): AllowedImageMime | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }

  if (bytes.length >= PNG_SIGNATURE.length) {
    let isPng = true;
    for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
      if (bytes[i] !== PNG_SIGNATURE[i]) {
        isPng = false;
        break;
      }
    }
    if (isPng) {
      return 'image/png';
    }
  }

  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && // R
    bytes[1] === 0x49 && // I
    bytes[2] === 0x46 && // F
    bytes[3] === 0x46 && // F
    bytes[8] === 0x57 && // W
    bytes[9] === 0x45 && // E
    bytes[10] === 0x42 && // B
    bytes[11] === 0x50 // P
  ) {
    return 'image/webp';
  }

  return null;
}

export function isAllowedImageMime(mimeType: string): mimeType is AllowedImageMime {
  return (ALLOWED_IMAGE_MIMES as readonly string[]).includes(mimeType);
}
