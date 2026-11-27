package io.locuschat.android;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.CookieManager;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import androidx.webkit.WebViewAssetLoader;
import java.io.ByteArrayInputStream;
import java.util.Collections;

/** A packaged UI on the same HTTPS origin as the authenticated Locus API. */
public final class MainActivity extends Activity {
    private static final String HOST = "locuschat.io";
    private static final String SHELL = "/_android/";
    private static final String START = "https://" + HOST + SHELL + "index.html";
    private static final int PICK_FILE = 1;

    private WebView web;
    private ValueCallback<Uri[]> picker;
    private ConnectivityManager connectivity;
    private OnBackInvokedCallback predictiveBack;
    private final ConnectivityManager.NetworkCallback networkCallback = new ConnectivityManager.NetworkCallback() {
        @Override public void onAvailable(Network network) { runOnUiThread(MainActivity.this::updateNetwork); }
        @Override public void onLost(Network network) { runOnUiThread(MainActivity.this::updateNetwork); }
        @Override public void onCapabilitiesChanged(Network network, NetworkCapabilities capabilities) {
            runOnUiThread(MainActivity.this::updateNetwork);
        }
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);

        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(Color.rgb(19, 76, 69));
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            frame.setOnApplyWindowInsetsListener((view, insets) -> {
                android.graphics.Insets safe = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return insets;
            });
        }
        web = new WebView(this);
        frame.addView(web, new FrameLayout.LayoutParams(-1, -1));
        setContentView(frame);

        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
            .setDomain(HOST)
            .addPathHandler(SHELL, new WebViewAssetLoader.AssetsPathHandler(this))
            .build();
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags
            & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);

        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(
                    WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!isBundled(url)) return null;
                WebResourceResponse result = loader.shouldInterceptRequest(url);
                if (result == null || result.getData() == null) {
                    return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                        Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
                }
                if ("text/html".equals(result.getMimeType())) {
                    result.setResponseHeaders(Collections.singletonMap("Content-Security-Policy",
                        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; "
                        + "img-src 'self' https: data: blob:; connect-src 'self' blob:; font-src 'self' data: blob:; "
                        + "worker-src 'self' blob:; object-src 'none'; frame-src 'none'; base-uri 'none'"));
                }
                if (url.getPath().endsWith(".mjs")) result.setMimeType("text/javascript");
                if (url.getPath().endsWith(".wasm")) result.setMimeType("application/wasm");
                return result;
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!request.isForMainFrame()) return true;
                if (isBundled(url) && (SHELL + "index.html").equals(url.getPath())) return false;
                if (request.hasGesture()) openBrowser(url);
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback,
                                                       FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = callback;
                try {
                    startActivityForResult(params.createIntent(), PICK_FILE);
                } catch (ActivityNotFoundException error) {
                    picker.onReceiveValue(null);
                    picker = null;
                }
                return true;
            }

            @Override public boolean onCreateWindow(WebView view, boolean dialog, boolean gesture,
                                                     android.os.Message result) {
                if (!gesture) return false;
                WebView popup = new WebView(MainActivity.this);
                popup.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                        openBrowser(request.getUrl());
                        view.post(view::destroy);
                        return true;
                    }
                });
                ((WebView.WebViewTransport) result.obj).setWebView(popup);
                result.sendToTarget();
                return true;
            }
        });
        connectivity = getSystemService(ConnectivityManager.class);
        if (connectivity != null) {
            connectivity.registerDefaultNetworkCallback(networkCallback);
            updateNetwork();
        }
        if (Build.VERSION.SDK_INT >= 33) {
            predictiveBack = this::handleBack;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, predictiveBack);
        }
        if (state == null || web.restoreState(state) == null) web.loadUrl(START);
    }

    private void updateNetwork() {
        if (isFinishing() || isDestroyed() || connectivity == null) return;
        Network network = connectivity.getActiveNetwork();
        NetworkCapabilities capabilities = network == null ? null : connectivity.getNetworkCapabilities(network);
        web.setNetworkAvailable(capabilities != null && capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET));
    }

    private static boolean isBundled(Uri uri) {
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost())
            && uri.getPort() == -1 && uri.getPath() != null && uri.getPath().startsWith(SHELL);
    }

    private void openBrowser(Uri uri) {
        if (!"https".equals(uri.getScheme()) && !"http".equals(uri.getScheme())) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException ignored) { }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_FILE || picker == null) return;
        picker.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
        picker = null;
    }

    @Override protected void onPause() {
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        web.saveState(state);
        super.onSaveInstanceState(state);
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        handleBack();
    }

    private void handleBack() {
        web.evaluateJavascript("window.dispatchEvent(new Event('locus-device-back',{cancelable:true}))", result -> {
            if (isFinishing() || isDestroyed() || "false".equals(result)) return;
            if (web.canGoBack()) web.goBack();
            else if (isTaskRoot()) moveTaskToBack(true);
            else finish();
        });
    }

    @Override protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= 33 && predictiveBack != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(predictiveBack);
        }
        if (connectivity != null) {
            connectivity.unregisterNetworkCallback(networkCallback);
            connectivity = null;
        }
        if (picker != null) picker.onReceiveValue(null);
        if (web.getParent() instanceof FrameLayout) ((FrameLayout) web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
