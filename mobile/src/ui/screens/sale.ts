/**
 * Vente. Téléphone : afficheur + pavé + Encaisser, panier et articles en
 * panneaux du bas, paiement et résultat en plein écran. Tablette (ou
 * téléphone à l'horizontale) : saisie à gauche, ticket / paiement à droite.
 * Même déroulé que MedaCash Windows (sale.start, sale.cancel, sale.card).
 */
import { $, $$, amountDisplay, cashRow, esc, hhmm, money, sumCents, ymd } from "../lib";
import { icon } from "../icons";
import { keypad, Keypad } from "../keypad";
import { S, onFcc } from "../state";
import { connectMachine } from "../shell";
import { busy, page, report, sheet, snackbar } from "../ui";

/** Panier de la vente en cours (gardé si on change d'onglet). */
const basket: SaleItem[] = [];
const basketTotal = () => basket.reduce((s, i) => s + i.priceCents * i.qty, 0);
const basketCount = () => basket.reduce((s, i) => s + i.qty, 0);

function addToBasket(p: { code: string; name: string; priceCents: number }, qty = 1): void {
  const same = basket.find((i) => i.code && i.code === p.code && i.priceCents === p.priceCents);
  if (same) same.qty += qty;
  else basket.push({ code: p.code, name: p.name, priceCents: p.priceCents, qty });
}

/** Volet du ticket visible (tablette, téléphone à l'horizontale, tablette en portrait) : mêmes conditions que screens.css. */
const wide = () => matchMedia("(min-width: 840px), (min-width: 600px) and (max-height: 500px), (min-width: 600px) and (min-height: 900px)").matches;

