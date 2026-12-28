package fr.domolia.story;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** Only the ciphertext and randomized IV are written to preferences. */
final class Vault {
    private static final String DEFAULT_PREFERENCES = "access";
    private static final String DEFAULT_ALIAS = "domolia.provider.v1";
    private final SharedPreferences preferences;
    private final String alias;

    Vault(Context context) {
        this(context, DEFAULT_PREFERENCES, DEFAULT_ALIAS);
    }

    Vault(Context context, String preferencesName, String alias) {
        this.preferences = context.getSharedPreferences(preferencesName, Context.MODE_PRIVATE);
        this.alias = alias;
    }

    boolean exists() { return preferences.contains("secret"); }

    private KeyStore store() throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        return keys;
    }

    synchronized void save(String value) throws Exception {
        SecretKey key = (SecretKey) store().getKey(alias, null);
        if (key == null) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(alias,
                    KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256).build());
            key = generator.generateKey();
        }
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key);
        byte[] ciphertext = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
        if (!preferences.edit().putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
                .putString("secret", Base64.encodeToString(ciphertext, Base64.NO_WRAP)).commit()) {
            throw new IOException();
        }
    }

    synchronized String read() throws Exception {
        if (!exists()) return null;
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, store().getKey(alias, null),
                new GCMParameterSpec(128, Base64.decode(preferences.getString("iv", ""), Base64.DEFAULT)));
        return new String(cipher.doFinal(Base64.decode(preferences.getString("secret", ""), Base64.DEFAULT)),
                StandardCharsets.UTF_8);
    }

    synchronized void clear() throws Exception {
        if (!preferences.edit().clear().commit()) throw new IOException();
        store().deleteEntry(alias);
    }
}
