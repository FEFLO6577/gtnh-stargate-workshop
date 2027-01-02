package com.gtnh.stargate;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/* loaded from: classes.dex */
public class MainActivity extends Activity {
    private static final int DARK_BG = Color.parseColor("#0e0f11");
    private static final int LIGHT_BG = Color.parseColor("#e5e5e0");
    private static final String SAVE_FILE = "gtnh_stargate_save_v1.json";
    private static final String VIRTUAL_HOST = "gtnh.local";
    private SimulationEngine engine;
    private long lastBackMs = 0;
    private long lastSaveTickMs = 0;
    private long pausedAtMs = 0;
    private FrameLayout rootLayout;
    private ScheduledExecutorService simExec;
    private WebView webView;

    @Override // android.app.Activity
    protected void onCreate(Bundle bundle) {
        super.onCreate(bundle);
        this.engine = new SimulationEngine(readAssetText("catalog.json"));
        loadSaveFromDisk(true);
        FrameLayout frameLayout = new FrameLayout(this);
        this.rootLayout = frameLayout;
        int i = LIGHT_BG;
        frameLayout.setBackgroundColor(i);
        WebView webView = new WebView(this);
        this.webView = webView;
        webView.setBackgroundColor(i);
        this.webView.setOverScrollMode(2);
        this.webView.setVerticalScrollBarEnabled(false);
        this.webView.setHorizontalScrollBarEnabled(false);
        WebSettings settings = this.webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setTextZoom(100);
        settings.setMixedContentMode(1);
        this.webView.addJavascriptInterface(new GTBridge(), "GTBridge");
        this.webView.setWebChromeClient(new WebChromeClient());
        this.webView.setWebViewClient(new WebViewClient() { // from class: com.gtnh.stargate.MainActivity.1
            @Override // android.webkit.WebViewClient
            public WebResourceResponse shouldInterceptRequest(WebView webView2, WebResourceRequest webResourceRequest) {
                if (webResourceRequest == null || webResourceRequest.getUrl() == null) {
                    return null;
                }
                if (!MainActivity.VIRTUAL_HOST.equals(webResourceRequest.getUrl().getHost())) {
                    return new WebResourceResponse("text/plain", "utf-8", 403, "Offline", null, new ByteArrayInputStream(new byte[0]));
                }
                String path = webResourceRequest.getUrl().getPath();
                if (path == null || path.isEmpty() || "/".equals(path)) {
                    path = "/index.html";
                }
                if (path.startsWith("/")) {
                    path = path.substring(1);
                }
                try {
                    return new WebResourceResponse(MainActivity.mimeOf(path), "utf-8", MainActivity.this.getAssets().open(path));
                } catch (IOException unused) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, new ByteArrayInputStream(new byte[0]));
                }
            }

            @Override // android.webkit.WebViewClient
            public boolean shouldOverrideUrlLoading(WebView webView2, WebResourceRequest webResourceRequest) {
                return webResourceRequest == null || webResourceRequest.getUrl() == null || !MainActivity.VIRTUAL_HOST.equals(webResourceRequest.getUrl().getHost());
            }
        });
        this.rootLayout.addView(this.webView, new FrameLayout.LayoutParams(-1, -1));
        if (Build.VERSION.SDK_INT >= 30) {
            this.rootLayout.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() { // from class: com.gtnh.stargate.MainActivity$$ExternalSyntheticLambda1
                @Override // android.view.View.OnApplyWindowInsetsListener
                public final WindowInsets onApplyWindowInsets(View view, WindowInsets windowInsets) {
                    return MainActivity.lambda$onCreate$0(view, windowInsets);
                }
            });
        } else {
            this.rootLayout.setFitsSystemWindows(true);
        }
        setContentView(this.rootLayout);
        applyBarTheme(true);
        startSimLoop();
        this.webView.loadUrl("https://gtnh.local/index.html");
    }

    static /* synthetic */ WindowInsets lambda$onCreate$0(View view, WindowInsets windowInsets) {
        Insets insets = windowInsets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
        view.setPadding(insets.left, insets.top, insets.right, insets.bottom);
        return WindowInsets.CONSUMED;
    }

    private void startSimLoop() {
        stopSimLoop();
        this.simExec = Executors.newSingleThreadScheduledExecutor();
        this.lastSaveTickMs = System.currentTimeMillis();
        this.simExec.scheduleAtFixedRate(new Runnable() { // from class: com.gtnh.stargate.MainActivity$$ExternalSyntheticLambda0
            @Override // java.lang.Runnable
            public final void run() {
                MainActivity.this.m5lambda$startSimLoop$1$comgtnhstargateMainActivity();
            }
        }, 100L, 100L, TimeUnit.MILLISECONDS);
    }

    /* renamed from: lambda$startSimLoop$1$com-gtnh-stargate-MainActivity, reason: not valid java name */
    /* synthetic */ void m5lambda$startSimLoop$1$comgtnhstargateMainActivity() {
        try {
            this.engine.tick(0.1d);
            long jCurrentTimeMillis = System.currentTimeMillis();
            if (jCurrentTimeMillis - this.lastSaveTickMs >= 10000) {
                this.lastSaveTickMs = jCurrentTimeMillis;
                saveToDisk();
            }
        } catch (Throwable unused) {
        }
    }

    private void stopSimLoop() {
        ScheduledExecutorService scheduledExecutorService = this.simExec;
        if (scheduledExecutorService != null) {
            scheduledExecutorService.shutdownNow();
            this.simExec = null;
        }
    }

    /* JADX INFO: Access modifiers changed from: private */
    public synchronized void saveToDisk() {
        File file = new File(getFilesDir(), SAVE_FILE);
        File temp = new File(getFilesDir(), SAVE_FILE + ".tmp");
        try {
            byte[] data = engine.exportSaveJson().getBytes(StandardCharsets.UTF_8);
            try (FileOutputStream output = new FileOutputStream(temp)) {
                output.write(data);
                output.getFD().sync();
            }
            if (!temp.renameTo(file)) android.util.Log.e("Stargate", "Save rename failed");
        } catch (Throwable error) {
            android.util.Log.e("Stargate", "Could not save factory", error);
        }
    }

    private void loadSaveFromDisk(boolean z) {
        try {
            File file = new File(getFilesDir(), SAVE_FILE);
            if (!file.exists()) {
                return;
            }
            ByteArrayOutputStream byteArrayOutputStream = new ByteArrayOutputStream();
            FileInputStream fileInputStream = new FileInputStream(file);
            try {
                byte[] bArr = new byte[4096];
                while (true) {
                    int i = fileInputStream.read(bArr);
                    if (i <= 0) {
                        fileInputStream.close();
                        this.engine.importSaveJson(byteArrayOutputStream.toString("UTF-8"), z);
                        return;
                    }
                    byteArrayOutputStream.write(bArr, 0, i);
                }
            } finally {
            }
        } catch (Throwable unused) {
        }
    }

    private String readAssetText(String str) {
        try {
            InputStream inputStreamOpen = getAssets().open(str);
            try {
                ByteArrayOutputStream byteArrayOutputStream = new ByteArrayOutputStream();
                byte[] bArr = new byte[8192];
                while (true) {
                    int i = inputStreamOpen.read(bArr);
                    if (i <= 0) {
                        break;
                    }
                    byteArrayOutputStream.write(bArr, 0, i);
                }
                String string = byteArrayOutputStream.toString("UTF-8");
                if (inputStreamOpen != null) {
                    inputStreamOpen.close();
                }
                return string;
            } finally {
            }
        } catch (IOException unused) {
            return "{}";
        }
    }

    /* JADX INFO: Access modifiers changed from: private */
    public static String mimeOf(String str) {
        return str.endsWith(".html") ? "text/html" : str.endsWith(".css") ? "text/css" : str.endsWith(".js") ? "application/javascript" : str.endsWith(".json") ? "application/json" : str.endsWith(".png") ? "image/png" : str.endsWith(".svg") ? "image/svg+xml" : "application/octet-stream";
    }

    /* JADX INFO: Access modifiers changed from: private */
    public void applyBarTheme(boolean z) {
        int i;
        Window window = getWindow();
        int i2 = z ? LIGHT_BG : DARK_BG;
        this.rootLayout.setBackgroundColor(i2);
        this.webView.setBackgroundColor(i2);
        window.setStatusBarColor(i2);
        window.setNavigationBarColor(i2);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController insetsController = window.getInsetsController();
            if (insetsController != null) {
                insetsController.setSystemBarsAppearance(z ? 24 : 0, 24);
                return;
            }
            return;
        }
        View decorView = window.getDecorView();
        int systemUiVisibility = decorView.getSystemUiVisibility();
        if (z) {
            i = systemUiVisibility | 8192;
            if (Build.VERSION.SDK_INT >= 26) {
                i = systemUiVisibility | 8208;
            }
        } else {
            i = systemUiVisibility & (-8193);
            if (Build.VERSION.SDK_INT >= 26) {
                i = systemUiVisibility & (-8209);
            }
        }
        decorView.setSystemUiVisibility(i);
    }

    @Override // android.app.Activity
    protected void onPause() {
        super.onPause();
        this.pausedAtMs = System.currentTimeMillis();
        saveToDisk();
        stopSimLoop();
        WebView webView = this.webView;
        if (webView != null) {
            webView.onPause();
        }
    }

    @Override // android.app.Activity
    protected void onResume() {
        super.onResume();
        if (this.pausedAtMs > 0) {
            double dCurrentTimeMillis = (System.currentTimeMillis() - this.pausedAtMs) / 1000.0d;
            this.pausedAtMs = 0L;
            if (dCurrentTimeMillis >= 15.0d) {
                this.engine.simulateOffline(dCurrentTimeMillis);
            }
        }
        startSimLoop();
        WebView webView = this.webView;
        if (webView != null) {
            webView.onResume();
        }
    }

    @Override // android.app.Activity
    protected void onDestroy() {
        saveToDisk();
        stopSimLoop();
        WebView webView = this.webView;
        if (webView != null) {
            this.rootLayout.removeView(webView);
            this.webView.destroy();
            this.webView = null;
        }
        super.onDestroy();
    }

    @Override // android.app.Activity
    public void onBackPressed() {
        WebView webView = this.webView;
        if (webView == null) {
            super.onBackPressed();
        } else {
            webView.evaluateJavascript("(function(){ return window.__handleBack ? window.__handleBack() : false; })()", new ValueCallback() { // from class: com.gtnh.stargate.MainActivity$$ExternalSyntheticLambda2
                @Override // android.webkit.ValueCallback
                public final void onReceiveValue(Object obj) {
                    MainActivity.this.m4lambda$onBackPressed$2$comgtnhstargateMainActivity((String) obj);
                }
            });
        }
    }

    /* renamed from: lambda$onBackPressed$2$com-gtnh-stargate-MainActivity, reason: not valid java name */
    /* synthetic */ void m4lambda$onBackPressed$2$comgtnhstargateMainActivity(String str) {
        if ("true".equals(str)) {
            return;
        }
        long jCurrentTimeMillis = System.currentTimeMillis();
        if (jCurrentTimeMillis - this.lastBackMs < 2000) {
            saveToDisk();
            finish();
        } else {
            this.lastBackMs = jCurrentTimeMillis;
            Toast.makeText(this, "再按一次退出格雷星门工坊", 0).show();
        }
    }

    /* JADX INFO: Access modifiers changed from: private */
    final class GTBridge {
        private GTBridge() {
        }

        @JavascriptInterface
        public String getSnapshot() {
            return MainActivity.this.engine.getSnapshotJson();
        }

        @JavascriptInterface
        public void clearOffline() {
            MainActivity.this.engine.clearOfflineNotice();
        }

        @JavascriptInterface
        public String place(int i, int i2, int i3, String str, String str2, int i4) {
            String strPlaceMachine = MainActivity.this.engine.placeMachine(i, i2, i3, str, str2, i4);
            MainActivity.this.saveToDisk();
            return strPlaceMachine;
        }

        @JavascriptInterface
        public String move(int i, int i2, int i3) {
            String strMoveNode = MainActivity.this.engine.moveNode(i, i2, i3);
            MainActivity.this.saveToDisk();
            return strMoveNode;
        }

        @JavascriptInterface
        public String remove(int i) {
            String strRemoveNode = MainActivity.this.engine.removeNode(i);
            MainActivity.this.saveToDisk();
            return strRemoveNode;
        }

        @JavascriptInterface
        public String setRecipe(int i, String str) {
            String recipe = MainActivity.this.engine.setRecipe(i, str);
            MainActivity.this.saveToDisk();
            return recipe;
        }

        @JavascriptInterface
        public String toggleNode(int i) {
            String str = MainActivity.this.engine.toggleNode(i);
            MainActivity.this.saveToDisk();
            return str;
        }

        @JavascriptInterface
        public String program(int id, int circuit, String inputJson) {
            String result = MainActivity.this.engine.program(id, circuit, inputJson);
            MainActivity.this.saveToDisk();
            return result;
        }

        @JavascriptInterface
        public String craft(String action, String item, int value) {
            try {
                String result = engine.craft(action, item, value);
                if (action != null && !action.startsWith("plan") && !action.startsWith("maxCraft")
                    && !action.startsWith("jobTree") && !"nodeAdv".equals(action) && !"itemLocks".equals(action)) saveToDisk();
                return result;
            } catch (Throwable t) {
                android.util.Log.e("Stargate", "craft failed: " + action, t);
                return "{\"ok\":false,\"msg\":\"操作异常\"}";
            }
        }

        @JavascriptInterface
        public String setOrder(int id, String item, double target, boolean batch) {
            String result = MainActivity.this.engine.setOrder(id, item, target, batch);
            MainActivity.this.saveToDisk();
            return result;
        }

        @JavascriptInterface
        public String addCore(int i) {
            String strAddParallelCore = MainActivity.this.engine.addParallelCore(i);
            MainActivity.this.saveToDisk();
            return strAddParallelCore;
        }

        @JavascriptInterface
        public String addStack(int i) {
            String strAddStackCopy = MainActivity.this.engine.addStackCopy(i, 1);
            MainActivity.this.saveToDisk();
            return strAddStackCopy;
        }

        @JavascriptInterface
        public String addStackN(int i, int count) {
            String res = MainActivity.this.engine.addStackCopy(i, count);
            MainActivity.this.saveToDisk();
            return res;
        }

        @JavascriptInterface
        public String craftMachine(String mId, int tier, int count) {
            String res = MainActivity.this.engine.craftMachine(mId, tier, count);
            MainActivity.this.saveToDisk();
            return res;
        }

        @JavascriptInterface
        public String salvageMachine(String mId, int tier, int count) {
            String res = MainActivity.this.engine.salvageMachine(mId, tier, count);
            MainActivity.this.saveToDisk();
            return res;
        }

        @JavascriptInterface
        public String unstackNode(int nodeId, int count) {
            String res = MainActivity.this.engine.unstackNode(nodeId, count);
            MainActivity.this.saveToDisk();
            return res;
        }

        @JavascriptInterface
        public String replaceNode(int i, String str) {
            String strReplaceMachine = MainActivity.this.engine.replaceMachine(i, str);
            MainActivity.this.saveToDisk();
            return strReplaceMachine;
        }

        @JavascriptInterface
        public String toggleVoid(String str) {
            String str2 = MainActivity.this.engine.toggleVoid(str);
            MainActivity.this.saveToDisk();
            return str2;
        }

        @JavascriptInterface
        public String expandZone(int i) {
            String strExpandZone = MainActivity.this.engine.expandZone(i);
            MainActivity.this.saveToDisk();
            return strExpandZone;
        }

        @JavascriptInterface
        public String upgradeSpecial(String str, int i) {
            String strUpgradeSpecial = MainActivity.this.engine.upgradeSpecial(str, i);
            MainActivity.this.saveToDisk();
            return strUpgradeSpecial;
        }

        @JavascriptInterface
        public String claimQuest(int i) {
            String strClaimQuest = MainActivity.this.engine.claimQuest(i);
            MainActivity.this.saveToDisk();
            return strClaimQuest;
        }

        @JavascriptInterface
        public String claimChapter(String str) {
            String strClaimChapterQuests = MainActivity.this.engine.claimChapterQuests(str);
            MainActivity.this.saveToDisk();
            return strClaimChapterQuests;
        }

        @JavascriptInterface
        public void setTutorialDone(boolean z) {
            synchronized (MainActivity.this.engine.lock) {
                MainActivity.this.engine.tutorialDone = z;
            }
            MainActivity.this.saveToDisk();
        }

        @JavascriptInterface
        public void togglePause() {
            synchronized (MainActivity.this.engine.lock) {
                MainActivity.this.engine.paused = !MainActivity.this.engine.paused;
            }
        }

        @JavascriptInterface
        public String exportBase64() {
            MainActivity.this.saveToDisk();
            return Base64.encodeToString(MainActivity.this.engine.exportSaveJson().getBytes(StandardCharsets.UTF_8), 2);
        }

        @JavascriptInterface
        public boolean importBase64(String str) {
            try {
                boolean zImportSaveJson = MainActivity.this.engine.importSaveJson(new String(Base64.decode(str.trim().replaceAll("\\s+", ""), 0), StandardCharsets.UTF_8), false);
                if (zImportSaveJson) {
                    MainActivity.this.saveToDisk();
                }
                return zImportSaveJson;
            } catch (Throwable unused) {
                return false;
            }
        }

        @JavascriptInterface
        public void hardReset() {
            MainActivity.this.engine.resetNewGame();
            MainActivity.this.saveToDisk();
        }

        @JavascriptInterface
        public void copyText(String str) {
            try {
                ClipboardManager clipboardManager = (ClipboardManager) MainActivity.this.getSystemService("clipboard");
                if (clipboardManager == null || str == null) {
                    return;
                }
                clipboardManager.setPrimaryClip(ClipData.newPlainText("GTNH存档", str));
            } catch (Throwable unused) {
            }
        }

        @JavascriptInterface
        public void vibrate(int i) {
            try {
                Vibrator vibrator = (Vibrator) MainActivity.this.getSystemService("vibrator");
                if (vibrator != null && vibrator.hasVibrator()) {
                    int iMax = Math.max(4, Math.min(60, i));
                    if (Build.VERSION.SDK_INT >= 26) {
                        vibrator.vibrate(VibrationEffect.createOneShot(iMax, -1));
                    } else {
                        vibrator.vibrate(iMax);
                    }
                }
            } catch (Throwable unused) {
            }
        }

        /* renamed from: lambda$setBarTheme$0$com-gtnh-stargate-MainActivity$GTBridge, reason: not valid java name */
        /* synthetic */ void m6lambda$setBarTheme$0$comgtnhstargateMainActivity$GTBridge(boolean z) {
            MainActivity.this.applyBarTheme(z);
        }

        @JavascriptInterface
        public void setBarTheme(final boolean z) {
            MainActivity.this.runOnUiThread(new Runnable() { // from class: com.gtnh.stargate.MainActivity$GTBridge$$ExternalSyntheticLambda0
                @Override // java.lang.Runnable
                public final void run() {
                    GTBridge.this.m6lambda$setBarTheme$0$comgtnhstargateMainActivity$GTBridge(z);
                }
            });
        }

        @JavascriptInterface
        public void setOrientation(final String mode) {
            MainActivity.this.runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if ("portrait".equals(mode)) {
                        MainActivity.this.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
                    } else if ("landscape".equals(mode)) {
                        MainActivity.this.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
                    } else {
                        MainActivity.this.setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR);
                    }
                }
            });
        }
    }
}
