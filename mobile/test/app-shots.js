/**
 * Parcourt l'appli MedaCash dans BlueStacks (débogage de la page sur le port
 * 9333, captures par adb) : chaque onglet, chaque entrée du menu « Plus »,
 * détails et réglages. Signale les éléments qui dépassent de l'écran et les
 * erreurs JavaScript.
 *
 *   node mobile/test/app-shots.js <dossier> [préfixe]
 */
const fs = require("fs");
const path = require("path");
const { execSync } = require("child_process");

const OUT = process.argv[2] || path.join(__dirname, "..", "..", "..", "glory", "tools", "shots-app");
const PREFIX = process.argv[3] || "";
const ADB = "G:/Android/sdk/platform-tools/adb.exe";
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const list = await (await fetch("http://127.0.0.1:9333/json")).json();
  const ws = new WebSocket(list.find((p) => p.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 1;
  const errors = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  });
  const send = (method, params = {}) =>
    new Promise((res) => {
      setTimeout(() => res({}), 20000);
      const i = id++;
      const h = (e) => {
        const m = JSON.parse(e.data);
        if (m.id === i) {
          ws.removeEventListener("message", h);
          res(m);
        }
      };
      ws.addEventListener("message", h);
      ws.send(JSON.stringify({ id: i, method, params }));
    });
  const ev = async (x) => (await send("Runtime.evaluate", { expression: x, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const issues = [];
  // EMU=largeurxhauteur : format simulé dans le moteur web (captures par le débogueur) ; DARK=1 : mode sombre.
  const EMU = process.env.EMU ? process.env.EMU.split("x").map(Number) : null;
  const shot = async (name) => {
    await wait(350);
    if (EMU) {
      const r = await send("Page.captureScreenshot", { format: "png" });
      if (r.result) fs.writeFileSync(path.join(OUT, PREFIX + name + ".png"), Buffer.from(r.result.data, "base64"));
    } else execSync(`"${ADB}" -s 127.0.0.1:5555 exec-out screencap -p > "${path.join(OUT, PREFIX + name + ".png")}"`, { shell: "cmd.exe" });
    const over = await ev(`(() => { const w = document.documentElement.clientWidth; return [...document.querySelectorAll("body *")].filter(e => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.right > w + 2 && cs.position !== "fixed" && !e.closest(".chips, .sale-tools, .nav-items") && cs.visibility !== "hidden"; }).slice(0, 4).map(e => e.tagName.toLowerCase() + "." + [...e.classList].join(".") + " →" + Math.round(e.getBoundingClientRect().right)); })()`);
    if (over && over.length) issues.push(`${name} : dépasse ${JSON.stringify(over)}`);
  };
  const back = () => ev(`window.__medacashBack(); 1`);
  const click = (sel) => ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`);
  const scrollBottom = () => ev(`(() => { const c = document.querySelector(".page .content") || document.getElementById("content"); if (!c || c.scrollHeight <= c.clientHeight + 4) return false; c.scrollTop = c.scrollHeight; return true; })()`);
  const scrollTop = () => ev(`(() => { const c = document.querySelector(".page .content") || document.getElementById("content"); if (c) c.scrollTop = 0; return 1; })()`);

  await send("Runtime.enable");
  await send("Page.enable");
  if (EMU) await send("Emulation.setDeviceMetricsOverride", { width: EMU[0], height: EMU[1], deviceScaleFactor: 1, mobile: true });
  if (process.env.DARK) await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
  await wait(600);
  if (await ev(`!!document.getElementById("pin-pad")`)) {
    for (const k of "1234") await click(`#pin-pad [data-k="${k}"]`);
    await click("#pin-go");
    await wait(4500);
  }
  console.log("vue", await ev(`innerWidth + "x" + innerHeight`));

  const tab = async (t, name) => {
    await click(`.nav-item[data-tab="${t}"]`);
    await wait(2200);
    await shot(name);
    if (await scrollBottom()) {
      await shot(name + "-bas");
      await scrollTop();
    }
  };
  await tab("sale", "01-vente");
  await click(".appbar .status");
  await wait(600);
  await shot("02-machine");
  await back();
  await ev(`(() => { const b = [...document.querySelectorAll("[data-user]")].find(x => x.offsetParent); b && b.click(); return 1; })()`);
  await wait(700);
  await shot("03-utilisateur");
  await back();

  await tab("stock", "10-encaisse");
  await tab("history", "20-historique");
  if (await click(".hist-row")) {
    await wait(700);
    await shot("21-historique-detail");
    if (await ev(`!!document.querySelector(".sheet")`)) await back();
  }

  await tab("more", "30-plus");
  const entries = await ev(`[...document.querySelectorAll("[data-e]")].map(b => b.dataset.e)`);
  const opens = ["deposit", "exchange", "payout", "stats", "refill", "products", "collect", "cassettes", "cover", "settings"];
  let n = 31;
  for (const e of entries.filter((x) => opens.includes(x))) {
    await click(`[data-e="${e}"]`);
    await wait(2200);
    await shot(`${n}-${e}`);
    if (await scrollBottom()) {
      await shot(`${n}-${e}-bas`);
      await scrollTop();
    }
    if (e === "products" && (await click("#pa-list [data-code]"))) {
      await wait(900);
      await shot(`${n}-${e}-fiche`);
      await back();
    }
    if (e === "settings") {
      const subs = await ev(`[...document.querySelectorAll("[data-s]")].map(b => b.dataset.s)`);
      for (const s of subs) {
        await click(`[data-s="${s}"]`);
        await wait(1500);
        await shot(`${n}-reglages-${s}`);
        await back();
        await wait(600);
      }
    }
    await back();
    await wait(700);
    n++;
  }
  await click('.nav-item[data-tab="sale"]');
  if (EMU) await send("Emulation.clearDeviceMetricsOverride");
  if (process.env.DARK) await send("Emulation.setEmulatedMedia", { features: [] });
  console.log(issues.length ? "À vérifier :\n  " + issues.join("\n  ") : "Rien ne dépasse de l'écran.");
  console.log(errors.length ? "Erreurs JS : " + errors.join(" | ") : "Aucune erreur JavaScript.");
  process.exit(0);
})();
