/**
 * Pont entre l'interface de MedaCash (mêmes écrans que sous Windows) et la
 * partie « logiciel » (main.ts, la caisse, le journal…), qui tournent ici
 * dans la même page. Remplace le preload d'Electron : l'interface retrouve
 * exactement le même `window.api`.
 *
 * Les appels faits avant la fin du démarrage attendent qu'il soit terminé.
 */
type Handler = (event: unknown, name: string, ...args: unknown[]) => Promise<unknown>;

const subscribers = new Map<string, Array<(payload: unknown) => void>>();
let handler: Handler | null = null;
let markReady: () => void = () => undefined;
const ready = new Promise<void>((r) => (markReady = r));

/** ipcMain.handle (remplaçant d'Electron). */
export function setCallHandler(h: Handler): void {
  handler = h;
}

/** Le logiciel a fini de démarrer : les appels en attente partent. */
export function backendReady(): void {
  markReady();
}

/** webContents.send (remplaçant d'Electron) : envoi vers l'interface. */
export function emitToUi(channel: string, payload: unknown): void {
  for (const cb of subscribers.get(channel) ?? []) {
    try {
      cb(payload);
    } catch (e) {
      console.error(`[interface] ${channel}`, e);
    }
  }
}

const sub = (channel: string) => (cb: (payload: any) => void) => {
  (subscribers.get(channel) ?? subscribers.set(channel, []).get(channel)!).push(cb);
};

// Mêmes noms de canaux que client/src/shared/ipc-channels.ts.
export function installWindowApi(): void {
  (window as unknown as { api: unknown }).api = {
    call: async (action: string, ...args: unknown[]) => {
      await ready;
      if (!handler) return { ok: false, message: "Logiciel non démarré." };
      // Copies comme le fait Electron (clonage structuré) : pas de référence partagée.
      return structuredClone(await handler({}, action, ...structuredClone(args ?? [])));
    },
    onLog: sub("app:log"),
    onFccEvent: sub("app:fcc-event"),
    onState: sub("app:state"),
    onLicense: sub("app:license"),
    onUpdate: sub("app:update"),
    // Comme le zoom d'Electron : la page est mise en page sur une largeur de
    // (écran / facteur), puis agrandie ou réduite. On passe par l'échelle de la
    // fenêtre (balise viewport) : window.innerWidth et les hauteurs « vh »
    // suivent, ce que suppose le calcul automatique de l'interface (applyZoom).
    setZoom: (factor: number) => {
      const f = Number(factor);
      if (!Number.isFinite(f) || f < 0.3 || f > 2) return;
      const meta = document.querySelector<HTMLMetaElement>("meta[name=viewport]");
      if (meta) meta.content = `width=device-width, initial-scale=${f}, minimum-scale=${f}, maximum-scale=${f}, user-scalable=no, viewport-fit=cover`;
    },
  };
}
