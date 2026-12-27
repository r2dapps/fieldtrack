import { useEffect, useState } from 'react';
import { ExternalLink, MapPin, X } from 'lucide-react';
import { buildMapsUrl, formatCoordinates, formatDate, formatDuration, formatTime } from '../../domain/geo';
import type { AttendanceLog, AttendancePhotoMeta, GeoPoint } from '../../domain/types';
import { attendanceRepository } from '../../repositories';
import { SavePhotoButton } from './SavePhotoButton';
import { StatusBadge } from './StatusBadge';

/** One side of a day's record (check-in or check-out): the stamped photo, time and place. */
function Punch({
  title,
  time,
  location,
  photo,
  tenantId,
  fileName,
}: {
  title: string;
  time: string;
  location: GeoPoint | null;
  photo: AttendancePhotoMeta | null;
  tenantId: string;
  fileName: string;
}) {
  const thumb = photo ? (photo.watermarkPreviewUrl ?? photo.previewUrl) : null;
  const [fullUrl, setFullUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!photo) return;
    let cancelled = false;
    attendanceRepository
      .getFullPhoto(tenantId, photo)
      .then((url) => !cancelled && setFullUrl(url))
      .catch(() => !cancelled && setFullUrl(thumb));
    return () => {
      cancelled = true;
    };
  }, [photo, tenantId, thumb]);

  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <p className="text-sm font-semibold text-slate-900 tabular-nums">{time}</p>
      </div>
      {photo && thumb ? (
        <>
          <img
            src={fullUrl ?? thumb}
            alt={`${title} photo`}
            className={`w-full rounded-2xl bg-slate-100 object-contain ${fullUrl ? '' : 'blur-sm'}`}
          />
          <SavePhotoButton dataUrl={fullUrl} name={fileName} />
        </>
      ) : (
        <p className="rounded-2xl bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">No photo</p>
      )}
      {location && (
        <div className="flex items-start gap-2.5 text-xs text-slate-600">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
          <div className="min-w-0 flex-1">
            {location.addressLabel && <p className="font-medium text-slate-800">{location.addressLabel}</p>}
            <p className="tabular-nums">
              {formatCoordinates(location)} · ±{Math.round(location.accuracyMeters)}m ·{' '}
              {location.source === 'android_app' ? 'App GPS (verified)' : 'Browser GPS (unverified)'}
            </p>
          </div>
          <a
            href={buildMapsUrl(location)}
            target="_blank"
            rel="noreferrer"
            aria-label={`Open ${title.toLowerCase()} place on the map`}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
          >
            <ExternalLink className="h-4 w-4" />
          </a>
        </div>
      )}
    </section>
  );
}

/** Full-screen view of one attendance record, opened from a History card. */
export function AttendanceDetail({
  log,
  timeZone,
  heading,
  onClose,
}: {
  log: AttendanceLog;
  timeZone: string;
  /** Whose record this is, when the viewer is not the employee (admin screens). */
  heading?: string;
  onClose: () => void;
}) {
  const fileBase = `FieldTrack_${log.employeeCode}_${log.workDate}`;
  return (
    <div role="dialog" aria-modal="true" aria-label={`Attendance on ${formatDate(log.workDate)}`} className="fixed inset-0 z-50 flex flex-col bg-white">
      <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold text-slate-900">{heading ?? formatDate(log.workDate)}</h2>
          <p className="text-xs text-slate-500 tabular-nums">
            {heading ? `${formatDate(log.workDate)} · ` : ''}
            {formatTime(log.checkInAt, timeZone)} → {formatTime(log.checkOutAt, timeZone)} · {formatDuration(log.durationMinutes)}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200"
        >
          <X className="h-5 w-5" />
        </button>
      </header>
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-md space-y-6 px-4 pb-16 pt-5">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={log.sessionStatus} />
            {log.punctuality === 'late' && <StatusBadge status="late" />}
          </div>
          <Punch
            title="Check-in"
            time={formatTime(log.checkInAt, timeZone)}
            location={log.checkInLocation}
            photo={log.checkInPhoto}
            tenantId={log.tenantId}
            fileName={`${fileBase}_check-in`}
          />
          {log.checkOutAt ? (
            <Punch
              title="Check-out"
              time={formatTime(log.checkOutAt, timeZone)}
              location={log.checkOutLocation}
              photo={log.checkOutPhoto}
              tenantId={log.tenantId}
              fileName={`${fileBase}_check-out`}
            />
          ) : (
            <p className="rounded-2xl bg-slate-50 px-4 py-4 text-center text-xs text-slate-500">Not checked out yet</p>
          )}
          {log.notes && (
            <section>
              <h3 className="text-sm font-semibold text-slate-900">Reason / notes</h3>
              <p className="mt-1 text-xs text-slate-600">{log.notes}</p>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
