/**
 * Interface mobile de MedaCash : démarrage, onglets et événements.
 * Parle au logiciel par window.api, exactement comme l'interface Windows.
 */
import { $ } from "./lib";
import { S, dispatchFcc, isSignalLost, notifyState, onFccGlobal } from "./state";
import { back, goTo, refresh, renderShell, setTabs, showDeviceError, connectMachine, currentTab } from "./shell";
import { showActivation, showLogin } from "./screens/login";
import { renderSale } from "./screens/sale";
import { renderStock } from "./screens/stock";
import { renderHistory } from "./screens/history";
import { renderMore } from "./screens/more";
import { snackbar } from "./ui";

setTabs(
  [
    { id: "sale", label: "Vente", icon: "sale", render: renderSale },
    { id: "stock", label: "Encaisse", icon: "stock", render: renderStock },
    { id: "history", label: "Historique", icon: "history", render: renderHistory },
    { id: "more", label: "Plus", icon: "menu", render: renderMore },
  ],
  logout
);

async function start(): Promise<void> {
  const s = await window.api.call<LicenseStatus>("license.status");
  if (s.state !== "valid") return showActivation(s, () => void start());
  await showLogin((u) => void enterApp(u));
}

async function enterApp(user: PublicUser): Promise<void> {
  S.user = user;
  S.cashier = await window.api.call<CashierState>("fcc.state");
  S.receipt = await window.api.call<ReceiptSettings>("settings.receiptGet");
  S.settings = await window.api.call<AppSettings>("settings.appGet");
  S.lastActivity = Date.now();
  renderShell();
  goTo("sale");
  if (S.settings?.autoConnect && S.cashier.connection === "disconnected") void connectMachine();
}

async function logout(): Promise<void> {
  if (S.paying) return snackbar("Paiement en cours : encaissez ou annulez d'abord.", "error");
  await window.api.call("users.logout");
  S.user = null;
  await showLogin((u) => void enterApp(u));
}

// --------------------------------------------------------------- événements

window.api.onState((s) => {
  if (s.connection !== "connected") S.lastHeartbeat = 0;
  const wasConnected = S.cashier.connection === "connected";
  const wasUnreachable = !!S.cashier.unreachable;
  S.cashier = s;
  if (s.connection === "connected" && !wasUnreachable && s.unreachable) snackbar("La machine ne répond plus (réseau). MedaCash réessaie automatiquement.", "error");
  if (s.connection === "connected" && wasUnreachable && !s.unreachable) snackbar("La machine répond de nouveau : vous pouvez encaisser.", "ok");
  notifyState();
  // Connexion établie (ex. automatique au démarrage) : l'écran se met à jour.
  if (wasConnected !== (s.connection === "connected") && S.user && !S.paying && currentTab() === "sale") refresh();
});

window.api.onFccEvent((e) => {
  if (e.kind === "heartbeat") {
    const wasLost = isSignalLost();
    S.lastHeartbeat = Date.now();
    if (wasLost) notifyState();
  }
  if (e.kind === "status") {
    S.machine = { status: e.status, label: e.label, amountCents: e.amountCents };
    if ((e.status === 1 || e.status === 0) && S.deviceErrors.size) S.deviceErrors.clear();
    notifyState();
  }
  dispatchFcc(e);
});

onFccGlobal((e) => {
  if (e.kind === "unit" && ["eventFull", "eventEmpty", "eventMissing", "eventHigh"].includes(e.name)) {
    snackbar(`${e.devid === "2" ? "Module pièces" : "Module billets"} : ${e.label}`, e.name === "eventHigh" ? "info" : "error");
  }
  if (e.kind === "error" && e.info) {
    S.deviceErrors.set(e.devid, { info: e.info, recoveryUrl: e.recoveryUrl });
    notifyState();
    snackbar(`${e.info.module} : ${e.info.title}`, "error", { label: "Voir", run: () => void showDeviceError(e.devid) });
  }
});

window.api.onLicense((l) => {
  if (l.state !== "valid") {
    S.user = null;
    void showActivation(l, () => void start());
  }
});

// Bouton Retour d'Android (MainActivity) : true = géré par l'appli.
(window as unknown as { __medacashBack: () => boolean }).__medacashBack = () => back();

// Verrouillage automatique (Réglages → Préférences) et voyant à jour.
for (const ev of ["pointerdown", "keydown"]) document.addEventListener(ev, () => (S.lastActivity = Date.now()), true);
setInterval(() => {
  const minutes = S.settings?.autoLockMinutes ?? 0;
  if (S.user && minutes > 0 && !S.cashier.busy && !S.paying && Date.now() - S.lastActivity > minutes * 60_000) void logout();
  notifyState();
}, 15_000);

// Moteur web trop ancien : compat.js affiche déjà l'explication.
if (!(window as unknown as { __medacashTooOld?: boolean }).__medacashTooOld) {
  if (document.readyState === "loading") addEventListener("DOMContentLoaded", () => void start());
  else void start();
}

export { $ };
