import type { CapturedPhotoPayload, GeoPoint } from './types';

const MAX_DIMENSION = 1280;
const MAX_TARGET_BYTES = 2 * 1024 * 1024; // 2 MB target

export interface WatermarkMeta {
  companyName: string;
  employeeLabel: string;
  eventLabel: 'CHECK-IN' | 'CHECK-OUT';
  timestampLabel: string;
  location: GeoPoint;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode image.'));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality
    );
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Failed to read image preview.'));
    reader.readAsDataURL(blob);
  });
}

export async function compressVideoFrame(
  video: HTMLVideoElement,
  options?: {
    mirror?: boolean;
    watermark?: WatermarkMeta | null;
  }
): Promise<CapturedPhotoPayload> {
  const srcWidth = video.videoWidth || 640;
  const srcHeight = video.videoHeight || 480;
  const scale = Math.min(1, MAX_DIMENSION / Math.max(srcWidth, srcHeight));
  const width = Math.round(srcWidth * scale);
  const height = Math.round(srcHeight * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable.');

  if (options?.mirror) {
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, 0, 0, width, height);
  if (options?.mirror) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  let quality = 0.82;
  let originalBlob = await canvasToBlob(canvas, 'image/jpeg', quality);
  while (originalBlob.size > MAX_TARGET_BYTES && quality > 0.45) {
    quality -= 0.1;
    originalBlob = await canvasToBlob(canvas, 'image/jpeg', quality);
  }

  const previewUrl = await blobToDataUrl(originalBlob);

  let watermarkBlob: Blob | null = null;
  let watermarkPreviewUrl: string | null = null;

  if (options?.watermark) {
    const wmCanvas = document.createElement('canvas');
    wmCanvas.width = width;
    wmCanvas.height = height;
    const wctx = wmCanvas.getContext('2d');
    if (wctx) {
      wctx.drawImage(canvas, 0, 0);
      const barHeight = Math.max(76, Math.round(height * 0.16));
      wctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      wctx.fillRect(0, height - barHeight, width, barHeight);

      const fontSize = Math.max(12, Math.round(barHeight * 0.2));
      const pad = Math.round(barHeight * 0.18);
      wctx.fillStyle = '#ffffff';
      wctx.font = `600 ${fontSize}px system-ui, -apple-system, sans-serif`;
      wctx.fillText(
        `${options.watermark.eventLabel} · ${options.watermark.employeeLabel} (${options.watermark.companyName})`,
        pad,
        height - barHeight + pad + fontSize * 0.8
      );
      wctx.font = `400 ${Math.round(fontSize * 0.88)}px ui-monospace, monospace`;
      wctx.fillStyle = '#e2e8f0';
      wctx.fillText(
        `${options.watermark.timestampLabel}  |  ${options.watermark.location.latitude.toFixed(5)}, ${options.watermark.location.longitude.toFixed(5)} (±${Math.round(options.watermark.location.accuracyMeters)}m)`,
        pad,
        height - pad
      );

      watermarkBlob = await canvasToBlob(wmCanvas, 'image/jpeg', 0.8);
      watermarkPreviewUrl = await blobToDataUrl(watermarkBlob);
    }
  }

  return {
    originalBlob,
    watermarkBlob,
    previewUrl,
    watermarkPreviewUrl,
    sizeBytes: originalBlob.size,
    mimeType: 'image/jpeg',
    capturedAt: new Date().toISOString(),
  };
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return res.blob();
}

async function loadDrawable(blob: Blob): Promise<{ source: CanvasImageSource; width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob);
    return { source: bitmap, width: bitmap.width, height: bitmap.height };
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to decode image.'));
      img.src = url;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Re-encodes a photo as a JPEG data URL no longer than `maxChars` characters, shrinking and
 * lowering quality until it fits. Used to store selfies inside Firestore documents (1 MiB
 * limit) on the Spark plan, where Cloud Storage is not available.
 */
export async function blobToJpegDataUrl(
  blob: Blob,
  maxDimension: number,
  maxChars: number
): Promise<string> {
  const { source, width, height } = await loadDrawable(blob);
  let dimension = maxDimension;
  let quality = 0.7;

  for (let attempt = 0; attempt < 12; attempt += 1) {
    const scale = Math.min(1, dimension / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas context unavailable.');
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length <= maxChars) return dataUrl;
    if (quality > 0.45) quality -= 0.1;
    else dimension = Math.round(dimension * 0.8);
  }
  throw new Error('Could not compress the photograph enough to store it.');
}
