/**
 * Remplaçant mobile d'« electron » pour main.ts, printing.ts et updater.ts
 * (code commun, inchangé). Seul ce qu'ils utilisent est fourni :
 *  - app : dossier de données, version, cycle de vie ;
 *  - BrowserWindow : la « fenêtre » est la page de l'appli (envoi vers
 *    l'interface par le pont), l'impression viendra à l'étape 5 ;
 *  - ipcMain.handle : branché sur window.api.call (backend/bridge.ts) ;
 *  - net.fetch : requêtes du serveur de licences et du rapport d'assistance,
 *    par le module natif (pas de blocage CORS du navigateur) ;
 *  - dialog, shell, nativeImage : sélecteurs de fichiers à venir (étapes 3 et 5).
 */
import { emitToUi, setCallHandler } from "../backend/bridge";
import { getNative } from "../platform/native";
import { Buffer } from "buffer";
import { DATA_ROOT } from "./fs";

declare const __APP_VERSION__: string;

type Listener = (...args: any[]) => void;
const appListeners = new Map<string, Listener[]>();
const paths: Record<string, string> = { appData: DATA_ROOT, userData: `${DATA_ROOT}/MedaCash`, temp: `${DATA_ROOT}/tmp`, home: DATA_ROOT };

export const app = {
  /** false : pas de mises à jour Electron (l'appli Android aura son propre circuit). */
  isPackaged: false,
  commandLine: { hasSwitch: (_s: string) => false },
  setName(_n: string): void {},
  getName: () => "MedaCash",
  setPath(name: string, value: string): void {
    paths[name] = value;
  },
  getPath(name: string): string {
    return paths[name] ?? `${DATA_ROOT}/${name}`;
  },
  getVersion: (): string => (typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "0.0.0"),
  whenReady: (): Promise<void> => Promise.resolve(),
  on(ev: string, fn: Listener): void {
    (appListeners.get(ev) ?? appListeners.set(ev, []).get(ev)!).push(fn);
  },
  quit(): void {},
  exit(_code?: number): void {},
};

/** Déclenché par l'appli Android quand elle est fermée (voir backend/boot.ts). */
export function emitAppEvent(ev: string, ...args: unknown[]): void {
  for (const f of appListeners.get(ev) ?? []) f(...args);
}

class WebContents {
  send(channel: string, payload: unknown): void {
    emitToUi(channel, payload);
  }
  on(): void {}
  setWindowOpenHandler(): void {}
  reload(): void {
    location.reload();
  }
  async loadURL(): Promise<void> {}
  print(_opts: unknown, cb?: (success: boolean, reason: string) => void): void {
    cb?.(false, "impression pas encore disponible sur mobile");
  }
}

export class BrowserWindow {
  webContents = new WebContents();
  private destroyed = false;
  constructor(_opts?: unknown) {}
  removeMenu(): void {}
  async loadFile(): Promise<void> {}
  async loadURL(): Promise<void> {}
  isDestroyed(): boolean {
    return this.destroyed;
  }
  destroy(): void {
    this.destroyed = true;
  }
}

export const ipcMain = {
  handle(_channel: string, fn: (event: unknown, name: string, ...args: unknown[]) => Promise<unknown>): void {
    setCallHandler(fn);
  },
};

export const dialog = {
  async showOpenDialog(): Promise<{ canceled: boolean; filePaths: string[] }> {
    return { canceled: true, filePaths: [] };
  },
  async showSaveDialog(): Promise<{ canceled: boolean; filePath?: string }> {
    return { canceled: true };
  },
};

export const shell = {
  async openExternal(): Promise<void> {
    throw new Error("indisponible sur mobile");
  },
  async openPath(): Promise<string> {
    return "indisponible sur mobile";
  },
  showItemInFolder(): void {},
};

export const nativeImage = {
  createFromPath: () => ({ isEmpty: () => true, getSize: () => ({ width: 0, height: 0 }), resize: () => nativeImage.createFromPath(), toJPEG: () => Buffer.alloc(0) }),
};

/** Réponse minimale compatible fetch (ok, status, json, text). */
class NativeResponse {
  constructor(public readonly status: number, private readonly body: string) {}
  get ok(): boolean {
    return this.status >= 200 && this.status < 300;
  }
  async text(): Promise<string> {
    return this.body;
  }
  async json(): Promise<unknown> {
    return JSON.parse(this.body);
  }
}

export const net = {
  async fetch(url: string, init: { method?: string; headers?: Record<string, string>; body?: string; signal?: AbortSignal } = {}): Promise<NativeResponse> {
    const r = await getNative().httpRequest({
      url,
      method: init.method ?? "GET",
      headers: init.headers ?? {},
      body: typeof init.body === "string" ? init.body : undefined,
      timeoutMs: 30_000,
      insecure: false,
    });
    return new NativeResponse(r.status, r.body ?? "");
  },
};

export default { app, BrowserWindow, ipcMain, dialog, shell, nativeImage, net };
