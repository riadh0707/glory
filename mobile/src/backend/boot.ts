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
import { loadFiles, provideVirtualFile, flush } from "../shims/fs";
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
  setNative(native);
  const info = await native.deviceInfo();
  setDeviceNetwork(`${info.manufacturer} ${info.model}`.trim(), info.ips);
  // Identifiant de l'appareil pour la licence (lu par core/license comme /etc/machine-id).
  provideVirtualFile("/etc/machine-id", info.androidId || "android-inconnu");
  await loadFiles();
  await initSqlite(sqlInit);
  setTransport(async (req) => {
    const r = await native.httpRequest({ url: req.url, method: "POST", headers: req.headers, body: req.body, timeoutMs: req.timeoutMs, insecure: req.insecure });
    return { status: r.status, body: r.body ?? "" };
  });
  await import("../../../client/src/main/main");
  backendReady();
}

if (typeof window !== "undefined" && (window as unknown as { Capacitor?: unknown }).Capacitor) {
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
