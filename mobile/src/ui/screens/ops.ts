/**
 * Opérations sur les espèces : comptage en direct (dépôt, réapprovisionnement,
 * échange), choix de la monnaie à rendre, sortie d'espèces.
 * Même déroulé que l'interface Windows (mêmes actions du logiciel).
 */
import { $, $$, aggregateLines, amountDisplay, cashImg, cashRow, esc, money, sumCents } from "../lib";
import { icon } from "../icons";
import { keypad } from "../keypad";
import { S, onFcc } from "../state";
import { busy, confirm, report, snackbar } from "../ui";

export interface LiveCfg {
  intro: string;
  start: string;
  end: string;
  cancel: string;
  endLabel?: string;
  cancelLabel?: string;
  done: (r: MoneyResult) => void;
}

/** Comptage en direct : Démarrer → espèces comptées au fur et à mesure → Valider ou Annuler. */
export function liveCount(el: HTMLElement, cfg: LiveCfg): void {
  const cancelLabel = cfg.cancelLabel ?? "Annuler et rendre les espèces";
  el.innerHTML = `<div class="flow">
      <p class="flow-intro">${esc(cfg.intro)}</p>
      <div class="display flow-display"><div class="display-label"><span>Compté</span><span id="lc-status"></span></div><div class="display-amount" id="lc-total">${money(0)}</div></div>
      <div class="pay-cash" id="lc-lines"></div>
      <div class="flow-actions">
        <button class="btn btn-filled btn-xl btn-block" id="lc-start">${icon("deposit")}<span>Démarrer</span></button>
        <button class="btn btn-filled btn-xl btn-block" id="lc-end" hidden>${icon("check")}<span>${esc(cfg.endLabel ?? "Terminer et valider")}</span></button>
        <button class="btn btn-danger-tonal btn-lg btn-block" id="lc-cancel" hidden>${icon("cancel")}<span>${esc(cancelLabel)}</span></button>
      </div>
    </div>`;
  const counted = new Map<string, DenomLine>();
  const startBtn = $<HTMLButtonElement>("#lc-start", el);
  const endBtn = $<HTMLButtonElement>("#lc-end", el);
  const cancelBtn = $<HTMLButtonElement>("#lc-cancel", el);
  const draw = () => {
    const lines = [...counted.values()];
    $("#lc-total", el).textContent = money(sumCents(lines));
    $("#lc-lines", el).innerHTML = cashRow(lines);
  };
  const setActive = (on: boolean) => {
    S.paying = on;
    startBtn.hidden = on;
    endBtn.hidden = !on;
    cancelBtn.hidden = !on;
  };
  onFcc((e) => {
    if (!el.isConnected) return;
    if (e.kind === "deposit") {
      for (const k of [...counted.keys()]) if (counted.get(k)!.devid === e.devid) counted.delete(k);
      for (const l of e.lines) counted.set(`${l.devid}|${l.fv}`, l);
      draw();
    }
    if (e.kind === "status") $("#lc-status", el).textContent = e.label;
  });
  startBtn.addEventListener("click", () =>
    void busy(startBtn, async () => {
      const r = await window.api.call<OpResult>(cfg.start);
      if (!report(r, "Insérez les espèces dans la machine.")) return;
      setActive(true);
    })
  );
  endBtn.addEventListener("click", () =>
    void busy(endBtn, async () => {
      const r = await window.api.call<MoneyResult>(cfg.end);
      if (!report(r)) return;
      S.paying = false;
      cfg.done(r);
    })
  );
  cancelBtn.addEventListener("click", async () => {
    cancelBtn.disabled = true;
    $("span", cancelBtn).textContent = "Annulation…";
    const r = await window.api.call<OpResult>(cfg.cancel);
    if (report(r, "Annulé : espèces restituées.")) {
      S.paying = false;
      return liveCount(el, cfg);
    }
    cancelBtn.disabled = false;
    $("span", cancelBtn).textContent = cancelLabel;
  });
}

