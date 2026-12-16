/**
 * Démarrage de MedaCash mobile (chargé avant les écrans de l'interface).
 *
 * 1. Installe `window.api` (mêmes appels que sous Windows) : les écrans
 *    peuvent démarrer tout de suite, leurs appels attendent la fin du
 *    démarrage.
 * 2. Prépare ce que le code commun attend de Node : modules natifs, fichiers
 *    enregistrés, moteur SQLite, transport des commandes SOAP.
 * 3. Lance le vrai main.ts de MedaCash (client/src/main/main.ts, inchangé).
 */
import initSqlJs from "sql.js";
import { backendReady, installWindowApi } from "./bridge";
import { capacitorNative, Native, setNative } from "../platform/native";
import { loadFiles, provideVirtualFile, flush, DATA_ROOT, existsSync, readFileSync, writeFileSync, mkdirSync } from "../shims/fs";
import { pickDeviceIp } from "../platform/device-ip";
import { app } from "../shims/electron";
import { initSqlite, saveAllNow } from "../shims/sqlite";
import { setDeviceNetwork } from "../shims/os";
import { setTransport } from "../shims/soap";

installWindowApi();

function fatal(err: unknown): void {
  const msg = err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err);
  console.error("[démarrage]", msg);
  const show = () => {
    const box = document.createElement("pre");
    box.style.cssText = "position:fixed;inset:0;z-index:99999;margin:0;padding:24px;background:#fff;color:#b00020;font:14px monospace;white-space:pre-wrap;overflow:auto";
    box.textContent = `MedaCash n'a pas pu démarrer.\n\n${msg}`;
    document.body.appendChild(box);
  };
  if (document.body) show();
  else addEventListener("DOMContentLoaded", show);
}

export async function startBackend(native: Native, sqlInit: () => ReturnType<typeof initSqlJs>): Promise<void> {
  const step = (s: string) => console.info(`[démarrage] ${s}`);
  setNative(native);
  step("appareil");
  const info = await native.deviceInfo();
  setDeviceNetwork(`${info.manufacturer} ${info.model}`.trim(), info.ips);
  // Décrit l'appareil dans le rapport d'assistance (« Plateforme : android … »).
  const webview = /Chrome\/(\d+)/.exec(navigator.userAgent)?.[1] ?? "?";
  process.arch = `${info.manufacturer} ${info.model}, Android ${info.release}, WebView ${webview}`;
  process.version = "mobile";
  // Partage d'un fichier de MedaCash (rapport d'assistance) : écritures terminées d'abord.
  (window as unknown as { medacashShare: unknown }).medacashShare = async (file: string, opts: { mime: string; title: string; text?: string }) => {
    await flush();
    const rel = file.startsWith(DATA_ROOT + "/") ? file.slice(DATA_ROOT.length + 1) : file;
    await native.storeShare(rel, opts);
  };
  // Identifiant de l'appareil pour la licence (lu par core/license comme /etc/machine-id).
  provideVirtualFile("/etc/machine-id", info.androidId || "android-inconnu");
  step("fichiers");
  await loadFiles();
  step("bases");
  await initSqlite(sqlInit);
  setTransport(async (req) => {
    const r = await native.httpRequest({ url: req.url, method: "POST", headers: req.headers, body: req.body, timeoutMs: req.timeoutMs, insecure: req.insecure });
    return { status: r.status, body: r.body ?? "" };
  });
  step("logiciel");
  await import("../../../client/src/main/main");
  // Avant chaque connexion à la machine : adresse de la tablette à jour.
  const api = (window as unknown as { api: { call: (a: string, ...args: unknown[]) => Promise<unknown> } }).api;
  const call = api.call;
  api.call = async (action: string, ...args: unknown[]) => {
    if (action === "fcc.connect") await refreshCallbackIp(native);
    return call(action, ...args);
  };
  backendReady();
  step("prêt");
}

/**
 * Adresse IP de la tablette (où la machine renvoie ses événements) remplie et
 * tenue à jour automatiquement avant chaque connexion : première
 * installation, Wi-Fi qui donne une nouvelle adresse, box changée…
 * (choix : platform/device-ip.ts). Les autres réglages ne sont pas touchés.
 */
export async function refreshCallbackIp(native: Native): Promise<void> {
  try {
    // Adresse saisie à la main dans les réglages (cas particulier) : on n'y touche pas.
    if (localStorage.getItem("medacash.callbackIpManual") === "1") return;
    const file = `${app.getPath("userData")}/fcc-config.json`;
    const cfg = (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {}) as { soapEndpoint?: string; callbackIp?: string };
    const info = await native.deviceInfo();
    setDeviceNetwork(`${info.manufacturer} ${info.model}`.trim(), info.ips);
    const ip = pickDeviceIp(info.ips, cfg.soapEndpoint, cfg.callbackIp);
    if (!ip || ip === cfg.callbackIp) return;
    console.info(`[réseau] adresse de la tablette : ${cfg.callbackIp || "(vide)"} -> ${ip}`);
    cfg.callbackIp = ip;
    // Fichier partiel accepté : les réglages absents gardent leur valeur par défaut.
    mkdirSync(app.getPath("userData"), { recursive: true });
    writeFileSync(file, JSON.stringify(cfg, null, 2), "utf8");
  } catch (e) {
    console.warn("[réseau] adresse de la tablette non vérifiée", e);
  }
}

if (typeof window !== "undefined" && (window as unknown as { Capacitor?: unknown }).Capacitor && !(window as unknown as { __medacashTooOld?: boolean }).__medacashTooOld) {
  // Appli en arrière-plan ou fermée : les bases modifiées sont enregistrées tout de suite.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      saveAllNow();
      void flush();
    }
  });
  capacitorNative()
    .then((n) => startBackend(n, () => initSqlJs({ locateFile: (f: string) => `./${f}` })))
    .catch(fatal);
}
