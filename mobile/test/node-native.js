/**
 * Version Node des modules natifs Android (FccNet, MedaStore), pour tester
 * la partie « logiciel » de MedaCash mobile sur le PC, contre le simulateur
 * de la machine (même paquet que dans l'appli, seuls ces modules changent).
 * Même comportement et mêmes messages d'erreur que FccNetPlugin.java.
 */
const http = require("http");
const https = require("https");
const net = require("net");
const fs = require("fs");
const path = require("path");

module.exports = function nodeNative({ storeDir, androidId = "test-android-id" }) {
  let server = null;
  const sockets = new Map();
  let nextId = 1;
  let tcpCb = () => {};

  const walk = (dir, base, out) => {
    if (!fs.existsSync(dir)) return out;
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) walk(p, base, out);
      else if (!f.endsWith(".tmp")) out.push({ path: path.relative(base, p).split(path.sep).join("/"), data: fs.readFileSync(p).toString("base64") });
    }
    return out;
  };
  const safe = (rel) => {
    const p = path.resolve(storeDir, rel);
    if (!p.startsWith(path.resolve(storeDir) + path.sep)) throw new Error("Chemin refusé : " + rel);
    return p;
  };

  return {
    httpRequest(req) {
      return new Promise((resolve, reject) => {
        const u = new URL(req.url);
        const hostPort = `${u.hostname}:${u.port || (u.protocol === "https:" ? 443 : 80)}`;
        const mod = u.protocol === "https:" ? https : http;
        let connected = false;
        const r = mod.request(
          u,
          { method: req.method || "POST", headers: req.headers || {}, rejectUnauthorized: !req.insecure, timeout: Math.min(req.timeoutMs, 21000) },
          (res) => {
            const chunks = [];
            res.on("data", (c) => chunks.push(c));
            res.on("end", () => {
              const raw = Buffer.concat(chunks);
              resolve(req.responseType === "base64" ? { status: res.statusCode, bodyBase64: raw.toString("base64") } : { status: res.statusCode, body: raw.toString("utf8") });
            });
          }
        );
        r.on("socket", (s) => s.on("connect", () => {
          connected = true;
          r.setTimeout(req.timeoutMs);
        }));
        r.on("timeout", () => {
          r.destroy();
          reject(new Error(connected ? `timeout of ${req.timeoutMs}ms exceeded` : `connect ETIMEDOUT ${hostPort}`));
        });
        r.on("error", (e) => {
          if (/ECONNREFUSED/.test(e.message)) reject(new Error(`connect ECONNREFUSED ${hostPort}`));
          else if (!/timeout|ETIMEDOUT/.test(e.message)) reject(e);
        });
        if (req.body) r.write(req.body);
        r.end();
      });
    },
    tcpListen(port) {
      return new Promise((resolve, reject) => {
        if (server) return reject(new Error(`listen EADDRINUSE: address already in use :::${port}`));
        const s = net.createServer((sock) => {
          const id = nextId++;
          sockets.set(id, sock);
          tcpCb({ type: "open", id, remoteAddress: sock.remoteAddress.replace(/^::ffff:/, ""), remotePort: sock.remotePort });
          sock.on("data", (d) => tcpCb({ type: "data", id, data: d.toString("base64") }));
          sock.on("error", (e) => tcpCb({ type: "error", id, message: e.message }));
          sock.on("close", () => {
            sockets.delete(id);
            tcpCb({ type: "close", id });
          });
        });
        s.once("error", (e) => reject(new Error(/EACCES/.test(e.message) ? `listen EACCES: permission denied :::${port}` : `listen EADDRINUSE: address already in use :::${port}`)));
        s.listen(port, () => {
          server = s;
          resolve();
        });
      });
    },
    async tcpCloseServer() {
      if (server) server.close();
      server = null;
    },
    async tcpDestroy(id) {
      sockets.get(id)?.destroy();
      sockets.delete(id);
    },
    tcpProbe(host, port, timeoutMs) {
      return new Promise((resolve) => {
        const s = net.connect({ host, port, timeout: timeoutMs }, () => {
          s.destroy();
          resolve({ ok: true });
        });
        s.on("timeout", () => (s.destroy(), resolve({ ok: false, timeout: true })));
        s.on("error", (e) => resolve({ ok: false, error: e.message }));
      });
    },
    onTcp(cb) {
      tcpCb = cb;
    },
    async deviceInfo() {
      return { androidId, model: "Test", manufacturer: "PC", release: "node", ips: [{ name: "lo-test", address: "127.0.0.1" }] };
    },
    async storeLoadAll() {
      return walk(storeDir, storeDir, []);
    },
    async storeWrite(rel, data) {
      const p = safe(rel);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p + ".tmp", Buffer.from(data, "base64"));
      fs.renameSync(p + ".tmp", p);
    },
    async storeRemove(rel) {
      fs.rmSync(safe(rel), { recursive: true, force: true });
    },
    shared: [],
    async storeShare(rel, opts) {
      if (!fs.existsSync(safe(rel))) throw new Error("Partage impossible (" + rel + ") : fichier introuvable");
      this.shared.push({ path: rel, ...opts });
    },
    closeAll() {
      for (const s of sockets.values()) s.destroy();
      if (server) server.close();
    },
  };
};
