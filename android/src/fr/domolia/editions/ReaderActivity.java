package fr.domolia.editions;

import android.app.Activity;
import android.os.Bundle;
import android.content.Intent;
import android.net.Uri;
import android.webkit.*;
import android.view.WindowInsets;
import android.view.View;
import android.widget.Toast;
import android.util.Base64;
import org.json.JSONObject;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.Set;
import java.util.concurrent.*;
import javax.net.ssl.HttpsURLConnection;

public final class ReaderActivity extends Activity {
    private static final String ROOT="https://reader.domolia.invalid/";
    private WebView web;
    private Vault vault;
    private ValueCallback<Uri[]> picker;
    private final ExecutorService pool=Executors.newCachedThreadPool();
    private final ConcurrentMap<String,HttpsURLConnection> requests=new ConcurrentHashMap<>();
    private final Set<String> cancelled=ConcurrentHashMap.newKeySet();
    private File exportFile;
    private String exportId;
    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        vault=new Vault(this);
        web=new WebView(this);
        getWindow().setStatusBarColor(0xff183936);
        getWindow().setNavigationBarColor(0xff183936);
        web.setOnApplyWindowInsetsListener((v,i)->{
            v.setPadding(i.getSystemWindowInsetLeft(),i.getSystemWindowInsetTop(),i.getSystemWindowInsetRight(),i.getSystemWindowInsetBottom());
            return i.consumeSystemWindowInsets();
        });
        setContentView(web);
        WebSettings settings=web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){ return true; }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w,WebResourceRequest r) {
                String url=r.getUrl().toString();
                if (url.startsWith(ROOT)) {
                    String path=r.getUrl().getPath().substring(1);
                    if (path.matches("[A-Za-z0-9_./-]+") && !path.contains("..")) try {
                        InputStream stream=getAssets().open(path);
                        String mime=path.endsWith(".js")?"application/javascript":path.endsWith(".css")?"text/css":path.endsWith(".webp")?"image/webp":"text/html";
                        return new WebResourceResponse(mime,mime.startsWith("image/")?null:"UTF-8",stream);
                    } catch(IOException ignored) { }
                }
                return new WebResourceResponse("text/plain","UTF-8",404,"Missing",null,new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView w,ValueCallback<Uri[]> cb,FileChooserParams params) {
                if(picker!=null)picker.onReceiveValue(null);
                picker=cb;
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
                startActivityForResult(i,2); return true;
            }
        });
        web.addJavascriptInterface(new Bridge(),"Domolia");
        web.loadUrl(ROOT+"index.html");
    }
    private void emit(String id,String event,String value) {
        String js="window.domoliaReceive("+JSONObject.quote(id)+","+JSONObject.quote(event)+","+JSONObject.quote(value)+")";
        runOnUiThread(()->web.evaluateJavascript(js,null));
    }
    private static URL destination(String base,String path)throws Exception {
        URL u=new URL(base);
        if (!u.getProtocol().equals("https") || u.getUserInfo()!=null || u.getQuery()!=null || u.getRef()!=null || u.getHost().isEmpty() || base.endsWith("/")) throw new IOException("Adresse HTTPS invalide.");
        if (!path.matches("/(chat/completions|images/generations|images/models|images|models)")) throw new IOException("Route inconnue.");
        return new URL(base+path);
    }
    public final class Bridge {
        @JavascriptInterface public String setKey(String base,String value) {
            try { destination(base,"/models"); vault.save(base,value);return ""; }
            catch(Exception e){return e.toString();}
        }
        @JavascriptInterface public void request(String id,String base,String path,String body) {
            pool.execute(()->{
                HttpsURLConnection http=null;
                try {
                    http=(HttpsURLConnection)destination(base,path).openConnection();
                    requests.put(id,http);
                    if(cancelled.contains(id))throw new InterruptedIOException("Interrompu.");
                    http.setInstanceFollowRedirects(false);http.setConnectTimeout(20000);http.setReadTimeout(180000);
                    String secret=vault.read(base);
                    if(!secret.isEmpty())http.setRequestProperty("Authorization","Bearer "+secret);
                    http.setRequestProperty("Content-Type","application/json");
                    if(!body.isEmpty()){
                        http.setRequestMethod("POST");http.setDoOutput(true);
                        try(OutputStream out=http.getOutputStream()){out.write(body.getBytes(StandardCharsets.UTF_8));}
                    }
                    int status=http.getResponseCode();
                    InputStream stream=status>=400?http.getErrorStream():http.getInputStream();
                    if(stream!=null)try(Reader reader=new InputStreamReader(stream,StandardCharsets.UTF_8)){
                        char[] chars=new char[12288]; int count;
                        while((count=reader.read(chars))!=-1) {
                            if(cancelled.contains(id))throw new InterruptedIOException("Interrompu.");
                            emit(id,"chunk",new String(chars,0,count));
                        }
                    }
                    emit(id,"end",new JSONObject().put("status",status).put("type",http.getContentType()).toString());
                } catch(Exception e){emit(id,"error",e.toString());}
                finally {requests.remove(id);cancelled.remove(id);if(http!=null)http.disconnect();}
            });
        }
        @JavascriptInterface public void cancel(String id) {cancelled.add(id);HttpsURLConnection c=requests.get(id);if(c!=null)pool.execute(c::disconnect);}
        @JavascriptInterface public synchronized String beginExport() {
            if(exportId!=null)return "";
            try{exportFile=File.createTempFile("dossier-",".zip",getCacheDir());exportId=UUID.randomUUID().toString();return exportId;}
            catch(IOException e){return "";}
        }
        @JavascriptInterface public synchronized String appendExport(String id,String encoded) {
            if(!id.equals(exportId))return "Export expiré.";
            try(OutputStream o=new FileOutputStream(exportFile,true)){o.write(Base64.decode(encoded,Base64.DEFAULT));return "";}
            catch(Exception e){clearExport();return e.toString();}
        }
        @JavascriptInterface public void finishExport(String id) {
            if(!id.equals(exportId))return;
            runOnUiThread(()->startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                .setType("application/zip").putExtra(Intent.EXTRA_TITLE,"Domolia-dossier.zip"),1));
        }
    }
    private void clearExport(){if(exportFile!=null)exportFile.delete();exportFile=null;exportId=null;}
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        Uri uri=result==RESULT_OK && data!=null?data.getData():null;
        if(request==2 && picker!=null){picker.onReceiveValue(uri==null?null:new Uri[]{uri});picker=null;}
        if(request==1){
            if(uri==null || exportFile==null){clearExport();return;}
            pool.execute(()->{
                try(InputStream in=new FileInputStream(exportFile);OutputStream out=getContentResolver().openOutputStream(uri)){
                    byte[] buf=new byte[32768];int n;while((n=in.read(buf))!=-1)out.write(buf,0,n);
                    runOnUiThread(()->Toast.makeText(this,"Dossier enregistré",Toast.LENGTH_SHORT).show());
                }catch(Exception e){runOnUiThread(()->Toast.makeText(this,e.toString(),Toast.LENGTH_LONG).show());}
                finally{clearExport();}
            });
        }
    }
    @Override public void onBackPressed(){web.evaluateJavascript("window.domoliaBack && window.domoliaBack() ",v->{if(!"true".equals(v))finish();});}
    @Override protected void onDestroy(){for(HttpsURLConnection h:requests.values())h.disconnect();pool.shutdownNow();web.removeJavascriptInterface("Domolia");web.destroy();super.onDestroy();}
}

