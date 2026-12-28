package fr.domolia.story;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

/** Per-call telemetry for the private message channel only. Never copy request headers. */
final class Exchange {
    private static final int CAP = 65536;
    private static final int MB = 1024 * 1024;
    private final String key;
    private final Consumer<JSONObject> observer;
    private final BooleanSupplier cancelled;
    private final long start = System.nanoTime();
    private long progressTime;
    private int received;
    private int frames;
    private boolean startedText;
    private final StringBuilder content = new StringBuilder();

    Exchange(String key, Consumer<JSONObject> observer, BooleanSupplier cancelled) {
        this.key = key;
        this.observer = observer;
        this.cancelled = cancelled;
    }

    private void emit(String stage, JSONObject event) {
        try {
            event.put("stage", stage).put("bytes", received).put("frames", frames)
                    .put("nativeMs", (System.nanoTime() - start) / 1000000);
            observer.accept(event);
        } catch (Exception ignored) {
            // Diagnostics must not prevent a request from completing.
        }
    }

    private String safe(String value) {
        String text = value.replace(key, "[masqué]")
                .replaceAll("(?i)\\bBearer\\s+[^\\s\"',}]+", "Bearer [masqué]")
                .replaceAll("(?i)\\b(?:ou|sk|pst)-[a-z0-9._-]{6,}", "[masqué]");
        if (text.length() <= CAP) return text;
        return text.substring(0, CAP) + "… [tronqué]";
    }

    // Some compatible hosts deliver typed text blocks instead of one string.
    // Do not stringify the array: it can also contain reasoning and other private fields.
    static String visibleText(JSONObject message) {
        Object value = message.opt("content");
        if (value instanceof String) return (String) value;
        if (!(value instanceof JSONArray)) return "";
        JSONArray parts = (JSONArray) value;
        StringBuilder text = new StringBuilder();
        for (int i = 0; i < parts.length(); i++) {
            JSONObject part = parts.optJSONObject(i);
            if (part == null || !(part.opt("text") instanceof String)) continue;
            String type = part.optString("type");
            if ("text".equals(type) || "output_text".equals(type)) text.append(part.optString("text"));
        }
        return text.toString();
    }

    private void response(JSONObject packet) throws Exception {
        JSONObject details = new JSONObject();
        JSONObject usage = packet.optJSONObject("usage");
        if (usage != null) {
            JSONObject counts = new JSONObject();
            for (String field : new String[]{"prompt_tokens","completion_tokens","total_tokens","cost"}) {
                if (usage.opt(field) instanceof Number) counts.put(field, usage.opt(field));
            }
            details.put("usage", counts);
        }
        if (packet.has("model")) details.put("model", safe(packet.optString("model")));
        if (packet.has("id")) details.put("id", safe(packet.optString("id")));
        JSONObject failure = packet.optJSONObject("error");
        if (failure != null) {
            for (String field : new String[]{"message","type","code","param"}) {
                if (!failure.isNull(field)) details.put(field, safe(failure.optString(field)));
            }
        }
        JSONArray choices = packet.optJSONArray("choices");
        if (choices != null && choices.length() > 0) {
            JSONObject choice = choices.optJSONObject(0);
            if (choice != null) {
                if (!choice.isNull("finish_reason")) details.put("finish_reason",safe(choice.optString("finish_reason")));
                JSONObject message = choice.optJSONObject("message");
                if (message != null && !message.isNull("content")) details.put("text",safe(visibleText(message)));
            }
        }
        emit("decode", details);
    }

