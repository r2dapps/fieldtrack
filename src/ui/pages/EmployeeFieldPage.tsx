import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  Building2,
  CalendarDays,
  Camera,
  ChevronRight,
  Clock,
  Crosshair,
  ExternalLink,
  Hash,
  History,
  Mail,
  MapPin,
  MessageSquarePlus,
  Phone,
  ShieldCheck,
  User,
} from 'lucide-react';
import {
  buildMapsUrl,
  computeLiveDurationMinutes,
  evaluatePunctuality,
  formatCoordinates,
  formatDate,
  formatDuration,
  formatTime,
  toLocalDateKey,
} from '../../domain/geo';
import { isAndroidApp, lookupPlace, readSecureLocation, type PlaceInfo } from '../../domain/secureLocation';
import type { AttendanceLog, CapturedPhotoPayload, GeoPoint } from '../../domain/types';
import { useApp } from '../../state/AppContext';
import { AttendanceDetail } from '../components/AttendanceDetail';
import { GeoCameraModal } from '../components/GeoCameraModal';
import { SignOutButton } from '../components/SignOutButton';
import { StatusBadge } from '../components/StatusBadge';

type FieldTab = 'clock' | 'history' | 'profile';

export function EmployeeFieldPage() {
  const { user, tenant, employees, logs, checkIn, checkOut } = useApp();

  const [activeTab, setActiveTab] = useState<FieldTab>('clock');
  const [location, setLocation] = useState<GeoPoint | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  /** The position written out as an address (Android app only). */
  const [place, setPlace] = useState<PlaceInfo | null>(null);
  const [detailLog, setDetailLog] = useState<AttendanceLog | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  /** What the employee tells the manager with this check-in or check-out. */
  const [note, setNote] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const noteRef = useRef<HTMLTextAreaElement>(null);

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

  // The first check-in of the day after the company's "late after" time needs a reason.
  const lateNow = useMemo(() => {
    if (openLog || !tenant) return false;
    const today = toLocalDateKey(new Date(nowTick));
    if (myLogs.some((log) => log.workDate === today)) return false;
    return (
      evaluatePunctuality(new Date(nowTick).toISOString(), tenant.settings.lateCutoffMinutes, timeZone) === 'late'
    );
    // Re-checked once a minute, not every second.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openLog, tenant, myLogs, timeZone, Math.floor(nowTick / 60000)]);
  const showNote = lateNow || noteOpen;

  const appOnly = Boolean(tenant?.settings.requireAppCheckIn) && !isAndroidApp();

  /** Reads a fresh GPS fix. Resolves with the fix, or null when it could not be read or trusted. */
  const captureGps = useCallback(async (): Promise<GeoPoint | null> => {
    setGeoError(null);
    setLocating(true);
    try {
      const fix = await readSecureLocation(assignedZone || 'GPS location');
      setLocation(fix);
      setPlace(null);
      void lookupPlace(fix.latitude, fix.longitude).then(setPlace);
      return fix;
    } catch (err) {
      setLocation(null);
      setPlace(null);
      setGeoError(err instanceof Error ? err.message : 'Could not get your location.');
      return null;
    } finally {
      setLocating(false);
    }
  }, [assignedZone]);

  // Find the location as soon as the screen opens, so the big button just works.
  useEffect(() => {
    void captureGps();
  }, [captureGps]);

  const handleOpenPunch = async () => {
    setToast(null);
    if (appOnly) {
      setToast({ kind: 'err', text: 'Your company only accepts attendance from the FieldTrack Android app.' });
      return;
    }
    if (lateNow && note.trim().length < 5) {
      setToast({ kind: 'err', text: 'You are late. Write the reason below, then check in.' });
      noteRef.current?.focus();
      return;
    }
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

    // The record keeps the address when the phone could name the place, else the zone name.
    const address = place?.address || place?.title;
    const stamped = address ? { ...location, addressLabel: address.slice(0, 160) } : location;

    setSubmitting(true);
    setToast(null);
    try {
      if (openLog) {
        await checkOut({
          sessionId: openLog.id,
          employeeId: user.employeeId,
          location: stamped,
          photo,
          notes: note,
        });
        setToast({ kind: 'ok', text: 'Checked out' });
      } else {
        await checkIn({
          employeeId: user.employeeId,
          location: stamped,
          photo,
          notes: note,
        });
        setToast({ kind: 'ok', text: 'Checked in' });
      }
      setNote('');
      setNoteOpen(false);
    } catch (err) {
      setToast({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Failed',
      });
    } finally {
      setSubmitting(false);
    }
  };

  // "This month" on the Profile tab, from the records already on the phone.
  const monthStats = useMemo(() => {
    const month = toLocalDateKey(new Date()).slice(0, 7);
    const mine = myLogs.filter((log) => log.workDate.startsWith(month));
    return {
      days: new Set(mine.map((log) => log.workDate)).size,
      minutes: mine.reduce((sum, log) => sum + (log.durationMinutes ?? 0), 0),
      late: new Set(mine.filter((log) => log.punctuality === 'late').map((log) => log.workDate)).size,
    };
  }, [myLogs]);

  const signOutNote = openLog
    ? 'You are still checked in. Signing out does not check you out: sign in again later to check out.'
    : undefined;

  const lateAfter = tenant ? tenant.settings.lateCutoffMinutes : null;
  const profileRows = [
    { icon: Hash, label: 'Employee ID', value: employee?.employeeCode },
    { icon: Briefcase, label: 'Designation', value: employee?.designation },
    { icon: Briefcase, label: 'Department', value: employee?.department },
    { icon: Phone, label: 'Mobile', value: employee?.phoneNumber ?? user?.phoneNumber },
    { icon: Mail, label: 'Email', value: employee?.email },
    { icon: MapPin, label: 'Work zone', value: employee?.assignedZone },
    {
      icon: Building2,
      label: 'Company',
      value: tenant ? `${tenant.branding.companyName} (${tenant.companyCode})` : undefined,
    },
    {
      icon: Clock,
      label: 'Late after',
      value:
        lateAfter === null
          ? undefined
          : new Date(2000, 0, 1, Math.floor(lateAfter / 60), lateAfter % 60).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              hour12: true,
            }),
    },
    {
      icon: CalendarDays,
      label: 'Joined',
      value: employee?.createdAt ? formatDate(employee.createdAt.slice(0, 10)) : undefined,
    },
    {
      icon: ShieldCheck,
      label: 'GPS protection',
      value: isAndroidApp() ? 'On · this app blocks fake GPS' : 'Off · only the Android app can check',
    },
  ].filter((row): row is typeof row & { value: string } => Boolean(row.value));

  const TABS = [
    { key: 'clock' as const, label: 'Clock', icon: Clock },
    { key: 'history' as const, label: 'History', icon: History },
    { key: 'profile' as const, label: 'Profile', icon: User },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white"
            style={{ backgroundColor: brandColor }}
          >
            <MapPin className="h-4 w-4" strokeWidth={2.2} />
          </span>
          <span className="truncate text-base font-semibold tracking-tight text-slate-900">
            {brandName}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2 pl-2">
          {openLog ? (
            <StatusBadge status={openLog.sessionStatus} />
          ) : (
            <span className="whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
              Not checked in
            </span>
          )}
          <SignOutButton
            to="/login"
            note={signOutNote}
          />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-4 pb-24 pt-6">
        {activeTab === 'clock' && (
          <div className={`flex flex-1 flex-col items-center justify-between ${showNote ? 'gap-4' : 'gap-6'}`}>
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
              className={`flex ${showNote ? 'h-36 w-36' : 'h-44 w-44'} flex-col items-center justify-center gap-2 rounded-full text-white shadow-lg transition-transform active:scale-95 disabled:opacity-60 ${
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
                className={`max-w-xs rounded-2xl px-4 py-1.5 text-center text-xs font-semibold ${
                  toast.kind === 'ok'
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20'
                    : 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/20'
                }`}
              >
                {toast.text}
              </div>
            )}

            {showNote ? (
              <div
                className={`w-full rounded-2xl border bg-white p-4 shadow-xs ${
                  lateNow ? 'border-amber-300' : 'border-slate-200'
                }`}
              >
                <label htmlFor="punch-note" className="block text-sm font-semibold text-slate-900">
                  {lateNow ? 'Reason for coming late' : 'Note for your manager'}
                  <span className="ml-1 text-xs font-normal text-slate-500">
                    {lateNow ? '(required)' : '(optional)'}
                  </span>
                </label>
                <textarea
                  id="punch-note"
                  ref={noteRef}
                  value={note}
                  onChange={(event) => {
                    setNote(event.target.value.slice(0, 300));
                    if (toast?.kind === 'err') setToast(null);
                  }}
                  rows={2}
                  maxLength={300}
                  placeholder={
                    lateNow
                      ? 'For example: traffic, went to the site first, permission from manager'
                      : 'For example: working at a different place today'
                  }
                  className="mt-2 w-full resize-none rounded-xl border border-slate-300 px-3 py-2 text-base text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
                <p className="mt-1 text-xs text-slate-500">
                  {lateNow
                    ? 'Also say so here if you are working at a different place. Your manager sees this with your photo.'
                    : 'Your manager sees this with your photo and location.'}
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setNoteOpen(true)}
                className="-my-2 flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-blue-700 hover:bg-blue-50"
              >
                <MessageSquarePlus className="h-4 w-4" />
                {openLog ? 'Add a note to check-out' : 'Different place today? Add a note'}
              </button>
            )}

            <div className="w-full rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
              <div className="flex items-start gap-2.5">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                      location ? 'bg-emerald-50 text-emerald-600' : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    <Crosshair className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900">
                      {locating
                        ? 'Finding your location...'
                        : location
                          ? place?.title || location.addressLabel
                          : geoError?.startsWith('Fake GPS')
                            ? 'Fake GPS blocked'
                            : 'Location not found'}
                    </p>
                    {location && !locating && place?.address && (
                      <p className="mt-0.5 text-xs text-slate-600">{place.address}</p>
                    )}
                    <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      {location && !locating
                        ? `${formatCoordinates(location)} · ±${Math.round(location.accuracyMeters)}m`
                        : geoError ?? 'Needed for check-in and check-out'}
                      {location && !locating && location.source === 'android_app' && ' · verified'}
                    </p>
                  </div>
              </div>
              <div className="mt-3 flex items-center gap-2">
                  {location && (
                    <a
                      href={buildMapsUrl(location)}
                      target="_blank"
                      rel="noreferrer"
                      className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <ExternalLink className="h-4 w-4" />
                      Open map
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void captureGps()}
                    disabled={locating}
                    className="h-11 flex-1 rounded-xl bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {locating ? 'Finding...' : location ? 'Refresh location' : 'Try again'}
                  </button>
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
                myLogs.map((log) => {
                  const thumb = log.checkInPhoto?.watermarkPreviewUrl ?? log.checkInPhoto?.previewUrl;
                  return (
                    <button
                      key={log.id}
                      type="button"
                      onClick={() => setDetailLog(log)}
                      aria-label={`Open attendance of ${formatDate(log.workDate)}, ${formatTime(log.checkInAt, timeZone)}`}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 active:bg-slate-100"
                    >
                      {thumb ? (
                        <img src={thumb} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                      ) : (
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
                          <Camera className="h-4 w-4" />
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900 tabular-nums">{formatDate(log.workDate)}</p>
                        <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                          {formatTime(log.checkInAt, timeZone)} → {formatTime(log.checkOutAt, timeZone)} ·{' '}
                          {formatDuration(log.durationMinutes)}
                        </p>
                        {log.checkInLocation.addressLabel && (
                          <p className="mt-0.5 truncate text-xs text-slate-500">{log.checkInLocation.addressLabel}</p>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <StatusBadge status={log.sessionStatus} />
                        {log.punctuality === 'late' && <StatusBadge status="late" />}
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                    </button>
                  );
                })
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
                {[employee?.employeeCode, employee?.designation].filter(Boolean).join(' · ')}
              </p>

            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Days present', value: String(monthStats.days) },
                { label: 'Hours worked', value: formatDuration(monthStats.minutes) },
                { label: 'Late days', value: String(monthStats.late) },
              ].map((stat) => (
                <div key={stat.label} className="rounded-2xl border border-slate-200 bg-white px-2 py-3 text-center shadow-xs">
                  <p className="text-base font-semibold text-slate-900 tabular-nums">{stat.value}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">{stat.label}</p>
                </div>
              ))}
            </div>
            <p className="-mt-2 text-center text-[11px] text-slate-500">This month</p>

            <dl className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4 shadow-xs">
              {profileRows.map((row) => {
                const Icon = row.icon;
                return (
                  <div key={row.label} className="flex items-center gap-3 py-3">
                    <Icon className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                    <dt className="w-28 shrink-0 text-xs text-slate-500">{row.label}</dt>
                    <dd className="min-w-0 flex-1 break-words text-right text-sm font-medium text-slate-900">{row.value}</dd>
                  </div>
                );
              })}
            </dl>

            <SignOutButton
              to="/login"
              note={signOutNote}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-rose-200 bg-white py-3 text-sm font-semibold text-rose-600 hover:bg-rose-50"
            />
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

      {detailLog && <AttendanceDetail log={detailLog} timeZone={timeZone} onClose={() => setDetailLog(null)} />}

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
