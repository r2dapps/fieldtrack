import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, MapPin, RefreshCw, Settings, SwitchCamera, X } from 'lucide-react';
import { formatBytes, formatCoordinates } from '../../domain/geo';
import { composePhoto, grabFrame } from '../../domain/image';
import { loadMapThumb } from '../../domain/mapThumb';
import { isAndroidApp, lookupPlace, openAppSettings, type PlaceInfo } from '../../domain/secureLocation';
import type { CapturedPhotoPayload, GeoPoint } from '../../domain/types';

interface GeoCameraModalProps {
  open: boolean;
  eventLabel: 'CHECK-IN' | 'CHECK-OUT';
  companyName: string;
  employeeLabel: string;
  location: GeoPoint;
  enableWatermark: boolean;
  onConfirm: (photo: CapturedPhotoPayload) => void;
  onClose: () => void;
}

/** Which camera(s) go into the photo. "both": the back camera, with the selfie in a corner. */
type CameraMode = 'front' | 'back' | 'both';
type Facing = 'front' | 'back';

const MODES: { id: CameraMode; label: string }[] = [
  { id: 'front', label: 'Selfie' },
  { id: 'back', label: 'Back' },
  { id: 'both', label: 'Both' },
];
const MODE_KEY = 'fieldtrack.cameraMode';

function rememberedMode(): CameraMode {
  try {
    const saved = localStorage.getItem(MODE_KEY);
    return saved === 'back' || saved === 'both' ? saved : 'front';
  } catch {
    return 'front';
  }
}

