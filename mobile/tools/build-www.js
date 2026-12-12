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

// 2. Copie de l'interface.
fs.rmSync(WWW, { recursive: true, force: true });
fs.cpSync(path.join(CLIENT, "dist", "ui"), WWW, { recursive: true });

// 3. Partie « logiciel ».
const version = require(path.join(M, "package.json")).version;
esbuild.buildSync({
  ...require("./esbuild-options")({ version }),
  entryPoints: [path.join(M, "src", "backend", "boot.ts")],
  format: "iife",
  outfile: path.join(WWW, "backend.js"),
  sourcemap: "linked",
});

// 4. Moteur SQLite et branchement dans la page.
// Version « browser » de sql.js (choisie par esbuild) : elle charge sql-wasm-browser.wasm.
fs.copyFileSync(path.join(M, "node_modules", "sql.js", "dist", "sql-wasm-browser.wasm"), path.join(WWW, "sql-wasm-browser.wasm"));
const indexPath = path.join(WWW, "index.html");
let html = fs.readFileSync(indexPath, "utf8");
html = html.replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'");
html = html.replace('<script src="./i18n-nl.js"></script>', '<script src="./backend.js"></script>\n<script src="./i18n-nl.js"></script>');
if (!html.includes("backend.js") || !html.includes("wasm-unsafe-eval")) throw new Error("index.html : branchement impossible.");
html = html.replace('<meta name="viewport" content="width=device-width, initial-scale=1" />', '<meta name="viewport" content="width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover" />');
fs.writeFileSync(indexPath, html);

console.log(`www/ prêt (MedaCash mobile ${version}).`);
