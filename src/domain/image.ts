import type { CapturedPhotoPayload, GeoPoint } from './types';

const MAX_DIMENSION = 1280;
const MAX_TARGET_BYTES = 2 * 1024 * 1024; // 2 MB target

/** What is burned onto the bottom of an attendance photo. */
export interface PhotoStamp {
  companyName: string;
  employeeLabel: string;
  eventLabel: 'CHECK-IN' | 'CHECK-OUT';
  takenAt: Date;
  location: GeoPoint;
  /** Address of the position, when the phone could name it. */
  place?: { title: string; address: string } | null;
  /** Small map centred on the position, when it could be loaded. */
  map?: CanvasImageSource | null;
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

/** Copies the current video frame to a canvas, scaled down to the working size. */
export function grabFrame(video: HTMLVideoElement, mirror: boolean): HTMLCanvasElement {
  const srcWidth = video.videoWidth || 640;
  const srcHeight = video.videoHeight || 480;
  const scale = Math.min(1, MAX_DIMENSION / Math.max(srcWidth, srcHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(srcWidth * scale);
  canvas.height = Math.round(srcHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable.');
  if (mirror) {
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Breaks text into at most `maxLines` lines that fit `maxWidth`, ending with "…" if cut. */
function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const candidate = current ? `${current} ${word}` : word;
    if (!current || ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let lastLine = `${kept[maxLines - 1]}…`;
  while (lastLine.length > 2 && ctx.measureText(lastLine).width > maxWidth) {
    lastLine = `${lastLine.slice(0, -2)}…`;
  }
  kept[maxLines - 1] = lastLine;
  return kept;
}

/** "29/08/23 06:02 PM GMT +05:30", in the phone's own time zone. */
export function formatStampTime(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const offset = -date.getTimezoneOffset();
  const hours = date.getHours();
  return (
    `${two(date.getDate())}/${two(date.getMonth() + 1)}/${two(date.getFullYear() % 100)} ` +
    `${two(hours % 12 === 0 ? 12 : hours % 12)}:${two(date.getMinutes())} ${hours < 12 ? 'AM' : 'PM'} ` +
    `GMT ${offset < 0 ? '-' : '+'}${two(Math.floor(Math.abs(offset) / 60))}:${two(Math.abs(offset) % 60)}`
  );
}

/** Second camera's picture in the top-left corner (used when both cameras are captured). */
function drawInset(ctx: CanvasRenderingContext2D, inset: HTMLCanvasElement, width: number, height: number) {
  const base = Math.min(width, height);
  const margin = Math.round(base * 0.025);
  const w = Math.round(base * 0.32);
  const h = Math.round((w * inset.height) / inset.width);
  const radius = Math.round(base * 0.025);
  ctx.save();
  roundedRect(ctx, margin, margin, w, h, radius);
  ctx.clip();
  ctx.drawImage(inset, margin, margin, w, h);
  ctx.restore();
  ctx.lineWidth = Math.max(2, Math.round(base * 0.006));
  ctx.strokeStyle = '#ffffff';
  roundedRect(ctx, margin, margin, w, h, radius);
  ctx.stroke();
}

/** Map on the left, place / address / coordinates / time on the right, along the bottom. */
function drawStamp(ctx: CanvasRenderingContext2D, stamp: PhotoStamp, width: number, height: number) {
  const base = Math.min(width, height);
  const size = Math.max(12, Math.round(base * 0.031));
  const margin = Math.round(base * 0.025);
  const pad = Math.round(size * 0.7);
  const gap = Math.round(size * 0.5);
  const face = 'system-ui, Roboto, "Segoe UI", sans-serif';
  type Row = { text: string; font: string; color: string; height: number };
  const title = stamp.place?.title || stamp.location.addressLabel || 'GPS location';
  const small = Math.round(size * 0.86);
  const meta = `${stamp.eventLabel} · ${stamp.employeeLabel} · ${stamp.companyName} · ±${Math.round(stamp.location.accuracyMeters)}m`;

  /** Lays the text out for a given map width: a wider map leaves a narrower text box. */
  const layout = (mapWidth: number) => {
    const x = margin + (mapWidth ? mapWidth + gap : 0);
    const textW = width - margin - x - pad * 2;
    const rows: Row[] = [];
    const add = (text: string, px: number, weight: number, color: string) =>
      rows.push({ text, font: `${weight} ${px}px ${face}`, color, height: Math.round(px * 1.38) });

    // Title: shrunk until it fits on one line.
    let titleSize = Math.round(size * 1.3);
    ctx.font = `700 ${titleSize}px ${face}`;
    while (titleSize > size * 0.85 && ctx.measureText(title).width > textW) {
      titleSize -= 1;
      ctx.font = `700 ${titleSize}px ${face}`;
    }
    add(wrapText(ctx, title, textW, 1)[0], titleSize, 700, '#ffffff');
    if (stamp.place?.address) {
      ctx.font = `400 ${size}px ${face}`;
      for (const line of wrapText(ctx, stamp.place.address, textW, 3)) add(line, size, 400, '#f1f5f9');
    }
    add(`Lat ${stamp.location.latitude.toFixed(6)}°`, size, 400, '#f1f5f9');
    add(`Long ${stamp.location.longitude.toFixed(6)}°`, size, 400, '#f1f5f9');
    add(formatStampTime(stamp.takenAt), size, 400, '#f1f5f9');
    ctx.font = `600 ${small}px ${face}`;
    add(wrapText(ctx, meta, textW, 1)[0], small, 600, '#93c5fd');
    return { x, rows, textH: pad * 2 + rows.reduce((sum, row) => sum + row.height, 0) };
  };

  // The map is a square exactly as tall as the text box. Its width changes how the text
  // wraps, which changes the height, so settle it in a few passes.
  const maxMap = Math.round(base * 0.4);
  let mapSize = stamp.map ? Math.round(base * 0.27) : 0;
  let plan = layout(mapSize);
  for (let pass = 0; stamp.map && pass < 4 && Math.min(plan.textH, maxMap) !== mapSize; pass += 1) {
    mapSize = Math.min(plan.textH, maxMap);
    plan = layout(mapSize);
  }
  const { rows } = plan;
  const panelX = plan.x;
  const panelW = width - margin - panelX;
  const panelH = Math.max(mapSize, plan.textH);
  if (stamp.map) mapSize = Math.min(panelH, maxMap);
  const panelY = height - margin - panelH;
  const radius = Math.round(size * 0.5);

  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  roundedRect(ctx, panelX, panelY, panelW, panelH, radius);
  ctx.fill();

  ctx.textBaseline = 'middle';
  let y = panelY + pad;
  for (const row of rows) {
    ctx.font = row.font;
    ctx.fillStyle = row.color;
    ctx.fillText(row.text, panelX + pad, y + row.height / 2);
    y += row.height;
  }

  // App name on a tab above the panel, right-aligned.
  ctx.font = `700 ${size}px ${face}`;
  const tabW = Math.round(ctx.measureText('FieldTrack').width + pad * 2);
  const tabH = Math.round(size * 1.7);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  roundedRect(ctx, width - margin - tabW, panelY - tabH - Math.round(gap / 2), tabW, tabH, radius);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText('FieldTrack', width - margin - tabW + pad, panelY - tabH / 2 - Math.round(gap / 2));

  if (stamp.map && mapSize) {
    const mapY = height - margin - mapSize;
    ctx.save();
    roundedRect(ctx, margin, mapY, mapSize, mapSize, radius);
    ctx.clip();
    ctx.drawImage(stamp.map, margin, mapY, mapSize, mapSize);
    ctx.restore();
  }
}

/**
 * Builds the attendance photo from one captured frame: optionally the other camera's
 * picture in a corner, and optionally the place / time stamp along the bottom.
 */
export async function composePhoto(
  main: HTMLCanvasElement,
  options?: { inset?: HTMLCanvasElement | null; stamp?: PhotoStamp | null }
): Promise<CapturedPhotoPayload> {
  const { width, height } = main;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable.');
  ctx.drawImage(main, 0, 0);
  if (options?.inset) drawInset(ctx, options.inset, width, height);

  let quality = 0.82;
  let originalBlob = await canvasToBlob(canvas, 'image/jpeg', quality);
  while (originalBlob.size > MAX_TARGET_BYTES && quality > 0.45) {
    quality -= 0.1;
    originalBlob = await canvasToBlob(canvas, 'image/jpeg', quality);
  }
  const previewUrl = await blobToDataUrl(originalBlob);

  let watermarkBlob: Blob | null = null;
  let watermarkPreviewUrl: string | null = null;
  if (options?.stamp) {
    try {
      drawStamp(ctx, options.stamp, width, height);
      watermarkBlob = await canvasToBlob(canvas, 'image/jpeg', 0.82);
    } catch {
      // A map that cannot be exported must not cost the employee the photo: stamp again without it.
      ctx.drawImage(main, 0, 0);
      if (options.inset) drawInset(ctx, options.inset, width, height);
      drawStamp(ctx, { ...options.stamp, map: null }, width, height);
      watermarkBlob = await canvasToBlob(canvas, 'image/jpeg', 0.82);
    }
    watermarkPreviewUrl = await blobToDataUrl(watermarkBlob);
  }

  return {
    originalBlob,
    watermarkBlob,
    previewUrl,
    watermarkPreviewUrl,
    sizeBytes: (watermarkBlob ?? originalBlob).size,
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
