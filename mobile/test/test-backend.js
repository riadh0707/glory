/**
 * Test sur PC de la partie « logiciel » de MedaCash mobile : le même paquet
 * que l'appli (vrai main.ts + remplaçants mobiles), avec les modules natifs
 * simulés en Node (node-native.js), contre le simulateur de la machine
 * (mock-fcc.js, port 18080). Les appels passent par window.api comme ceux
 * des écrans.
 *
 *   node mobile/test/test-backend.js        (simulateur déjà lancé)
 */
const path = require("path");
const fs = require("fs");
const esbuild = require("esbuild");
const nodeNative = require("./node-native");

const M = path.join(__dirname, "..");
const TESTDATA = path.join(M, "..", "..", "glory", "tools", "testdata");
const STORE = path.join(M, "..", "..", "glory", "tools", "testdata-mobile-node");
const MACHINE_GUID = process.env.MACHINE_GUID || "62c0eb40-b5b2-4b98-860f-f74dbe118804";

// Même paquet que l'appli, mais exportant startBackend pour le test.
const out = path.join(__dirname, ".build", "backend-test.cjs");
esbuild.buildSync({ ...require("../tools/esbuild-options")({ version: "0.1.0-test" }), entryPoints: [path.join(__dirname, "backend-entry.ts")], format: "cjs", outfile: out });

// Page minimale : le paquet installe window.api.
globalThis.window = globalThis;
if (typeof globalThis.addEventListener !== "function") globalThis.addEventListener = () => {};
globalThis.document = { addEventListener() {}, body: null, visibilityState: "visible", documentElement: { style: {} } };
globalThis.location = { reload() {} };

// Données de départ : celles de l'appli de test Windows (licence de développement de ce PC, utilisateurs, catalogue).
fs.rmSync(STORE, { recursive: true, force: true });
const appDir = path.join(STORE, "Glory FCC Client");
fs.mkdirSync(appDir, { recursive: true });
for (const f of ["app-settings.json", "caisse.db", "fcc-config.json", "license.json", "products.json", "receipt-settings.json", "users.json"]) {
  fs.copyFileSync(path.join(TESTDATA, f), path.join(appDir, f));
}

