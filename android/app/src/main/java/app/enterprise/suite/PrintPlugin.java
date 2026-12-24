package app.enterprise.suite;

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Prints a page Enterprise made (sheet music, worksheets, slides, dashboards...) with Android's print dialog, which
 * also saves it as a PDF. Like the desktop print window, the page is shown with JavaScript off and cannot read files
 * on the device or load anything from the network: it carries its pictures and fonts inside it.
 */
@CapacitorPlugin(name = "EnterprisePrint")
public class PrintPlugin extends Plugin {

    // Kept until the print dialog has the page, so it is not thrown away half way.
    private WebView printView;

    @PluginMethod
    public void print(PluginCall call) {
        String html = call.getString("html", "");
        String name = call.getString("name", "Enterprise");
        boolean landscape = Boolean.TRUE.equals(call.getBoolean("landscape", false));
        Double widthIn = call.getDouble("width");
        Double heightIn = call.getDouble("height");
        getBridge().executeOnMainThread(() -> {
            try {
                WebView view = new WebView(getActivity());
                WebSettings s = view.getSettings();
                s.setJavaScriptEnabled(false);
                s.setAllowFileAccess(false);
                s.setAllowContentAccess(false);
                s.setBlockNetworkLoads(true);
                view.setWebViewClient(new WebViewClient() {
                    private boolean done = false;

                    @Override
                    public void onPageFinished(WebView v, String url) {
                        if (done) return;
                        done = true;
                        // Android prints only from an activity, so the print service comes from it.
                        PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                        if (pm == null) { call.reject("Printing is not available on this device"); return; }
                        PrintDocumentAdapter adapter = v.createPrintDocumentAdapter(name);
                        PrintAttributes.Builder attrs = new PrintAttributes.Builder();
                        if (widthIn != null && heightIn != null && widthIn > 0 && heightIn > 0) {
                            attrs.setMediaSize(new PrintAttributes.MediaSize("enterprise", "Page", (int) Math.round(widthIn * 1000), (int) Math.round(heightIn * 1000)));
                        } else if (landscape) {
                            attrs.setMediaSize(PrintAttributes.MediaSize.ISO_A4.asLandscape());
                        }
                        pm.print(name, adapter, attrs.build());
                        JSObject ret = new JSObject();
                        ret.put("started", true);
                        call.resolve(ret);
                    }
                });
                printView = view;
                view.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
            } catch (Exception e) {
                call.reject("Could not print: " + e.getMessage());
            }
        });
    }
}
