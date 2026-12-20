package fr.domolia.story;

import android.content.ContentResolver;
import android.content.Intent;
import android.graphics.BitmapFactory;
import android.net.Uri;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;
import org.json.JSONArray;
import org.json.JSONObject;

/** The system picker grants access to one selected document. Credentials never enter the archive. */
final class Documents {
    static final int REQUEST = 41;
    static final String PICTURE = "[0-9a-f-]{36}[.](png|jpeg|webp)";
    private static final int MB = 1024 * 1024;
    private static final int MAX_ARCHIVE = 256 * MB;
    private static final int MAX_JSON = 12 * MB;
    final String id;
    private final String operation;
    private final JSONObject request;
    private final File pictures;

    Documents(String id, String operation, JSONObject request, File pictures) {
        this.id = id;
        this.operation = operation;
        this.request = request;
        this.pictures = pictures;
    }

    private boolean trace() { return "traceOut".equals(operation); }
    private boolean book() { return operation.startsWith("book"); }
    boolean writing() { return trace() || "export".equals(operation) || "bookOut".equals(operation); }

    Intent intent() {
        Intent picker = new Intent(writing() ? Intent.ACTION_CREATE_DOCUMENT : Intent.ACTION_OPEN_DOCUMENT);
        picker.addCategory(Intent.CATEGORY_OPENABLE);
        picker.setType(writing() ? (book() || trace() ? "application/json" : "application/zip") : "*/*");
        if (writing()) picker.putExtra(Intent.EXTRA_TITLE, trace() ? "Domolia-journal-IA.json" : book() ? "Livre.domolia.json" : "Domolia.zip");
        return picker;
    }

    JSONObject transfer(ContentResolver resolver, Uri uri) throws Exception {
        if (!"content".equals(uri.getScheme())) throw new IOException();
        if (writing()) {
            try (OutputStream out = resolver.openOutputStream(uri, "wt")) {
                if (out == null) throw new IOException();
                if (book() || trace()) out.write(request.getJSONObject("document").toString(2).getBytes(StandardCharsets.UTF_8));
                else exportLibrary(out);
                return new JSONObject();
            }
        }
        try (InputStream input = resolver.openInputStream(uri)) {
            if (input == null) throw new IOException();
            if (book()) return new JSONObject().put("document", readJson(input, MB));
            return importLibrary(input);
        }
    }

    private static JSONObject readJson(InputStream in, int limit) throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        copy(in, bytes, limit);
        return new JSONObject(bytes.toString("UTF-8"));
    }

    private static int copy(InputStream input, OutputStream output, int limit) throws IOException {
        int total = 0;
        byte[] buffer = new byte[16384];
        for (int n; (n = input.read(buffer)) != -1;) {
            total += n;
            if (total > limit) throw new IOException();
            output.write(buffer, 0, n);
        }
        return total;
    }

    private static Set<String> files(JSONObject library, Map<String, File> replace) throws Exception {
        if (library.getInt("version") != 1) throw new IOException();
        Set<String> names = new LinkedHashSet<>();
        JSONArray runs = library.getJSONArray("runs");
        for (int i = 0; i < runs.length(); i++) {
            JSONArray scenes = runs.getJSONObject(i).getJSONArray("scenes");
            for (int j = 0; j < scenes.length(); j++) {
                JSONArray list = scenes.getJSONObject(j).getJSONArray("pictures");
                for (int k = 0; k < list.length(); k++) {
                    JSONObject picture = list.getJSONObject(k);
                    String name = picture.getString("file");
                    if (!name.matches(PICTURE) || !names.add(name)) throw new IOException();
                    if (replace != null) picture.put("file", replace.get(name).getName());
                }
            }
        }
        return names;
    }

    private void exportLibrary(OutputStream out) throws Exception {
        JSONObject library = request.getJSONObject("library");
        byte[] bytes = library.toString().getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_JSON) throw new IOException();
        int remaining = MAX_ARCHIVE;
        Set<String> names = files(library, null);
        for (String name : names) {
            File source = new File(pictures, name);
            if (!source.isFile() || source.length() > remaining) throw new IOException();
            remaining -= (int)source.length();
        }
        try (ZipOutputStream zip = new ZipOutputStream(out)) {
            zip.putNextEntry(new ZipEntry("library.json"));
            zip.write(bytes);
            zip.closeEntry();
            for (String name : names) {
                zip.putNextEntry(new ZipEntry("pictures/" + name));
                try (FileInputStream file = new FileInputStream(new File(pictures, name))) {
                    copy(file, zip, 16 * MB);
                }
                zip.closeEntry();
            }
        }
    }

    private JSONObject importLibrary(InputStream input) throws Exception {
        Map<String, File> staged = new HashMap<>();
        try (ZipInputStream zip = new ZipInputStream(input)) {
            ZipEntry entry = zip.getNextEntry();
            if (entry == null || !"library.json".equals(entry.getName())) throw new IOException();
            JSONObject library = readJson(zip, MAX_JSON);
            Set<String> expected = files(library, null);
            int remaining = MAX_ARCHIVE;
            while ((entry = zip.getNextEntry()) != null) {
                String path = entry.getName();
                if (!path.startsWith("pictures/") || !expected.remove(path.substring(9))) throw new IOException();
                String name = path.substring(9);
                String extension = name.substring(37);
                File destination = new File(pictures, UUID.randomUUID().toString() + "." + extension);
                staged.put(name, destination);
                try (FileOutputStream stream = new FileOutputStream(destination)) {
                    remaining -= copy(zip, stream, Math.min(16 * MB, remaining));
                }
                BitmapFactory.Options options = new BitmapFactory.Options();
                options.inJustDecodeBounds = true;
                BitmapFactory.decodeFile(destination.getAbsolutePath(), options);
                if (!("image/" + extension).equals(options.outMimeType) || options.outWidth < 1 ||
                        options.outHeight < 1 || options.outHeight > 4096 || options.outWidth > 4096) {
                    throw new IOException();
                }
            }
            if (!expected.isEmpty()) throw new IOException();
            files(library, staged);
            return new JSONObject().put("library", library);
        } catch (Exception problem) {
            for (File file : staged.values()) file.delete();
            throw problem;
        }
    }
}
