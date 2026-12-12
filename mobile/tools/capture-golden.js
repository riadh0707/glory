/**
 * Enregistrement de référence pour le client SOAP mobile.
 *
 * Fait passer chaque commande du client SOAP de MedaCash Windows (bibliothèque
 * « soap ») par un relais vers le simulateur de la machine (mock-fcc.js sur le
 * port 18080), et enregistre pour chacune : le message XML envoyé, la réponse
 * XML reçue et l'objet que la bibliothèque en a tiré. La version mobile doit
 * reproduire exactement ces trois éléments (voir test-mini-soap.js).
 *
 *   node mobile/tools/capture-golden.js     (simulateur déjà lancé)
 */
const http = require("http");
const fs = require("fs");
const path = require("path");

const CLIENT = path.join(__dirname, "..", "..", "client");
const { FccSoapClient } = require(path.join(CLIENT, "dist", "core", "soap-client"));
const MOCK = { host: "127.0.0.1", port: 18080 };
const RELAY_PORT = 18181;

const exchanges = [];
let current = null;

const relay = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const fwd = http.request({ ...MOCK, path: req.url, method: req.method, headers: req.headers }, (r) => {
      let out = "";
      r.on("data", (c) => (out += c));
      r.on("end", () => {
        current = { requestHeaders: req.headers, request: body, status: r.statusCode, response: out };
        res.writeHead(r.statusCode, r.headers);
        res.end(out);
      });
    });
    fwd.end(body);
  });
});

const denoms = [
  { cc: "EUR", fv: "1000", devid: "1", piece: 2 },
  { cc: "EUR", fv: "200", devid: "2", piece: 3 },
];
const single = [{ cc: "EUR", fv: "500", devid: "1", piece: 1 }];

// [méthode, arguments] : appels du client SOAP tels que MedaCash les fait.
const calls = [
  ["open", ["posadmin", "", "glory-fcc-client"]],
  ["registerEvent", [{ sessionId: "", url: "192.168.0.140", port: 55561 }]],
  ["occupy", [""]],
  ["getStatus", [""]],
  ["inventory", ["", 0]],
  ["adjustTime", ["", { month: 10, day: 23, year: 2026 }, { hour: 9, minute: 46, second: 5 }]],
  ["change", ["", "4750"]],
  ["changeCancel", ["", 0]],
  ["startCashin", ["", 0]],
  ["endCashin", [""]],
  ["startCashin", ["", 0]],
  ["cashinCancel", [""]],
  ["cashout", ["", denoms]],
  ["cashout", ["", single]],
  ["collect", ["", denoms, 0]],
  ["startReplenishmentFromEntrance", [""]],
  ["endReplenishmentFromEntrance", [""]],
  ["replenishmentFromEntranceCancel", [""]],
  ["lockUnit", ["", 1]],
  ["unlockUnit", ["", 2]],
  ["openExitCover", [""]],
  ["closeExitCover", [""]],
  ["returnCash", ["", 2]],
  ["reset", [""]],
  ["powerControl", ["", 1]],
  ["romVersion", [""]],
  ["getSettingFile", ["", "AppConfig.xml"]],
  ["enableDenom", ["", single]],
  ["disableDenom", ["", denoms]],
  ["release", [""]],
  ["unRegisterEvent", [{ sessionId: "", url: "192.168.0.140", port: 55561 }]],
  ["close", ["abc123"]],
];

(async () => {
  await new Promise((r) => relay.listen(RELAY_PORT, r));
  // Le logger reçoit l'objet exact que la bibliothèque a tiré de la réponse.
  let parsed = null;
  const client = await FccSoapClient.create({
    endpoint: `http://127.0.0.1:${RELAY_PORT}/axis2/services/BrueBoxService`,
    rejectUnauthorized: false,
    logger: (dir, op, payload) => {
      if (dir === "response") parsed = { op, payload };
    },
  });
  for (const [method, args] of calls) {
    current = null;
    parsed = null;
    let returned;
    let error;
    try {
      returned = await client[method](...JSON.parse(JSON.stringify(args)));
    } catch (e) {
      error = String(e && e.message);
    }
    exchanges.push({
      method,
      args,
      soapAction: current && current.requestHeaders.soapaction,
      contentType: current && current.requestHeaders["content-type"],
      request: current && current.request,
      response: current && current.response,
      status: current && current.status,
      operation: parsed && parsed.op,
      parsed: parsed && parsed.payload,
      returned,
      error,
    });
    process.stdout.write(`${method} ${error ? "ERREUR " + error : "ok"}\n`);
  }
  const out = path.join(__dirname, "..", "test", "golden.json");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(exchanges, null, 1));
  console.log(`${exchanges.length} échanges enregistrés dans ${out}`);
  relay.close();
})();
