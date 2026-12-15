/**
 * État partagé de l'interface mobile : utilisateur, machine, réglages, et
 * abonnement aux événements de la machine (nettoyés au changement d'écran).
 */

export const S = {
  user: null as PublicUser | null,
  cashier: { connection: "disconnected", sessionMode: false, occupyMode: false, busy: null } as CashierState,
  machine: null as { status: number; label: string; amountCents: number } | null,
  settings: null as AppSettings | null,
  receipt: null as ReceiptSettings | null,
  lastHeartbeat: 0,
  /** Panne en cours par module (devid). */
  deviceErrors: new Map<string, { info: DeviceErrorInfo; recoveryUrl: string }>(),
  /** Un encaissement attend le client : navigation et déconnexion bloquées. */
  paying: false,
  lastActivity: Date.now(),
};

type FccListener = (e: FccEvent) => void;
let screenListeners: FccListener[] = [];
const globalListeners: FccListener[] = [];
const stateListeners: Array<() => void> = [];

/** Abonnement valable jusqu'au prochain changement d'écran. */
export function onFcc(fn: FccListener): void {
  screenListeners.push(fn);
}

export function onFccGlobal(fn: FccListener): void {
  globalListeners.push(fn);
}

export function clearScreenListeners(): void {
  screenListeners = [];
}

export function dispatchFcc(e: FccEvent): void {
  for (const fn of [...globalListeners, ...screenListeners]) {
    try {
      fn(e);
    } catch (err) {
      console.error(err);
    }
  }
}

export function onStateChange(fn: () => void): void {
  stateListeners.push(fn);
}

export function notifyState(): void {
  for (const fn of stateListeners) fn();
}

/** Plus de signal de la machine depuis 70 s (elle en envoie toutes les 20 s). */
export function isSignalLost(): boolean {
  return S.cashier.connection === "connected" && S.lastHeartbeat > 0 && Date.now() - S.lastHeartbeat > 70_000;
}

/** Voyant de la machine : texte court, détail et ton. */
export function machineStatus(): { text: string; detail: string; tone: "ok" | "busy" | "off" | "err" } {
  const c = S.cashier;
  if (c.connection === "connecting") return { text: "Connexion…", detail: "Connexion à la machine en cours.", tone: "busy" };
  if (c.connection !== "connected") return { text: "Déconnectée", detail: "La machine n'est pas connectée : connectez-la pour encaisser.", tone: "off" };
  const err = [...S.deviceErrors.values()][0];
  if (err) return { text: `Panne ${err.info.module}`, detail: `${err.info.title}`, tone: "err" };
  if (c.unreachable) return { text: "Injoignable", detail: "La machine ne répond plus (réseau). MedaCash réessaie automatiquement.", tone: "err" };
  if (isSignalLost()) return { text: "Pas de signal", detail: "Aucun signal de la machine depuis plus d'une minute.", tone: "err" };
  if (c.busy) return { text: `${c.busy}…`, detail: `${c.busy} en cours.`, tone: "busy" };
  const m = S.machine;
  if (m && m.status !== 1 && m.status !== 0) return { text: m.label, detail: m.label, tone: m.status === 13 || m.status === 30 ? "err" : "busy" };
  return { text: "Prête", detail: "La machine est connectée et prête.", tone: "ok" };
}
