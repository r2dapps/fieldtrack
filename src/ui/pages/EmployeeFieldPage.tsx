import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Camera,
  Clock,
  Crosshair,
  ExternalLink,
  History,
  LogOut,
  Mail,
  MapPin,
  Phone,
  User,
} from 'lucide-react';
import {
  buildMapsUrl,
  computeLiveDurationMinutes,
  formatCoordinates,
  formatDate,
  formatDuration,
  formatTime,
} from '../../domain/geo';
import type { CapturedPhotoPayload, GeoPoint } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import { PhotoThumb } from '../components/PhotoThumb';
import { GeoCameraModal } from '../components/GeoCameraModal';
import { StatusBadge } from '../components/StatusBadge';

type FieldTab = 'clock' | 'history' | 'profile';

export function EmployeeFieldPage() {
  const { user, tenant, employees, logs, checkIn, checkOut, signOut } = useApp();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<FieldTab>('clock');
  const [location, setLocation] = useState<GeoPoint | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const brandName = tenant?.branding.appDisplayName ?? 'FieldTrack';
  const brandColor = tenant?.branding.primaryColor ?? '#2563eb';
  const timeZone = tenant?.settings.timezone ?? 'Asia/Kolkata';

  const employee = useMemo(
    () => employees.find((e) => e.id === user?.employeeId) ?? null,
    [employees, user?.employeeId]
  );

  const myLogs = useMemo(() => {
    if (!user?.employeeId) return [];
    return logs.filter((log) => log.employeeId === user.employeeId);
  }, [logs, user?.employeeId]);

  const assignedZone = employee?.assignedZone ?? '';

  const openLog = useMemo(
    () => myLogs.find((log) => log.checkOutAt === null) ?? null,
    [myLogs]
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const currentClock = useMemo(
    () =>
      new Date(nowTick).toLocaleTimeString([], {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }),
    [nowTick, timeZone]
  );

  const elapsedMinutes = useMemo(
    () => (openLog ? computeLiveDurationMinutes(openLog.checkInAt, nowTick) : 0),
    [openLog, nowTick]
  );

  /** Reads a fresh GPS fix. Resolves with the fix, or null when it could not be read. */
  const captureGps = useCallback((): Promise<GeoPoint | null> => {
    setGeoError(null);
    if (!('geolocation' in navigator)) {
      setGeoError('This device has no GPS');
      return Promise.resolve(null);
    }

    setLocating(true);
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const fix: GeoPoint = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
            accuracyMeters: position.coords.accuracy,
            addressLabel: assignedZone || 'GPS location',
            capturedAt: new Date(position.timestamp).toISOString(),
          };
          setLocation(fix);
          setLocating(false);
          resolve(fix);
        },
        (err) => {
          setGeoError(
            err.code === err.PERMISSION_DENIED
              ? 'Location is blocked. Allow location for this site in your browser settings.'
              : 'Could not get your location. Move to open sky and try again.'
          );
          setLocating(false);
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
      );
    });
  }, [assignedZone]);

  // Find the location as soon as the screen opens, so the big button just works.
  useEffect(() => {
    void captureGps();
  }, [captureGps]);

  const handleOpenPunch = async () => {
    setToast(null);
    // A fix older than two minutes is refreshed: the photo must be tagged where it is taken.
    const fresh =
      location && Date.now() - new Date(location.capturedAt).getTime() < 120_000
        ? location
        : await captureGps();
    if (!fresh) return;
    setCameraOpen(true);
  };

  const handlePhotoConfirmed = async (photo: CapturedPhotoPayload) => {
    setCameraOpen(false);
    if (!user?.employeeId || !location) return;

    setSubmitting(true);
    setToast(null);
    try {
      if (openLog) {
        await checkOut({
          sessionId: openLog.id,
          employeeId: user.employeeId,
          location,
          photo,
        });
        setToast({ kind: 'ok', text: 'Checked out' });
      } else {
        await checkIn({
          employeeId: user.employeeId,
          location,
          photo,
        });
        setToast({ kind: 'ok', text: 'Checked in' });
      }
    } catch (err) {
      setToast({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    await signOut();
    navigate('/login');
  };

  const TABS = [
    { key: 'clock' as const, label: 'Clock', icon: Clock },
    { key: 'history' as const, label: 'History', icon: History },
    { key: 'profile' as const, label: 'Profile', icon: User },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur">
        <div className="flex items-center gap-2">
          <span
            className="flex h-8 w-8 items-center justify-center rounded-xl text-white"
            style={{ backgroundColor: brandColor }}
          >
            <MapPin className="h-4 w-4" strokeWidth={2.2} />
          </span>
          <span className="text-base font-semibold tracking-tight text-slate-900">
            {brandName}
          </span>
        </div>
        {openLog ? (
          <StatusBadge status={openLog.sessionStatus} />
        ) : (
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
            Not checked in
          </span>
        )}
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 pb-24 pt-6">
        {activeTab === 'clock' && (
          <div className="flex flex-1 flex-col items-center justify-between gap-6">
            <div className="flex flex-col items-center text-center">
              <p className="text-4xl font-semibold tracking-tight text-slate-900 tabular-nums">
                {currentClock}
              </p>
              <p className="mt-1 text-xs font-medium text-slate-500 tabular-nums">
                {openLog
                  ? `In ${formatTime(openLog.checkInAt, timeZone)} · ${formatDuration(elapsedMinutes)}`
                  : formatDate(new Date().toISOString())}
              </p>
            </div>

            <button
              type="button"
              disabled={submitting || locating}
              onClick={() => void handleOpenPunch()}
              style={!openLog ? { backgroundColor: brandColor } : undefined}
              className={`flex h-44 w-44 flex-col items-center justify-center gap-2 rounded-full text-white shadow-lg transition-transform active:scale-95 disabled:opacity-60 ${
                openLog
                  ? 'bg-slate-900 ring-8 ring-slate-200 hover:bg-slate-800'
                  : 'ring-8 ring-blue-100 hover:opacity-95'
              }`}
            >
              <Camera className="h-8 w-8" strokeWidth={2} />
              <span className="text-base font-semibold tracking-tight">
                {submitting ? 'Saving...' : locating ? 'Finding you...' : openLog ? 'Check Out' : 'Check In'}
              </span>
            </button>

            {toast && (
              <div
                role={toast.kind === 'err' ? 'alert' : 'status'}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold ${
                  toast.kind === 'ok'
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20'
                    : 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/20'
                }`}
              >
                {toast.text}
              </div>
            )}

            <div className="w-full rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                      location ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    <Crosshair className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {locating ? 'Finding your location...' : location ? location.addressLabel : 'Location not found'}
                    </p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {location && !locating
                        ? `${formatCoordinates(location)} · ±${Math.round(location.accuracyMeters)}m`
                        : geoError ?? 'Needed for check-in and check-out'}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {location && (
                    <a
                      href={buildMapsUrl(location)}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Open map"
                      className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void captureGps()}
                    disabled={locating}
                    className="h-11 rounded-xl bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {locating ? '...' : location ? 'Refresh' : 'Try again'}
                  </button>
                </div>
              </div>
              {/* Dev-only GPS preview helper — stripped from production builds */}
              {import.meta.env.DEV && !location && (
                <button
                  type="button"
                  onClick={() => {
                    setGeoError(null);
                    setLocation({
                      latitude: 28.61394,
                      longitude: 77.20902,
                      accuracyMeters: 12,
                      addressLabel: employee?.assignedZone ?? 'Dev GPS',
                      capturedAt: new Date().toISOString(),
                    });
                  }}
                  className="mt-3 w-full rounded-xl border border-dashed border-slate-300 py-1.5 text-[11px] font-medium text-slate-500 hover:bg-slate-50"
                >
                  Dev Preview GPS
                </button>
              )}
            </div>
          </div>
        )}

        {activeTab === 'history' && (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="divide-y divide-slate-100">
              {myLogs.length === 0 ? (
                <div className="px-4 py-12 text-center text-xs text-slate-400">No logs</div>
              ) : (
                myLogs.map((log) => (
                  <div key={log.id} className="flex items-center gap-3 px-4 py-3">
                    {log.checkInPhoto?.previewUrl ? (
                      <PhotoThumb photo={log.checkInPhoto} alt="Check-in selfie" className="h-11 w-11 shrink-0 rounded-xl object-cover" />
                    ) : (
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                        <Camera className="h-4 w-4" />
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 tabular-nums">
                        {formatDate(log.workDate)}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                        {formatTime(log.checkInAt, timeZone)} →{' '}
                        {formatTime(log.checkOutAt, timeZone)} ·{' '}
                        {formatDuration(log.durationMinutes)}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <StatusBadge status={log.sessionStatus} />
                      {log.punctuality === 'late' && <StatusBadge status="late" />}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {activeTab === 'profile' && (
          <div className="space-y-4">
            <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-white p-6 text-center shadow-xs">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-slate-900 text-xl font-semibold text-white">
                {(employee?.fullName ?? user?.displayName ?? 'U').slice(0, 1).toUpperCase()}
              </div>
              <h2 className="mt-3 text-base font-semibold text-slate-900">
                {employee?.fullName ?? user?.displayName}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                {employee?.employeeCode ?? ''} {employee ? `· ${employee.designation}` : ''}
              </p>

              <div className="mt-5 w-full space-y-2.5 border-t border-slate-100 pt-4 text-left text-xs text-slate-600">
                {employee?.email && (
                  <div className="flex items-center gap-2.5">
                    <Mail className="h-4 w-4 text-slate-400" />
                    <span className="truncate">{employee.email}</span>
                  </div>
                )}
                <div className="flex items-center gap-2.5">
                  <Phone className="h-4 w-4 text-slate-400" />
                  <span className="tabular-nums">{employee?.phoneNumber ?? user?.phoneNumber}</span>
                </div>
                {employee && (
                  <div className="flex items-center gap-2.5">
                    <MapPin className="h-4 w-4 text-slate-400" />
                    <span>{employee.assignedZone}</span>
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={handleSignOut}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-rose-200 bg-white py-3 text-sm font-semibold text-rose-600 hover:bg-rose-50"
            >
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </div>
        )}
      </main>

      {/* Bottom Icon Navigation */}
      <nav
        aria-label="Employee Navigation"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur"
      >
        <div className="mx-auto grid max-w-md grid-cols-3">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] font-medium transition-colors ${
                  active ? 'text-blue-600' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <span
                  className={`flex h-8 w-14 items-center justify-center rounded-full transition-colors ${
                    active ? 'bg-blue-50' : ''
                  }`}
                >
                  <Icon className="h-5 w-5" strokeWidth={active ? 2.2 : 1.8} />
                </span>
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Geo-Tagged Front Camera Modal */}
      {location && (
        <GeoCameraModal
          open={cameraOpen}
          eventLabel={openLog ? 'CHECK-OUT' : 'CHECK-IN'}
          companyName={tenant?.branding.companyName ?? brandName}
          employeeLabel={employee?.employeeCode ?? user?.displayName ?? 'EMP'}
          location={location}
          enableWatermark={tenant?.settings.requirePhotoWatermark ?? true}
          onConfirm={(photo) => void handlePhotoConfirmed(photo)}
          onClose={() => setCameraOpen(false)}
        />
      )}
    </div>
  );
}
