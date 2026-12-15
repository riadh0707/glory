/**
 * Onglet « Plus » : opérations, statistiques, gestion, maintenance, réglages.
 * Chaque entrée ouvre un sous-écran (flèche Retour / bouton Retour d'Android).
 */
import { $$, esc } from "../lib";
import { icon } from "../icons";
import { S } from "../state";
import { push } from "../shell";
import { dialog, report, snackbar } from "../ui";
import { needMachine } from "./stock";
import { machineAction, renderDeposit, renderExchange, renderPayout, renderRefill } from "./ops";
import { renderStats } from "./stats";
import { renderCassettes, renderCollect, renderCover, renderProducts } from "./manage";
import { renderSettings } from "./settings";

interface Entry {
  id: string;
  title: string;
  sub: string;
  icon: string;
  admin?: boolean;
  /** Sous-écran ; needMachine : demande la machine connectée. */
  open?: (el: HTMLElement) => void | Promise<void>;
  needMachine?: boolean;
  /** Ou action directe. */
  run?: () => Promise<void>;
  danger?: boolean;
}

const GROUPS: Array<{ title: string; entries: Entry[] }> = [
  {
    title: "Opérations",
    entries: [
      { id: "deposit", title: "Dépôt", sub: "Ajouter des espèces sans vente", icon: "deposit", open: renderDeposit, needMachine: true },
      { id: "exchange", title: "Échange de monnaie", sub: "Le client dépose, vous choisissez quoi rendre", icon: "exchange", open: renderExchange, needMachine: true },
      { id: "payout", title: "Sortie d'espèces", sub: "Remboursement, fournisseur, retrait", icon: "payout", open: renderPayout, needMachine: true, admin: true },
      {
        id: "deposit-cancel",
        title: "Annuler un dépôt",
        sub: "Rend les espèces déjà insérées",
        icon: "cancel",
        run: () => machineAction("deposit.cancel", "Annuler un dépôt", "Annuler le dépôt en cours ? Les espèces déjà insérées seront rendues.", true),
      },
      { id: "coins", title: "Rendre les pièces", sub: "Pièces restées dans l'entrée", icon: "coins", run: () => machineAction("coins.return", "Rendre les pièces") },
    ],
  },
  {
    title: "Suivi",
    entries: [{ id: "stats", title: "Statistiques", sub: "Chiffre d'affaires, clôture de caisse", icon: "stats", open: renderStats }],
  },
  {
    title: "Gestion",
    entries: [
      { id: "refill", title: "Réapprovisionner", sub: "Remettre de la monnaie pour rendre", icon: "refill", open: renderRefill, needMachine: true, admin: true },
      { id: "products", title: "Articles", sub: "Catalogue, prix, photos, stock", icon: "grid", open: renderProducts, admin: true },
      { id: "collect", title: "Collecter", sub: "Montant exact, surplus ou tout", icon: "collect", open: renderCollect, needMachine: true, admin: true },
      { id: "cassettes", title: "Cassettes", sub: "Déverrouiller pour vider", icon: "lock", open: renderCassettes, needMachine: true, admin: true },
      { id: "cover", title: "Cache de sortie", sub: "Récupérer des billets refusés", icon: "door", open: renderCover, needMachine: true, admin: true },
    ],
  },
  {
    title: "Maintenance",
    entries: [
      { id: "reset", title: "Réinitialiser", sub: "Après un bourrage ou une erreur", icon: "reset", run: () => machineAction("device.reset", "Réinitialiser", "Réinitialiser les modules billets et pièces ?") },
      {
        id: "status",
        title: "État de la machine",
        sub: "Vérifier qu'elle répond",
        icon: "pulse",
        run: async () => {
          if (S.cashier.connection !== "connected") return snackbar("Machine déconnectée.", "error");
          const r = await window.api.call<OpResult>("fcc.status");
          snackbar(r.ok ? `La machine répond : ${S.machine?.label ?? "prête"}.` : r.message, r.ok ? "ok" : "error");
        },
      },
      { id: "diag", title: "Rapport d'assistance", sub: "Envoyer ou partager un rapport au support", icon: "doc", run: supportReport },
      { id: "time", title: "Mettre à l'heure", sub: "Horloge de la machine = celle de l'appareil", icon: "clock", admin: true, run: () => machineAction("device.syncTime", "Mettre à l'heure") },
      { id: "reboot", title: "Redémarrer la machine", sub: "Indisponible quelques minutes", icon: "power", admin: true, danger: true, run: () => machineAction("device.reboot", "Redémarrer la machine", "Redémarrer la machine Glory ? Elle sera indisponible quelques minutes.", true) },
      { id: "shutdown", title: "Éteindre la machine", sub: "À rallumer à la main", icon: "power", admin: true, danger: true, run: () => machineAction("device.shutdown", "Éteindre la machine", "Éteindre la machine Glory ? Il faudra la rallumer à la main.", true) },
    ],
  },
  {
    title: "Configuration",
    entries: [{ id: "settings", title: "Réglages", sub: "Machine, ticket, utilisateurs, licence", icon: "settings", admin: true, open: renderSettings }],
  },
];