export function renderSale(root: HTMLElement): void {
  root.innerHTML = `<div class="panes sale">
    <section class="pane pane-main sale-entry">
      <div class="sale-banner" id="sale-banner" hidden></div>
      <div class="display">
        <div class="display-label"><span id="sale-label">Montant de la vente</span><span id="sale-sub"></span></div>
        <div class="display-amount" id="sale-amount"></div>
      </div>
      <div class="sale-tools">
        <button class="btn btn-tonal" id="sale-products">${icon("grid")}<span>Articles</span></button>
        <button class="btn btn-tonal" id="sale-basket">${icon("cart")}<span id="sale-basket-label">Panier</span></button>
        <button class="btn btn-tonal" id="sale-add" title="Ajouter le montant tapé au panier">${icon("plus")}<span>Ajouter</span></button>
      </div>
      <div class="sale-pad" id="sale-pad"></div>
      <div class="sale-cta">
        <button class="btn btn-outlined btn-xl sale-card" id="sale-card" aria-label="Paiement par carte">${icon("card")}<span>Carte</span></button>
        <button class="btn btn-filled btn-xl sale-go" id="sale-go">${icon("cash")}<span id="sale-go-label">Encaisser</span></button>
      </div>
    </section>
    <aside class="pane pane-side sale-side" id="sale-side"></aside>
  </div>`;

  const amountEl = $("#sale-amount", root);
  const goBtn = $<HTMLButtonElement>("#sale-go", root);
  const addBtn = $<HTMLButtonElement>("#sale-add", root);
  const cardBtn = $<HTMLButtonElement>("#sale-card", root);
  cardBtn.hidden = S.settings?.cardPayments === false;
  let typedText = "";
  let typedCents = 0;
  /** Un résultat (paiement accepté / refusé) est affiché : le volet de droite le garde. */
  let showingResult = false;

  const pad: Keypad = keypad($("#sale-pad", root), {
    mode: "money",
    onChange: (text, cents) => {
      typedText = text;
      typedCents = cents;
      refresh();
    },
    onEnter: () => void startCash(),
  });

  const due = () => (basket.length ? basketTotal() + typedCents : typedCents);

  /** Afficheur, boutons et volet de droite selon le panier et la saisie. */
  function refresh(side = true): void {
    const total = due();
    $("#sale-label", root).textContent = basket.length ? "Total du panier" : "Montant de la vente";
    $("#sale-sub", root).textContent = basket.length ? `${basketCount()} article${basketCount() > 1 ? "s" : ""}${typedCents ? ` + ${money(typedCents)}` : ""}` : "";
    if (basket.length) amountEl.textContent = money(total);
    else amountEl.innerHTML = amountDisplay(typedText);
    amountEl.classList.toggle("is-empty", total === 0);
    amountEl.style.fontSize = amountEl.textContent!.length > 11 ? "40px" : "";
    $("#sale-go-label", root).textContent = total ? `Encaisser ${money(total)}` : "Encaisser";
    goBtn.disabled = total === 0;
    cardBtn.disabled = total === 0;
    addBtn.disabled = typedCents === 0;
    const bk = $<HTMLButtonElement>("#sale-basket", root);
    bk.hidden = !basket.length || wide();
    $("#sale-basket-label", root).textContent = `Panier · ${basketCount()}`;
    // « Ajouter » sert à composer un panier de montants libres.
    addBtn.hidden = typedCents === 0;
    banner();
    if (side && wide() && !S.paying && !showingResult) idleSide();
  }

  function banner(): void {
    const b = $("#sale-banner", root);
    const off = S.cashier.connection !== "connected";
    b.hidden = !off;
    if (!off) return;
    b.innerHTML = `${icon("plug")}<span>Machine déconnectée</span><button class="btn btn-text" id="sale-connect">Connecter</button>`;
    $("#sale-connect", b).addEventListener("click", async (e) => {
      if (await connectMachine(e.currentTarget as HTMLButtonElement)) refresh();
    });
  }

  $("#sale-products", root).addEventListener("click", () => void productSheet(refresh));
  $("#sale-basket", root).addEventListener("click", () => void basketSheet(refresh));
  addBtn.addEventListener("click", () => {
    if (!typedCents) return;
    basket.push({ code: "", name: "Divers", priceCents: typedCents, qty: 1 });
    pad.set("");
  });
  goBtn.addEventListener("click", () => void startCash());
  cardBtn.addEventListener("click", () => void startCard());
  // Rotation / changement de taille : le panier passe du volet au panneau et inversement.
  const mq = matchMedia("(min-width: 840px), (min-width: 600px) and (max-height: 500px), (min-width: 600px) and (min-height: 900px)");
  const onSize = () => (root.isConnected ? !S.paying && refresh() : mq.removeEventListener("change", onSize));
  mq.addEventListener("change", onSize);

  pad.set("");

  // ------------------------------------------------- volet de droite (tablette)

  function idleSide(): void {
    const side = $("#sale-side", root);
    if (basket.length) {
      side.innerHTML = `<div class="card sale-ticket">
          <div class="side-head"><h2>Panier</h2><button class="btn btn-text" id="tk-clear">Vider</button></div>
          <div class="list" id="tk-lines">${basketLines()}</div>
          <div class="ticket-total"><span>Total</span><strong>${money(basketTotal())}</strong></div>
        </div>`;
      bindBasketLines($("#tk-lines", side), refresh);
      $("#tk-clear", side).addEventListener("click", () => {
        basket.length = 0;
        refresh();
      });
      return;
    }
    side.innerHTML = `<div class="card sale-today">
        <div class="side-head"><h2>Aujourd'hui</h2></div>
        <div class="kpis">
          <div class="kpi kpi-main"><span>Chiffre d'affaires</span><strong id="k-ca">…</strong></div>
          <div class="kpi"><span>Ventes</span><strong id="k-n">…</strong></div>
          <div class="kpi" id="k-change-box"><span>Monnaie pour rendre</span><strong id="k-change">…</strong></div>
        </div>
        <h3 class="side-sub">Dernières ventes</h3>
        <div class="list" id="recent"><div class="empty"><p>Chargement…</p></div></div>
      </div>`;
    const today = ymd(new Date());
    void window.api.call<PeriodStats>("stats.period", today, today).then((s) => {
      if (!document.getElementById("k-ca") || !s) return;
      $("#k-ca", side).textContent = money(s.salesCents);
      $("#k-n", side).textContent = String(s.salesCount);
    });
    if (S.cashier.connection === "connected") {
      void window.api.call<OpResult & { inventory?: InventorySnapshot }>("fcc.inventory").then((r) => {
        const v = document.getElementById("k-change");
        if (!v) return;
        if (!r.ok || !r.inventory) return void (v.textContent = "-");
        v.textContent = money(sumCents(r.inventory.dispensable));
        const coins = sumCents(r.inventory.dispensable.filter((l) => Number(l.fv) < 500));
        if (coins < 2000) {
          $("#k-change-box", side).classList.add("is-warn");
          $("#k-change-box", side).insertAdjacentHTML("beforeend", `<small>Peu de pièces (${money(coins)})</small>`);
        }
      });
    } else $("#k-change", side).textContent = "-";
    void window.api.call<TransactionRow[]>("history.list", today, today).then((rows) => {
      const el = document.getElementById("recent");
      if (!el || !Array.isArray(rows)) return;
      const sales = rows.filter((r) => r.kind === "sale" && r.ok).slice(0, 6);
      el.innerHTML = sales.length
        ? sales
            .map(
              (r) => `<div class="list-item is-static"><div class="list-body"><span class="list-title">${hhmm(r.ts)} · ${esc(r.user)}</span>
                <span class="list-sub">${r.outCents ? `Rendu ${money(r.outCents)}` : r.method === "card" ? "Carte" : "Sans rendu"}</span></div>
                <span class="list-trail"><strong>${money(r.dueCents)}</strong></span></div>`
            )
            .join("")
        : `<div class="empty"><p>Aucune vente pour l'instant.</p></div>`;
    });
  }

  // -------------------------------------------------------------- paiement

  function takeItems(): { items: SaleItem[]; amount: number } | null {
    if (basket.length && typedCents) {
      basket.push({ code: "", name: "Divers", priceCents: typedCents, qty: 1 });
      pad.set("");
    }
    const items = basket.map((i) => ({ ...i }));
    const amount = items.length ? basketTotal() : typedCents;
    if (amount <= 0) {
      snackbar("Tapez un montant ou choisissez des articles.", "error");
      return null;
    }
    return { items, amount };
  }

  /** Lieu d'affichage du paiement : volet de droite ou page plein écran. */
  function payHost(title: string): { el: HTMLElement; close: () => void } {
    if (wide()) {
      const side = $("#sale-side", root);
      side.innerHTML = `<div class="card sale-pay-host"></div>`;
      return { el: $(".sale-pay-host", side), close: () => idleSide() };
    }
    let host!: HTMLElement;
    const close = page({ title, back: false }, (body) => (host = body));
    host.classList.add("pay-page");
    return { el: host, close };
  }

  function lockEntry(on: boolean): void {
    S.paying = on;
    pad.lock(on);
    // Pendant le paiement, tout est grisé ; ensuite refresh() redonne à chaque bouton son état.
    for (const b of $$<HTMLButtonElement>(".sale-tools .btn, .sale-cta .btn", root)) b.disabled = on;
    // Fin du paiement : l'afficheur se remet à jour, le volet garde le résultat.
    if (!on) refresh(false);
  }

  async function startCash(): Promise<void> {
    if (S.paying) return;
    if (S.cashier.connection !== "connected") return snackbar("Machine déconnectée : connectez-la pour encaisser.", "error");
    const take = takeItems();
    if (!take) return;
    const { items, amount } = take;
    lockEntry(true);
    const host = payHost("Paiement");
    let received = 0;
    const inserted = new Map<string, DenomLine>();
    host.el.innerHTML = `<div class="pay">
        <div class="pay-hero">
          <span class="pay-hero-label" id="pay-rest-label">Reste à payer</span>
          <strong class="pay-hero-amount" id="pay-rest">${money(amount)}</strong>
          <span class="pay-state"><span class="pay-dot"></span><span id="pay-status">Invitez le client à insérer billets et pièces</span></span>
        </div>
        <div class="progress pay-progress"><span id="pay-bar"></span></div>
        <div class="pay-figs">
          <div><span>À payer</span><strong>${money(amount)}</strong></div>
          <div><span>Reçu</span><strong id="pay-in">${money(0)}</strong></div>
        </div>
        <div class="pay-cash" id="pay-cash"></div>
        <div class="pay-actions">
          <button class="btn btn-danger-tonal btn-lg btn-block" id="pay-cancel">${icon("cancel")}<span>Annuler l'encaissement</span></button>
          <p class="muted pay-hint">L'annulation rend au client toutes les espèces déjà insérées.</p>
        </div>
      </div>`;
    const el = host.el;
    const update = () => {
      const rest = amount - received;
      $("#pay-in", el).textContent = money(received);
      $("#pay-rest-label", el).textContent = rest > 0 ? "Reste à payer" : "À rendre";
      $("#pay-rest", el).textContent = money(Math.abs(rest));
      $(".pay-hero", el).classList.toggle("is-change", rest < 0);
      $<HTMLElement>("#pay-bar", el).style.width = `${Math.min(100, (received / amount) * 100)}%`;
    };
    onFcc((e) => {
      if (!el.isConnected) return;
      if (e.kind === "status") {
        if (e.amountCents > 0 || e.status === 3) received = e.amountCents;
        $("#pay-status", el).textContent = e.status === 3 ? "Insérez billets et pièces" : e.label;
        update();
      }
      if (e.kind === "deposit") {
        for (const k of [...inserted.keys()]) if (inserted.get(k)!.devid === e.devid) inserted.delete(k);
        for (const l of e.lines) inserted.set(`${l.devid}|${l.fv}`, l);
        $("#pay-cash", el).innerHTML = cashRow([...inserted.values()]);
      }
    });
    const cancelBtn = $<HTMLButtonElement>("#pay-cancel", el);
    cancelBtn.addEventListener("click", async () => {
      cancelBtn.disabled = true;
      $("span", cancelBtn).textContent = "Annulation…";
      const r = await window.api.call<OpResult>("sale.cancel");
      if (!r.ok) {
        snackbar(r.message, "error");
        cancelBtn.disabled = false;
        $("span", cancelBtn).textContent = "Annuler l'encaissement";
      }
    });

    const r = await window.api.call<MoneyResult>("sale.start", amount, items);
    lockEntry(false);
    if (r.ok) {
      basket.length = 0;
      pad.set("");
    }
    showResult(host, amount, r);
  }

  function showResult(host: { el: HTMLElement; close: () => void }, amount: number, r: MoneyResult, card = false): void {
    const el = host.el;
    showingResult = true;
    if (r.ok) {
      const change = r.outCents;
      el.innerHTML = `<div class="result is-ok">
          <div class="result-icon">${icon("check")}</div>
          <h2 class="result-title">${card ? "Payé par carte" : "Paiement accepté"}</h2>
          <p class="muted">${money(amount)} encaissés</p>
          <div class="change ${change ? "" : "is-none"}">
            <span>${change ? "Monnaie à rendre" : "Pas de monnaie à rendre"}</span>
            <strong>${money(change)}</strong>
          </div>
          ${card ? "" : `<div class="pay-figs"><div><span>Total</span><strong>${money(amount)}</strong></div><div><span>Reçu</span><strong>${money(r.inCents)}</strong></div></div>
          ${r.inLines?.length ? `<h3 class="result-sub">Reçu</h3>${cashRow(r.inLines)}` : ""}
          ${r.outLines?.length ? `<h3 class="result-sub">Rendu</h3>${cashRow(r.outLines)}` : ""}`}
          <div class="result-actions"><button class="btn btn-filled btn-xl btn-block" id="res-new">Nouvelle vente</button></div>
        </div>`;
    } else {
      el.innerHTML = `<div class="result is-fail">
          <div class="result-icon">${icon("alert")}</div>
          <h2 class="result-title">Vente non aboutie</h2>
          <p class="muted">${esc(r.message)}</p>
          ${r.inLines?.length ? `<h3 class="result-sub">Espèces rendues au client</h3>${cashRow(r.inLines)}` : ""}
          ${basket.length ? `<p class="muted">Le panier est conservé : vous pouvez réessayer.</p>` : ""}
          <div class="result-actions"><button class="btn btn-filled btn-xl btn-block" id="res-new">Retour</button></div>
        </div>`;
    }
    $("#res-new", el).addEventListener("click", () => {
      showingResult = false;
      host.close();
      refresh();
    });
  }

  async function startCard(): Promise<void> {
    if (S.paying) return;
    const take = takeItems();
    if (!take) return;
    const { items, amount } = take;
    S.paying = true;
    const outcome = await sheet<{ ok: boolean; ref: string }>(
      { title: "Paiement par carte", foot: `<button class="btn btn-danger-tonal btn-lg" data-no>Refusé / annulé</button><button class="btn btn-filled btn-lg" data-yes>${icon("check")}<span>Accepté</span></button>` },
      (body, close, sh) => {
        body.innerHTML = `<div class="card-pay">
            <div class="card-pay-amount">${money(amount)}</div>
            <ol class="card-pay-steps">
              <li>Tapez <b>${money(amount)}</b> sur le terminal de paiement.</li>
              <li>Le client paie par carte ou sans contact.</li>
              <li>Attendez « Approuvé » sur le terminal, puis confirmez.</li>
            </ol>
            <div class="field"><label for="cp-ref">Référence du ticket carte (facultatif)</label><input id="cp-ref" maxlength="40" autocomplete="off"></div>
          </div>`;
        $("[data-no]", sh).addEventListener("click", () => close({ ok: false, ref: "" }));
        $("[data-yes]", sh).addEventListener("click", () => close({ ok: true, ref: $<HTMLInputElement>("#cp-ref", body).value }));
      }
    );
    S.paying = false;
    if (!outcome?.ok) {
      snackbar("Paiement par carte annulé : le panier est conservé.");
      return refresh();
    }
    const r = await window.api.call<MoneyResult>("sale.card", amount, items, outcome.ref);
    if (!r.ok) return void report(r);
    basket.length = 0;
    pad.set("");
    showResult(payHost("Paiement"), amount, r, true);
  }
}