const results = [];
const check = (name, ok, info = "") => results.push(`${ok ? "OK   " : "ÉCHEC"} ${name}${info ? "  (" + String(info).slice(0, 150) + ")" : ""}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const b = require(out);
  const native = nodeNative({ storeDir: STORE, androidId: MACHINE_GUID });
  const wasmBinary = fs.readFileSync(path.join(M, "node_modules", "sql.js", "dist", "sql-wasm-browser.wasm"));
  const events = [];
  const states = [];
  const t0 = Date.now();
  await b.startBackend(native, () => b.initSqlJs({ wasmBinary }));
  check("Démarrage du logiciel", true, `${Date.now() - t0} ms`);

  const api = window.api;
  api.onFccEvent((e) => events.push(e));
  api.onState((s) => states.push(s));

  check("Version", (await api.call("app.version")) === "0.1.0-test");
  const lic = await api.call("license.status");
  check("Licence reconnue (même identifiant d'appareil)", lic.state === "valid", `${lic.state} / ${lic.message}`);
  const users = await api.call("users.list");
  check("Utilisateurs chargés", Array.isArray(users) && users.some((u) => u.name === "Riadh"), JSON.stringify(users));
  const login = await api.call("users.login", "Riadh", "1234");
  check("Connexion avec code PIN (scrypt identique à Windows)", login && login.ok !== false, JSON.stringify(login));
  const bad = await api.call("users.login", "Riadh", "0000");
  check("Mauvais PIN refusé", bad && bad.ok === false, JSON.stringify(bad));
  await api.call("users.login", "Riadh", "1234");

  const products = await api.call("products.list");
  check("Catalogue chargé", Array.isArray(products) && products.length > 0, `${products.length} articles`);

  // --- machine Glory (simulateur)
  const conn = await api.call("fcc.connect");
  check("Connexion à la machine", conn.ok === true, conn.message);
  const st = await api.call("fcc.state");
  check("État connecté", st.connection === "connected", JSON.stringify(st));
  await wait(200);
  check("Interface prévenue de la connexion", states.some((x) => x.connection === "connected"), states.map((x) => x.connection).join(","));

  const inv = await api.call("fcc.inventory");
  check("Inventaire", inv.ok && inv.inventory && inv.inventory.dispensable.length > 0, `${inv.inventory && inv.inventory.dispensable.length} coupures`);

  events.length = 0;
  const sale = await api.call("sale.start", 4750, []);
  check("Vente 47,50 € avec rendu", sale.ok === true && sale.inCents > 0 && sale.outCents === sale.inCents - 4750, `reçu ${sale.inCents}, rendu ${sale.outCents}, ${sale.message}`);
  check("Comptage en direct pendant la vente", events.some((e) => e.kind === "deposit") && events.some((e) => e.kind === "status"), events.map((e) => e.kind).join(","));

  const pending = api.call("sale.start", 1200, []);
  await wait(500);
  const cancel = await api.call("sale.cancel");
  const cancelled = await pending;
  check("Annulation d'une vente en cours", cancel.ok === true && cancelled.result === 1, `${cancel.message} / ${cancelled.message}`);

  const ds = await api.call("deposit.start");
  await wait(1200);
  const de = await api.call("deposit.end");
  check("Dépôt", ds.ok && de.ok && de.inCents > 0, `${de.inCents} c, ${de.message}`);

  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const hist = await api.call("history.list", today, today);
  check("Historique du jour", Array.isArray(hist) && hist.some((t) => t.kind === "sale" && t.dueCents === 4750), `${hist.length} opérations`);
  const stats = await api.call("stats.period", today, today);
  check("Statistiques", stats && stats.salesCents >= 4750, `CA ${stats && stats.salesCents}`);

  // --- rapport d'assistance (même code que Windows) : créé, envoyé au serveur, partageable
  const rep = await api.call("diag.report");
  check("Rapport d'assistance créé", rep.ok === true && typeof rep.path === "string", rep.message);
  if (process.env.SKIP_REPORT_UPLOAD !== "1") check("Rapport envoyé au support (serveur de licences)", rep.sent === true, rep.message);
  native.shared.length = 0;
  await window.medacashShare(rep.path, { mime: "text/plain", title: "Rapport d'assistance MedaCash" });
  const sh = native.shared[0];
  const md = sh ? fs.readFileSync(path.join(STORE, sh.path), "utf8") : "";
  check("Rapport partageable (fichier enregistré sur l'appareil)", !!sh && md.length > 1000, sh ? `${sh.path} (${md.length} car.)` : "rien partagé");
  check("Rapport : appareil décrit, ventes et événements machine inclus", /Plateforme : android/.test(md) && /ChangeOperation/.test(md) && /Journal complet/.test(md), (md.match(/- Plateforme.*$/m) || [""])[0]);

  const disc = await api.call("fcc.disconnect");
  check("Déconnexion", disc.ok === true, disc.message);

  // --- enregistrement sur « l'appareil »
  b.saveAllNow();
  const errors = await b.flush();
  check("Fichiers enregistrés sans erreur", errors === 0, `${errors} erreur(s)`);
  const { default: initSqlJs } = { default: b.initSqlJs };
  const SQL = await initSqlJs({ wasmBinary });
  const db = new SQL.Database(fs.readFileSync(path.join(appDir, "caisse.db")));
  const n = db.exec("SELECT COUNT(*) FROM transactions WHERE kind = 'sale' AND due_cents = 4750")[0].values[0][0];
  check("Vente bien écrite dans caisse.db sur l'appareil", n >= 1, `${n} vente(s) de 47,50 €`);
  check("Historique technique écrit (glory-client.db)", fs.existsSync(path.join(appDir, "glory-client.db")));

  native.closeAll();
  console.log(results.join("\n"));
  const fails = results.filter((r) => r.startsWith("ÉCHEC")).length;
  console.log(fails ? `\n${fails} échec(s).` : "\nTout fonctionne.");
  process.exit(fails ? 1 : 0);
})().catch((e) => {
  console.log(results.join("\n"));
  console.error("ERREUR", e);
  process.exit(1);
});
