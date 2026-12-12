/**
 * Génère src/fcc/wsdl-map.json à partir de BrueBoxService.wsdl, avec la
 * bibliothèque « soap » de MedaCash Windows : pour chaque commande, l'action
 * SOAP, l'élément de requête, l'élément de réponse et la forme de la réponse
 * (champs numériques, éléments toujours en liste). Le client SOAP mobile s'en
 * sert pour écrire et lire les messages exactement comme la version Windows.
 *
 *   node mobile/tools/gen-wsdl-map.js
 */
const fs = require("fs");
const path = require("path");

const CLIENT = path.join(__dirname, "..", "..", "client");
const soap = require(path.join(CLIENT, "node_modules", "soap"));

/** Arbre compact : { champ: "s" | "i" | { "[]": bool, c: {...} } } (+ "[]" pour une liste). */
function compact(tree) {
  const out = {};
  for (const [rawKey, v] of Object.entries(tree)) {
    if (rawKey === "targetNSAlias" || rawKey === "targetNamespace") continue;
    const list = rawKey.endsWith("[]");
    const key = list ? rawKey.slice(0, -2) : rawKey;
    if (typeof v === "string") {
      const t = /:(int|integer|short|long)$/.test(v) ? "i" : "s";
      out[key] = list ? { l: 1, t } : t;
    } else {
      out[key] = { ...(list ? { l: 1 } : {}), c: compact(v) };
    }
  }
  return out;
}

/** Arguments fictifs contenant tous les champs possibles d'une requête. */
function sampleArgs(tree) {
  const out = {};
  for (const [rawKey, v] of Object.entries(tree)) {
    if (rawKey === "targetNSAlias" || rawKey === "targetNamespace") continue;
    const key = rawKey.replace(/\[\]$/, "");
    out[key] = typeof v === "string" ? "x" : { attributes: { a: "1" }, ...sampleArgs(v) };
  }
  return out;
}

/**
 * Chemins des éléments que la bibliothèque écrit avec le préfixe d'espace de
 * noms (« xsd1: ») : elle ne le met pas partout (ex. Option, Cash, FileName
 * sans préfixe ; SeqNo, Piece avec), et la machine a toujours reçu cette forme.
 */
function prefixedPaths(xml, inputName) {
  const body = xml.slice(xml.lastIndexOf("<", xml.indexOf(`:${inputName}`)));
  const stack = [];
  const out = [];
  for (const m of body.matchAll(/<(\/?)([\w.]+:)?([\w.]+)[^>]*?(\/?)>/g)) {
    const [, closing, prefix, name, selfClose] = m;
    if (closing) {
      stack.pop();
      continue;
    }
    if (name === inputName && stack.length === 0) {
      stack.push(name);
      continue;
    }
    const p = [...stack.slice(1), name].join("/");
    if (prefix && !out.includes(p)) out.push(p);
    if (!selfClose) stack.push(name);
  }
  return out;
}

(async () => {
  const c = await soap.createClientAsync(path.join(CLIENT, "resources", "BrueBoxService.wsdl"));
  const methods = Object.values(c.wsdl.definitions.bindings)[0].methods;
  const described = Object.values(Object.values(c.describe())[0])[0];

  // Serveur bidon : on n'a besoin que du message envoyé par la bibliothèque.
  const http = require("http");
  let lastRequest = "";
  const server = http.createServer((req, res) => {
    let b = "";
    req.on("data", (d) => (b += d));
    req.on("end", () => {
      lastRequest = b;
      res.writeHead(200, { "Content-Type": "text/xml" });
      res.end(`<?xml version="1.0"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Body/></soapenv:Envelope>`);
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  c.setEndpoint(`http://127.0.0.1:${server.address().port}/`);

  const ops = {};
  for (const [name, m] of Object.entries(methods)) {
    lastRequest = "";
    try {
      await c[`${name}Async`](sampleArgs(described[name].input));
    } catch {
      /* réponse vide : sans importance */
    }
    ops[name] = {
      action: m.soapAction,
      input: m.input.$name,
      output: m.output.$name,
      prefixed: prefixedPaths(lastRequest, m.input.$name),
      shape: compact(described[name].output),
    };
  }
  server.close();
  const out = path.join(__dirname, "..", "src", "fcc", "wsdl-map.json");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ namespace: "http://www.glory.co.jp/bruebox.xsd", wsdlNamespace: c.wsdl.definitions.$targetNamespace, ops }, null, 1));
  console.log(`${Object.keys(ops).length} commandes → ${out}`);
})();
