package app.enterprise.suite;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Enterprise's own native helpers: saving files with Android's Save dialog, and printing (or saving as PDF).
        // They have to be added before the bridge starts in super.onCreate.
        registerPlugin(FilesPlugin.class);
        registerPlugin(PrintPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
