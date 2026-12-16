/**
 * Construit mobile/www (le contenu de l'appli Android) :
 *  1. compile MedaCash Windows (client/) pour reprendre ses écrans tels quels ;
 *  2. copie l'interface (client/dist/ui) dans www/ ;
 *  3. regroupe la partie « logiciel » (client/src/main/main.ts et le code
 *     commun, inchangés) avec les remplaçants mobiles des briques Node et
 *     Electron (src/shims) dans www/backend.js ;
 *  4. ajoute le moteur SQLite (sql-wasm.wasm) et branche backend.js avant les
 *     écrans dans index.html.
 *
 *   node mobile/tools/build-www.js        puis   npx cap sync android
 */
const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const esbuild = require("esbuild");

const M = path.join(__dirname, "..");
const CLIENT = path.join(M, "..", "client");
const WWW = path.join(M, "www");

// 1. Interface de MedaCash Windows (même code, mêmes écrans, même traduction).
execSync("npm run build", { cwd: CLIENT, stdio: "inherit" });

// 2. Interface mobile (src/ui) : page, images de MedaCash, traduction néerlandaise.
fs.rmSync(WWW, { recursive: true, force: true });
fs.mkdirSync(WWW, { recursive: true });
fs.cpSync(path.join(CLIENT, "src", "ui", "img"), path.join(WWW, "img"), { recursive: true });
for (const f of ["i18n.js", "i18n-nl.js"]) fs.copyFileSync(path.join(CLIENT, "dist", "ui", f), path.join(WWW, f));
fs.copyFileSync(path.join(M, "src", "ui", "index.html"), path.join(WWW, "index.html"));
fs.copyFileSync(path.join(M, "src", "ui", "compat.js"), path.join(WWW, "compat.js"));
esbuild.buildSync({
  entryPoints: [path.join(M, "src", "ui", "main.ts")],
  bundle: true,
  platform: "browser",
  format: "iife",
  target: ["chrome90"],
  outfile: path.join(WWW, "ui.js"),
  sourcemap: "linked",
  logLevel: "warning",
});
const css = ["tokens", "base", "components", "screens"].map((n) => fs.readFileSync(path.join(M, "src", "ui", "styles", `${n}.css`), "utf8")).join("\n");
fs.writeFileSync(path.join(WWW, "ui.css"), css);

// 3. Partie « logiciel ».
const version = require(path.join(M, "package.json")).version;
esbuild.buildSync({
  ...require("./esbuild-options")({ version }),
  entryPoints: [path.join(M, "src", "backend", "boot.ts")],
  format: "iife",
  outfile: path.join(WWW, "backend.js"),
  sourcemap: "linked",
});
// Garde-fou : la partie « logiciel » doit se lancer d'elle-même dans l'appli
// (sinon l'appli reste bloquée sur un écran vide, sans erreur).
if (!/capacitorNative\(\)\s*\.then\(/.test(fs.readFileSync(path.join(WWW, "backend.js"), "utf8")))
  throw new Error("backend.js ne lance pas le logiciel au démarrage (bloc de lancement absent de src/backend/boot.ts).");

// 4. Moteur SQLite et branchement dans la page.
// Version « browser » de sql.js (choisie par esbuild) : elle charge sql-wasm-browser.wasm.
fs.copyFileSync(path.join(M, "node_modules", "sql.js", "dist", "sql-wasm-browser.wasm"), path.join(WWW, "sql-wasm-browser.wasm"));
// La page de l'interface mobile charge déjà backend.js et autorise le moteur SQLite.

console.log(`www/ prêt (MedaCash mobile ${version}).`);
