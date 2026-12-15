/**
 * Statistiques d'une période et clôture de caisse (même calcul que Windows :
 * stats.period, stats.closing).
 */
import { $, $$, esc, locale, money } from "../lib";
import { icon } from "../icons";
import { S } from "../state";
import { busy, confirm, sheet, snackbar } from "../ui";
import { PRESETS, pickDates, presetRange } from "./history";

export function renderStats(root: HTMLElement): void {
  let [from, to] = presetRange("today");
  root.innerHTML = `<div class="stats">
      <div class="chips hist-chips" id="st-presets">${PRESETS.map(([k, l]) => `<button class="chip ${k === "today" ? "is-on" : ""}" data-p="${k}">${l}</button>`).join("")}</div>
      <div class="screen-pad" id="st-body"><div class="empty"><p>Chargement…</p></div></div>
    </div>`;
  const load = async () => {
    const s = await window.api.call<PeriodStats>("stats.period", from, to);
    $("#st-body", root).innerHTML = statsHtml(s);
    document.getElementById("st-close")?.addEventListener("click", (e) => void closing(e.currentTarget as HTMLButtonElement));
  };
  for (const c of $$<HTMLButtonElement>("#st-presets .chip", root))
    c.addEventListener("click", async () => {
      if (c.dataset.p === "custom") {
        const r = await pickDates(from, to);
        if (!r) return;
        [from, to] = r;
        c.textContent = `${new Date(from).toLocaleDateString(locale(), { day: "numeric", month: "short" })} – ${new Date(to).toLocaleDateString(locale(), { day: "numeric", month: "short" })}`;
      } else [from, to] = presetRange(c.dataset.p!);
      for (const x of $$("#st-presets .chip", root)) x.classList.toggle("is-on", x === c);
      await load();
    });
  void load();
}

function statsHtml(s: PeriodStats): string {
  const maxHour = Math.max(1, ...s.byHour.map((h) => h.salesCents));
  const cash = s.salesCents - (s.cardSalesCents ?? 0);
  return `<div class="kpis stats-kpis">
      <div class="kpi kpi-main kpi-wide"><span>Chiffre d'affaires</span><strong>${money(s.salesCents)}</strong></div>
      <div class="kpi"><span>Ventes</span><strong>${s.salesCount}</strong></div>
      <div class="kpi"><span>Panier moyen</span><strong>${money(s.averageSaleCents)}</strong></div>
      <div class="kpi"><span>Espèces</span><strong>${money(cash)}</strong></div>
      <div class="kpi"><span>Carte (${s.cardSalesCount ?? 0})</span><strong>${money(s.cardSalesCents ?? 0)}</strong></div>
    </div>
    ${S.user?.role === "admin" ? `<button class="btn btn-tonal btn-lg btn-block stats-close" id="st-close">${icon("receipt")}<span>Clôture de caisse</span></button>` : ""}
    <h2 class="section-title">Mouvements d'espèces</h2>
    <div class="card list">
      ${[
        ["Monnaie rendue", money(s.changeGivenCents)],
        ["Dépôts", money(s.depositsCents)],
        [`Sorties (${s.payoutsCount})`, money(s.payoutsCents)],
        ["Réapprovisionné", money(s.refillsCents)],
        ["Collecté", money(s.collectsCents)],
        ["Ventes annulées", String(s.cancelledCount)],
      ]
        .map(([l, v]) => `<div class="list-item is-static"><div class="list-body"><span class="list-title">${esc(l)}</span></div><span class="list-trail"><strong>${esc(v)}</strong></span></div>`)
        .join("")}
    </div>
    <div class="stats-grid">
      <section><h2 class="section-title">Ventes par heure</h2><div class="card bars">${
        s.byHour.length
          ? s.byHour
              .map((h) => `<div class="bar-row"><span>${String(h.hour).padStart(2, "0")} h</span><div class="bar"><span style="width:${Math.max(2, (h.salesCents / maxHour) * 100)}%"></span></div><b>${money(h.salesCents)}</b></div>`)
              .join("")
          : `<div class="empty"><p>Aucune vente.</p></div>`
      }</div></section>
      <section><h2 class="section-title">Par vendeur</h2><div class="card list">${
        s.byUser.length
          ? s.byUser
              .map((u) => `<div class="list-item is-static"><span class="avatar">${esc(u.user.slice(0, 1).toUpperCase())}</span><div class="list-body"><span class="list-title">${esc(u.user)}</span><span class="list-sub">${u.salesCount} vente(s)</span></div><span class="list-trail"><strong>${money(u.salesCents)}</strong></span></div>`)
              .join("")
          : `<div class="empty"><p>Aucune vente.</p></div>`
      }</div></section>
      <section><h2 class="section-title">Articles les plus vendus</h2><div class="card list">${
        s.topItems?.length
          ? s.topItems
              .map((i) => `<div class="list-item is-static"><div class="list-body"><span class="list-title">${esc(i.name)}</span><span class="list-sub">${i.qty} vendu(s)</span></div><span class="list-trail"><strong>${money(i.cents)}</strong></span></div>`)
              .join("")
          : `<div class="empty"><p>Aucun article vendu sur la période.</p></div>`
      }</div></section>
    </div>`;
}

async function closing(btn: HTMLButtonElement): Promise<void> {
  if (S.cashier.connection !== "connected") return snackbar("Connectez la machine pour relever l'encaisse.", "error");
  if (!(await confirm("Clôture de caisse", "Relever l'encaisse actuelle et établir la clôture du jour ?", "Clôturer"))) return;
  await busy(btn, async () => {
    const r = await window.api.call<{ ok: boolean; message?: string; stats: PeriodStats; openingCents: number | null; closingCents: number; closingLines: DenomLine[]; expectedCents: number | null }>("stats.closing");
    if (!r.ok) return void snackbar(r.message ?? "Clôture impossible.", "error");
    const gap = r.expectedCents === null ? null : r.closingCents - r.expectedCents;
    const rows: Array<[string, string, boolean?]> = [
      ["Encaisse d'ouverture", r.openingCents === null ? "-" : money(r.openingCents)],
      ["Ventes", `${r.stats.salesCount} · ${money(r.stats.salesCents)}`],
      ["Dont carte", `${r.stats.cardSalesCount ?? 0} · ${money(r.stats.cardSalesCents ?? 0)}`],
      ["Dont espèces", money(r.stats.salesCents - (r.stats.cardSalesCents ?? 0))],
      ["Dépôts", money(r.stats.depositsCents)],
      ["Réapprovisionné", money(r.stats.refillsCents)],
      ["Sorties", money(r.stats.payoutsCents)],
      ["Collecté", money(r.stats.collectsCents)],
      ["Encaisse théorique", r.expectedCents === null ? "-" : money(r.expectedCents)],
      ["Encaisse réelle", money(r.closingCents), true],
      ["Écart", gap === null ? "-" : money(gap), true],
    ];
    await sheet<void>({ title: "Clôture de caisse" }, (body) => {
      body.innerHTML = `<div class="sheet-pad"><div class="detail-rows">${rows.map(([l, v, strong]) => `<div class="${strong ? "is-strong" : ""}"><span>${esc(l)}</span><strong>${esc(v)}</strong></div>`).join("")}</div>
        ${gap !== null && gap !== 0 ? `<div class="notice is-error">${icon("alert")}<p>Écart entre l'encaisse théorique et le contenu réel de la machine.</p></div>` : ""}
        ${r.openingCents === null ? `<p class="muted">Pas de relevé d'ouverture aujourd'hui : l'écart ne peut pas être calculé.</p>` : ""}</div>`;
    });
  });
}
