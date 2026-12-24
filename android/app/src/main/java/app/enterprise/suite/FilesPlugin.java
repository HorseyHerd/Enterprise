package app.enterprise.suite;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Saves a file from Enterprise where the person chooses, with Android's own Save dialog (Downloads, Drive, a USB
 * stick...). The page sends the file in pieces (begin, append, then save), so a long video export never has to fit
 * in one message. Pieces wait in the app's private cache until the file is saved or discarded.
 */
@CapacitorPlugin(name = "EnterpriseFiles")
public class FilesPlugin extends Plugin {

    private static final Pattern ID = Pattern.compile("^[0-9a-f-]{36}$");
    private static final long DAY_MS = 24L * 60 * 60 * 1000;

    @Override
    public void load() {
        // Pieces left from a save that never finished (the app closed, say) are removed after a day.
        File[] old = dir().listFiles();
        if (old != null) for (File f : old) if (System.currentTimeMillis() - f.lastModified() > DAY_MS) f.delete();
    }

    private File dir() {
        File d = new File(getContext().getCacheDir(), "exports");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    private File part(PluginCall call) {
        String id = call.getString("id", "");
        if (id == null || !ID.matcher(id).matches()) return null;
        return new File(dir(), id);
    }

    @PluginMethod
    public void begin(PluginCall call) {
        String id = UUID.randomUUID().toString();
        try {
            if (!new File(dir(), id).createNewFile()) throw new Exception("could not start the file");
            JSObject ret = new JSObject();
            ret.put("id", id);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Could not save: " + e.getMessage());
        }
    }

    @PluginMethod
    public void append(PluginCall call) {
        File f = part(call);
        String data = call.getString("data", "");
        if (f == null || !f.exists()) { call.reject("Unknown file"); return; }
        try (OutputStream out = new FileOutputStream(f, true)) {
            out.write(Base64.decode(data, Base64.DEFAULT));
            call.resolve();
        } catch (Exception e) {
            call.reject("Could not save: " + e.getMessage());
        }
    }

    @PluginMethod
    public void discard(PluginCall call) {
        File f = part(call);
        if (f != null) f.delete();
        call.resolve();
    }

    @PluginMethod
    public void save(PluginCall call) {
        File f = part(call);
        if (f == null || !f.exists()) { call.reject("Unknown file"); return; }
        String name = call.getString("name", "Untitled");
        String mime = call.getString("mime", "application/octet-stream");
        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mime == null || mime.isEmpty() ? "application/octet-stream" : mime);
        intent.putExtra(Intent.EXTRA_TITLE, name);
        startActivityForResult(call, intent, "saved");
    }

    @ActivityCallback
    private void saved(PluginCall call, ActivityResult result) {
        if (call == null) return;
        File f = part(call);
        Intent data = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || data == null || data.getData() == null || f == null) {
            if (f != null) f.delete();
            JSObject ret = new JSObject();
            ret.put("saved", false);
            call.resolve(ret);
            return;
        }
        Uri uri = data.getData();
        // Copy off the main thread: a big export takes a moment.
        new Thread(() -> {
            try (InputStream in = new FileInputStream(f); OutputStream out = getContext().getContentResolver().openOutputStream(uri)) {
                if (out == null) throw new Exception("the place you chose cannot be written to");
                byte[] buf = new byte[1 << 16];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                JSObject ret = new JSObject();
                ret.put("saved", true);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Could not save: " + e.getMessage());
            } finally {
                f.delete();
            }
        }).start();
    }
}
