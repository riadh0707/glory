/**
 * Encaisse : ce qu'il y a dans la machine. Recycleurs (l'argent qui sert à
 * rendre) et bac / cassette de collecte (à vider). Même calcul que
 * l'interface Windows (inventoryViews / stockHtml).
 */
import { $, aggregateLines, cashImg, esc, hhmm, isCoin, money, sumCents } from "../lib";
import { icon } from "../icons";
import { S, onFcc } from "../state";
import { connectMachine, refresh } from "../shell";

const UNIT_STATUS: Record<number, { label: string; tone: "bad" | "warn" | "ok" | "off" }> = {
  0: { label: "Vide", tone: "bad" },
  1: { label: "Presque vide", tone: "warn" },
  2: { label: "Normal", tone: "ok" },
  3: { label: "Presque plein", tone: "warn" },
  4: { label: "Plein", tone: "bad" },
  20: { label: "Restreint", tone: "warn" },
  21: { label: "Absent", tone: "bad" },
  22: { label: "Non disponible", tone: "off" },
};

const pieces = (lines: DenomLine[]) => lines.reduce((s, l) => s + l.piece, 0);

export function inventoryViews(inv: InventorySnapshot): { recycler: DenomLine[]; collection: DenomLine[] } {
  const pick = (kinds: string[]) => aggregateLines(inv.units.filter((u) => kinds.includes(u.kind)).flatMap((u) => u.lines.map((l) => ({ ...l, devid: u.devid }))));
  const hasUnits = inv.units.some((u) => u.kind === "stacker" || u.kind === "mixed");
  return { recycler: hasUnits ? pick(["stacker", "mixed"]) : aggregateLines(inv.dispensable), collection: pick(["cassette"]) };
}

/** Écran « machine déconnectée » commun aux écrans qui en ont besoin. */
export function needMachine(root: HTMLElement): boolean {
  if (S.cashier.connection === "connected") return true;
  root.innerHTML = `<div class="empty"><div class="empty-icon">${icon("plug")}</div><h2>Machine déconnectée</h2>
    <p>Connectez la machine Glory pour voir et gérer les espèces.</p>
    <button class="btn btn-filled btn-lg" id="nm-conn">${icon("plug")}<span>Connecter la machine</span></button></div>`;
  $("#nm-conn", root).addEventListener("click", async (e) => {
    if (await connectMachine(e.currentTarget as HTMLButtonElement)) refresh();
  });
  return false;
}

export async function renderStock(root: HTMLElement): Promise<void> {
  if (!needMachine(root)) return;
  root.innerHTML = `<div class="screen-pad stock"><div id="inv-body"><div class="empty"><p>Chargement…</p></div></div></div>`;
  let loading = false;
  const load = async () => {
    if (loading) return;
    loading = true;
    try {
      const r = await window.api.call<OpResult & { inventory?: InventorySnapshot }>("fcc.inventory");
      const body = document.getElementById("inv-body");
      if (!body) return;
      if (!r.ok || !r.inventory) return void (body.innerHTML = `<div class="empty"><div class="empty-icon">${icon("alert")}</div><p>${esc(r.message)}</p></div>`);
      body.innerHTML = stockHtml(r.inventory);
    } finally {
      loading = false;
    }
  };
  // Mise à jour après chaque mouvement d'espèces, et toutes les 20 s.
  let pending = 0;
  onFcc((e) => {
    if (e.kind === "deposit" || e.kind === "unit" || (e.kind === "status" && (e.status === 1 || e.status === 0))) {
      clearTimeout(pending);
      pending = window.setTimeout(() => void load(), 1200);
    }
  });
  const timer = window.setInterval(() => (root.isConnected && root.dataset.screen === "stock" ? void load() : clearInterval(timer)), 20_000);
  await load();
}

