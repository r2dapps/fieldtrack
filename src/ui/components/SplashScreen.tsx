import { MapPin } from 'lucide-react';

/** Shown only while the saved session is being restored; it adds no delay of its own. */
export function SplashScreen() {
  return (
    <div
      role="status"
      aria-label="Loading"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950 text-white"
    >
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-600 shadow-lg">
        <MapPin className="h-8 w-8 text-white" strokeWidth={2.2} />
      </div>
      <div className="mt-6 h-1 w-28 overflow-hidden rounded-full bg-slate-800">
        <div className="h-full w-full origin-left animate-pulse rounded-full bg-blue-500" />
      </div>
    </div>
  );
}
