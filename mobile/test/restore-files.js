/**
 * Remet dans l'appli (BlueStacks, débogage sur 127.0.0.1:9333) des fichiers
 * exportés par MedaStore.loadAll (JSON [{path, data}]) : licence, utilisateurs,
 * ventes… Utile après une désinstallation de l'appli de test.
 *   node mobile/test/restore-files.js fichiers.json
 */
const fs = require("fs");
const http = require("http");
const files = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
http.get("http://127.0.0.1:9333/json", (r) => {
  let d = "";
  r.on("data", (c) => (d += c));
  r.on("end", () => {
    const t = JSON.parse(d).find((x) => x.type === "page");
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    let id = 0;
    const send = (expression) =>
      new Promise((res) => {
        const my = ++id;
        ws.addEventListener("message", function h(m) {
          const j = JSON.parse(m.data);
          if (j.id === my) (ws.removeEventListener("message", h), res(j.result));
        });
        ws.send(JSON.stringify({ id: my, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
      });
    ws.onopen = async () => {
      for (const f of files) {
        const r = await send(`Capacitor.Plugins.MedaStore.write(${JSON.stringify({ path: f.path, data: f.data })}).then(() => "ok", e => "erreur " + e.message)`);
        console.log(f.path, r.result && r.result.value);
      }
      ws.close();
    };
  });
});
