/**
 * A small street-map picture centred on a position, for the stamp on attendance photos.
 *
 * The tiles come from OpenStreetMap's public tile server: free, no API key, no billing
 * account (the Google map in other "GPS camera" apps needs a paid Maps key). Loading them
 * tells that server roughly where the phone is (one ~600 m map square), so this can be
 * switched off with MAP_ON_PHOTOS. For heavy use, move to a tile provider with an SLA:
 * https://operations.osmfoundation.org/policies/tiles/
 */
export const MAP_ON_PHOTOS = true;

const TILE = 256;
const ZOOM = 16;
const TIMEOUT_MS = 5000;

let last: { key: string; map: Promise<HTMLCanvasElement | null> } | null = null;

function loadTile(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // Without CORS mode the canvas becomes "tainted" and can no longer be saved as a JPEG.
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('tile failed'));
    img.src = url;
  });
}

async function draw(latitude: number, longitude: number): Promise<HTMLCanvasElement | null> {
  const n = 2 ** ZOOM;
  const rad = (latitude * Math.PI) / 180;
  const centerX = ((longitude + 180) / 360) * n * TILE;
  const centerY = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n * TILE;
  const left = Math.round(centerX - TILE / 2);
  const top = Math.round(centerY - TILE / 2);

  const canvas = document.createElement('canvas');
  canvas.width = TILE;
  canvas.height = TILE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const jobs: Promise<void>[] = [];
  for (let tx = Math.floor(left / TILE); tx <= Math.floor((left + TILE - 1) / TILE); tx += 1) {
    for (let ty = Math.floor(top / TILE); ty <= Math.floor((top + TILE - 1) / TILE); ty += 1) {
      if (ty < 0 || ty >= n) continue;
      const wrapped = ((tx % n) + n) % n;
      jobs.push(
        loadTile(`https://tile.openstreetmap.org/${ZOOM}/${wrapped}/${ty}.png`).then((img) => {
          ctx.drawImage(img, tx * TILE - left, ty * TILE - top);
        })
      );
    }
  }
  await Promise.all(jobs);

  // Pin at the centre.
  const cx = TILE / 2;
  const cy = TILE / 2;
  ctx.fillStyle = '#dc2626';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.bezierCurveTo(cx - 26, cy - 30, cx - 20, cy - 58, cx, cy - 58);
  ctx.bezierCurveTo(cx + 20, cy - 58, cx + 26, cy - 30, cx, cy);
  ctx.closePath();
  ctx.stroke();
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(cx, cy - 38, 7, 0, Math.PI * 2);
  ctx.fill();

  // Attribution, required by the map's licence.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.fillRect(0, TILE - 26, TILE, 26);
  ctx.fillStyle = '#0f172a';
  ctx.font = '600 18px system-ui, Roboto, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('© OpenStreetMap', 8, TILE - 12);

  // Throws if a tile came without CORS headers: better no map than a photo that cannot be saved.
  ctx.getImageData(0, 0, 1, 1);
  return canvas;
}

/** Resolves with the map, or null when it could not be loaded in time (offline, blocked). */
export function loadMapThumb(latitude: number, longitude: number): Promise<HTMLCanvasElement | null> {
  if (!MAP_ON_PHOTOS) return Promise.resolve(null);
  const key = `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
  if (last?.key === key) return last.map;
  const map = Promise.race([
    draw(latitude, longitude).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), TIMEOUT_MS)),
  ]);
  last = { key, map };
  // A failed attempt is not kept, so the next photo tries again.
  void map.then((result) => {
    if (!result && last?.key === key) last = null;
  });
  return map;
}
