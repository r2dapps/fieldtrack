import { useEffect, useState } from 'react';
import { MapPin } from 'lucide-react';

export function SplashScreen({ onFinish }: { onFinish: () => void }) {
  const [fading, setFading] = useState(false);

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => setFading(true), 850);
    const doneTimer = window.setTimeout(onFinish, 1200);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onFinish]);

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950 text-white transition-opacity duration-300 ${
        fading ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-600 shadow-lg">
        <MapPin className="h-8 w-8 text-white" strokeWidth={2.2} />
      </div>
      <h1 className="mt-5 text-xl font-semibold tracking-tight text-white">FieldTrack</h1>
      <div className="mt-6 h-1 w-28 overflow-hidden rounded-full bg-slate-800">
        <div className="h-full w-full origin-left animate-pulse rounded-full bg-blue-500" />
      </div>
    </div>
  );
}
