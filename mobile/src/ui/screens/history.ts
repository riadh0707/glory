/**
 * Historique des opérations : période et type en pastilles, liste groupée
 * par jour, détail en panneau (téléphone) ou à droite (tablette).
 */
import { $, $$, cashRow, esc, hhmm, locale, money, ymd } from "../lib";
import { icon } from "../icons";
import { sheet } from "../ui";

const KIND_LABEL: Record<string, string> = {
  sale: "Vente",
  deposit: "Dépôt",
  payout: "Sortie",
  refill: "Réapprovisionnement",
  collect: "Collecte",
  exchange: "Échange",
  cancel: "Annulation",
};

const KIND_ICON: Record<string, string> = { sale: "sale", deposit: "deposit", payout: "payout", refill: "refill", collect: "collect", exchange: "exchange", cancel: "cancel" };

export function presetRange(p: string): [string, string] {
  const d = new Date();
  const day = (o: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + o);
  if (p === "yesterday") return [ymd(day(-1)), ymd(day(-1))];
  if (p === "week") return [ymd(day(-6)), ymd(d)];
  if (p === "month") return [ymd(new Date(d.getFullYear(), d.getMonth(), 1)), ymd(d)];
  return [ymd(d), ymd(d)];
}

export const PRESETS: Array<[string, string]> = [
  ["today", "Aujourd'hui"],
  ["yesterday", "Hier"],
  ["week", "7 jours"],
  ["month", "Ce mois"],
  ["custom", "Dates…"],
];

/** Choix de deux dates (panneau). */
export async function pickDates(from: string, to: string): Promise<[string, string] | null> {
  return sheet<[string, string]>({ title: "Choisir la période", foot: `<button class="btn btn-filled btn-lg" data-ok>Afficher</button>` }, (body, close, sh) => {
    body.innerHTML = `<div class="form-stack">
        <div class="field"><label for="pd-from">Du</label><input type="date" id="pd-from" value="${from}"></div>
        <div class="field"><label for="pd-to">Au</label><input type="date" id="pd-to" value="${to}"></div>
      </div>`;
    $("[data-ok]", sh).addEventListener("click", () => {
      const a = $<HTMLInputElement>("#pd-from", body).value;
      const b = $<HTMLInputElement>("#pd-to", body).value;
      if (a && b) close(a <= b ? [a, b] : [b, a]);
    });
  });
}

// Détail à droite quand le volet est affiché (mêmes conditions que base.css).
const wide = () => matchMedia("(min-width: 840px), (min-width: 600px) and (max-height: 500px)").matches;

