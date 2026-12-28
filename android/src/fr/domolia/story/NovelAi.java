package fr.domolia.story;

import android.graphics.BitmapFactory;
import android.util.Base64;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.net.URL;
import java.security.SecureRandom;
import java.util.UUID;
import java.util.function.Consumer;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** NovelAI image generation with its own encrypted credential and request format. */
final class NovelAi {
    static final String ENDPOINT = "https://image.novelai.net/ai/generate-image";
    static final String DEFAULT_MODEL = "nai-diffusion-5-full";
    private static final int MAX_PROMPT = 4000;
    private static final int MAX_NEGATIVE = 2000;
    private static final int MAX_BYTES = 24 * 1024 * 1024;
    private final File pictures;
    private final Consumer<JSONObject> observer;
    private final SecureRandom random = new SecureRandom();
    private volatile HttpsURLConnection active;
    private volatile boolean cancelled;

    NovelAi(File pictures, Consumer<JSONObject> observer) {
        this.pictures = pictures;
        this.observer = observer;
    }

    void cancel() {
        cancelled = true;
        HttpsURLConnection connection = active;
        if (connection != null) connection.disconnect();
    }

    private static String text(JSONObject body, String field, int max, boolean required) throws Provider.Failure {
        Object raw = body.opt(field);
        if (raw == null) {
            if (required) throw new Provider.Failure("format");
            raw = "";
        }
        if (!(raw instanceof String)) throw new Provider.Failure("format");
        String value = ((String) raw).trim();
        if (value.length() > max || (required && value.isEmpty())) throw new Provider.Failure("format");
        return value;
    }

    static JSONObject payload(JSONObject body, long fallbackSeed) throws Provider.Failure, JSONException {
        String prompt = text(body, "prompt", MAX_PROMPT, true);
        String negative = text(body, "negative", MAX_NEGATIVE, false);
        String model = body.has("model") ? text(body, "model", 120, true) : DEFAULT_MODEL;
        if (!model.matches("[a-zA-Z0-9._:-]{1,120}")) throw new Provider.Failure("format");
        int width = body.optInt("width", 1024);
        int height = body.optInt("height", 1024);
        if (width < 64 || height < 64 || width > 2048 || height > 2048 ||
                width % 64 != 0 || height % 64 != 0 || (long) width * height > 1048576L) {
            throw new Provider.Failure("format");
        }
        int steps = body.optInt("steps", 28);
        if (steps < 1 || steps > 50) throw new Provider.Failure("format");
        double scale = body.optDouble("scale", 5.0);
        if (!Double.isFinite(scale) || scale < 1 || scale > 10) throw new Provider.Failure("format");
        String sampler = body.has("sampler") ? text(body, "sampler", 40, true) : "k_euler_ancestral";
        if (!sampler.matches("[a-z0-9_]{1,40}")) throw new Provider.Failure("format");
        long seed = body.has("seed") ? body.optLong("seed", -1L) : fallbackSeed;
        if (seed < 0 || seed > 4294967295L) throw new Provider.Failure("format");
        boolean v4 = model.startsWith("nai-diffusion-4") || model.startsWith("nai-diffusion-5");

        JSONObject parameters = new JSONObject();
        parameters.put("params_version", v4 ? 4 : 3);
        parameters.put("width", width).put("height", height);
        parameters.put("scale", scale).put("sampler", sampler).put("steps", steps);
        parameters.put("seed", seed).put("n_samples", 1);
        parameters.put("ucPreset", 3).put("qualityToggle", false);
        parameters.put("sm", false).put("sm_dyn", false);
        parameters.put("dynamic_thresholding", false).put("controlnet_strength", 1);
        parameters.put("legacy", false).put("add_original_image", false);
        parameters.put("cfg_rescale", 0).put("noise_schedule", "karras");
        parameters.put("legacy_v3_extend", false).put("uncond_scale", 1);
        parameters.put("negative_prompt", negative).put("prompt", prompt);
        parameters.put("reference_image_multiple", new JSONArray());
        parameters.put("reference_information_extracted_multiple", new JSONArray());
        parameters.put("reference_strength_multiple", new JSONArray());
        parameters.put("extra_noise_seed", seed);
        if (v4) {
            JSONObject positive = new JSONObject()
                    .put("use_coords", false).put("use_order", false);
            positive.put("caption", new JSONObject().put("base_caption", prompt).put("char_captions", new JSONArray()));
            JSONObject negativeCaption = new JSONObject()
                    .put("use_coords", false).put("use_order", false);
            negativeCaption.put("caption", new JSONObject().put("base_caption", negative).put("char_captions", new JSONArray()));
            parameters.put("v4_prompt", positive);
            parameters.put("v4_negative_prompt", negativeCaption);
        }
        return new JSONObject().put("input", prompt).put("model", model)
                .put("action", "generate").put("parameters", parameters);
    }

    long nextSeed() {
        return Integer.toUnsignedLong(random.nextInt());
    }

    JSONObject call(JSONObject body, String key) throws Exception {
        if (key == null) throw new Provider.Failure("novelaiKey");
        final JSONObject request;
        try {
            request = payload(body, nextSeed());
        } catch (Provider.Failure failure) {
            throw failure;
        } catch (Exception malformed) {
            throw new Provider.Failure("format");
        }
        HttpsURLConnection connection = (HttpsURLConnection) new URL(ENDPOINT).openConnection();
        active = connection;
        try {
            if (cancelled) throw new Provider.Failure("cancel");
            Exchange exchange = new Exchange(key, observer, () -> cancelled);
            JSONObject result = exchange.execute(connection, request, "novelaiImage");
            if (cancelled) throw new Provider.Failure("cancel");
            return savePicture(result);
        } finally {
            active = null;
            connection.disconnect();
        }
    }

    private JSONObject savePicture(JSONObject result) throws Exception {
        JSONArray images = result.optJSONArray("images");
        if (images == null || images.length() == 0) throw new Provider.Failure("format");
        JSONObject first = images.optJSONObject(0);
        if (first == null || !(first.opt("image") instanceof String)) throw new Provider.Failure("format");
        String encoded = first.optString("image");
        if (encoded.length() > MAX_BYTES) throw new Provider.Failure("size");
        byte[] bytes = Base64.decode(encoded, Base64.DEFAULT);
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
        String type = options.outMimeType;
        if (type == null || !type.matches("image/(jpeg|png|webp)") || options.outWidth < 1 ||
                options.outHeight < 1 || options.outWidth > 4096 || options.outHeight > 4096) {
            throw new Provider.Failure("picture");
        }
        String id = UUID.randomUUID().toString() + "." + type.substring(6);
        File file = new File(pictures, id);
        try (FileOutputStream stream = new FileOutputStream(file)) {
            stream.write(bytes);
        } catch (IOException error) {
            file.delete();
            throw new Provider.Failure("storage");
        }
        return new JSONObject().put("file", id);
    }
}
