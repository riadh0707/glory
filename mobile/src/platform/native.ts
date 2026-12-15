/**
 * Accès aux modules natifs Android (FccNet, MedaStore). Une seule interface,
 * pour pouvoir brancher une version Node dans les tests (test/node-native.js).
 */

export interface NativeHttpRequest {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs: number;
  insecure: boolean;
  responseType?: "text" | "base64";
}
export interface NativeHttpResponse {
  status: number;
  body?: string;
  bodyBase64?: string;
}
export type TcpEvent =
  | { type: "open"; id: number; remoteAddress: string; remotePort: number }
  | { type: "data"; id: number; data: string }
  | { type: "error"; id: number; message: string }
  | { type: "close"; id: number };

export interface DeviceInfo {
  androidId: string;
  model: string;
  manufacturer: string;
  release: string;
  ips: Array<{ name: string; address: string }>;
}

export interface Native {
  httpRequest(req: NativeHttpRequest): Promise<NativeHttpResponse>;
  tcpListen(port: number): Promise<void>;
  tcpCloseServer(): Promise<void>;
  tcpDestroy(id: number): Promise<void>;
  tcpProbe(host: string, port: number, timeoutMs: number): Promise<{ ok: boolean; timeout?: boolean; error?: string }>;
  onTcp(cb: (e: TcpEvent) => void): void;
  deviceInfo(): Promise<DeviceInfo>;
  storeLoadAll(): Promise<Array<{ path: string; data: string }>>;
  storeWrite(path: string, base64: string): Promise<void>;
  storeRemove(path: string): Promise<void>;
  /** Partage d'un fichier enregistré (chemin relatif au dossier MedaCash). */
  storeShare(path: string, opts: { mime: string; title: string; text?: string }): Promise<void>;
}

let native: Native | null = null;

export function setNative(n: Native): void {
  native = n;
}

export function getNative(): Native {
  if (!native) throw new Error("Modules natifs non initialisés.");
  return native;
}

/** Erreur Node-like à partir du message renvoyé par le module natif. */
export function nodeError(message: string): Error & { code?: string } {
  const e = new Error(message) as Error & { code?: string };
  const m = /\b(E[A-Z]+)\b/.exec(message);
  if (m) e.code = m[1];
  return e;
}

/** Version Capacitor (appli Android). */
export async function capacitorNative(): Promise<Native> {
  const { registerPlugin } = await import("@capacitor/core");
  type Plugin = Record<string, (o?: unknown) => Promise<any>> & { addListener(ev: string, cb: (e: any) => void): Promise<unknown> };
  const net = registerPlugin<Plugin>("FccNet");
  const store = registerPlugin<Plugin>("MedaStore");
  // Le message d'erreur d'un appel rejeté est dans err.message (texte du module natif).
  const wrap = async <T>(p: Promise<T>): Promise<T> => {
    try {
      return await p;
    } catch (e) {
      throw nodeError(e instanceof Error ? e.message : String(e));
    }
  };
  return {
    httpRequest: (req) => wrap(net.httpRequest(req)),
    tcpListen: (port) => wrap(net.tcpListen({ port })),
    tcpCloseServer: () => wrap(net.tcpCloseServer()),
    tcpDestroy: (id) => wrap(net.tcpDestroy({ id })),
    tcpProbe: (host, port, timeoutMs) => wrap(net.tcpProbe({ host, port, timeoutMs })),
    onTcp: (cb) => void net.addListener("tcp", cb),
    deviceInfo: () => wrap(net.deviceInfo()),
    storeLoadAll: async () => (await wrap(store.loadAll())).files ?? [],
    storeWrite: (path, data) => wrap(store.write({ path, data })),
    storeRemove: (path) => wrap(store.remove({ path })),
    storeShare: (path, opts) => wrap(store.share({ path, ...opts })),
  };
}
