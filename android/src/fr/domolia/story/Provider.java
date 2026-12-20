package fr.domolia.story;

import android.graphics.BitmapFactory;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

/** One instance per request. No caller-supplied host, redirects, log output or automatic retries. */
final class Provider {
    static final class Failure extends Exception {
        Failure(String reason) { super(reason); }
    }

    private final File pictures;
    private volatile HttpsURLConnection active;
    private volatile boolean cancelled;

    Provider(File pictures) { this.pictures = pictures; }

    void cancel() {
        cancelled = true;
        HttpsURLConnection connection = active;
        if (connection != null) connection.disconnect();
    }

    JSONObject call(String command, JSONObject body, String key) throws Exception {
        if (key == null) throw new Failure("key");
        final String path;
        boolean image = command.equals("image");
        switch (command) {
            case "credits": path = "/credits"; break;
            case "chat": path = "/chat/completions"; break;
            case "image": path = "/images/generations"; break;
            default: throw new Failure("command");
        }
        HttpsURLConnection connection = (HttpsURLConnection) new URL(
                "https://api.openuncensored.com/v1" + path).openConnection();
        active = connection;
        try {
            if (cancelled) throw new Failure("cancel");
            connection.setConnectTimeout(20000);
            connection.setReadTimeout(image ? 260000 : 125000);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setRequestProperty("Authorization", "Bearer " + key);
            connection.setRequestProperty("Accept", "application/json");
            if (!command.equals("credits")) {
                if (image) body.put("n", 1).put("response_format", "b64_json");
                byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
                if (bytes.length > 512 * 1024) throw new Failure("size");
                connection.setRequestMethod("POST");
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                connection.setFixedLengthStreamingMode(bytes.length);
                connection.setDoOutput(true);
                try (OutputStream out = connection.getOutputStream()) { out.write(bytes); }
            }
            int code = connection.getResponseCode();
            if (code < 200 || code >= 300) throw new Failure("http" + code);
            int limit = image ? 16 * 1024 * 1024 : 1024 * 1024;
            ByteArrayOutputStream buffer = new ByteArrayOutputStream();
            try (InputStream input = connection.getInputStream()) {
                byte[] bytes = new byte[16384];
                for (int length; (length = input.read(bytes)) != -1;) {
                    if (cancelled) throw new Failure("cancel");
                    if (buffer.size() + length > limit) throw new Failure("size");
                    buffer.write(bytes, 0, length);
                }
            }
            JSONObject result = new JSONObject(buffer.toString("UTF-8"));
            if (cancelled) throw new Failure("cancel");
            if (image) return savePicture(result.getJSONArray("data").getJSONObject(0).getString("b64_json"));
            if (command.equals("credits")) {
                return new JSONObject().put("balance", result.getJSONObject("data").getDouble("remaining_usd"));
            }
            JSONObject choice = result.getJSONArray("choices").getJSONObject(0);
            if ("length".equals(choice.optString("finish_reason"))) throw new Failure("length");
            return new JSONObject().put("text", choice.getJSONObject("message").getString("content"));
        } finally {
            active = null;
            connection.disconnect();
        }
    }

    private JSONObject savePicture(String encoded) throws Exception {
        byte[] bytes = Base64.decode(encoded, Base64.DEFAULT);
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
        String type = options.outMimeType;
        if (type == null || !type.matches("image/(jpeg|png|webp)") || options.outWidth < 1 ||
                options.outHeight < 1 || options.outWidth > 4096 || options.outHeight > 4096) {
            throw new Failure("picture");
        }
        String id = UUID.randomUUID().toString() + "." + type.substring(6);
        File file = new File(pictures, id);
        try (FileOutputStream stream = new FileOutputStream(file)) {
            stream.write(bytes);
        } catch (IOException error) {
            file.delete();
            throw new Failure("storage");
        }
        return new JSONObject().put("file", id);
    }
}
