package app.fieldtrack.attendance;

import android.os.Bundle;
import android.view.WindowManager;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Native fake-GPS detection used by the attendance screen.
        registerPlugin(SecureLocationPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // The screen stays on while the app is open (portrait lock is in AndroidManifest.xml).
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
}
