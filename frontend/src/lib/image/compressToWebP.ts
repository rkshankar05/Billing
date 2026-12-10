/**
 * Compresses an uploaded image File to WebP under maxBytes (default 200 KB)
 * using an offscreen canvas. Returns both a Blob (for multipart upload to Cloudinary)
 * and a base64 WebP data URL (for local preview / fallback).
 */
export async function compressImageToWebP(
  file: File,
  maxBytes = 200 * 1024,
  maxDimension = 900
): Promise<{ blob: Blob; dataUrl: string; sizeBytes: number }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  let quality = 0.85;
  let dataUrl = canvas.toDataURL('image/webp', quality);

  while (estimateDataUrlBytes(dataUrl) > maxBytes && quality > 0.25) {
    quality -= 0.12;
    dataUrl = canvas.toDataURL('image/webp', quality);
  }

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Failed to encode WebP'));
      },
      'image/webp',
      quality
    );
  });

  return {
    blob,
    dataUrl,
    sizeBytes: blob.size || estimateDataUrlBytes(dataUrl),
  };
}

function estimateDataUrlBytes(dataUrl: string): number {
  const base64 = dataUrl.split(',')[1] ?? '';
  return Math.ceil((base64.length * 3) / 4);
}
