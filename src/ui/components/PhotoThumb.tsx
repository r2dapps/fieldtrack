import { useState } from 'react';
import { X } from 'lucide-react';
import type { AttendancePhotoMeta } from '../../domain/types';
import { attendanceRepository } from '../../repositories';
import { useApp } from '../../state/AppContext';

/**
 * Attendance selfie thumbnail. Lists only carry a tiny preview (to stay inside the free
 * Firestore quota); tapping it loads and shows the full-size, GPS-stamped photograph.
 */
export function PhotoThumb({
  photo,
  alt,
  className,
}: {
  photo: AttendancePhotoMeta;
  alt: string;
  className: string;
}) {
  const { user } = useApp();
  const [fullUrl, setFullUrl] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const thumb = photo.watermarkPreviewUrl ?? photo.previewUrl;

  const handleOpen = () => {
    setOpen(true);
    if (fullUrl || !user) return;
    attendanceRepository
      .getFullPhoto(user.tenantId, photo)
      .then(setFullUrl)
      .catch(() => setFullUrl(thumb));
  };

  return (
    <>
      <button type="button" onClick={handleOpen} aria-label={`View ${alt}`} className="shrink-0">
        <img src={thumb} alt={alt} className={className} />
      </button>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={alt}
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 p-4"
        >
          <button
            type="button"
            aria-label="Close"
            onClick={() => setOpen(false)}
            className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
          <img
            src={fullUrl ?? thumb}
            alt={alt}
            className={`max-h-full max-w-full rounded-2xl object-contain ${fullUrl ? '' : 'w-64 blur-sm'}`}
          />
        </div>
      )}
    </>
  );
}