/** Waits for a lookup that is already running, but never holds the photo up for long. */
function settled<T>(promise: Promise<T | null> | null, ms: number): Promise<T | null> {
  if (!promise) return Promise.resolve(null);
  return Promise.race([promise.catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
}

export function GeoCameraModal({
  open,
  eventLabel,
  companyName,
  employeeLabel,
  location,
  enableWatermark,
  onConfirm,
  onClose,
}: GeoCameraModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const placeRef = useRef<Promise<PlaceInfo | null> | null>(null);
  const mapRef = useRef<Promise<HTMLCanvasElement | null> | null>(null);

  const [mode, setMode] = useState<CameraMode>(rememberedMode);
  const [facing, setFacing] = useState<Facing>(() => (rememberedMode() === 'front' ? 'front' : 'back'));
  /** In "both" mode: the back-camera picture, kept while the selfie is taken. */
  const [firstShot, setFirstShot] = useState<HTMLCanvasElement | null>(null);
  const [camError, setCamError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [starting, setStarting] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [captured, setCaptured] = useState<CapturedPhotoPayload | null>(null);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (which: Facing) => {
      setCamError(null);
      setBlocked(false);
      setCaptured(null);
      setFacing(which);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCamError('This device or browser has no camera access.');
        return;
      }
      setStarting(true);
      try {
        stopStream();
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: which === 'front' ? 'user' : 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
      } catch (err) {
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'SecurityError') {
          setBlocked(true);
          setCamError(
            isAndroidApp()
              ? 'Camera is blocked. Allow Camera for FieldTrack in your phone settings, then try again.'
              : 'Camera is blocked. Allow the camera for this site in your browser settings, then try again.'
          );
        } else if (name === 'NotFoundError' || name === 'OverconstrainedError') {
          setCamError(which === 'back' ? 'No back camera was found on this device.' : 'No camera was found on this device.');
        } else if (name === 'NotReadableError') {
          setCamError('The camera is in use by another app. Close it and try again.');
        } else {
          setCamError('Could not start the camera. Try again.');
        }
      } finally {
        setStarting(false);
      }
    },
    [stopStream]
  );

  // Open / close. The address and the map are fetched while the employee frames the photo.
  useEffect(() => {
    if (!open) {
      stopStream();
      setCaptured(null);
      setFirstShot(null);
      setCamError(null);
      return;
    }
    const initial = rememberedMode();
    setMode(initial);
    setFirstShot(null);
    if (enableWatermark) {
      placeRef.current = lookupPlace(location.latitude, location.longitude);
      mapRef.current = loadMapThumb(location.latitude, location.longitude);
    }
    void startCamera(initial === 'front' ? 'front' : 'back');
    return () => {
      stopStream();
    };
    // The position does not change while the camera is open.
  }, [open, startCamera, stopStream]);

  if (!open) return null;

  const chooseMode = (next: CameraMode) => {
    setMode(next);
    setFirstShot(null);
    try {
      localStorage.setItem(MODE_KEY, next);
    } catch {
      // private mode: the choice just is not remembered
    }
    void startCamera(next === 'front' ? 'front' : 'back');
  };

  /** Front <-> back. In "both" mode the order is fixed, so there is nothing to flip. */
  const flipCamera = () => chooseMode(facing === 'front' ? 'back' : 'front');

  const retake = () => {
    setFirstShot(null);
    void startCamera(mode === 'front' ? 'front' : 'back');
  };

  const handleCapture = async () => {
    if (!videoRef.current) return;
    setCapturing(true);
    try {
      // Selfies are saved the way the preview shows them (mirrored).
      const frame = grabFrame(videoRef.current, facing === 'front');
      if (mode === 'both' && !firstShot) {
        setFirstShot(frame);
        await startCamera('front');
        return;
      }
      const takenAt = new Date();
      const [place, map] = enableWatermark
        ? await Promise.all([settled(placeRef.current, 2500), settled(mapRef.current, 2500)])
        : [null, null];
      const payload = await composePhoto(firstShot ?? frame, {
        inset: firstShot ? frame : null,
        stamp: enableWatermark ? { companyName, employeeLabel, eventLabel, takenAt, location, place, map } : null,
      });
      stopStream();
      setCaptured(payload);
    } catch (err) {
      setCamError(err instanceof Error ? err.message : 'Capture failed.');
    } finally {
      setCapturing(false);
    }
  };

  const hint =
    mode === 'both' ? (firstShot ? 'Step 2 of 2 — now your selfie' : 'Step 1 of 2 — the place in front of you') : null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-950 text-white"
      role="dialog"
      aria-modal="true"
      aria-label={`${eventLabel} camera`}
    >
      {/* Top Bar */}
      <div className="flex h-14 items-center justify-between px-4">
        <div className="flex items-center gap-2">
          <span className="rounded-full bg-white/10 px-2.5 py-1 text-[11px] font-semibold tracking-wide">
            {eventLabel}
          </span>
          <span className="inline-flex items-center gap-1 text-[11px] text-slate-300 tabular-nums">
            <MapPin className="h-3 w-3 text-emerald-400" />
            {formatCoordinates(location)} (±{Math.round(location.accuracyMeters)}m)
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            stopStream();
            onClose();
          }}
          aria-label="Close camera"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Camera / Preview Area */}
      <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-black">
        {captured ? (
          <img
            src={captured.watermarkPreviewUrl ?? captured.previewUrl}
            alt="Captured photo preview"
            className="max-h-full max-w-full object-contain"
          />
        ) : camError ? (
          <div className="max-w-xs space-y-4 px-6 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400">
              <Camera className="h-7 w-7" />
            </div>
            <p className="text-sm font-medium text-white">{camError}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void startCamera(facing)}
                className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-slate-900"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Try again
              </button>
              {blocked && isAndroidApp() && (
                <button
                  type="button"
                  onClick={() => void openAppSettings()}
                  className="inline-flex min-h-11 items-center gap-2 rounded-full border border-white/30 px-5 py-2.5 text-xs font-semibold text-white"
                >
                  <Settings className="h-3.5 w-3.5" />
                  Open settings
                </button>
              )}
            </div>
          </div>
        ) : (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            poster="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="
            className={`h-full w-full object-cover ${facing === 'front' ? '-scale-x-100' : ''}`}
          />
        )}

        {!captured && !camError && hint && (
          <p className="absolute inset-x-0 top-3 mx-auto w-fit rounded-full bg-black/60 px-4 py-2 text-xs font-semibold text-white">
            {hint}
          </p>
        )}

        {starting && !camError && !captured && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-xs font-medium text-slate-200">
            Starting camera...
          </div>
        )}
      </div>

      {/* Bottom Shutter / Confirm Bar */}
      <div className="flex flex-col items-center gap-3 bg-slate-950 px-6 py-4">
        {captured ? (
          <>
            <p className="text-[11px] text-slate-400 tabular-nums">
              {formatBytes(captured.sizeBytes)} · Fresh JPEG
            </p>
            <div className="flex w-full max-w-xs gap-3">
              <button
                type="button"
                onClick={retake}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-full border border-white/20 bg-white/10 py-3 text-sm font-semibold text-white hover:bg-white/20"
              >
                <RefreshCw className="h-4 w-4" />
                Retake
              </button>
              <button
                type="button"
                onClick={() => onConfirm(captured)}
                className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-blue-600 py-3 text-sm font-semibold text-white hover:bg-blue-700"
              >
                <Check className="h-4 w-4" />
                Use Photo
              </button>
            </div>
          </>
        ) : (
          <>
            <div role="group" aria-label="Camera" className="flex rounded-full bg-white/10 p-1">
              {MODES.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={mode === option.id}
                  onClick={() => chooseMode(option.id)}
                  className={`min-h-10 rounded-full px-5 text-xs font-semibold transition-colors ${
                    mode === option.id ? 'bg-white text-slate-900' : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
            <div className="grid w-full max-w-xs grid-cols-3 items-center">
              <span />
              <button
                type="button"
                disabled={capturing || starting || Boolean(camError)}
                onClick={() => void handleCapture()}
                aria-label={mode === 'both' && !firstShot ? 'Take the first photo' : 'Take photo'}
                className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-white/20 transition-transform active:scale-95 disabled:opacity-40"
              >
                <span className="h-11 w-11 rounded-full bg-white" />
              </button>
              {mode !== 'both' && (
                <button
                  type="button"
                  disabled={capturing || starting}
                  onClick={flipCamera}
                  aria-label={facing === 'front' ? 'Switch to back camera' : 'Switch to front camera'}
                  className="ml-auto flex h-12 w-12 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-40"
                >
                  <SwitchCamera className="h-5 w-5" />
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
