/**
 * Choix automatique de l'adresse IP de la tablette (src/platform/device-ip.ts).
 *   node mobile/test/test-device-ip.js
 */
const path = require("path");
const esbuild = require("esbuild");
const out = path.join(__dirname, ".build", "device-ip.cjs");
esbuild.buildSync({ entryPoints: [path.join(__dirname, "..", "src", "platform", "device-ip.ts")], format: "cjs", outfile: out, logLevel: "warning" });
const { pickDeviceIp: p } = require(out);

const W = [{ name: "wlan0", address: "192.168.0.42" }];
const WM = [{ name: "rmnet0", address: "10.55.3.2" }, { name: "wlan0", address: "192.168.0.42" }];
const M = "https://192.168.0.25/axis2/services/BrueBoxService";
const cases = [
  ["Première installation, machine connue", p(W, M, ""), "192.168.0.42"],
  ["Ancienne adresse 127.0.0.1 remplacée", p(W, M, "127.0.0.1"), "192.168.0.42"],
  ["Le Wi-Fi a donné une nouvelle adresse", p(W, M, "192.168.0.17"), "192.168.0.42"],
  ["Données mobiles + Wi-Fi : le Wi-Fi du réseau de la machine", p(WM, M, "10.55.3.2"), "192.168.0.42"],
  ["Machine pas encore saisie : le Wi-Fi", p(WM, "", ""), "192.168.0.42"],
  ["Machine sur un autre réseau : adresse actuelle valide gardée", p(WM, "https://172.16.1.5/x", "10.55.3.2"), "10.55.3.2"],
  ["Aucun réseau : adresse actuelle gardée", p([], M, "192.168.0.17"), "192.168.0.17"],
];
let ko = 0;
for (const [name, got, exp] of cases) {
  const ok = got === exp;
  if (!ok) ko++;
  console.log(`${ok ? "OK   " : "ÉCHEC"} ${name} -> ${got}${ok ? "" : ` (attendu ${exp})`}`);
}
console.log(ko ? `\n${ko} échec(s).` : "\nTout fonctionne.");
process.exit(ko ? 1 : 0);