/** Écran de fin d'opération (icône, montant, espèces, bouton). */
export function doneView(el: HTMLElement, opts: { title: string; amount: number; lines?: DenomLine[]; outLines?: DenomLine[]; again?: { label: string; run: () => void } }): void {
  el.innerHTML = `<div class="result is-ok flow-result">
      <div class="result-icon">${icon("check")}</div>
      <h2 class="result-title">${esc(opts.title)}</h2>
      <div class="change is-none"><strong>${money(opts.amount)}</strong></div>
      ${opts.lines?.length ? `<h3 class="result-sub">${opts.outLines ? "Reçu" : "Détail"}</h3>${cashRow(opts.lines)}` : ""}
      ${opts.outLines?.length ? `<h3 class="result-sub">Rendu</h3>${cashRow(opts.outLines)}` : ""}
      ${opts.again ? `<div class="result-actions"><button class="btn btn-filled btn-xl btn-block" id="dv-again">${esc(opts.again.label)}</button></div>` : ""}
    </div>`;
  if (opts.again) $("#dv-again", el).addEventListener("click", opts.again.run);
}

// ---------------------------------------------------------------- dépôt

export function renderDeposit(el: HTMLElement): void {
  liveCount(el, {
    intro: "Dépôt d'espèces sans vente (fond de caisse, apport…). Les espèces restent dans la machine.",
    start: "deposit.start",
    end: "deposit.end",
    cancel: "deposit.cancel",
    cancelLabel: "Annuler le dépôt et rendre les espèces",
    done: (r) => doneView(el, { title: "Dépôt enregistré", amount: r.inCents, lines: r.inLines, again: { label: "Nouveau dépôt", run: () => renderDeposit(el) } }),
  });
}

export function renderRefill(el: HTMLElement): void {
  liveCount(el, {
    intro: "Ajoutez de la monnaie dans les recycleurs pour pouvoir rendre (fond de caisse, monnaie).",
    start: "refill.start",
    end: "refill.end",
    cancel: "refill.cancel",
    done: (r) => doneView(el, { title: "Réapprovisionné", amount: r.inCents, lines: r.inLines, again: { label: "Nouveau réapprovisionnement", run: () => renderRefill(el) } }),
  });
}

// ---------------------------------------------------------------- échange

export function renderExchange(el: HTMLElement): void {
  liveCount(el, {
    intro: "1. Le client dépose ses espèces.  2. Choisissez les billets et pièces à lui rendre pour le même montant.",
    start: "exchange.start",
    end: "exchange.received",
    cancel: "deposit.cancel",
    endLabel: "Choisir la monnaie à rendre",
    done: (received) => void chooseGive(el, received),
  });
}

async function chooseGive(el: HTMLElement, received: MoneyResult): Promise<void> {
  const inv = await window.api.call<OpResult & { inventory?: InventorySnapshot }>("fcc.inventory");
  const avail = inv.inventory ? aggregateLines(inv.inventory.dispensable).filter((l) => l.piece > 0) : [];
  const give = new Map<string, number>();
  S.paying = true;
  el.innerHTML = `<div class="flow">
      <div class="pay-figs pay-figs-3">
        <div><span>Déposé</span><strong>${money(received.inCents)}</strong></div>
        <div><span>Choisi</span><strong id="ex-sel">${money(0)}</strong></div>
        <div><span>Reste</span><strong id="ex-rest">${money(received.inCents)}</strong></div>
      </div>
      <div class="picks">${avail
        .map(
          (l) => `<div class="pick" data-fv="${esc(l.fv)}"><div class="pick-img">${cashImg(l, 40)}</div>
            <div class="pick-info"><small>${l.piece} disponible(s)</small></div>
            <div class="stepper"><button class="icon-btn" data-d="-1" aria-label="Retirer">${icon("minus")}</button><b data-n>0</b><button class="icon-btn" data-d="1" aria-label="Ajouter">${icon("plus")}</button></div></div>`
        )
        .join("")}</div>
      <div class="flow-actions">
        <button class="btn btn-filled btn-xl btn-block" id="ex-ok" disabled>Rendre la sélection</button>
        <button class="btn btn-outlined btn-lg btn-block" id="ex-refund">Rendre le dépôt tel quel</button>
      </div>
    </div>`;
  const lines = () => avail.map((l) => ({ ...l, piece: give.get(l.fv) ?? 0 })).filter((l) => l.piece > 0);
  const draw = () => {
    const sel = sumCents(lines());
    $("#ex-sel", el).textContent = money(sel);
    $("#ex-rest", el).textContent = money(received.inCents - sel);
    $<HTMLButtonElement>("#ex-ok", el).disabled = sel !== received.inCents;
  };
  for (const p of $$<HTMLElement>(".pick", el))
    p.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-d]");
      if (!b) return;
      const fv = p.dataset.fv!;
      const max = avail.find((l) => l.fv === fv)!.piece;
      const n = Math.max(0, Math.min(max, (give.get(fv) ?? 0) + Number(b.dataset.d)));
      give.set(fv, n);
      $("[data-n]", p).textContent = String(n);
      p.classList.toggle("is-on", n > 0);
      draw();
    });
  const finish = async (btn: HTMLButtonElement, giveLines: DenomLine[], msg: string) => {
    await busy(btn, async () => {
      const r = await window.api.call<MoneyResult>("exchange.give", received.inCents, received.inLines, giveLines);
      if (!report(r, msg)) return;
      S.paying = false;
      doneView(el, { title: "Échange effectué", amount: received.inCents, lines: r.inLines, outLines: r.outLines, again: { label: "Nouvel échange", run: () => renderExchange(el) } });
    });
  };
  $("#ex-ok", el).addEventListener("click", (e) => void finish(e.currentTarget as HTMLButtonElement, lines(), "Échange effectué."));
  $("#ex-refund", el).addEventListener("click", (e) => void finish(e.currentTarget as HTMLButtonElement, received.inLines, "Dépôt rendu au client."));
}

