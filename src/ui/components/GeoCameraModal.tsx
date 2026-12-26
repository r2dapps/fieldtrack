import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, MapPin, RefreshCw, X } from 'lucide-react';
import { formatBytes, formatCoordinates } from '../../domain/geo';
import { compressVideoFrame } from '../../domain/image';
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

  const [camError, setCamError] = useState<string | null>(null);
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

  const startCamera = useCallback(async () => {
    setCamError(null);
    setCaptured(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCamError('Camera API unavailable in this browser.');
      return;
    }
    setStarting(true);
    try {
      stopStream();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'user' },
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
    } catch {
      setCamError('Camera permission denied or device unavailable.');
    } finally {
      setStarting(false);
    }
  }, [stopStream]);

  useEffect(() => {
    if (!open) {
      stopStream();
      setCaptured(null);
      setCamError(null);
      return;
    }
    void startCamera();
    return () => {
      stopStream();
    };
  }, [open, startCamera, stopStream]);

  if (!open) return null;

  const handleCapture = async () => {
    if (!videoRef.current) return;
    setCapturing(true);
    try {
      const payload = await compressVideoFrame(videoRef.current, {
        mirror: true,
        watermark: enableWatermark
          ? {
              companyName,
              employeeLabel,
              eventLabel,
              timestampLabel: new Date().toLocaleString(),
              location,
            }
          : null,
      });
      stopStream();
      setCaptured(payload);
    } catch (err) {
      setCamError(err instanceof Error ? err.message : 'Capture failed.');
    } finally {
      setCapturing(false);
    }
  };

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
            alt="Captured selfie preview"
            className="max-h-full max-w-full object-contain"
          />
        ) : camError ? (
          <div className="max-w-xs space-y-4 px-6 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400">
              <Camera className="h-7 w-7" />
            </div>
            <p className="text-sm font-medium text-white">{camError}</p>
            <button
              type="button"
              onClick={() => void startCamera()}
              className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-slate-900"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </button>
          </div>
        ) : (
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="h-full w-full -scale-x-100 object-cover"
          />
        )}

        {starting && !camError && !captured && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50 text-xs font-medium text-slate-200">
            Starting camera...
          </div>
        )}
      </div>

      {/* Bottom Shutter / Confirm Bar */}
      <div className="flex flex-col items-center gap-2 bg-slate-950 px-6 py-5">
        {captured ? (
          <>
            <p className="text-[11px] text-slate-400 tabular-nums">
              {formatBytes(captured.sizeBytes)} · Fresh JPEG
            </p>
            <div className="flex w-full max-w-xs gap-3">
              <button
                type="button"
                onClick={() => void startCamera()}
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
          <button
            type="button"
            disabled={capturing || starting || Boolean(camError)}
            onClick={() => void handleCapture()}
            aria-label="Capture selfie"
            className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-white/20 transition-transform active:scale-95 disabled:opacity-40"
          >
            <span className="h-11 w-11 rounded-full bg-white" />
          </button>
        )}
      </div>
    </div>
  );
}