// ---------------------------------------------------------------- panier

function basketLines(): string {
  return basket
    .map(
      (i, idx) => `<div class="list-item is-static basket-line" data-i="${idx}">
        <div class="list-body"><span class="list-title">${esc(i.name)}</span><span class="list-sub">${money(i.priceCents)}${i.code ? "" : " · montant libre"}</span></div>
        <div class="stepper"><button class="icon-btn" data-d="-1" aria-label="Retirer un">${icon(i.qty > 1 ? "minus" : "trash")}</button><b>${i.qty}</b><button class="icon-btn" data-d="1" aria-label="Ajouter un">${icon("plus")}</button></div>
        <strong class="basket-sum">${money(i.priceCents * i.qty)}</strong>
      </div>`
    )
    .join("");
}

function bindBasketLines(host: HTMLElement, onChange: () => void): void {
  host.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-d]");
    const line = b?.closest<HTMLElement>("[data-i]");
    if (!b || !line) return;
    const i = Number(line.dataset.i);
    basket[i].qty += Number(b.dataset.d);
    if (basket[i].qty <= 0) basket.splice(i, 1);
    onChange();
  });
}

async function basketSheet(onChange: () => void): Promise<void> {
  await sheet<void>({ title: "Panier", foot: `<button class="btn btn-outlined btn-lg" data-clear>${icon("trash")}<span>Vider</span></button><button class="btn btn-filled btn-lg" data-ok>Continuer</button>` }, (body, close, sh) => {
    const draw = () => {
      if (!basket.length) return close(null);
      body.innerHTML = `<div class="list">${basketLines()}</div><div class="ticket-total"><span>Total</span><strong>${money(basketTotal())}</strong></div>`;
    };
    bindBasketLines(body, () => {
      draw();
      onChange();
    });
    draw();
    $("[data-clear]", sh).addEventListener("click", () => {
      basket.length = 0;
      onChange();
      close(null);
    });
    $("[data-ok]", sh).addEventListener("click", () => close(null));
  });
  onChange();
}

