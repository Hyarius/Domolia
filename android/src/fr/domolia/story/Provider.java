package fr.domolia.story;

import android.graphics.BitmapFactory;
import android.util.Base64;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.URL;
import java.util.UUID;
import java.util.function.Consumer;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

/** One instance per request. No caller-supplied host, redirects, system logs or automatic retries. */
final class Provider {
    static final class Failure extends Exception {
        Failure(String reason) { super(reason); }
    }

    private final File pictures;
    private final Consumer<JSONObject> observer;
    private volatile HttpsURLConnection active;
    private volatile boolean cancelled;

    Provider(File pictures, Consumer<JSONObject> observer) {
        this.pictures = pictures;
        this.observer = observer;
    }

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
            Exchange exchange = new Exchange(key, observer, () -> cancelled);
            JSONObject result = exchange.execute(connection, body, command);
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
