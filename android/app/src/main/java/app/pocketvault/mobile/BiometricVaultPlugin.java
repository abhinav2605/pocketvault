package app.pocketvault.mobile;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyPermanentlyInvalidatedException;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Enumeration;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

@CapacitorPlugin(name = "BiometricVault")
public class BiometricVaultPlugin extends Plugin {
    private static final int AUTHENTICATORS = BiometricManager.Authenticators.BIOMETRIC_STRONG;
    private PluginCall activeCall;
    private BiometricPrompt activePrompt;
    private byte[] activeMaterial;
    private String activeEnrollmentAlias;

    private SharedPreferences storage() {
        return getContext().getSharedPreferences("pocket_vault_biometric", Context.MODE_PRIVATE);
    }

    private KeyStore keyStore() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        return store;
    }

    private String digest(String value) throws Exception {
        byte[] bytes = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        StringBuilder result = new StringBuilder();
        for (byte valueByte : bytes) result.append(String.format(java.util.Locale.ROOT, "%02x", valueByte & 0xff));
        return result.toString();
    }

    private String prefix(String scope) throws Exception {
        if (scope == null || scope.length() < 1 || scope.length() > 512) throw new IllegalArgumentException();
        return "pv.biometric." + digest(scope) + ".";
    }

    private String alias(String scope, String context) throws Exception {
        if (context == null || context.length() < 1 || context.length() > 128) throw new IllegalArgumentException();
        return prefix(scope) + digest(context);
    }

    private void deleteAlias(String alias) throws Exception {
        keyStore().deleteEntry(alias);
        if (!storage().edit().remove(alias).commit()) throw new IllegalStateException();
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        int status = BiometricManager.from(getContext()).canAuthenticate(AUTHENTICATORS);
        JSObject result = new JSObject();
        result.put("available", status == BiometricManager.BIOMETRIC_SUCCESS);
        result.put("status", status);
        call.resolve(result);
    }

    @PluginMethod
    public void hasVaultKey(PluginCall call) {
        try {
            String alias = alias(call.getString("scope"), call.getString("context"));
            JSObject result = new JSObject();
            result.put("enrolled", storage().contains(alias) && keyStore().containsAlias(alias));
            call.resolve(result);
        } catch (Exception exception) {
            call.reject("Unable to check biometric enrollment.", "UNAVAILABLE");
        }
    }

    @PluginMethod
    public void removeVaultKeys(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                String prefix = prefix(call.getString("scope"));
                if (activeCall != null) {
                    call.reject("A biometric operation is in progress.", "BUSY");
                    return;
                }
                KeyStore store = keyStore();
                Enumeration<String> aliases = store.aliases();
                while (aliases.hasMoreElements()) {
                    String alias = aliases.nextElement();
                    if (alias.startsWith(prefix)) store.deleteEntry(alias);
                }
                SharedPreferences.Editor editor = storage().edit();
                for (String savedAlias : storage().getAll().keySet()) {
                    if (savedAlias.startsWith(prefix)) editor.remove(savedAlias);
                }
                if (!editor.commit()) throw new IllegalStateException();
                call.resolve();
            } catch (Exception exception) {
                call.reject("Unable to remove biometric enrollment.", "UNAVAILABLE");
            }
        });
    }

    @PluginMethod
    public void storeVaultKey(PluginCall call) {
        getActivity().runOnUiThread(() -> prepare(call, true));
    }

    @PluginMethod
    public void getVaultKey(PluginCall call) {
        getActivity().runOnUiThread(() -> prepare(call, false));
    }

    private void prepare(PluginCall call, boolean enrolling) {
        if (activeCall != null) {
            call.reject("A biometric operation is in progress.", "BUSY");
            return;
        }
        if (BiometricManager.from(getContext()).canAuthenticate(AUTHENTICATORS) != BiometricManager.BIOMETRIC_SUCCESS) {
            call.reject("A strong biometric must be enrolled in Android settings.", "UNAVAILABLE");
            return;
        }
        String keyAlias = null;
        byte[] material = null;
        try {
            String scope = call.getString("scope");
            String context = call.getString("context");
            keyAlias = alias(scope, context);
            KeyStore store = keyStore();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            if (enrolling) {
                material = Base64.decode(call.getString("key", ""), Base64.NO_WRAP);
                if (material.length != 32) throw new IllegalArgumentException();
                if (store.containsAlias(keyAlias)) {
                    Arrays.fill(material, (byte) 0);
                    call.reject("Disable existing enrollment before enrolling again.", "ALREADY_ENROLLED");
                    return;
                }
                KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
                KeyGenParameterSpec.Builder parameters = new KeyGenParameterSpec.Builder(
                    keyAlias, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .setUserAuthenticationRequired(true)
                    .setInvalidatedByBiometricEnrollment(true);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    parameters.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG);
                } else {
                    parameters.setUserAuthenticationValidityDurationSeconds(-1);
                }
                generator.init(parameters.build());
                cipher.init(Cipher.ENCRYPT_MODE, generator.generateKey());
            } else {
                String saved = storage().getString(keyAlias, null);
                if (saved == null || !store.containsAlias(keyAlias)) {
                    call.reject("Use your master password and enroll biometrics for this vault.", "NOT_ENROLLED");
                    return;
                }
                JSONObject wrapped = new JSONObject(saved);
                byte[] iv = Base64.decode(wrapped.getString("iv"), Base64.NO_WRAP);
                material = Base64.decode(wrapped.getString("ciphertext"), Base64.NO_WRAP);
                if (iv.length != 12 || material.length != 48) throw new IllegalArgumentException();
                SecretKey key = (SecretKey) store.getKey(keyAlias, null);
                cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, iv));
            }
            cipher.updateAAD((scope + "\n" + context).getBytes(StandardCharsets.UTF_8));
            showPrompt(call, cipher, material, keyAlias, enrolling);
        } catch (KeyPermanentlyInvalidatedException exception) {
            if (activeCall == call) finish();
            if (material != null) Arrays.fill(material, (byte) 0);
            try { if (keyAlias != null) deleteAlias(keyAlias); } catch (Exception ignored) { }
            call.reject("Biometrics changed. Unlock with your master password and enroll again.", "KEY_INVALIDATED");
        } catch (Exception exception) {
            if (activeCall == call) finish();
            if (material != null) Arrays.fill(material, (byte) 0);
            if (enrolling && keyAlias != null) {
                try { deleteAlias(keyAlias); } catch (Exception ignored) { }
            }
            call.reject("Unable to access the protected vault key. Use your master password.", "UNAVAILABLE");
        }
    }

    private void showPrompt(PluginCall call, Cipher cipher, byte[] material, String alias, boolean enrolling) {
        activeCall = call;
        activeMaterial = material;
        activeEnrollmentAlias = enrolling ? alias : null;
        activePrompt = new BiometricPrompt(getActivity(), ContextCompat.getMainExecutor(getContext()),
            new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationError(int errorCode, @NonNull CharSequence errorText) {
                    if (activeCall != call) return;
                    if (enrolling) {
                        try { deleteAlias(alias); } catch (Exception ignored) { }
                    }
                    finish();
                    call.reject("Biometric unlock was cancelled or unavailable. Use your master password.", "AUTHENTICATION_FAILED");
                }

                @Override
                public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                    if (activeCall != call) return;
                    byte[] output = null;
                    try {
                        BiometricPrompt.CryptoObject cryptoObject = result.getCryptoObject();
                        Cipher authorized = cryptoObject == null ? null : cryptoObject.getCipher();
                        if (authorized == null) throw new IllegalStateException();
                        output = authorized.doFinal(material);
                        JSObject response = new JSObject();
                        if (enrolling) {
                            JSONObject wrapped = new JSONObject();
                            wrapped.put("iv", Base64.encodeToString(authorized.getIV(), Base64.NO_WRAP));
                            wrapped.put("ciphertext", Base64.encodeToString(output, Base64.NO_WRAP));
                            if (!storage().edit().putString(alias, wrapped.toString()).commit()) throw new IllegalStateException();
                        } else {
                            if (output.length != 32) throw new IllegalStateException();
                            response.put("key", Base64.encodeToString(output, Base64.NO_WRAP));
                        }
                        finish();
                        call.resolve(response);
                    } catch (Exception exception) {
                        if (enrolling) {
                            try { deleteAlias(alias); } catch (Exception ignored) { }
                        }
                        finish();
                        call.reject("The protected vault key could not be opened. Use your master password.", "UNAVAILABLE");
                    } finally {
                        if (output != null) Arrays.fill(output, (byte) 0);
                    }
                }
            });
        BiometricPrompt.PromptInfo promptInfo = new BiometricPrompt.PromptInfo.Builder()
            .setTitle(enrolling ? "Enable Pocket Vault biometrics" : "Unlock Pocket Vault")
            .setSubtitle("Authenticate to access this device's protected vault key")
            .setAllowedAuthenticators(AUTHENTICATORS)
            .setNegativeButtonText("Use master password")
            .setConfirmationRequired(true)
            .build();
        activePrompt.authenticate(promptInfo, new BiometricPrompt.CryptoObject(cipher));
    }

    private void finish() {
        if (activeMaterial != null) Arrays.fill(activeMaterial, (byte) 0);
        activeMaterial = null;
        activeCall = null;
        activePrompt = null;
        activeEnrollmentAlias = null;
    }

    private void cancelActive() {
        PluginCall call = activeCall;
        BiometricPrompt prompt = activePrompt;
        String enrollmentAlias = activeEnrollmentAlias;
        finish();
        if (prompt != null) prompt.cancelAuthentication();
        if (enrollmentAlias != null) {
            try { deleteAlias(enrollmentAlias); } catch (Exception ignored) { }
        }
        if (call != null) call.reject("Biometric operation cancelled.", "AUTHENTICATION_FAILED");
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        getActivity().runOnUiThread(() -> { cancelActive(); call.resolve(); });
    }

    @Override
    protected void handleOnDestroy() {
        getActivity().runOnUiThread(this::cancelActive);
        super.handleOnDestroy();
    }
}