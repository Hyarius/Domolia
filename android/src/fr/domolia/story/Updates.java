package fr.domolia.story;

import android.content.Context;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.os.Build;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.function.Consumer;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLException;
import org.json.JSONArray;
import org.json.JSONObject;

/** Checks the rolling GitHub release and downloads a verified APK for in-place installation. */
final class Updates {
    static final String CHANNEL = "dev-latest";
    private static final String REPO = "Hyarius/Domolia";
    private static final String API_RELEASE = "https://api.github.com/repos/" + REPO + "/releases/tags/" + CHANNEL;
    private static final String DOWNLOAD_BASE = "https://github.com/" + REPO + "/releases/download/" + CHANNEL + "/";
    private static final int MAX_JSON = 512 * 1024;
    private static final long MAX_APK = 200L * 1024 * 1024;
    private static final Set<String> HOSTS = new HashSet<>(Arrays.asList(
            "api.github.com", "github.com", "objects.githubusercontent.com",
            "release-assets.githubusercontent.com", "github-releases.githubusercontent.com"));
    private static final Set<String> APK_NAMES = new HashSet<>(Arrays.asList("Domolia.apk", "Domolia-dev.apk"));

    static final class Failure extends Exception {
        final String code;
        Failure(String code) { super(code); this.code = code; }
    }

    private final Context context;
    private final File directory;
    private volatile HttpsURLConnection active;
    private volatile boolean cancelled;
    private volatile JSONObject candidate;

    Updates(Context context) {
        this.context = context.getApplicationContext();
        this.directory = new File(this.context.getFilesDir(), "updates");
    }

    void cancel() {
        cancelled = true;
        HttpsURLConnection connection = active;
        if (connection != null) connection.disconnect();
    }

    private void reset() { cancelled = false; }