// ---------------------------------------------------------------- sortie

export function renderPayout(el: HTMLElement): void {
  const reasons = ["Remboursement client", "Paiement fournisseur", "Retrait de caisse", "Autre"];
  let reason = reasons[0];
  el.innerHTML = `<div class="flow payout">
      <div class="display"><div class="display-label"><span>Montant à sortir</span></div><div class="display-amount" id="po-amount"></div></div>
      <div class="chips flow-chips" id="po-reason">${reasons.map((r, i) => `<button class="chip ${i === 0 ? "is-on" : ""}" data-r="${esc(r)}">${esc(r)}</button>`).join("")}</div>
      <div class="sale-pad" id="po-pad"></div>
      <button class="btn btn-filled btn-xl btn-block" id="po-go" disabled>${icon("payout")}<span>Sortir les espèces</span></button>
      <p class="muted flow-hint">La machine choisit les billets et pièces parmi la monnaie disponible.</p>
    </div>`;
  const amount = $("#po-amount", el);
  const go = $<HTMLButtonElement>("#po-go", el);
  const pad = keypad($("#po-pad", el), {
    mode: "money",
    onChange: (text, cents) => {
      amount.innerHTML = amountDisplay(text);
      go.disabled = cents <= 0;
    },
  });
  pad.set("");
  for (const c of $$<HTMLButtonElement>("#po-reason .chip", el))
    c.addEventListener("click", () => {
      reason = c.dataset.r!;
      for (const x of $$("#po-reason .chip", el)) x.classList.toggle("is-on", x === c);
    });
  go.addEventListener("click", async () => {
    const cents = pad.cents();
    if (cents <= 0) return snackbar("Saisissez un montant.", "error");
    if (!(await confirm("Sortie d'espèces", `Sortir ${money(cents)} (${reason}) ?`, "Sortir"))) return;
    await busy(go, async () => {
      const r = await window.api.call<MoneyResult>("payout", cents, reason);
      if (!report(r, `${money(cents)} sortis.`)) return;
      pad.destroy();
      doneView(el, { title: reason, amount: r.outCents || cents, lines: r.outLines, again: { label: "Nouvelle sortie", run: () => renderPayout(el) } });
    });
  });
}

/** Action simple sur la machine (avec confirmation éventuelle). */
export async function machineAction(call: string, label: string, confirmText?: string, danger = false): Promise<void> {
  if (S.cashier.connection !== "connected") return snackbar("Machine déconnectée.", "error");
  if (confirmText && !(await confirm(label, confirmText, "Confirmer", danger))) return;
  report(await window.api.call<OpResult>(call));
}
