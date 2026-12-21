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
import org.json.JSONArray;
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
            case "textModels": path = "/models?available=true"; break;
            case "imageModels": path = "/images/models"; break;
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
            if (command.equals("textModels") || command.equals("imageModels"))
                return catalog(result, command.equals("imageModels"));
            if (image) return savePicture(result.getJSONArray("data").getJSONObject(0).getString("b64_json"));
            if (command.equals("credits")) {
                return new JSONObject().put("balance", result.getJSONObject("data").getDouble("remaining_usd"));
            }
            return completion(result);
        } finally {
            active = null;
            connection.disconnect();
        }
    }

    static JSONObject completion(JSONObject result) throws Exception {
        JSONObject choice = result.getJSONArray("choices").getJSONObject(0);
        String finish = choice.optString("finish_reason");
        if ("length".equals(finish)) throw new Failure("length");
        if ("content_filter".equals(finish)) throw new Failure("filtered");
        JSONObject message = choice.getJSONObject("message");
        String text = Exchange.visibleText(message);
        if (text.trim().isEmpty()) throw new Failure(message.isNull("refusal") ? "empty" : "filtered");
        return new JSONObject().put("text", text);
    }

    // Expose only usable IDs, never the full provider payload, to the WebView.
    static JSONObject catalog(JSONObject result, boolean images) throws Exception {
        JSONArray rows = result.optJSONArray("data");
        if (rows == null) rows = result.getJSONArray("models");
        JSONArray ids = new JSONArray();
        for (int i = 0; i < rows.length() && ids.length() < 500; i++) {
            JSONObject row = rows.optJSONObject(i);
            if (row == null || !row.optBoolean("available", true)) continue;
            String modality = row.optString("modality", images ? "image" : "text");
            if (!modality.equals(images ? "image" : "text")) continue;
            JSONArray operations = row.optJSONArray("operations");
            if (images && operations != null) {
                boolean generates = false;
                for (int j = 0; j < operations.length(); j++)
                    if ("generate".equals(operations.optString(j))) generates = true;
                if (!generates) continue;
            }
            String id = row.optString("id", "");
            if (id.matches("[a-zA-Z0-9._:/-]{1,120}")) ids.put(id);
        }
        if (ids.length() == 0) throw new Failure("format");
        return new JSONObject().put("ids", ids);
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