// --------------------------------------------------------------- articles

async function productSheet(onChange: () => void): Promise<void> {
  if (S.paying) return;
  const all = await window.api.call<Product[]>("products.list");
  if (!Array.isArray(all) || !all.length) return snackbar(S.user?.role === "admin" ? "Aucun article : créez-en dans Plus → Gestion → Articles." : "Aucun article dans le catalogue.");
  const cats = [...new Set(all.map((p) => p.category ?? "").filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
  let cat = "";
  await sheet<void>({ title: "Articles", className: "sheet-full", foot: `<button class="btn btn-filled btn-lg" data-ok id="pk-ok">Terminé</button>` }, (body, close, sh) => {
    body.innerHTML = `<div class="picker-top">
        <div class="search">${icon("search")}<input type="search" id="pk-q" placeholder="Rechercher un article" autocomplete="off"></div>
        ${cats.length ? `<div class="chips" id="pk-cats"><button class="chip is-on" data-c="">Tout</button>${cats.map((c) => `<button class="chip" data-c="${esc(c)}">${esc(c)}</button>`).join("")}</div>` : ""}
      </div>
      <div class="products" id="pk-grid"></div>`;
    const grid = $("#pk-grid", body);
    const q = $<HTMLInputElement>("#pk-q", body);
    const inBasket = (code: string) => basket.filter((i) => i.code === code).reduce((s, i) => s + i.qty, 0);
    const updateFoot = () => ($("#pk-ok", sh).textContent = basket.length ? `Terminé · ${basketCount()} article${basketCount() > 1 ? "s" : ""} · ${money(basketTotal())}` : "Terminé");
    const draw = () => {
      const t = q.value.trim().toLowerCase();
      const rows = all.filter((p) => (!cat || p.category === cat) && (!t || p.name.toLowerCase().includes(t) || p.code.toLowerCase().includes(t)));
      grid.innerHTML = rows.length
        ? rows
            .map((p) => {
              const n = inBasket(p.code);
              const out = typeof p.stock === "number" && p.stock <= 0;
              return `<button class="product ${n ? "is-on" : ""} ${out ? "is-out" : ""}" data-code="${esc(p.code)}">
                  <span class="product-img">${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy">` : icon("grid")}</span>
                  <span class="product-name">${esc(p.name)}</span>
                  <span class="product-price">${money(p.priceCents)}</span>
                  ${typeof p.stock === "number" ? `<span class="product-stock ${p.stock <= 0 ? "is-out" : p.stock <= 5 ? "is-low" : ""}">${p.stock <= 0 ? "Rupture" : `Stock ${p.stock}`}</span>` : ""}
                  ${n ? `<span class="product-count">${n}</span>` : ""}
                </button>`;
            })
            .join("")
        : `<div class="empty"><p>Aucun article.</p></div>`;
      updateFoot();
    };
    grid.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-code]");
      const p = b && all.find((x) => x.code === b.dataset.code);
      if (!p) return;
      addToBasket(p);
      navigator.vibrate?.(10);
      draw();
      onChange();
    });
    q.addEventListener("input", draw);
    body.querySelectorAll<HTMLButtonElement>("#pk-cats .chip").forEach((c) =>
      c.addEventListener("click", () => {
        cat = c.dataset.c ?? "";
        body.querySelectorAll("#pk-cats .chip").forEach((x) => x.classList.toggle("is-on", x === c));
        draw();
      })
    );
    $("[data-ok]", sh).addEventListener("click", () => close(null));
    draw();
  });
  onChange();
}

export function clearBasket(): void {
  basket.length = 0;
}

export { busy };
