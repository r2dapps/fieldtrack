import { useEffect, useState } from 'react';
import { Smartphone } from 'lucide-react';
import { isAndroidApp } from '../../domain/secureLocation';

/**
 * Two device rules for the whole app:
 *
 * 1. Portrait only on phones. The Android app is locked natively (AndroidManifest.xml). A web
 *    page cannot stop a browser from rotating, so on a phone held sideways the page is
 *    covered with a "turn your phone upright" notice instead. Tablets and desktops, where
 *    the admin screens are used, are left alone.
 * 2. The screen stays on while the app is open. Natively in the Android app (MainActivity),
 *    with the Screen Wake Lock API on the web (the browser drops the lock whenever the tab
 *    is hidden, so it is taken again each time the tab comes back).
 */

function isPhoneSideways(): boolean {
  // The screen's own orientation, not a CSS media query: the on-screen keyboard makes the
  // viewport wider than tall and would trigger a media query in portrait.
  const type = window.screen.orientation?.type;
  const sideways = type ? type.startsWith('landscape') : Math.abs(Number(window.orientation ?? 0)) === 90;
  const shortSide = Math.min(window.screen.width, window.screen.height);
  return sideways && shortSide < 600 && window.matchMedia('(pointer: coarse)').matches;
}

export function DeviceGuards() {
  const [sideways, setSideways] = useState(false);

  useEffect(() => {
    if (isAndroidApp()) return;
    // Works only for an installed / full-screen web app; harmless everywhere else.
    const orientation = window.screen.orientation as (ScreenOrientation & { lock?: (o: string) => Promise<void> }) | undefined;
    orientation?.lock?.('portrait').catch(() => undefined);

    const update = () => setSideways(isPhoneSideways());
    update();
    window.screen.orientation?.addEventListener('change', update);
    window.addEventListener('orientationchange', update);
    window.addEventListener('resize', update);
    return () => {
      window.screen.orientation?.removeEventListener('change', update);
      window.removeEventListener('orientationchange', update);
      window.removeEventListener('resize', update);
    };
  }, []);

  useEffect(() => {
    if (isAndroidApp() || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const acquire = async () => {
      if (stopped || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        lock = await navigator.wakeLock.request('screen');
      } catch {
        // battery saver or an unsupported browser: the screen simply follows the phone's timeout
      }
    };
    void acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', acquire);
      void lock?.release().catch(() => undefined);
    };
  }, []);

  if (!sideways) return null;
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label="Turn your phone upright"
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 bg-slate-950 px-8 text-center text-white"
    >
      <Smartphone className="h-10 w-10" aria-hidden="true" />
      <p className="text-base font-semibold">Turn your phone upright</p>
      <p className="text-sm text-slate-300">FieldTrack works in portrait only.</p>
    </div>
  );
}