/**
 * Rapport d'assistance : créé sur l'appareil puis envoyé au support (si
 * internet). Il peut aussi être partagé à la main (WhatsApp, e-mail…),
 * indispensable quand l'envoi automatique n'a pas fonctionné.
 */
async function supportReport(): Promise<void> {
  snackbar("Création du rapport d'assistance…");
  const r = await window.api.call<OpResult & { sent?: boolean; path?: string }>("diag.report");
  if (!r.ok || !r.path) return void report(r);
  const path = r.path;
  document.querySelector(".snackbar")?.remove();
  const go = await dialog<boolean>({
    title: r.sent ? "Rapport envoyé au support" : "Rapport à envoyer",
    icon: r.sent ? "check" : "doc",
    text: r.sent
      ? "Le rapport d'assistance a bien été envoyé. Vous pouvez aussi l'envoyer vous-même (WhatsApp, e-mail…)."
      : "Le rapport n'a pas pu être envoyé automatiquement (pas d'internet ?). Envoyez-le au support par WhatsApp, e-mail…",
    actions: [
      { label: "Fermer", value: false },
      { label: "Partager", value: true, style: "filled" },
    ],
  });
  if (!go) return;
  try {
    const share = (window as unknown as { medacashShare?: (p: string, o: { mime: string; title: string; text?: string }) => Promise<void> }).medacashShare;
    if (!share) throw new Error("Partage indisponible sur cet appareil.");
    await share(path, { mime: "text/plain", title: "Rapport d'assistance MedaCash", text: "Rapport d'assistance MedaCash" });
  } catch (e) {
    snackbar(e instanceof Error ? e.message : String(e), "error");
  }
}

export function renderMore(root: HTMLElement): void {
  const admin = S.user?.role === "admin";
  const groups = GROUPS.map((g) => ({ ...g, entries: g.entries.filter((e) => admin || !e.admin) })).filter((g) => g.entries.length);
  root.innerHTML = `<div class="screen-pad more">${groups
    .map(
      (g) => `<h2 class="section-title">${esc(g.title)}</h2><div class="card list">${g.entries
        .map(
          (e) => `<button class="list-item ${e.danger ? "is-danger" : ""}" data-e="${e.id}"><span class="list-lead">${icon(e.icon)}</span>
            <div class="list-body"><span class="list-title">${esc(e.title)}</span><span class="list-sub">${esc(e.sub)}</span></div>${e.open ? icon("chevron") : ""}</button>`
        )
        .join("")}</div>`
    )
    .join("")}</div>`;
  const all = groups.flatMap((g) => g.entries);
  for (const b of $$<HTMLButtonElement>("[data-e]", root)) {
    const e = all.find((x) => x.id === b.dataset.e)!;
    b.addEventListener("click", async () => {
      if (e.open) {
        const open = e.open;
        push(e.id, e.title, (el) => (e.needMachine && !needMachine(el) ? undefined : open(el)));
      } else if (e.run) {
        b.disabled = true;
        try {
          await e.run();
        } finally {
          b.disabled = false;
        }
      }
    });
  }
}
