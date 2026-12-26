import { Capacitor, registerPlugin } from '@capacitor/core';
import type { GeoPoint } from './types';

/**
 * Where a location fix came from, and whether it can be trusted.
 *
 * - In the Android app the fix is read by native code (android/.../SecureLocationPlugin.java),
 *   which asks the operating system whether the position was injected by a "fake GPS" app
 *   and looks for the usual signs of a tampered phone.
 * - In a browser there is no such check: any desktop browser can be told to report any
 *   position. Browser fixes are therefore labelled 'browser' and a company can refuse them
 *   (Settings -> Policy -> "Check-in only from the Android app").
 */
export type LocationSource = 'android_app' | 'browser';

interface NativeFix {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  timestamp: number;
  /** The OS reports this position as coming from a mock provider. */
  mock: boolean;
  /** Other warning signs, e.g. 'mock_app_selected', 'developer_options', 'emulator', 'rooted'. */
  flags: string[];
}

/** A position written out as a place, for the stamp on the photo. */
export interface PlaceInfo {
  /** e.g. "Guntur, Andhra Pradesh, India" */
  title: string;
  /** Full postal address line. */
  address: string;
}

const SecureLocation = registerPlugin<{
  getFix(): Promise<NativeFix>;
  reverseGeocode(options: { latitude: number; longitude: number }): Promise<PlaceInfo>;
  openSettings(): Promise<void>;
  savePhoto(options: { dataUrl: string; name: string }): Promise<void>;
}>('SecureLocation');

export class LocationError extends Error {}

export function isAndroidApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/** Flags that mean the reported position cannot be believed. */
const BLOCKING_FLAGS = ['mock_location', 'mock_app_selected', 'emulator'];

export function isLocationTrusted(fix: Pick<GeoPoint, 'isMockSuspected' | 'integrityFlags'>): boolean {
  return !fix.isMockSuspected && !(fix.integrityFlags ?? []).some((f) => BLOCKING_FLAGS.includes(f));
}

export async function readSecureLocation(addressLabel: string): Promise<GeoPoint> {
  if (isAndroidApp()) {
    let fix: NativeFix;
    try {
      fix = await SecureLocation.getFix();
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      throw new LocationError(
        /permission/i.test(message)
          ? 'Location is blocked. Allow "Precise location" for this app in your phone settings.'
          : /disabled|off/i.test(message)
            ? 'Location is turned off. Turn on Location (GPS) and try again.'
            : 'Could not get your location. Move to open sky and try again.'
      );
    }
    const flags = [...(fix.mock ? ['mock_location'] : []), ...fix.flags].slice(0, 8);
    const point: GeoPoint = {
      latitude: fix.latitude,
      longitude: fix.longitude,
      accuracyMeters: fix.accuracyMeters,
      addressLabel,
      capturedAt: new Date(fix.timestamp).toISOString(),
      source: 'android_app',
      integrityFlags: flags,
      isMockSuspected: flags.some((f) => BLOCKING_FLAGS.includes(f)),
    };
    if (point.isMockSuspected) {
      throw new LocationError(
        flags.includes('emulator')
          ? 'Attendance cannot be recorded from an emulator.'
          : 'Fake GPS detected. Stop the fake location app (or set Developer options > "Select mock location app" to None), then tap Try again.'
      );
    }
    return point;
  }

  if (!('geolocation' in navigator)) throw new LocationError('This device has no GPS.');
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (position) =>
        resolve({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracyMeters: position.coords.accuracy,
          addressLabel,
          capturedAt: new Date(position.timestamp).toISOString(),
          source: 'browser',
          integrityFlags: [],
          isMockSuspected: false,
        }),
      (err) =>
        reject(
          new LocationError(
            err.code === err.PERMISSION_DENIED
              ? 'Location is blocked. Allow location for this site in your browser settings.'
              : 'Could not get your location. Move to open sky and try again.'
          )
        ),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

/**
 * The address of a position, from the phone's own geocoder. Only available in the Android
 * app; resolves with null in a browser, offline, or when the phone cannot name the place.
 */
export async function lookupPlace(latitude: number, longitude: number): Promise<PlaceInfo | null> {
  if (!isAndroidApp()) return null;
  try {
    const place = await SecureLocation.reverseGeocode({ latitude, longitude });
    return place.title || place.address ? place : null;
  } catch {
    return null;
  }
}

/** Opens the app's page in the phone settings (Android app only). */
export async function openAppSettings(): Promise<void> {
  if (!isAndroidApp()) return;
  try {
    await SecureLocation.openSettings();
  } catch {
    // nothing to do: the message on screen already says where to go
  }
}

/**
 * Saves a photo for the user: to the phone gallery (Pictures/FieldTrack) in the Android app,
 * as a normal download in a browser. Resolves with a sentence to show the user.
 */
export async function savePhoto(dataUrl: string, name: string): Promise<string> {
  if (isAndroidApp()) {
    try {
      await SecureLocation.savePhoto({ dataUrl, name });
      return 'Saved to your gallery, in the FieldTrack album.';
    } catch (err) {
      throw new Error(
        err instanceof Error && /unsupported/i.test(err.message)
          ? 'Saving needs Android 10 or newer. Take a screenshot instead.'
          : 'Could not save the picture. Try again.'
      );
    }
  }
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `${name}.jpg`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  return 'Picture downloaded.';
}