    JSONObject execute(HttpsURLConnection connection, JSONObject body, String command) throws Exception {
        boolean novelAi = command.equals("novelaiImage");
        boolean image = command.equals("image") || novelAi;
        boolean catalog = command.equals("textModels") || command.equals("imageModels");
        boolean check = command.equals("credits") || catalog;
        boolean stream = command.equals("chat") && body.optBoolean("stream", false);
        connection.setConnectTimeout(catalog ? 8000 : 20000);
        connection.setReadTimeout(catalog ? 12000 : image ? 260000 : 125000);
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        connection.setRequestProperty("Authorization", "Bearer " + key);
        connection.setRequestProperty("Accept", stream ? "text/event-stream, application/json" : "application/json");
        byte[] bytes = null;
        if (!check) {
            if (image && !novelAi) body.put("n", 1).put("response_format", "b64_json");
            bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            if (bytes.length > 512 * 1024) throw new Provider.Failure("size");
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            connection.setFixedLengthStreamingMode(bytes.length);
            connection.setDoOutput(true);
        }
        emit("connect", new JSONObject().put("sentBytes", bytes == null ? 0 : bytes.length));
        if (cancelled.getAsBoolean()) throw new Provider.Failure("cancel");
        if (bytes != null) {
            try (OutputStream out = connection.getOutputStream()) {
                emit("upload", new JSONObject());
                out.write(bytes);
            }
        } else connection.connect();
        emit("waiting", new JSONObject());
        int code = connection.getResponseCode();
        JSONObject headers = new JSONObject().put("status", code);
        for (String name : new String[]{"X-Request-ID","X-OU-Model","X-OU-Provider","X-OU-Latency-Ms",
                "X-OU-Attempts","Retry-After","Content-Type"}) {
            String value = connection.getHeaderField(name);
            if (value != null && value.length() < 256) headers.put(name, safe(value));
        }
        emit("headers", headers);
        if (code < 200 || code >= 300) {
            try (InputStream error = connection.getErrorStream()) {
                if (error != null) {
                    String raw = readText(error, 32768, true);
                    try {
                        JSONObject parsed = new JSONObject(raw);
                        if (parsed.optJSONObject("error") != null) response(parsed);
                        else emit("decode", new JSONObject().put("message", safe(raw)));
                    } catch (org.json.JSONException invalid) {
                        emit("decode", new JSONObject().put("message", safe(raw)));
                    }
                }
            } catch (Exception ignored) { /* Always retain the HTTP status. */ }
            throw new Provider.Failure("http" + code);
        }
        try (BufferedInputStream input = new BufferedInputStream(connection.getInputStream())) {
            String mime = headers.optString("Content-Type").toLowerCase(Locale.ROOT);
            if (stream) {
                // A proxy can strip the SSE MIME type or return an ordinary JSON completion.
                input.mark(1024);
                int first = -1;
                for (int i = 0; i < 512; i++) {
                    first = input.read();
                    if (first < 0 || !Character.isWhitespace(first)) break;
                }
                input.reset();
                if (first != '{' && (mime.contains("text/event-stream") || first == ':' ||
                        first == 'd' || first == 'e')) return readStream(input);
            }
            String raw = readText(input, image ? 16 * MB : MB, false);
            JSONObject result;
            try { result = new JSONObject(raw); }
            catch (org.json.JSONException malformed) {
                if (!image) emit("decode", new JSONObject().put("message", safe(raw)));
                throw malformed;
            }
            response(result);
            if (result.has("error") && !result.isNull("error")) throw new Provider.Failure("upstream");
            return result;
        }
    }

    private String readText(InputStream input, int limit, boolean truncate) throws Exception {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] bytes = new byte[16384];
        for (int n; (n = input.read(bytes)) != -1;) {
            if (cancelled.getAsBoolean()) throw new Provider.Failure("cancel");
            received += n;
            if (received > limit && !truncate) throw new Provider.Failure("size");
            buffer.write(bytes, 0, Math.min(n, limit - buffer.size()));
            progress(false, false);
            if (received >= limit && truncate) break;
        }
        return buffer.toString("UTF-8");
    }

    private void progress(boolean streaming, boolean force) throws Exception {
        long now = System.nanoTime();
        boolean first = streaming && !startedText && content.length() > 0;
        if (!force && !first && now - progressTime < 350000000L) return;
        progressTime = now;
        JSONObject event = new JSONObject();
        if (streaming && content.length() > 0) {
            startedText = true;
            event.put("chars", content.length()).put("text", safe(content.toString()));
        }
        emit("receiving", event);
    }

    private JSONObject readStream(InputStream input) throws Exception {
        // Count actual UTF-8 bytes before decoding, including keep-alives. Cap pathological lines.
        InputStream counted = new FilterInputStream(input) {
            @Override public int read(byte[] b, int off, int len) throws IOException {
                int n = super.read(b, off, len);
                if (n > 0) {
                    received += n;
                    if (received > 4 * MB) throw new IOException("Stream limit");
                }
                return n;
            }
        };
        BufferedReader reader = new BufferedReader(new InputStreamReader(counted, StandardCharsets.UTF_8));
        JSONObject merged = new JSONObject();
        String finish = null;
        boolean done = false;
        try {
            for (String line; (line = reader.readLine()) != null;) {
                if (cancelled.getAsBoolean()) throw new Provider.Failure("cancel");
                if (!line.startsWith("data:")) { progress(true, false); continue; }
                String data = line.substring(5).trim();
                if (data.isEmpty()) continue;
                if ("[DONE]".equals(data)) { done = true; break; }
                frames++;
                JSONObject frame = new JSONObject(data);
                if (frame.has("error") && !frame.isNull("error")) {
                    response(frame);
                    throw new Provider.Failure("upstream");
                }
                for (String field : new String[]{"id","model","usage"}) {
                    if (!frame.isNull(field)) merged.put(field, frame.opt(field));
                }
                JSONArray choices = frame.optJSONArray("choices");
                JSONObject choice = choices == null ? null : choices.optJSONObject(0);
                if (choice != null) {
                    if (!choice.isNull("finish_reason")) finish = choice.optString("finish_reason");
                    JSONObject delta = choice.optJSONObject("delta");
                    if (delta != null) content.append(visibleText(delta));
                    else if (content.length() == 0 && choice.optJSONObject("message") != null)
                        content.append(visibleText(choice.optJSONObject("message")));
                }
                if (content.length() > MB) throw new Provider.Failure("size");
                progress(true, false);
            }
        } finally {
            progress(true, true);
        }
        if (!done && !"stop".equals(finish) && !"length".equals(finish))
            throw new Provider.Failure("incomplete");
        JSONObject message = new JSONObject().put("content", content.toString());
        JSONObject choice = new JSONObject().put("message", message).put("finish_reason", finish);
        merged.put("choices", new JSONArray().put(choice));
        response(merged);
        return merged;
    }
}