    private static long versionCode(PackageInfo info) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) return info.getLongVersionCode();
        return info.versionCode;
    }

    private PackageInfo currentInfo(int flags) throws Failure {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
                return context.getPackageManager().getPackageInfo(context.getPackageName(),
                        PackageManager.PackageInfoFlags.of(flags));
            return context.getPackageManager().getPackageInfo(context.getPackageName(), flags);
        } catch (PackageManager.NameNotFoundException impossible) {
            throw new Failure("updatePackage");
        }
    }

    private PackageInfo archiveInfo(File apk, int flags) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
            return context.getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(),
                    PackageManager.PackageInfoFlags.of(flags));
        return context.getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(), flags);
    }

    JSONObject version() throws Failure {
        PackageInfo info = currentInfo(0);
        try {
            return new JSONObject().put("packageName", context.getPackageName())
                    .put("versionCode", versionCode(info))
                    .put("versionName", info.versionName == null ? "" : info.versionName)
                    .put("channel", CHANNEL);
        } catch (org.json.JSONException impossible) {
            throw new Failure("updateFormat");
        }
    }

    private HttpsURLConnection open(String address, String accept, int readTimeout) throws Failure {
        try {
            URL url = new URL(address);
            String host = url.getHost().toLowerCase(Locale.ROOT);
            int port = url.getPort();
            if (!"https".equalsIgnoreCase(url.getProtocol()) || !HOSTS.contains(host) ||
                    (port != -1 && port != 443) || url.getUserInfo() != null) {
                throw new Failure("updateHttp");
            }
            HttpsURLConnection connection = (HttpsURLConnection) url.openConnection();
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(readTimeout);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setRequestProperty("User-Agent", "Domolia-Android-Updater");
            connection.setRequestProperty("Accept", accept);
            connection.setRequestProperty("Cache-Control", "no-cache");
            connection.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
            active = connection;
            return connection;
        } catch (Failure failure) {
            throw failure;
        } catch (IOException problem) {
            throw new Failure("updateNetwork");
        }
    }

    private byte[] readLimited(InputStream input, int limit) throws IOException, Failure {
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        byte[] buffer = new byte[16384];
        int total = 0;
        for (int n; (n = input.read(buffer)) != -1;) {
            if (cancelled) throw new Failure("cancel");
            total += n;
            if (total > limit) throw new Failure("updateSize");
            output.write(buffer, 0, n);
        }
        return output.toByteArray();
    }

    private byte[] fetchJson(String address) throws Failure {
        String current = address;
        for (int hop = 0; hop < 6; hop++) {
            HttpsURLConnection connection = open(current, "application/vnd.github+json, application/json", 30000);
            try {
                int status = connection.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = connection.getHeaderField("Location");
                    if (location == null) throw new Failure("updateHttp");
                    current = new URL(new URL(current), location).toString();
                    continue;
                }
                if (status != 200) throw new Failure("updateHttp");
                try (InputStream input = connection.getInputStream()) {
                    return readLimited(input, MAX_JSON);
                }
            } catch (Failure failure) {
                throw failure;
            } catch (SocketTimeoutException | UnknownHostException | ConnectException | SSLException network) {
                throw new Failure("updateNetwork");
            } catch (IOException network) {
                if (cancelled) throw new Failure("cancel");
                throw new Failure("updateNetwork");
            } finally {
                active = null;
                connection.disconnect();
            }
        }
        throw new Failure("updateHttp");
    }

    JSONObject check() throws Failure {
        reset();
        try {
            JSONObject release = new JSONObject(new String(fetchJson(API_RELEASE), StandardCharsets.UTF_8));
            if (!CHANNEL.equals(release.optString("tag_name"))) throw new Failure("updateChannel");
            JSONArray assets = release.optJSONArray("assets");
            if (assets == null) throw new Failure("updateFormat");
            boolean hasMetadata = false;
            String published = release.optString("published_at", "");
            JSONObject metadata = null;
            for (int i = 0; i < assets.length(); i++) {
                JSONObject asset = assets.optJSONObject(i);
                if (asset == null) continue;
                if ("Domolia-update.json".equals(asset.optString("name"))) hasMetadata = true;
            }
            if (!hasMetadata) throw new Failure("updateFormat");
            byte[] raw = fetchJson(DOWNLOAD_BASE + "Domolia-update.json");
            metadata = new JSONObject(new String(raw, StandardCharsets.UTF_8));
            JSONObject latest = parseMetadata(metadata, assets, published);
            candidate = latest;
            JSONObject current = version();
            boolean available = latest.getLong("versionCode") > current.getLong("versionCode");
            return new JSONObject().put("channel", CHANNEL).put("current", current)
                    .put("latest", latest).put("available", available);
        } catch (Failure failure) {
            throw failure;
        } catch (org.json.JSONException malformed) {
            throw new Failure("updateFormat");
        }
    }

    private JSONObject parseMetadata(JSONObject metadata, JSONArray assets, String published) throws Failure {
        int code = metadata.optInt("versionCode", -1);
        String name = metadata.optString("versionName", "");
        String channel = metadata.optString("channel", "");
        String app = metadata.optString("applicationId", "");
        String apkName = metadata.optString("apkName", "");
        String hash = metadata.optString("sha256", "").toLowerCase(Locale.ROOT);
        if (code < 1 || name.isEmpty() || name.length() > 64 || !CHANNEL.equals(channel) ||
                !context.getPackageName().equals(app) || !APK_NAMES.contains(apkName) ||
                !hash.matches("[a-f0-9]{64}")) {
            throw new Failure("updateFormat");
        }
        boolean assetFound = false;
        long size = 0;
        for (int i = 0; i < assets.length(); i++) {
            JSONObject asset = assets.optJSONObject(i);
            if (asset != null && apkName.equals(asset.optString("name"))) {
                assetFound = true;
                size = asset.optLong("size", 0);
            }
        }
        if (!assetFound) throw new Failure("updateFormat");
        try {
            JSONObject latest = new JSONObject().put("versionCode", code).put("versionName", name)
                    .put("sha256", hash).put("apkName", apkName).put("size", Math.max(0, size))
                    .put("downloadUrl", DOWNLOAD_BASE + apkName);
            if (!published.isEmpty()) latest.put("publishedAt", published);
            return latest;
        } catch (org.json.JSONException malformed) {
            throw new Failure("updateFormat");
        }
    }

    private String sha256(File file) throws IOException {
        MessageDigest digest;
        try { digest = MessageDigest.getInstance("SHA-256"); }
        catch (java.security.NoSuchAlgorithmException impossible) { throw new IOException(impossible); }
        try (InputStream input = new FileInputStream(file)) {
            byte[] buffer = new byte[65536];
            for (int n; (n = input.read(buffer)) != -1;) digest.update(buffer, 0, n);
        }
        return hex(digest.digest());
    }

    private static String hex(byte[] bytes) {
        StringBuilder text = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) text.append(String.format(Locale.ROOT, "%02x", value & 0xff));
        return text.toString();
    }

    private static void deleteQuietly(File file) { if (file != null) file.delete(); }

    File updateFile(int versionCode) {
        if (versionCode < 1) return null;
        try {
            File root = directory.getCanonicalFile();
            File file = new File(root, "update-" + versionCode + ".apk").getCanonicalFile();
            return file.getParentFile() != null && file.getParentFile().equals(root) ? file : null;
        } catch (IOException problem) {
            return null;
        }
    }

    JSONObject download(int versionCode, Consumer<JSONObject> progress) throws Exception {
        reset();
        JSONObject latest = candidate;
        if (latest == null || latest.optInt("versionCode", -1) != versionCode) throw new Failure("updateStale");
        String expected = latest.optString("sha256");
        if (!directory.isDirectory() && !directory.mkdirs()) throw new Failure("updateStorage");
        File ready = updateFile(versionCode);
        if (ready == null) throw new Failure("updateStorage");
        if (ready.isFile() && ready.length() > 0 && ready.length() <= MAX_APK) {
            try {
                if (expected.equals(sha256(ready))) {
                    JSONObject done = new JSONObject().put("stage", "download").put("received", ready.length())
                            .put("total", ready.length());
                    progress.accept(done);
                    return new JSONObject().put("versionCode", versionCode).put("size", ready.length());
                }
            } catch (IOException ignored) { /* Re-download below. */ }
            deleteQuietly(ready);
        }
        File part = new File(directory, "update-" + versionCode + ".apk.part");
        deleteQuietly(part);
        File[] stale = directory.listFiles();
        if (stale != null) for (File file : stale) {
            String fileName = file.getName();
            if (fileName.matches("update-[0-9]+\\.(apk|part)") && !file.equals(part) && !file.equals(ready))
                deleteQuietly(file);
        }
        String address = latest.optString("downloadUrl");
        MessageDigest digest;
        try { digest = MessageDigest.getInstance("SHA-256"); }
        catch (java.security.NoSuchAlgorithmException impossible) { throw new Failure("updateStorage"); }
        long received = 0;
        long total = 0;
        long lastReport = 0;
        String current = address;
        boolean finished = false;
        for (int hop = 0; hop < 6 && !finished; hop++) {
            HttpsURLConnection connection = open(current, "application/octet-stream", 45000);
            try {
                int status = connection.getResponseCode();
                if (status == 301 || status == 302 || status == 303 || status == 307 || status == 308) {
                    String location = connection.getHeaderField("Location");
                    if (location == null) throw new Failure("updateHttp");
                    current = new URL(new URL(current), location).toString();
                    continue;
                }
                if (status != 200) throw new Failure("updateHttp");
                total = connection.getContentLengthLong();
                if (total > MAX_APK) throw new Failure("updateSize");
                if (total <= 0) total = latest.optLong("size", 0);
                progress.accept(new JSONObject().put("stage", "download").put("received", 0L)
                        .put("total", Math.max(0, total)));
                try (InputStream input = connection.getInputStream();
                     FileOutputStream output = new FileOutputStream(part)) {
                    byte[] buffer = new byte[65536];
                    for (int n; (n = input.read(buffer)) != -1;) {
                        if (cancelled) throw new Failure("cancel");
                        received += n;
                        if (received > MAX_APK) throw new Failure("updateSize");
                        digest.update(buffer, 0, n);
                        try { output.write(buffer, 0, n); }
                        catch (IOException storage) { throw new Failure("updateStorage"); }
                        long now = System.nanoTime();
                        if (now - lastReport >= 120000000L) {
                            lastReport = now;
                            progress.accept(new JSONObject().put("stage", "download").put("received", received)
                                    .put("total", Math.max(0, total)));
                        }
                    }
                    try { output.flush(); }
                    catch (IOException storage) { throw new Failure("updateStorage"); }
                }
                finished = true;
            } catch (Failure failure) {
                deleteQuietly(part);
                throw failure;
            } catch (SocketTimeoutException | UnknownHostException | ConnectException | SSLException network) {
                deleteQuietly(part);
                throw new Failure("updateNetwork");
            } catch (IOException network) {
                deleteQuietly(part);
                if (cancelled) throw new Failure("cancel");
                throw new Failure("updateNetwork");
            } finally {
                active = null;
                connection.disconnect();
            }
        }
        if (!finished) { deleteQuietly(part); throw new Failure("updateHttp"); }
        if (cancelled) { deleteQuietly(part); throw new Failure("cancel"); }
        if (received == 0 || (total > 0 && total != received)) {
            deleteQuietly(part);
            throw new Failure("updateFormat");
        }
        String actual = hex(digest.digest());
        if (!expected.equals(actual)) {
            deleteQuietly(part);
            throw new Failure("updateHash");
        }
        if (!part.renameTo(ready)) {
            deleteQuietly(part);
            throw new Failure("updateStorage");
        }
        try {
            progress.accept(new JSONObject().put("stage", "download").put("received", received).put("total", received));
        } catch (org.json.JSONException ignored) { }
        return new JSONObject().put("versionCode", versionCode).put("size", received);
    }

    private Set<String> certificates(PackageInfo info) {
        Set<String> result = new HashSet<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            SigningInfo signing = info.signingInfo;
            if (signing != null) {
                Signature[] signers = signing.getApkContentsSigners();
                if (signers != null) for (Signature signature : signers) result.add(signature.toCharsString());
            }
        } else {
            Signature[] signers = info.signatures;
            if (signers != null) for (Signature signature : signers) result.add(signature.toCharsString());
        }
        return result;
    }

    /** Verify the archive is Domolia, newer and signed by the same key before staging installation. */
    File validateInstall(int versionCode) throws Failure {
        File apk = updateFile(versionCode);
        if (apk == null || !apk.isFile() || apk.length() <= 0 || apk.length() > MAX_APK) {
            throw new Failure("updateFile");
        }
        JSONObject latest = candidate;
        if (latest != null && latest.optInt("versionCode", -1) == versionCode) {
            try {
                if (!latest.optString("sha256").equals(sha256(apk))) throw new Failure("updateHash");
            } catch (IOException problem) {
                throw new Failure("updateStorage");
            }
        }
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo archive = archiveInfo(apk, flags);
        if (archive == null) throw new Failure("updatePackage");
        if (!context.getPackageName().equals(archive.packageName)) throw new Failure("updatePackage");
        PackageInfo installed = currentInfo(flags);
        if (versionCode(archive) != versionCode) throw new Failure("updateVersion");
        if (versionCode(archive) <= versionCode(installed)) throw new Failure("updateVersion");
        Set<String> currentCerts = certificates(installed);
        Set<String> archiveCerts = certificates(archive);
        if (currentCerts.isEmpty() || archiveCerts.isEmpty() || !currentCerts.equals(archiveCerts)) {
            throw new Failure("updateSignature");
        }
        return apk;
    }
}
