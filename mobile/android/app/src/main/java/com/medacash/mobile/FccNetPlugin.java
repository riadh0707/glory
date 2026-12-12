package com.medacash.mobile;

import android.annotation.SuppressLint;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.NoRouteToHostException;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.security.cert.X509Certificate;
import java.util.Collections;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLException;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * Réseau local pour la machine Glory, utilisé par la partie « logiciel » de
 * MedaCash mobile (même code que sous Windows) :
 *  - httpRequest : envoi des commandes SOAP. Le certificat auto-signé de la
 *    machine est accepté seulement quand le réglage « Exiger un certificat
 *    HTTPS valide » est décoché (insecure=true), comme sous Windows ;
 *  - tcpListen / tcpCloseServer / tcpDestroy : écoute des événements que la
 *    machine envoie (comptage en direct, pannes, signal de présence) ;
 *  - tcpProbe : test de liaison quand la machine ne répond plus ;
 *  - deviceInfo : identifiant de l'appareil (licence) et adresses IP locales.
 *
 * Les erreurs reprennent les messages de Node (« connect ETIMEDOUT … ») pour
 * que le code commun les reconnaisse (machine injoignable, message clair).
 */
@CapacitorPlugin(name = "FccNet")
public class FccNetPlugin extends Plugin {

    /** Une commande Vente peut attendre le client plusieurs minutes : jamais sur un seul fil. */
    private final ExecutorService pool = Executors.newCachedThreadPool();

    private ServerSocket server;
    private final Map<Integer, Socket> sockets = new ConcurrentHashMap<>();
    private final AtomicInteger nextId = new AtomicInteger(1);

    // ------------------------------------------------------------------ HTTP