function stockHtml(inv: InventorySnapshot): string {
  const { recycler, collection } = inventoryViews(inv);
  const dispensable = aggregateLines(inv.dispensable);
  const recCents = sumCents(recycler);
  const colCents = sumCents(collection);
  const known = new Map<string, DenomLine>();
  for (const u of inv.units) if (u.kind === "stacker") for (const l of u.lines) if (Number(l.fv) > 0) known.set(`${u.devid}|${l.cc}|${l.fv}`, { ...l, devid: u.devid, piece: 0 });
  for (const l of recycler) known.set(`${l.devid}|${l.cc}|${l.fv}`, { ...l });
  const all = [...known.values()].sort((a, b) => Number(b.fv) - Number(a.fv));
  const notes = all.filter((l) => !isCoin(l));
  const coins = all.filter(isCoin);
  const unitFor = (l: DenomLine) => inv.units.find((u) => u.kind === "stacker" && u.devid === l.devid && u.lines.some((x) => x.fv === l.fv && x.cc === l.cc));

  const row = (l: DenomLine) => {
    const u = unitFor(l);
    const inUnit = u ? pieces(u.lines) : l.piece;
    const st = u ? (UNIT_STATUS[u.status] ?? { label: `État ${u.status}`, tone: "off" as const }) : null;
    const pct = u && u.max > 0 ? Math.min(100, Math.round((inUnit / u.max) * 100)) : 0;
    const disp = dispensable.find((d) => d.fv === l.fv && d.cc === l.cc && d.devid === l.devid)?.piece ?? l.piece;
    const inBox = collection.find((d) => d.fv === l.fv && d.cc === l.cc)?.piece ?? 0;
    const tone = l.piece === 0 ? "bad" : st?.tone ?? "off";
    return `<div class="denom ${l.piece === 0 ? "is-empty" : ""}">
        <div class="denom-img">${cashImg(l, isCoin(l) ? 44 : 40)}</div>
        <div class="denom-body">
          <div class="denom-top"><strong>${l.piece}</strong><span>${isCoin(l) ? "pièces" : "billets"}</span><b>${money(l.piece * Number(l.fv))}</b></div>
          ${u ? `<div class="gauge"><span class="tone-${tone}" style="width:${pct}%"></span></div>
          <div class="denom-meta"><span class="tone-${tone}-text">${esc(l.piece === 0 ? "Vide" : st!.label)}</span><span>${inUnit} / ${u.max}</span></div>` : ""}
          ${disp !== l.piece ? `<div class="denom-meta">${disp} utilisable(s) pour rendre</div>` : ""}
          ${inBox ? `<div class="denom-meta tone-warn-text">+ ${inBox} dans le bac à vider</div>` : ""}
        </div>
      </div>`;
  };

  return `<div class="kpis stock-kpis">
      <div class="kpi kpi-main"><span>Pour rendre la monnaie</span><strong>${money(recCents)}</strong></div>
      <div class="kpi ${colCents ? "is-warn" : ""}"><span>Bac / cassette à vider</span><strong>${money(colCents)}</strong></div>
      <div class="kpi"><span>Total dans la machine</span><strong>${money(recCents + colCents)}</strong></div>
      <div class="kpi"><span>Billets / pièces</span><strong>${pieces(notes)} / ${pieces(coins)}</strong></div>
    </div>
    ${colCents ? `<div class="notice">${icon("collect")}<p><b>${money(colCents)} collectés attendent d'être retirés.</b> Ils ne servent plus à rendre la monnaie : videz le bac ou la cassette (Plus → Gestion → Cassettes).</p></div>` : ""}
    <h2 class="section-title">Billets</h2>
    <div class="denoms card">${notes.map(row).join("") || `<div class="empty"><p>Aucun billet.</p></div>`}</div>
    <h2 class="section-title">Pièces</h2>
    <div class="denoms card">${coins.map(row).join("") || `<div class="empty"><p>Aucune pièce.</p></div>`}</div>
    ${
      inv.units.some((u) => u.kind === "cassette")
        ? `<h2 class="section-title">Bac et cassette de collecte</h2><div class="card list">${inv.units
            .filter((u) => u.kind === "cassette")
            .map((u) => {
              const st = UNIT_STATUS[u.status] ?? { label: `État ${u.status}`, tone: "off" };
              return `<div class="list-item is-static"><span class="list-lead">${icon("collect")}</span>
                <div class="list-body"><span class="list-title">${u.devid === "2" ? "Bac des pièces" : "Cassette des billets"}</span><span class="list-sub">${esc(pieces(u.lines) ? st.label : "Vide")}</span></div>
                <span class="list-trail"><strong>${money(sumCents(u.lines))}</strong></span></div>`;
            })
            .join("")}</div>`
        : ""
    }
    <p class="stamp muted">Mis à jour à ${hhmm(new Date())}</p>`;
}
