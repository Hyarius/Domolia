package fr.domolia.story;

import android.app.Activity;
import android.content.Intent;
import android.app.AlertDialog;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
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
import java.io.IOException;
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
    private Documents pending;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    // Let the reader export diagnostics even while a long network request is waiting.
    private final ExecutorService transfers = Executors.newSingleThreadExecutor();
    private final Map<String, Provider> calls = new ConcurrentHashMap<>();
    private WebView web;
    private WebMessagePort port;
    private Vault vault;
    private File pictures;
    private AlertDialog editor;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        vault = new Vault(this);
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
                                file.matches("[a-z]+[.](html|js|css|webp)")) {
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
                    reply(id, new JSONObject().put("saved", vault.exists()), null);
                    return;
                case "key":
                    editKey(id);
                    return;
                case "cancel":
                    Provider previous = calls.get(body.getString("id"));
                    if (previous != null) new Thread(previous::cancel).start();
                    return;
                case "unlink":
                    String file = body.getString("file");
                    if (file.matches(PICTURE)) new File(pictures, file).delete();
                    reply(id, new JSONObject(), null);
                    return;
                case "clear":
                    worker.execute(() -> {
                        try {
                            vault.clear();
                            reply(id, new JSONObject().put("saved", false), null);
                        } catch (Exception e) { reply(id, null, "vault"); }
                    });
                    return;
                default:
                    Provider provider = new Provider(pictures, event -> trace(id, event));
                    calls.put(id, provider);
                    worker.execute(() -> runCall(id, provider, command, body));
            }
        } catch (JSONException ignored) { }
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent result) {
        super.onActivityResult(requestCode, resultCode, result);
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

    private void editKey(String id) {
        if (editor != null) { reply(id, null, "cancel"); return; }
        EditText field = new EditText(this);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD |
                InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        field.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_NO);
        field.setSaveEnabled(false);
        field.setSingleLine(true);
        field.setHint("ou-…");
        field.setFilters(new InputFilter[]{new InputFilter.LengthFilter(512)});
        int inset = (int) (24 * getResources().getDisplayMetrics().density);
        FrameLayout input = new FrameLayout(this);
        input.setPadding(inset, inset / 2, inset, 0);
        input.addView(field);
        editor = new AlertDialog.Builder(this).setTitle("Clé OpenUncensored")
                .setMessage("Ta clé est chiffrée sur cet appareil. Seul OpenUncensored la reçoit.")
                .setView(input)
                .setNegativeButton("Annuler", (d, which) -> reply(id, null, "cancel"))
                .setPositiveButton("Enregistrer", null)
                .setOnCancelListener(d -> reply(id, null, "cancel"))
                .setOnDismissListener(d -> { field.setText(""); editor = null; }).create();
        editor.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        editor.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        editor.show();
        field.requestFocus();
        editor.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String value = field.getText().toString().trim();
            if (!value.matches("[!-~]{4,512}")) {
                field.setError("Colle ta clé complète, sans espace.");
                return;
            }
            editor.dismiss();
            worker.execute(() -> {
                try {
                    vault.save(value);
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

    @Override public void onDestroy() {
        if (editor != null) editor.dismiss();
        if (port != null) { port.close(); port = null; }
        for (Provider call : calls.values()) new Thread(call::cancel).start();
        worker.shutdownNow();
        transfers.shutdownNow();
        web.destroy();
        super.onDestroy();
    }
}
