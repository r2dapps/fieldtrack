package app.fieldtrack.attendance;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.location.Address;
import android.location.Geocoder;
import android.location.Location;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.CancellationSignal;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * Reads one fresh location fix for attendance and reports whether it can be trusted.
 *
 * The web layer cannot tell a real position from one injected by a "fake GPS" app; the
 * operating system can. Every fix returned here carries:
 *   mock  - Android says the position came from a mock provider
 *   flags - other warning signs: developer_options, rooted, emulator
 *
 * The JavaScript side (src/domain/secureLocation.ts) refuses mock and emulator fixes, and
 * the Firestore rules refuse any check-in that is marked as mock.
 */
@CapacitorPlugin(
    name = "SecureLocation",
    permissions = {
        @Permission(
            alias = "location",
            strings = { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION }
        )
    }
)
public class SecureLocationPlugin extends Plugin {

    /** Give up after this long without any fix. */
    private static final long TIMEOUT_MS = 20000;
    /** After the first fix, wait this long for a more accurate one from another provider. */
    private static final long SETTLE_MS = 2500;
    /** A fix this accurate is returned at once. */
    private static final float GOOD_ACCURACY_M = 25f;

    @PluginMethod
    public void getFix(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "onLocationPermission");
            return;
        }
        readFix(call);
    }

    /**
     * Turns a position into a postal address with Android's own geocoder (no API key, no
     * cost). Resolves with empty strings when the phone has no geocoder or no network: the
     * photo stamp then shows coordinates only.
     */
    @PluginMethod
    public void reverseGeocode(final PluginCall call) {
        final Double latitude = call.getDouble("latitude");
        final Double longitude = call.getDouble("longitude");
        if (latitude == null || longitude == null) {
            call.reject("latitude and longitude are required");
            return;
        }
        final Context context = getContext();
        new Thread(() -> {
            JSObject out = new JSObject();
            out.put("title", "");
            out.put("address", "");
            try {
                if (Geocoder.isPresent()) {
                    @SuppressWarnings("deprecation")
                    List<Address> found = new Geocoder(context, Locale.ENGLISH).getFromLocation(latitude, longitude, 1);
                    if (found != null && !found.isEmpty()) {
                        Address a = found.get(0);
                        List<String> parts = new ArrayList<>();
                        String city = a.getLocality() != null ? a.getLocality() : a.getSubAdminArea();
                        for (String part : new String[] { city, a.getAdminArea(), a.getCountryName() }) {
                            if (part != null && !part.isEmpty() && !parts.contains(part)) parts.add(part);
                        }
                        out.put("title", String.join(", ", parts));
                        String line = a.getMaxAddressLineIndex() >= 0 ? a.getAddressLine(0) : null;
                        out.put("address", line != null ? line : "");
                    }
                }
            } catch (Exception ignored) {
                // offline or geocoder backend unavailable
            }
            call.resolve(out);
        }).start();
    }

    /**
     * Saves an attendance photo to the phone gallery (Pictures/FieldTrack). Uses the media
     * store, which needs no storage permission on Android 10 and later; older phones are
     * told it is not supported rather than asking for a storage permission.
     */
    @PluginMethod
    public void savePhoto(final PluginCall call) {
        final String dataUrl = call.getString("dataUrl", "");
        final String name = call.getString("name", "FieldTrack").replaceAll("[^A-Za-z0-9._-]", "_");
        final int comma = dataUrl.indexOf(',');
        if (comma < 0) {
            call.reject("No picture to save");
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("unsupported");
            return;
        }
        final ContentResolver resolver = getContext().getContentResolver();
        new Thread(() -> {
            Uri uri = null;
            try {
                byte[] bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT);
                ContentValues values = new ContentValues();
                values.put(MediaStore.Images.Media.DISPLAY_NAME, name + ".jpg");
                values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/FieldTrack");
                uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new IllegalStateException("no uri");
                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) throw new IllegalStateException("no stream");
                    out.write(bytes);
                }
                call.resolve();
            } catch (Exception e) {
                if (uri != null) resolver.delete(uri, null, null);
                call.reject("Could not save the picture");
            }
        }).start();
    }

    /** Opens this app's page in the phone settings, where a blocked permission can be allowed. */
    @PluginMethod
    public void openSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.fromParts("package", getContext().getPackageName(), null));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not open settings");
        }
    }

    @PermissionCallback
    private void onLocationPermission(PluginCall call) {
        if (getPermissionState("location") == PermissionState.GRANTED) {
            readFix(call);
        } else {
            call.reject("Location permission denied");
        }
    }

    private void readFix(final PluginCall call) {
        final Context context = getContext();
        // Attendance needs the precise position, not the approximate one Android can hand out.
        if (
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) !=
            android.content.pm.PackageManager.PERMISSION_GRANTED
        ) {
            call.reject("Precise location permission denied");
            return;
        }

        final LocationManager manager = (LocationManager) context.getSystemService(Context.LOCATION_SERVICE);
        if (manager == null || !LocationManagerCompat.isLocationEnabled(manager)) {
            call.reject("Location is disabled");
            return;
        }

        final List<String> providers = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && manager.isProviderEnabled(LocationManager.FUSED_PROVIDER)) {
            providers.add(LocationManager.FUSED_PROVIDER);
        }
        if (manager.isProviderEnabled(LocationManager.GPS_PROVIDER)) providers.add(LocationManager.GPS_PROVIDER);
        if (manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) providers.add(LocationManager.NETWORK_PROVIDER);
        if (providers.isEmpty()) {
            call.reject("Location is disabled");
            return;
        }

        final Handler handler = new Handler(Looper.getMainLooper());
        final CancellationSignal cancel = new CancellationSignal();
        final Location[] best = { null };
        final boolean[] anyMock = { false };
        final boolean[] done = { false };
        final int[] pending = { providers.size() };

        final Runnable finish = () -> {
            if (done[0]) return;
            done[0] = true;
            cancel.cancel();
            handler.removeCallbacksAndMessages(null);
            if (best[0] == null) {
                call.reject("No location fix");
                return;
            }
            call.resolve(describe(best[0], anyMock[0]));
        };

        // Everything below runs on the main thread, the same one the answers arrive on, so a
        // provider that answers instantly cannot race with the requests still being started.
        handler.post(() -> {
            // A fake-GPS app that is running leaves a recent mock position on a provider even
            // when another provider answers first with a real one.
            for (final String provider : providers) {
                try {
                    Location last = manager.getLastKnownLocation(provider);
                    if (
                        last != null &&
                        isMock(last) &&
                        SystemClock.elapsedRealtimeNanos() - last.getElapsedRealtimeNanos() < 120_000_000_000L
                    ) {
                        anyMock[0] = true;
                    }
                } catch (RuntimeException ignored) {
                    // provider unavailable
                }
            }
            for (final String provider : providers) {
                // An instant answer (a fake-GPS app replies at once) may already have finished the reading.
                if (done[0]) return;
                try {
                    LocationManagerCompat.getCurrentLocation(
                        manager,
                        provider,
                        cancel,
                        ContextCompat.getMainExecutor(context),
                        location -> {
                            if (done[0]) return;
                            pending[0] -= 1;
                            if (location != null) {
                                // One mock answer taints the whole reading, whichever fix is kept.
                                if (isMock(location)) anyMock[0] = true;
                                boolean first = best[0] == null;
                                if (first || location.getAccuracy() < best[0].getAccuracy()) best[0] = location;
                                if (location.getAccuracy() <= GOOD_ACCURACY_M || pending[0] <= 0) {
                                    finish.run();
                                    return;
                                }
                                if (first) handler.postDelayed(finish, SETTLE_MS);
                            } else if (pending[0] <= 0) {
                                finish.run();
                            }
                        }
                    );
                } catch (RuntimeException e) {
                    pending[0] -= 1;
                }
            }
            if (done[0]) return;
            if (pending[0] <= 0) {
                finish.run();
                return;
            }
            handler.postDelayed(finish, TIMEOUT_MS);
        });
    }

    @SuppressWarnings("deprecation")
    private static boolean isMock(Location location) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) return location.isMock();
        return location.isFromMockProvider();
    }

    private JSObject describe(Location location, boolean anyMock) {
        JSArray flags = new JSArray();
        if (developerOptionsOn()) flags.put("developer_options");
        if (looksRooted()) flags.put("rooted");
        // Emulators are allowed in debug builds so the app can be developed on one.
        if (looksLikeEmulator() && !isDebuggable()) flags.put("emulator");

        JSObject out = new JSObject();
        out.put("latitude", location.getLatitude());
        out.put("longitude", location.getLongitude());
        out.put("accuracyMeters", location.hasAccuracy() ? location.getAccuracy() : 9999);
        out.put("timestamp", location.getTime());
        out.put("provider", location.getProvider());
        out.put("mock", anyMock || isMock(location));
        out.put("flags", flags);
        return out;
    }

    private boolean developerOptionsOn() {
        try {
            return Settings.Global.getInt(getContext().getContentResolver(), Settings.Global.DEVELOPMENT_SETTINGS_ENABLED, 0) != 0;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isDebuggable() {
        return (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
    }

    private static boolean looksRooted() {
        if (Build.TAGS != null && Build.TAGS.contains("test-keys")) return true;
        String[] paths = {
            "/system/bin/su", "/system/xbin/su", "/sbin/su", "/su/bin/su", "/system/app/Superuser.apk",
            "/data/local/bin/su", "/data/local/xbin/su", "/system/bin/.ext/.su", "/data/adb/magisk"
        };
        for (String path : paths) {
            try {
                if (new File(path).exists()) return true;
            } catch (Exception ignored) {
                // not readable: treat as absent
            }
        }
        return false;
    }

    private static boolean looksLikeEmulator() {
        String fingerprint = String.valueOf(Build.FINGERPRINT);
        String model = String.valueOf(Build.MODEL);
        String hardware = String.valueOf(Build.HARDWARE);
        String product = String.valueOf(Build.PRODUCT);
        return fingerprint.startsWith("generic") || fingerprint.contains("emulator") || fingerprint.contains("vbox")
            || model.contains("Emulator") || model.contains("Android SDK built for") || model.startsWith("sdk_gphone")
            || hardware.contains("goldfish") || hardware.contains("ranchu")
            || product.startsWith("sdk") || product.contains("emulator") || product.contains("simulator");
    }
}
