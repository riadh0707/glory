/**
 * Vérifie que le client SOAP de MedaCash, branché sur le remplaçant mobile
 * (src/shims/soap.ts), se comporte exactement comme sous Windows :
 *  1. rejoue l'enregistrement de référence (test/golden.json) : même message
 *     envoyé, même objet lu, même résultat renvoyé, pour chaque commande ;
 *  2. compare la lecture de réponses variées (mise en forme de la vraie
 *     machine, éléments seuls, vides, attributs…) avec la bibliothèque « soap ».
 *
 *   node mobile/test/test-mini-soap.js
 */
const path = require("path");
const esbuild = require("esbuild");
const assert = require("assert");

const M = path.join(__dirname, "..");
const out = path.join(__dirname, ".build", "soap-bundle.cjs");
esbuild.buildSync({
  entryPoints: [path.join(__dirname, "soap-entry.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  outfile: out,
  logLevel: "error",
  alias: { soap: path.join(M, "src/shims/soap.ts"), axios: path.join(M, "src/shims/axios.ts"), https: path.join(M, "src/shims/https.ts") },
});
const mini = require(out);
const golden = require("./golden.json");
const norm = (x) => JSON.parse(JSON.stringify(x === undefined ? null : x));

let fails = 0;
const check = (name, fn) => {
  try {
    fn();
  } catch (e) {
    fails++;
    console.log(`ÉCHEC ${name}\n  ${String(e.message).split("\n").slice(0, 12).join("\n  ")}`);
  }
};

(async () => {
  // ---------------------------------------------------------------- 1. rejeu
  let i = 0;
  const sent = [];
  mini.setTransport(async (req) => {
    sent.push(req);
    return { status: golden[i].status, body: golden[i].response };
  });
  let parsed;
  const client = await mini.FccSoapClient.create({
    endpoint: "http://127.0.0.1:18181/axis2/services/BrueBoxService",
    rejectUnauthorized: false,
    logger: (dir, op, payload) => {
      if (dir === "response") parsed = { op, payload };
    },
  });
  for (i = 0; i < golden.length; i++) {
    const g = golden[i];
    parsed = undefined;
    const before = sent.length;
    const returned = await client[g.method](...JSON.parse(JSON.stringify(g.args)));
    const req = sent[before];
    check(`${g.method} : message envoyé`, () => assert.strictEqual(req.body, g.request));
    check(`${g.method} : action SOAP`, () => assert.strictEqual(req.headers.SOAPAction, g.soapAction));
    check(`${g.method} : type de contenu`, () => assert.strictEqual(req.headers["Content-Type"], g.contentType));
    check(`${g.method} : objet lu`, () => assert.deepStrictEqual(norm(parsed && parsed.payload), norm(g.parsed)));
    check(`${g.method} : résultat`, () => assert.deepStrictEqual(norm(returned), norm(g.returned)));
    check(`${g.method} : certificat accepté (rejectUnauthorized=false)`, () => assert.strictEqual(req.insecure, true));
  }
  console.log(`Rejeu : ${golden.length} commandes comparées.`);

  // ---------------------------------------------------- 2. réponses variées
  const soap = require(path.join(M, "..", "client", "node_modules", "soap"));
  const ref = await soap.createClientAsync(path.join(M, "..", "client", "resources", "BrueBoxService.wsdl"));
  const env = (inner, p = "n") =>
    `<?xml version="1.0" encoding="utf-8"?>\n<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/">\n <soapenv:Body>\n${inner}\n </soapenv:Body>\n</soapenv:Envelope>\n`;
  const den = (p, fv, piece, devid = 1, extra = "") =>
    `<${p}Denomination ${p}cc="EUR" ${p}fv="${fv}" ${p}rev="0" ${p}devid="${devid}">\n      <${p}Piece>${piece}</${p}Piece>\n      <${p}Status>${extra || 2}</${p}Status>\n    </${p}Denomination>`;
  const variants = [
    ["InventoryOperation", "inventaire de la vraie machine (indentation, rev, un seul Cash)", env(`<n:InventoryResponse xmlns:n="http://www.glory.co.jp/bruebox.xsd" n:result="0">\n  <n:Id/>\n  <n:SeqNo>5</n:SeqNo>\n  <n:User/>\n  <n:Cash n:type="3">\n    ${den("n:", 500, 66)}\n    ${den("n:", 200, 97, 2)}\n  </n:Cash>\n</n:InventoryResponse>`)],
    ["InventoryOperation", "une seule coupure", env(`<n:InventoryResponse xmlns:n="http://www.glory.co.jp/bruebox.xsd" n:result="0"><n:SeqNo>5</n:SeqNo><n:Cash n:type="3">${den("n:", 1000, 1)}</n:Cash></n:InventoryResponse>`)],
    ["InventoryOperation", "unités de stockage (CashUnits)", env(`<n:InventoryResponse xmlns:n="http://www.glory.co.jp/bruebox.xsd" n:result="0"><n:SeqNo>5</n:SeqNo><n:CashUnits n:devid="1"><n:CashUnit n:unitno="4043" n:st="2" n:nf="90" n:ne="10" n:max="100">${den("n:", 1000, 12)}</n:CashUnit><n:CashUnit n:unitno="4056" n:st="2">${den("n:", 2000, 4)}${den("n:", 1000, 6)}</n:CashUnit></n:CashUnits></n:InventoryResponse>`)],
    ["GetStatus", "statut avec DevStatus (vraie machine)", env(`<n:StatusResponse xmlns:n="http://www.glory.co.jp/bruebox.xsd" n:result="0">\n  <n:Id/>\n  <n:SeqNo>4</n:SeqNo>\n  <n:User/>\n  <n:Status>\n    <n:Code>1</n:Code>\n    <n:DevStatus n:devid="1" n:val="0" n:st="1000"/>\n    <n:DevStatus n:devid="2" n:val="258" n:st="9200"/>\n  </n:Status>\n</n:StatusResponse>`)],
    ["GetStatus", "statut avec un seul DevStatus", env(`<n:StatusResponse xmlns:n="http://www.glory.co.jp/bruebox.xsd" n:result="0"><n:SeqNo>4</n:SeqNo><n:Status><n:Code>13</n:Code><n:DevStatus n:devid="1" n:val="0" n:st="1000"/></n:Status></n:StatusResponse>`)],
    ["ChangeOperation", "vente : reçu + rendu", env(`<n:ChangeResponse xmlns:n="http://www.glory.co.jp/bruebox.xsd" n:result="0"><n:Id></n:Id><n:SeqNo>7</n:SeqNo><n:User></n:User><n:Amount>4750</n:Amount><n:Cash n:type="1">${den("n:", 10000, 1)}</n:Cash><n:Cash n:type="2">${den("n:", 5000, 1)}${den("n:", 200, 1, 2)}</n:Cash></n:ChangeResponse>`)],
    ["ChangeOperation", "vente annulée (résultat 1, sans espèces)", env(`<n:ChangeResponse xmlns:n="http://www.glory.co.jp/bruebox.xsd" n:result="1"><n:Id/><n:SeqNo>7</n:SeqNo><n:User/></n:ChangeResponse>`)],
    ["OpenOperation", "ouverture avec session", env(`<n:OpenResponse xmlns:n="http://www.glory.co.jp/bruebox.xsd" n:result="0"><n:Id/><n:SeqNo>1</n:SeqNo><n:User>posadmin</n:User><n:SessionID>ABC-123</n:SessionID></n:OpenResponse>`)],
    ["GetSettingFileOperation", "fichier de réglages avec entités et CDATA", env(`<n:GetSettingFileResponse xmlns:n="http://www.glory.co.jp/bruebox.xsd" n:result="0"><n:SeqNo>3</n:SeqNo><n:SettingFile>&lt;Config a=&quot;1&quot;&gt;&amp;&lt;/Config&gt;</n:SettingFile></n:GetSettingFileResponse>`)],
    ["GetSettingFileOperation", "fichier de réglages en CDATA", env(`<n:GetSettingFileResponse xmlns:n="http://www.glory.co.jp/bruebox.xsd" n:result="0"><n:SeqNo>3</n:SeqNo><n:SettingFile><![CDATA[<Config a="1">é</Config>]]></n:SettingFile></n:GetSettingFileResponse>`)],
    ["RomVersionOperation", "versions firmware", env(`<n:RomVersionResponse xmlns:n="http://www.glory.co.jp/bruebox.xsd" n:result="0"><n:SeqNo>2</n:SeqNo><n:RomVersion n:devid="1" n:name="RBW">1.23</n:RomVersion><n:RomVersion n:devid="2">4.56</n:RomVersion></n:RomVersionResponse>`)],
    ["CollectOperation", "collecte avec Cash type 5", env(`<n:CollectResponse xmlns:n="http://www.glory.co.jp/bruebox.xsd" n:result="0"><n:SeqNo>9</n:SeqNo><n:Cash n:type="5">${den("n:", 1000, 2)}${den("n:", 200, 3, 2)}</n:Cash></n:CollectResponse>`)],
    ["ResetOperation", "réinitialisation", env(`<n:ResetResponse xmlns:n="http://www.glory.co.jp/bruebox.xsd" n:result="0"><n:SeqNo>9</n:SeqNo><n:User></n:User></n:ResetResponse>`)],
  ];
  for (const [opName, label, xml] of variants) {
    const op = mini.operations[opName];
    const expected = ref.wsdl.xmlToObject(xml);
    const body = expected.Body || expected;
    const exp = body[op.output];
    check(`lecture « ${label} »`, () => assert.deepStrictEqual(norm(mini.parseResponse(op, xml)), norm(exp)));
  }
  console.log(`Réponses variées : ${variants.length} cas comparés à la bibliothèque Windows.`);

  // Erreur SOAP (Fault) : même message d'erreur côté appelant.
  check("erreur SOAP (Fault)", () =>
    assert.throws(() => mini.parseResponse(mini.operations.ChangeOperation, env(`<soapenv:Fault><faultcode>soapenv:Server</faultcode><faultstring>Busy</faultstring></soapenv:Fault>`)), /soapenv:Server: Busy/)
  );

  console.log(fails ? `\n${fails} échec(s).` : "\nTout est identique à la version Windows.");
  process.exit(fails ? 1 : 0);
})();