    @PluginMethod
    public void httpRequest(PluginCall call) {
        pool.execute(() -> {
            String url = call.getString("url", "");
            String method = call.getString("method", "POST");
            String body = call.getString("body", "");
            int timeoutMs = call.getInt("timeoutMs", 60000);
            boolean insecure = Boolean.TRUE.equals(call.getBoolean("insecure", false));
            JSObject headers = call.getObject("headers", new JSObject());
            URL u;
            try {
                u = new URL(url);
            } catch (Exception e) {
                call.reject("Invalid URL: " + url);
                return;
            }
            String hostPort = u.getHost() + ":" + (u.getPort() > 0 ? u.getPort() : u.getDefaultPort());
            HttpURLConnection c = null;
            boolean connected = false;
            try {
                c = (HttpURLConnection) u.openConnection();
                if (insecure && c instanceof HttpsURLConnection) {
                    ((HttpsURLConnection) c).setSSLSocketFactory(trustAll());
                    ((HttpsURLConnection) c).setHostnameVerifier(acceptAllHosts());
                }
                c.setRequestMethod(method);
                // Comme Windows : l'ouverture de connexion abandonne vers 21 s, la réponse peut être longue.
                c.setConnectTimeout(Math.min(timeoutMs, 21000));
                c.setReadTimeout(timeoutMs);
                c.setUseCaches(false);
                Iterator<String> keys = headers.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    c.setRequestProperty(k, headers.getString(k));
                }
                byte[] payload = body.getBytes(StandardCharsets.UTF_8);
                if (!"GET".equals(method)) {
                    c.setDoOutput(true);
                    c.setFixedLengthStreamingMode(payload.length);
                }
                c.connect();
                connected = true;
                if (!"GET".equals(method)) {
                    try (OutputStream os = c.getOutputStream()) {
                        os.write(payload);
                    }
                }
                int status = c.getResponseCode();
                InputStream is = status >= 400 ? c.getErrorStream() : c.getInputStream();
                byte[] raw = is == null ? new byte[0] : readAll(is);
                JSObject r = new JSObject();
                r.put("status", status);
                // Fichier binaire (animation GIF de la machine) : renvoyé en base64.
                if ("base64".equals(call.getString("responseType", "text"))) r.put("bodyBase64", Base64.encodeToString(raw, Base64.NO_WRAP));
                else r.put("body", new String(raw, StandardCharsets.UTF_8));
                call.resolve(r);
            } catch (SocketTimeoutException e) {
                call.reject(connected ? "timeout of " + timeoutMs + "ms exceeded" : "connect ETIMEDOUT " + hostPort);
            } catch (NoRouteToHostException e) {
                call.reject("connect EHOSTUNREACH " + hostPort);
            } catch (ConnectException e) {
                String m = String.valueOf(e.getMessage());
                if (m.contains("ETIMEDOUT")) call.reject("connect ETIMEDOUT " + hostPort);
                else if (m.contains("ENETUNREACH")) call.reject("connect ENETUNREACH " + hostPort);
                else if (m.contains("EHOSTUNREACH")) call.reject("connect EHOSTUNREACH " + hostPort);
                else call.reject("connect ECONNREFUSED " + hostPort);
            } catch (UnknownHostException e) {
                call.reject("getaddrinfo ENOTFOUND " + u.getHost());
            } catch (SSLException e) {
                call.reject("TLS certificate error: " + e.getMessage());
            } catch (Exception e) {
                String m = String.valueOf(e.getMessage());
                call.reject(m.contains("ECONNRESET") || m.contains("reset") ? "socket hang up (ECONNRESET)" : e.getClass().getSimpleName() + ": " + m);
            } finally {
                if (c != null) c.disconnect();
            }
        });
    }

    private static byte[] readAll(InputStream is) throws java.io.IOException {
        ByteArrayOutputStream bos = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = is.read(buf)) > 0) bos.write(buf, 0, n);
        is.close();
        return bos.toByteArray();
    }

    @SuppressLint({"TrustAllX509TrustManager", "CustomX509TrustManager"})
    private static SSLSocketFactory trustAll() throws Exception {
        TrustManager[] tm = new TrustManager[]{new X509TrustManager() {
            public void checkClientTrusted(X509Certificate[] chain, String authType) {}
            public void checkServerTrusted(X509Certificate[] chain, String authType) {}
            public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
        }};
        SSLContext ctx = SSLContext.getInstance("TLS");
        ctx.init(null, tm, new java.security.SecureRandom());
        return ctx.getSocketFactory();
    }

    @SuppressLint("BadHostnameVerifier")
    private static HostnameVerifier acceptAllHosts() {
        return (hostname, session) -> true;
    }

    // ------------------------------------------------------- écoute TCP (événements)

    @PluginMethod
    public void tcpListen(PluginCall call) {
        int port = call.getInt("port", 0);
        pool.execute(() -> {
            synchronized (this) {
                if (server != null && !server.isClosed()) {
                    call.reject("listen EADDRINUSE: address already in use :::" + port);
                    return;
                }
                try {
                    ServerSocket s = new ServerSocket();
                    s.setReuseAddress(true);
                    s.bind(new InetSocketAddress(port));
                    server = s;
                } catch (java.net.BindException e) {
                    String m = String.valueOf(e.getMessage());
                    call.reject(m.contains("EACCES") ? "listen EACCES: permission denied :::" + port : "listen EADDRINUSE: address already in use :::" + port);
                    return;
                } catch (Exception e) {
                    call.reject("listen error :::" + port + " " + e.getMessage());
                    return;
                }
            }
            final ServerSocket s = server;
            pool.execute(() -> acceptLoop(s));
            call.resolve();
        });
    }

    private void acceptLoop(ServerSocket s) {
        while (!s.isClosed()) {
            try {
                Socket sock = s.accept();
                int id = nextId.getAndIncrement();
                sockets.put(id, sock);
                JSObject open = new JSObject();
                open.put("type", "open");
                open.put("id", id);
                open.put("remoteAddress", sock.getInetAddress().getHostAddress());
                open.put("remotePort", sock.getPort());
                notifyListeners("tcp", open);
                pool.execute(() -> readLoop(id, sock));
            } catch (Exception e) {
                if (s.isClosed()) return;
            }
        }
    }

    private void readLoop(int id, Socket sock) {
        try (InputStream is = sock.getInputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = is.read(buf)) > 0) {
                JSObject d = new JSObject();
                d.put("type", "data");
                d.put("id", id);
                d.put("data", Base64.encodeToString(buf, 0, n, Base64.NO_WRAP));
                notifyListeners("tcp", d);
            }
        } catch (Exception e) {
            JSObject err = new JSObject();
            err.put("type", "error");
            err.put("id", id);
            err.put("message", String.valueOf(e.getMessage()));
            notifyListeners("tcp", err);
        } finally {
            sockets.remove(id);
            try { sock.close(); } catch (Exception ignored) {}
            JSObject c = new JSObject();
            c.put("type", "close");
            c.put("id", id);
            notifyListeners("tcp", c);
        }
    }

    @PluginMethod
    public void tcpCloseServer(PluginCall call) {
        pool.execute(() -> {
            synchronized (this) {
                try { if (server != null) server.close(); } catch (Exception ignored) {}
                server = null;
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void tcpDestroy(PluginCall call) {
        int id = call.getInt("id", 0);
        Socket s = sockets.remove(id);
        try { if (s != null) s.close(); } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void tcpProbe(PluginCall call) {
        String host = call.getString("host", "");
        int port = call.getInt("port", 0);
        int timeoutMs = call.getInt("timeoutMs", 5000);
        pool.execute(() -> {
            JSObject r = new JSObject();
            try (Socket s = new Socket()) {
                s.connect(new InetSocketAddress(host, port), timeoutMs);
                r.put("ok", true);
            } catch (SocketTimeoutException e) {
                r.put("ok", false);
                r.put("timeout", true);
            } catch (Exception e) {
                r.put("ok", false);
                r.put("error", String.valueOf(e.getMessage()));
            }
            call.resolve(r);
        });
    }

    // ---------------------------------------------------------------- appareil

    @SuppressLint("HardwareIds")
    @PluginMethod
    public void deviceInfo(PluginCall call) {
        JSObject r = new JSObject();
        r.put("androidId", Settings.Secure.getString(getContext().getContentResolver(), Settings.Secure.ANDROID_ID));
        r.put("model", Build.MODEL);
        r.put("manufacturer", Build.MANUFACTURER);
        r.put("release", Build.VERSION.RELEASE);
        JSArray ips = new JSArray();
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (a instanceof Inet4Address) {
                        JSObject ip = new JSObject();
                        ip.put("name", ni.getName());
                        ip.put("address", a.getHostAddress());
                        ips.put(ip);
                    }
                }
            }
        } catch (Exception ignored) {}
        r.put("ips", ips);
        call.resolve(r);
    }

    @Override
    protected void handleOnDestroy() {
        try { if (server != null) server.close(); } catch (Exception ignored) {}
        for (Socket s : sockets.values()) {
            try { s.close(); } catch (Exception ignored) {}
        }
        sockets.clear();
        pool.shutdownNow();
    }
}
