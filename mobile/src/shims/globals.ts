/**
 * Variables globales de Node utilisées par le code commun : `process` et
 * `Buffer`. Injectées dans le paquet de l'appli par esbuild (option inject).
 * Les erreurs non gérées de la page remontent aux mêmes écouteurs
 * (process.on("uncaughtException" | "unhandledRejection")) que sous Windows.
 */
import { Buffer as B } from "buffer";

type Listener = (...a: any[]) => void;
const listeners: Record<string, Listener[]> = {};

const proc = {
  platform: "android",
  arch: "arm64",
  version: "v24-mobile",
  // Pas de « versions.node » : sql.js se croirait sous Node.
  versions: {} as Record<string, string>,
  argv: [] as string[],
  env: {} as Record<string, string>,
  cwd: () => "/",
  nextTick: (fn: (...a: unknown[]) => void, ...args: unknown[]) => queueMicrotask(() => fn(...args)),
  on(ev: string, fn: Listener) {
    (listeners[ev] ??= []).push(fn);
    return proc;
  },
  emit(ev: string, ...args: unknown[]) {
    for (const f of listeners[ev] ?? []) f(...args);
    return (listeners[ev] ?? []).length > 0;
  },
};

if (typeof window !== "undefined") {
  window.addEventListener("error", (e) => proc.emit("uncaughtException", e.error ?? new Error(e.message)));
  window.addEventListener("unhandledrejection", (e) => proc.emit("unhandledRejection", e.reason));
}

export { proc as process, B as Buffer };