export function renderHistory(root: HTMLElement): void {
  let [from, to] = presetRange("today");
  let preset = "today";
  let kind = "";
  let rows: TransactionRow[] = [];
  let selected = 0;
  root.innerHTML = `<div class="panes history">
      <section class="pane pane-main hist-main">
        <div class="chips hist-chips" id="h-presets">${PRESETS.map(([k, l]) => `<button class="chip ${k === "today" ? "is-on" : ""}" data-p="${k}">${l}</button>`).join("")}</div>
        <div class="chips hist-chips" id="h-kinds"><button class="chip is-on" data-k="">Tout</button>${Object.entries(KIND_LABEL)
          .map(([k, l]) => `<button class="chip" data-k="${k}">${k === "refill" ? "Réappro." : l}</button>`)
          .join("")}</div>
        <div id="h-body"><div class="empty"><p>Chargement…</p></div></div>
      </section>
      <aside class="pane pane-side hist-side" id="h-side"></aside>
    </div>`;

  const title = (r: TransactionRow) => (r.kind === "cancel" ? (/dépôt/i.test(r.note) ? "Dépôt annulé" : "Vente annulée") : KIND_LABEL[r.kind] ?? r.kind);
  const amount = (r: TransactionRow) => {
    if (r.kind === "cancel") return money(r.dueCents !== null ? r.dueCents : r.inCents);
    if (r.dueCents !== null) return money(r.dueCents);
    if (r.kind === "payout" || r.kind === "collect") return `− ${money(r.outCents)}`;
    return money(r.inCents || r.outCents);
  };
  const sub = (r: TransactionRow) => {
    // L'essentiel d'abord (heure, rendu) : le nom du vendeur est coupé en premier sur un petit écran.
    const p: string[] = [hhmm(r.ts)];
    if (r.kind === "sale" && r.method === "card") p.push("carte");
    else if (r.outCents && (r.kind === "sale" || r.kind === "cancel")) p.push(`rendu ${money(r.outCents)}`);
    p.push(esc(r.user));
    return p.join(" · ");
  };

  const load = async () => {
    const list = await window.api.call<TransactionRow[]>("history.list", from, to);
    rows = Array.isArray(list) ? list : [];
    draw();
  };

  function draw(): void {
    const body = $("#h-body", root);
    const list = kind ? rows.filter((r) => r.kind === kind) : rows;
    const okRows = list.filter((r) => r.ok && r.kind !== "cancel");
    const sales = okRows.filter((r) => r.kind === "sale").reduce((s, r) => s + (r.dueCents ?? 0), 0);
    if (!list.length) {
      body.innerHTML = `<div class="empty"><div class="empty-icon">${icon("history")}</div><h2>Aucune opération</h2><p>Rien sur cette période.</p></div>`;
      $("#h-side", root).innerHTML = "";
      return;
    }
    const days = new Map<string, TransactionRow[]>();
    for (const r of list) {
      const d = new Date(r.ts).toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" });
      if (!days.has(d)) days.set(d, []);
      days.get(d)!.push(r);
    }
    body.innerHTML = `<div class="hist-sum card">
        <div><span>Ventes</span><strong>${money(sales)}</strong></div>
        <div><span>Reçu</span><strong>${money(okRows.reduce((s, r) => s + r.inCents, 0))}</strong></div>
        <div><span>Rendu / sorti</span><strong>${money(okRows.reduce((s, r) => s + r.outCents, 0))}</strong></div>
      </div>
      ${[...days]
        .map(
          ([day, items]) => `<h2 class="section-title">${esc(day.charAt(0).toUpperCase() + day.slice(1))} · ${items.length}</h2>
          <div class="card list hist-list">${items
            .map(
              (r) => `<button class="list-item hist-row ${r.ok || r.kind === "cancel" ? "" : "is-failed"} ${r.id === selected ? "is-selected" : ""}" data-id="${r.id}">
                <span class="list-lead kind-${r.kind}">${icon(r.method === "card" ? "card" : KIND_ICON[r.kind] ?? "doc")}</span>
                <div class="list-body"><span class="list-title">${title(r)}</span><span class="list-sub">${sub(r)}</span></div>
                <span class="list-trail"><strong>${amount(r)}</strong>${r.ok || r.kind === "cancel" ? "" : `<span class="tone-bad-text">Échec</span>`}</span>
              </button>`
            )
            .join("")}</div>`
        )
        .join("")}`;
    for (const b of $$<HTMLButtonElement>(".hist-row", body)) b.addEventListener("click", () => openDetail(rows.find((x) => x.id === Number(b.dataset.id))!));
    if (wide()) openDetail(list.find((r) => r.id === selected) ?? list[0], true);
  }

  function detailHtml(r: TransactionRow, hero = true): string {
    return `<div class="detail">
        ${hero ? `<div class="detail-hero"><span class="list-lead kind-${r.kind}">${icon(r.method === "card" ? "card" : KIND_ICON[r.kind] ?? "doc")}</span>
          <div><h2>${title(r)} n° ${r.id}</h2><p class="muted">${new Date(r.ts).toLocaleString(locale(), { dateStyle: "long", timeStyle: "short" })} · ${esc(r.user)}</p></div></div>` : `<p class="muted detail-when">${new Date(r.ts).toLocaleString(locale(), { dateStyle: "long", timeStyle: "short" })} · ${esc(r.user)}</p>`}
        <div class="detail-rows">
          ${r.dueCents !== null ? `<div><span>Montant</span><strong>${money(r.dueCents)}</strong></div>` : ""}
          ${r.method === "card" ? `<div><span>Paiement</span><strong>Carte</strong></div>` : ""}
          <div><span>Reçu</span><strong>${money(r.inCents)}</strong></div>
          <div><span>Rendu / sorti</span><strong>${money(r.outCents)}</strong></div>
          ${r.ticketNo ? `<div><span>Ticket</span><strong>n° ${r.ticketNo}</strong></div>` : ""}
          <div><span>Résultat</span><strong class="${r.ok ? "tone-ok-text" : r.kind === "cancel" ? "" : "tone-bad-text"}">${r.kind === "cancel" ? "Annulée" : r.ok ? "Réussie" : "Échec"}</strong></div>
        </div>
        ${r.note && !/:\s*OK$/i.test(r.note) ? `<p class="muted detail-note">${esc(r.note)}</p>` : ""}
        ${r.items?.length ? `<h3 class="section-title">Articles</h3><div class="list card">${r.items.map((i) => `<div class="list-item is-static"><div class="list-body"><span class="list-title">${i.qty} × ${esc(i.name)}</span></div><span class="list-trail"><strong>${money(i.qty * i.priceCents)}</strong></span></div>`).join("")}</div>` : ""}
        ${r.inLines.length ? `<h3 class="section-title">Reçu</h3>${cashRow(r.inLines)}` : ""}
        ${r.outLines.length ? `<h3 class="section-title">Rendu / sorti</h3>${cashRow(r.outLines)}` : ""}
      </div>`;
  }

  function openDetail(r: TransactionRow | undefined, side = false): void {
    if (!r) return;
    selected = r.id;
    if (side || wide()) {
      $("#h-side", root).innerHTML = `<div class="card side-card">${detailHtml(r)}</div>`;
      for (const b of $$(".hist-row", root)) b.classList.toggle("is-selected", Number(b.dataset.id) === r.id);
      return;
    }
    void sheet<void>({ title: `${title(r)} n° ${r.id}` }, (body) => {
      body.innerHTML = `<div class="sheet-pad">${detailHtml(r, false)}</div>`;
    });
  }

  for (const c of $$<HTMLButtonElement>("#h-presets .chip", root))
    c.addEventListener("click", async () => {
      if (c.dataset.p === "custom") {
        const r = await pickDates(from, to);
        if (!r) return;
        [from, to] = r;
      } else [from, to] = presetRange(c.dataset.p!);
      preset = c.dataset.p!;
      for (const x of $$("#h-presets .chip", root)) x.classList.toggle("is-on", x === c);
      if (preset === "custom") c.textContent = `${new Date(from).toLocaleDateString(locale(), { day: "numeric", month: "short" })} – ${new Date(to).toLocaleDateString(locale(), { day: "numeric", month: "short" })}`;
      await load();
    });
  for (const c of $$<HTMLButtonElement>("#h-kinds .chip", root))
    c.addEventListener("click", () => {
      kind = c.dataset.k ?? "";
      for (const x of $$("#h-kinds .chip", root)) x.classList.toggle("is-on", x === c);
      draw();
    });

  void load();
}
