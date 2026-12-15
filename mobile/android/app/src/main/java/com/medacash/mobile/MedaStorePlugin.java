package com.medacash.mobile;

import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.util.Base64;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Fichiers de MedaCash (réglages, utilisateurs, licence, catalogue, bases de
 * la caisse) dans l'espace privé de l'appli. Le code commun lit et écrit ses
 * fichiers comme sous Windows ; la partie « fichiers » de l'appli les charge
 * tous au démarrage (loadAll) puis enregistre chaque modification ici.
 *
 * Écritures sur un seul fil, dans l'ordre, et atomiques (fichier temporaire
 * puis renommage) : un arrêt brutal ne laisse jamais un fichier à moitié écrit.
 */
@CapacitorPlugin(name = "MedaStore")
public class MedaStorePlugin extends Plugin {

    private final ExecutorService writer = Executors.newSingleThreadExecutor();

    private File root() {
        File r = new File(getContext().getFilesDir(), "medacash");
        if (!r.exists()) r.mkdirs();
        return r;
    }

    /** Chemin relatif sûr (pas de « .. », pas de chemin absolu). */
    private File resolve(String rel) throws IOException {
        File f = new File(root(), rel).getCanonicalFile();
        if (!f.getPath().startsWith(root().getCanonicalPath() + File.separator)) throw new IOException("Chemin refusé : " + rel);
        return f;
    }

    @PluginMethod
    public void loadAll(PluginCall call) {
        writer.execute(() -> {
            JSArray files = new JSArray();
            try {
                String base = root().getCanonicalPath();
                walk(root(), base, files);
                JSObject r = new JSObject();
                r.put("files", files);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Lecture des fichiers impossible : " + e.getMessage());
            }
        });
    }

    private void walk(File dir, String base, JSArray out) throws IOException {
        File[] list = dir.listFiles();
        if (list == null) return;
        for (File f : list) {
            if (f.isDirectory()) {
                walk(f, base, out);
            } else if (!f.getName().endsWith(".tmp")) {
                byte[] data = new byte[(int) f.length()];
                try (FileInputStream in = new FileInputStream(f)) {
                    int off = 0;
                    while (off < data.length) {
                        int n = in.read(data, off, data.length - off);
                        if (n < 0) break;
                        off += n;
                    }
                }
                JSObject o = new JSObject();
                o.put("path", f.getCanonicalPath().substring(base.length() + 1).replace(File.separatorChar, '/'));
                o.put("data", Base64.encodeToString(data, Base64.NO_WRAP));
                out.put(o);
            }
        }
    }

    @PluginMethod
    public void write(PluginCall call) {
        String rel = call.getString("path", "");
        String data = call.getString("data", "");
        writer.execute(() -> {
            try {
                File f = resolve(rel);
                File parent = f.getParentFile();
                if (parent != null && !parent.exists()) parent.mkdirs();
                File tmp = new File(f.getPath() + ".tmp");
                try (FileOutputStream out = new FileOutputStream(tmp)) {
                    out.write(Base64.decode(data, Base64.NO_WRAP));
                    out.getFD().sync();
                }
                if (!tmp.renameTo(f)) {
                    f.delete();
                    if (!tmp.renameTo(f)) throw new IOException("renommage impossible");
                }
                call.resolve();
            } catch (Exception e) {
                call.reject("Écriture impossible (" + rel + ") : " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String rel = call.getString("path", "");
        writer.execute(() -> {
            try {
                File f = resolve(rel);
                if (f.isDirectory()) deleteTree(f);
                else f.delete();
                call.resolve();
            } catch (Exception e) {
                call.reject("Suppression impossible (" + rel + ") : " + e.getMessage());
            }
        });
    }

    /**
     * Partage d'un fichier (rapport d'assistance…) par les applis de
     * l'appareil : WhatsApp, e-mail, Drive… Le fichier est copié dans le
     * cache (dossier déclaré dans file_paths.xml) puis proposé au choix.
     * Passe par le fil des écritures : les enregistrements en cours sont finis.
     */
    @PluginMethod
    public void share(PluginCall call) {
        String rel = call.getString("path", "");
        String mime = call.getString("mime", "text/plain");
        String title = call.getString("title", "MedaCash");
        String text = call.getString("text", "");
        writer.execute(() -> {
            try {
                File f = resolve(rel);
                if (!f.isFile()) throw new IOException("fichier introuvable");
                File dir = new File(getContext().getCacheDir(), "partage");
                if (!dir.exists()) dir.mkdirs();
                File out = new File(dir, f.getName());
                try (FileInputStream in = new FileInputStream(f); FileOutputStream o = new FileOutputStream(out)) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) o.write(buf, 0, n);
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", out);
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType(mime);
                send.putExtra(Intent.EXTRA_STREAM, uri);
                send.putExtra(Intent.EXTRA_SUBJECT, title);
                if (!text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
                send.setClipData(ClipData.newRawUri(title, uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(send, title);
                chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().runOnUiThread(() -> {
                    try {
                        getActivity().startActivity(chooser);
                        call.resolve();
                    } catch (Exception e) {
                        call.reject("Partage impossible : " + e.getMessage());
                    }
                });
            } catch (Exception e) {
                call.reject("Partage impossible (" + rel + ") : " + e.getMessage());
            }
        });
    }

    private void deleteTree(File f) {
        File[] list = f.listFiles();
        if (list != null) for (File c : list) deleteTree(c);
        f.delete();
    }
}
