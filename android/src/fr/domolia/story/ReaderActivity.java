package fr.domolia.story;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageInstaller;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputFilter;
import android.text.InputType;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.SocketTimeoutException;
import java.util.Collections;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

public final class ReaderActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String HOME = ORIGIN + "/index.html";
    private static final String PICTURE = Documents.PICTURE;
    private static final int UPDATE_PERMISSION_REQUEST = 42;
    private Documents pending;
    // Keep a slow or cancelled call from blocking key changes, catalogs and later requests.
    private final ExecutorService worker = Executors.newFixedThreadPool(4);
    // Let the reader export diagnostics even while a long network request is waiting.
    private final ExecutorService transfers = Executors.newSingleThreadExecutor();
    private final ExecutorService updateWorker = Executors.newSingleThreadExecutor();
    private final Map<String, Provider> calls = new ConcurrentHashMap<>();
    private final Map<String, NovelAi> novelAiCalls = new ConcurrentHashMap<>();
    private WebView web;
    private WebMessagePort port;
    private Vault vault;
    private Vault novelaiVault;
    private File pictures;
    private AlertDialog editor;
    private Updates updates;
    private String language = "fr";
    private volatile String updateActive;
    private String installRequestId;
    private int installVersionCode = -1;
    private File installFile;
    private BroadcastReceiver installReceiver;
    private Intent installPrompt;
    private boolean foreground = false;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        SharedPreferences preferences = getSharedPreferences("ui", MODE_PRIVATE);
        language = "en".equals(preferences.getString("language", "fr")) ? "en" : "fr";
        updates = new Updates(this);
        vault = new Vault(this);
        novelaiVault = new Vault(this, "novelai", "domolia.novelai.v1");
        pictures = getDir("scenes", MODE_PRIVATE);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.rgb(16, 19, 28));
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        root.addView(web);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets edges = insets.getInsets(WindowInsets.Type.systemBars() |
                        WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(edges.left, edges.top, edges.right, edges.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(root);
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        CookieManager.getInstance().setAcceptCookie(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String file = uri.getLastPathSegment();
                if (file != null && request.getMethod().equals("GET")) {
                    String url = uri.toString();
                    try {
                        if (url.equals(ORIGIN + "/" + file) &&
                                file.matches("[a-z0-9]+[.](html|js|css|webp)")) {
                            String mime = file.endsWith(".js") ? "text/javascript" :
                                    file.endsWith(".css") ? "text/css" :
                                    file.endsWith(".webp") ? "image/webp" : "text/html";
                            return new WebResourceResponse(mime, file.endsWith(".webp") ? null : "UTF-8",
                                    getAssets().open(file));
                        }
                        if (url.equals(ORIGIN + "/pictures/" + file) && file.matches(PICTURE)) {
                            return new WebResourceResponse("image/" + file.substring(37), null, 200,
                                    "OK", Collections.singletonMap("Cache-Control", "no-store"),
                                    new FileInputStream(new File(pictures, file)));
                        }
                    } catch (IOException ignored) { }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked",
                        Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (!HOME.equals(url) || !HOME.equals(view.getUrl()) || port != null) return;
                WebMessagePort[] pair = web.createWebMessageChannel();
                port = pair[0];
                port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                    @Override public void onMessage(WebMessagePort endpoint, WebMessage message) {
                        receive(message.getData());
                    }
                });
                web.postWebMessage(new WebMessage("domolia", new WebMessagePort[]{pair[1]}), Uri.parse(ORIGIN));
            }
        });
        web.loadUrl(HOME);
    }

    private void receive(String data) {
        try {
            JSONObject request = new JSONObject(data);
            String id = request.getString("id");
            String command = request.getString("op");
            JSONObject body = request.getJSONObject("body");
            if (!id.matches("[0-9]{1,12}")) return;
            switch (command) {
                case "traceOut":
                case "bookIn":
                case "bookOut":
                case "import":
                case "export":
                    if (pending != null) { reply(id, null, "cancel"); return; }
                    pending = new Documents(id, command, body, pictures);
                    try {
                        startActivityForResult(pending.intent(), Documents.REQUEST);
                    } catch (RuntimeException e) {
                        pending = null;
                        reply(id, null, "storage");
                    }
                    return;
                case "status":
                    reply(id, new JSONObject().put("saved", vault.exists())
                            .put("novelai", novelaiVault.exists()), null);
                    return;
                case "language":
                    language = "en".equals(body.optString("language")) ? "en" : "fr";
                    getSharedPreferences("ui", MODE_PRIVATE).edit().putString("language", language).apply();
                    reply(id, new JSONObject(), null);
                    return;
                case "key":
                    editKey(id, body.optString("provider", "openuncensored"));
                    return;
                case "version":
                    try { reply(id, updates.version(), null); }
                    catch (Updates.Failure failure) { reply(id, null, failure.code); }
                    catch (RuntimeException unexpected) { reply(id, null, "updateCheck"); }
                    return;
                case "updateCheck": {
                    if (updateActive != null) { reply(id, null, "updateBusy"); return; }
                    updateActive = id;
                    updateWorker.execute(() -> {
                        try { reply(id, updates.check(), null); }
                        catch (Updates.Failure failure) { reply(id, null, failure.code); }
                        catch (Exception problem) { reply(id, null, "updateCheck"); }
                        finally { if (id.equals(updateActive)) updateActive = null; }
                    });
                    return;
                }
                case "updateDownload": {
                    if (updateActive != null) { reply(id, null, "updateBusy"); return; }
                    int version = body.optInt("versionCode", -1);
                    if (version < 1) { reply(id, null, "updateFormat"); return; }
                    updateActive = id;
                    updateWorker.execute(() -> {
                        try {
                            updates.download(version, event -> trace(id, event));
                            reply(id, new JSONObject().put("versionCode", version), null);
                        } catch (Updates.Failure failure) { reply(id, null, failure.code); }
                        catch (Exception problem) { reply(id, null, "updateStorage"); }
                        finally { if (id.equals(updateActive)) updateActive = null; }
                    });
                    return;
                }
                case "updateInstall":
                    requestInstall(id, body.optInt("versionCode", -1));
                    return;
                case "cancel": {
                    String callId = body.getString("id");
                    Provider previous = calls.get(callId);
                    if (previous != null) new Thread(previous::cancel).start();
                    NovelAi previousNovelAi = novelAiCalls.get(callId);
                    if (previousNovelAi != null) new Thread(previousNovelAi::cancel).start();
                    if (callId.equals(updateActive)) updates.cancel();
                    return;
                }
                case "unlink":
                    String file = body.getString("file");
                    if (file.matches(PICTURE)) new File(pictures, file).delete();
                    reply(id, new JSONObject(), null);
                    return;
                case "clear": {
                    boolean novelai = "novelai".equals(body.optString("provider", "openuncensored"));
                    Vault selected = novelai ? novelaiVault : vault;
                    worker.execute(() -> {
                        try {
                            selected.clear();
                            reply(id, new JSONObject().put("saved", false), null);
                        } catch (Exception e) { reply(id, null, "vault"); }
                    });
                    return;
                }
                default:
                    if ("novelaiImage".equals(command)) {
                        NovelAi provider = new NovelAi(pictures, event -> trace(id, event));
                        novelAiCalls.put(id, provider);
                        worker.execute(() -> runNovelAiCall(id, provider, body));
                    } else {
                        Provider provider = new Provider(pictures, event -> trace(id, event));
                        calls.put(id, provider);
                        worker.execute(() -> runCall(id, provider, command, body));
                    }
            }
        } catch (JSONException ignored) { }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent result) {
        super.onActivityResult(requestCode, resultCode, result);
        if (requestCode == UPDATE_PERMISSION_REQUEST) {
            if (installRequestId == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
                finishInstallError("updatePermission");
            } else {
                prepareInstall();
            }
            return;
        }
        if (requestCode != Documents.REQUEST || pending == null) return;
        Documents operation = pending;
        pending = null;
        if (resultCode != RESULT_OK || result == null || result.getData() == null) {
            reply(operation.id, null, "cancel");
            return;
        }
        transfers.execute(() -> {
            try { reply(operation.id, operation.transfer(getContentResolver(), result.getData()), null); }
            catch (Exception problem) { reply(operation.id, null, operation.writing() ? "storage" : "archive"); }
        });
    }

    private String tr(String french, String english) {
        return "en".equals(language) ? english : french;
    }

    private void requestInstall(String id, int version) {
        if (installRequestId != null) { reply(id, null, "updateBusy"); return; }
        if (version < 1) { reply(id, null, "updateFormat"); return; }
        File apk = updates.updateFile(version);
        if (apk == null || !apk.isFile() || apk.length() <= 0) { reply(id, null, "updateFile"); return; }
        installRequestId = id;
        installVersionCode = version;
        installFile = apk;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !getPackageManager().canRequestPackageInstalls()) {
            try {
                startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName())), UPDATE_PERMISSION_REQUEST);
            } catch (RuntimeException problem) {
                finishInstallError("updatePermission");
            }
        } else {
            prepareInstall();
        }
    }

    private void prepareInstall() {
        final String id = installRequestId;
        final int version = installVersionCode;
        final File apk = installFile;
        if (id == null || apk == null) return;
        updateWorker.execute(() -> {
            try {
                updates.validateInstall(version);
                runOnUiThread(() -> { if (id.equals(installRequestId)) stageInstall(apk); });
            } catch (Updates.Failure failure) {
                runOnUiThread(() -> { if (id.equals(installRequestId)) finishInstallError(failure.code); });
            } catch (Exception problem) {
                runOnUiThread(() -> { if (id.equals(installRequestId)) finishInstallError("updatePackage"); });
            }
        });
    }

    private void stageInstall(File apk) {
        final String id = installRequestId;
        if (id == null) return;
        updateWorker.execute(() -> {
            int sessionId = -1;
            try {
                PackageInstaller installer = getPackageManager().getPackageInstaller();
                PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(
                        PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
                    params.setAppPackageName(getPackageName());
                params.setSize(apk.length());
                sessionId = installer.createSession(params);
                PackageInstaller.Session session = installer.openSession(sessionId);
                try (InputStream input = new FileInputStream(apk);
                     OutputStream output = session.openWrite("base.apk", 0, apk.length())) {
                    byte[] buffer = new byte[65536];
                    for (int n; (n = input.read(buffer)) != -1;) output.write(buffer, 0, n);
                    session.fsync(output);
                } finally {
                    session.close();
                }
                final int created = sessionId;
                final PackageInstaller owner = installer;
                runOnUiThread(() -> {
                    if (id.equals(installRequestId)) commitInstall(owner, created);
                    else abandonQuietly(owner, created);
                });
            } catch (Exception problem) {
                final int failed = sessionId;
                try {
                    if (failed >= 0) abandonQuietly(getPackageManager().getPackageInstaller(), failed);
                } catch (RuntimeException ignored) { }
                runOnUiThread(() -> { if (id.equals(installRequestId)) finishInstallError("updateInstaller"); });
            }
        });
    }

    private void abandonQuietly(PackageInstaller installer, int sessionId) {
        try { installer.abandonSession(sessionId); } catch (RuntimeException ignored) { }
    }

    private void commitInstall(PackageInstaller installer, int sessionId) {
        if (installRequestId == null) { abandonQuietly(installer, sessionId); return; }
        final String action = getPackageName() + ".UPDATE_RESULT." + sessionId;
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) {
                if (intent == null) return;
                if (intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1) != sessionId) return;
                int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
                if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                    Intent prompt = promptFrom(intent);
                    if (prompt == null) finishInstallError("updateInstaller");
                    else showInstallPrompt(prompt);
                } else if (status == PackageInstaller.STATUS_SUCCESS) {
                    finishInstallResult("installed");
                } else if (status == PackageInstaller.STATUS_FAILURE_ABORTED) {
                    finishInstallResult("cancelled");
                } else {
                    finishInstallError("updateInstaller");
                }
            }
        };
        try {
            IntentFilter filter = new IntentFilter(action);
            if (Build.VERSION.SDK_INT >= 33) registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED);
            else registerReceiver(receiver, filter);
            installReceiver = receiver;
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) flags |= PendingIntent.FLAG_MUTABLE;
            PendingIntent callback = PendingIntent.getBroadcast(this, sessionId,
                    new Intent(action).setPackage(getPackageName()), flags);
            try (PackageInstaller.Session session = installer.openSession(sessionId)) {
                session.commit(callback.getIntentSender());
            }
        } catch (Exception problem) {
            abandonQuietly(installer, sessionId);
            finishInstallError("updateInstaller");
        }
    }

    @SuppressWarnings("deprecation")
    private static Intent promptFrom(Intent intent) {
        if (Build.VERSION.SDK_INT >= 33) return intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent.class);
        return intent.getParcelableExtra(Intent.EXTRA_INTENT);
    }

    private void showInstallPrompt(Intent prompt) {
        if (installRequestId == null) return;
        if (!foreground) { installPrompt = prompt; return; }
        launchInstallPrompt(prompt);
    }

    private void launchInstallPrompt(Intent prompt) {
        try { startActivity(prompt); }
        catch (RuntimeException problem) { finishInstallError("updateInstaller"); }
    }

    private void cleanupInstall() {
        if (installReceiver != null) {
            try { unregisterReceiver(installReceiver); } catch (RuntimeException ignored) { }
            installReceiver = null;
        }
        installPrompt = null;
        installFile = null;
        installVersionCode = -1;
    }

    private void finishInstallResult(String status) {
        String id = installRequestId;
        installRequestId = null;
        cleanupInstall();
        if (id != null) {
            try { reply(id, new JSONObject().put("status", status), null); }
            catch (JSONException ignored) { reply(id, null, "updateInstaller"); }
        }
    }

    private void finishInstallError(String code) {
        String id = installRequestId;
        installRequestId = null;
        cleanupInstall();
        if (id != null) reply(id, null, code);
    }

    private void runCall(String id, Provider provider, String command, JSONObject body) {
        try {
            String key;
            try { key = vault.read(); }
            catch (Exception e) { throw new Provider.Failure("vault"); }
            reply(id, provider.call(command, body, key), null);
        } catch (Provider.Failure problem) { reply(id, null, problem.getMessage()); }
        catch (SocketTimeoutException timeout) { reply(id, null, "timeout"); }
        catch (java.net.UnknownHostException dns) { reply(id, null, "dns"); }
        catch (javax.net.ssl.SSLException tls) { reply(id, null, "tls"); }
        catch (java.net.ConnectException first) { reply(id, null, "connect"); }
        catch (IOException network) { reply(id, null, "network"); }
        catch (Exception invalid) { reply(id, null, "format"); }
        finally { calls.remove(id); }
    }

    private void runNovelAiCall(String id, NovelAi provider, JSONObject body) {
        try {
            String key;
            try { key = novelaiVault.read(); }
            catch (Exception e) { throw new Provider.Failure("vault"); }
            reply(id, provider.call(body, key), null);
        } catch (Provider.Failure problem) { reply(id, null, problem.getMessage()); }
        catch (SocketTimeoutException timeout) { reply(id, null, "timeout"); }
        catch (java.net.UnknownHostException dns) { reply(id, null, "dns"); }
        catch (javax.net.ssl.SSLException tls) { reply(id, null, "tls"); }
        catch (java.net.ConnectException first) { reply(id, null, "connect"); }
        catch (IOException network) { reply(id, null, "network"); }
        catch (Exception invalid) { reply(id, null, "format"); }
        finally { novelAiCalls.remove(id); }
    }

    private void editKey(String id, String provider) {
        if (editor != null) { reply(id, null, "cancel"); return; }
        final boolean novelai = "novelai".equals(provider);
        final Vault target = novelai ? novelaiVault : vault;
        EditText field = new EditText(this);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD |
                InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        field.setSaveEnabled(false);
        field.setSingleLine(true);
        field.setHint(novelai ? tr("pst-…", "pst-…") : tr("ou-…", "ou-…"));
        field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(512)});
        int inset = (int) (24 * getResources().getDisplayMetrics().density);
        FrameLayout input = new FrameLayout(this);
        input.setPadding(inset, inset / 2, inset, 0);
        input.addView(field);
        String title = novelai ? tr("Clé API NovelAI", "NovelAI API key")
                : tr("Clé OpenUncensored", "OpenUncensored key");
        String message = novelai
                ? tr("Ta clé NovelAI est chiffrée sur cet appareil. Seul NovelAI la reçoit.",
                    "Your NovelAI key is encrypted on this device. Only NovelAI receives it.")
                : tr("Ta clé est chiffrée sur cet appareil. Seul OpenUncensored la reçoit.",
                    "Your key is encrypted on this device. Only OpenUncensored receives it.");
        String invalid = novelai
                ? tr("Colle ta clé NovelAI complète, sans espace.", "Paste your full NovelAI key, without spaces.")
                : tr("Colle ta clé complète, sans espace.", "Paste your full key, without spaces.");
        editor = new AlertDialog.Builder(this).setTitle(title)
                .setMessage(message)
                .setView(input)
                .setNegativeButton(tr("Annuler", "Cancel"), (d, which) -> reply(id, null, "cancel"))
                .setPositiveButton(tr("Enregistrer", "Save"), null)
                .setOnCancelListener(d -> reply(id, null, "cancel"))
                .setOnDismissListener(d -> { field.setText(""); editor = null; }).create();
        editor.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        editor.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        editor.show();
        field.requestFocus();
        editor.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String value = field.getText().toString().trim();
            if (!value.matches("[!-~]{4,512}")) {
                field.setError(invalid);
                return;
            }
            editor.dismiss();
            worker.execute(() -> {
                try {
                    target.save(value);
                    reply(id, new JSONObject().put("saved", true), null);
                } catch (Exception e) { reply(id, null, "vault"); }
            });
        });
    }

    private void trace(String id, JSONObject event) {
        dispatch(id, null, null, event);
    }

    private void reply(String id, JSONObject value, String error) {
        dispatch(id, value, error, null);
    }

    private void dispatch(String id, JSONObject value, String error, JSONObject event) {
        runOnUiThread(() -> {
            if (port == null || isDestroyed()) return;
            try {
                JSONObject result = new JSONObject().put("id", id).put("value", value).put("error", error).put("trace", event);
                port.postMessage(new WebMessage(result.toString()));
            } catch (JSONException | IllegalStateException ignored) { }
        });
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("window.domoliaBack && window.domoliaBack()", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
        if (installPrompt != null) {
            Intent prompt = installPrompt;
            installPrompt = null;
            launchInstallPrompt(prompt);
        }
    }

    @Override protected void onPause() {
        foreground = false;
        super.onPause();
    }

    @Override public void onDestroy() {
        if (installRequestId != null) finishInstallResult("cancelled");
        updates.cancel();
        if (editor != null) editor.dismiss();
        if (port != null) { port.close(); port = null; }
        for (Provider call : calls.values()) new Thread(call::cancel).start();
        for (NovelAi call : novelAiCalls.values()) new Thread(call::cancel).start();
        worker.shutdownNow();
        transfers.shutdownNow();
        updateWorker.shutdownNow();
        web.destroy();
        super.onDestroy();
    }
}
