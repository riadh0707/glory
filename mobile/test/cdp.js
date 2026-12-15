// Évalue une expression dans la page de l'appli (WebView, débogage adb sur le port 9333).
//   node mobile/test/cdp.js "expression"   (ou @fichier.js pour une longue expression)
(async () => {
  const port = process.env.CDP_PORT || 9333;
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const ws = new WebSocket(list.find((p) => p.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  const r = await new Promise((res) => {
    ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id === 1) res(m); });
    ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: process.argv[2].startsWith("@") ? require("fs").readFileSync(process.argv[2].slice(1), "utf8") : process.argv[2], awaitPromise: true, returnByValue: true } }));
  });
  const v = r.result.exceptionDetails ? "EXC " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text) : r.result.result?.value;
  console.log(typeof v === "string" ? v : JSON.stringify(v, null, 1));
  process.exit(0);
})();
