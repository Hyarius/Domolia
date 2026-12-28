package fr.domolia.story;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.cert.Certificate;
import java.util.ArrayList;
import java.util.List;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

/** Run on Android's real JSON / UTF-8 implementation with an entirely local transport fixture. */
public final class ExchangeTest {
    private static final String FAKE = "fake-private-value";
    private static final List<JSONObject> log = new ArrayList<>();

    private static final class Wire extends HttpsURLConnection {
        final String body;
        final boolean stream;
        final int code;
        final ByteArrayOutputStream request = new ByteArrayOutputStream();
        Wire(int code, boolean stream, String body) throws Exception {
            super(new URL("https://example.invalid"));
            this.code = code;
            this.stream = stream;
            this.body = body;
        }
        public void connect() { }
        public void disconnect() { }
        public boolean usingProxy() { return false; }
        public String getCipherSuite() { return null; }
        public Certificate[] getLocalCertificates() { return null; }
        public Certificate[] getServerCertificates() { return null; }
        public OutputStream getOutputStream() { return request; }
        public int getResponseCode() { return code; }
        public InputStream getInputStream() {
            return new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8)) {
                @Override public synchronized int read(byte[] b, int off, int len) {
                    return super.read(b, off, Math.min(3, len));
                }
            };
        }
        public InputStream getErrorStream() { return getInputStream(); }
        public String getHeaderField(String name) {
            if ("Content-Type".equals(name)) return stream ? "text/event-stream; charset=utf-8" : "application/json";
            if ("X-Request-ID".equals(name)) return "fixture-31";
            if ("Set-Cookie".equals(name)) return FAKE;
            return null;
        }
    }

    private static void check(boolean ok) {
        if (!ok) throw new AssertionError("Unexpected transport behavior");
    }

    private static JSONObject run(Wire wire, String op) throws Exception {
        log.clear();
        JSONObject body = new JSONObject().put("stream", true).put("model", "test");
        Exchange exchange = new Exchange(FAKE, log::add, () -> false);
        return exchange.execute(wire, body, op);
    }

    private static void failure(Wire wire, String expected) throws Exception {
        try {
            run(wire, "chat");
            throw new AssertionError("Expected failure");
        } catch (Provider.Failure problem) {
            check(expected.equals(problem.getMessage()));
        }
    }

    public static void main(String[] args) throws Exception {
        String first = ": hello\r\n\r\ndata: {\"choices\":[{\"delta\":{\"content\":\"La forêt\"}}]}\r\n\r\n";
        String last = "data: {\"choices\":[{\"delta\":{\"content\":\" d’été\"},\"finish_reason\":\"stop\"}]}\n\n"
                + "data: {\"choices\":[],\"usage\":{\"total_tokens\":87,\"cost\":0.01}}\n\ndata: [DONE]\n\n";
        Wire wire = new Wire(200, true, first + last);
        JSONObject result = run(wire, "chat");
        check("La forêt d’été".equals(result.getJSONArray("choices").getJSONObject(0)
                .getJSONObject("message").getString("content")));
        check(new JSONObject(wire.request.toString("UTF-8")).getBoolean("stream"));
        check(log.get(log.size()-1).getJSONObject("usage").getInt("total_tokens") == 87);
        check(log.get(log.size()-1).getInt("bytes") == wire.body.getBytes(StandardCharsets.UTF_8).length);
        check(log.toString().contains("fixture-31") && !log.toString().contains(FAKE));
        check(log.toString().contains("receiving"));
        failure(new Wire(200, true, first), "incomplete");
        failure(new Wire(200, true, first+"data: {\"error\":{\"message\":\"transport closed\"}}\n\n"),"upstream");
        check(log.toString().contains("transport closed"));
        failure(new Wire(429, false, "{\"error\":{\"message\":\"Bearer "+FAKE+"\",\"code\":\"quota\"}}"),"http429");
        check(log.toString().contains("quota") && !log.toString().contains(FAKE));
        run(new Wire(200,false,"{\"choices\":[{\"message\":{\"content\":\"done\",\"reasoning\":\"hidden\"}}]}"),"chat");
        check(log.toString().contains("done") && !log.toString().contains("hidden"));
        run(new Wire(200,false,"{\"data\":[{\"b64_json\":\"private-image\"}]}"),"image");
        check(!log.toString().contains("private-image"));
        run(new Wire(200,false,"{\"data\":{\"remaining_usd\":42.28,\"top_up_url\":\"private-link\"}}"),"credits");
        check(!log.toString().contains("private-link"));
        // A terminal stop frame can arrive without a separate [DONE] sentinel.
        JSONObject stopped = run(new Wire(200, false, first + last.replace("data: [DONE]", "")), "chat");
        check("La forêt d’été".equals(Provider.completion(stopped).getString("text")));
        String blocks = "{\"choices\":[{\"message\":{\"content\":[{\"type\":\"text\",\"text\":\"Des \"},"
                + "{\"type\":\"thinking\",\"text\":\"private-thought\"},{\"type\":\"text\",\"text\":\"îles\"}]}}]}";
        check("Des îles".equals(Provider.completion(run(new Wire(200, true, blocks), "chat")).getString("text")));
        check(!log.toString().contains("private-thought"));
        String typed = "data: " + blocks.replace("message", "delta") + "\n\ndata: [DONE]\n\n";
        check("Des îles".equals(Provider.completion(run(new Wire(200,true,typed), "chat")).getString("text")));
        check(!log.toString().contains("private-thought"));
        for (String reason : new String[]{"length", "content_filter", "stop"}) {
            try {
                Provider.completion(run(new Wire(200,true,"data: {\"choices\":[{\"finish_reason\":\"" + reason
                        + "\",\"delta\":{}}]}\n\ndata: [DONE]\n\n"), "chat"));
                throw new AssertionError("Expected failure");
            } catch (Provider.Failure problem) {
                String expected = reason.equals("stop") ? "empty" : reason.equals("length") ? "length" : "filtered";
                check(expected.equals(problem.getMessage()));
            }
        }
        Wire models = new Wire(200, false, "{\"data\":[{\"id\":\"writer\",\"modality\":\"text\"},"
                + "{\"id\":\"offline\",\"available\":false},{\"id\":\"video\",\"modality\":\"video\"}]}");
        JSONObject texts = Provider.catalog(run(models, "textModels"), false);
        check("GET".equals(models.getRequestMethod()) && models.request.size() == 0);
        check("[\"writer\"]".equals(texts.getJSONArray("ids").toString()));
        Wire images = new Wire(200, false, "{\"models\":[{\"id\":\"paint\",\"operations\":[\"edit\",\"generate\"]},"
                + "{\"id\":\"edit-only\",\"operations\":[\"edit\"]},{\"id\":\"bad name\"}]}");
        JSONObject pictures = Provider.catalog(run(images, "imageModels"), true);
        check("GET".equals(images.getRequestMethod()) && images.request.size() == 0);
        check("[\"paint\"]".equals(pictures.getJSONArray("ids").toString()));
        JSONObject nai = NovelAi.payload(new JSONObject().put("prompt", "A quiet harbor.")
                .put("model", "nai-diffusion-5-full").put("negative", "lowres").put("seed", 42), 7);
        check("nai-diffusion-5-full".equals(nai.getString("model")));
        check("generate".equals(nai.getString("action")));
        check("A quiet harbor.".equals(nai.getString("input")));
        JSONObject naiParams = nai.getJSONObject("parameters");
        check(naiParams.getInt("params_version") == 4 && naiParams.getInt("width") == 1024
                && naiParams.getInt("height") == 1024 && naiParams.getLong("seed") == 42
                && "lowres".equals(naiParams.getString("negative_prompt"))
                && "A quiet harbor.".equals(naiParams.getJSONObject("v4_prompt")
                        .getJSONObject("caption").getString("base_caption"))
                && "lowres".equals(naiParams.getJSONObject("v4_negative_prompt")
                        .getJSONObject("caption").getString("base_caption")));
        JSONObject nai3 = NovelAi.payload(new JSONObject().put("prompt", "x")
                .put("model", "nai-diffusion-3").put("seed", 1), 2);
        check(nai3.getJSONObject("parameters").getInt("params_version") == 3
                && !nai3.getJSONObject("parameters").has("v4_prompt"));
        boolean rejected = false;
        try { NovelAi.payload(new JSONObject().put("prompt", "x").put("width", 100), 1); }
        catch (Provider.Failure invalid) { rejected = true; }
        check(rejected);
        failure(new Wire(401, false, "{\"message\":\"bad pst-secret-novelai\"}"), "http401");
        check(!log.toString().contains("pst-secret-novelai"));
        System.out.println("ANDROID_EXCHANGE_TESTS_PASSED");
    }
}
