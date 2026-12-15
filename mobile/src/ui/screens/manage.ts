/**
 * Gestion (administrateur) : articles, collecte, cassettes, cache de sortie.
 * Même logique que l'interface Windows.
 */
import { $, $$, cashImg, esc, money, parseAmount, sumCents } from "../lib";
import { icon } from "../icons";
import { S } from "../state";
import { busy, confirm, report, sheet, snackbar } from "../ui";
import { doneView } from "./ops";

/** Montant tapé en euros (« 12,50 », « 12.5 », « 40 ») → centimes ; NaN si illisible. */
export function readEuros(text: string): number {
  const t = text.replace(/[\s€]/g, "").replace(".", ",");
  if (!/^\d+(,\d{0,2})?$/.test(t)) return NaN;
  return parseAmount(t);
}

// ---------------------------------------------------------------- collecte

export function renderCollect(el: HTMLElement): void {
  type Mode = "exact" | "float" | "all" | "manual";
  type Kind = "all" | "notes" | "coins";
  let mode: Mode = "exact";
  let kind: Kind = "all";
  const floatDefault = S.settings?.defaultFloatCents ?? 20000;
  const comp = S.settings?.floatComposition ?? {};
  const compTotal = Object.entries(comp).reduce((s, [fv, n]) => s + Number(fv) * n, 0);
  el.innerHTML = `<div class="flow collect">
      <p class="flow-intro">Transfère des espèces des recycleurs vers la cassette de collecte (à vider ensuite).</p>
      <h3 class="section-title">Quoi collecter</h3>
      <div class="segmented" id="col-kind"><button class="is-on" data-k="all">Tout</button><button data-k="notes">Billets</button><button data-k="coins">Pièces</button></div>
      <h3 class="section-title">Comment</h3>
      <div class="chips flow-chips" id="col-mode">
        <button class="chip is-on" data-m="exact">Montant exact</button><button class="chip" data-m="float">Laisser un fond de caisse</button>
        <button class="chip" data-m="all">Tout collecter</button><button class="chip" data-m="manual">Choisir à la main</button>
      </div>
      <p class="notice" id="col-float-info" hidden>${icon("info")}<span>La machine gardera le fond de caisse réglé : <b>${money(compTotal)}</b> (Réglages → Fond de caisse).</span></p>
      <div class="collect-amount" id="col-amount">
        <div class="field"><label for="col-v" id="col-label">Montant à collecter (€)</label><input id="col-v" inputmode="decimal" autocomplete="off" placeholder="ex. 150,00"></div>
        <button class="btn btn-tonal btn-lg" id="col-plan">Préparer</button>
      </div>
      <div id="col-preview"></div>
    </div>`;
  const input = $<HTMLInputElement>("#col-v", el);
  const planBtn = $<HTMLButtonElement>("#col-plan", el);
  const isCoin = (l: DenomLine) => l.devid === "2" || Number(l.fv) < 500;
  const avail = (inv: OpResult & { inventory?: InventorySnapshot }) => (inv.inventory?.dispensable ?? []).filter((l) => l.piece > 0 && (kind === "all" || (kind === "coins") === isCoin(l)));
  let seq = 0;
  const showInventory = async () => {
    const s = ++seq;
    const inv = await window.api.call<OpResult & { inventory?: InventorySnapshot }>("fcc.inventory");
    if (s !== seq || !el.isConnected) return;
    if (!inv.ok) return void ($("#col-preview", el).innerHTML = `<div class="notice is-error">${icon("alert")}<p>${esc(inv.message)}</p></div>`);
    preview(avail(inv), [], 0);
  };
  const sync = () => {
    const useComp = mode === "float" && compTotal > 0;
    $("#col-label", el).textContent = mode === "float" ? "Fond de caisse à laisser (€)" : "Montant à collecter (€)";
    $(".field", $("#col-amount", el)).hidden = mode === "all" || mode === "manual" || useComp;
    $("#col-float-info", el).hidden = !useComp;
    planBtn.textContent = mode === "all" || mode === "manual" ? "Préparer la collecte" : "Préparer";
    input.value = mode === "float" ? String(floatDefault / 100).replace(".", ",") : "";
    void showInventory();
  };
  for (const b of $$<HTMLButtonElement>("#col-mode .chip", el))
    b.addEventListener("click", () => {
      mode = b.dataset.m as Mode;
      for (const x of $$("#col-mode .chip", el)) x.classList.toggle("is-on", x === b);
      sync();
    });
  for (const b of $$<HTMLButtonElement>("#col-kind button", el))
    b.addEventListener("click", () => {
      kind = b.dataset.k as Kind;
      for (const x of $$("#col-kind button", el)) x.classList.toggle("is-on", x === b);
      void showInventory();
    });
  input.addEventListener("keydown", (e) => e.key === "Enter" && planBtn.click());
  sync();

  planBtn.addEventListener("click", () =>
    void busy(planBtn, async () => {
      let cents = 0;
      if (mode === "exact" || mode === "float") {
        cents = readEuros(input.value);
        if (Number.isNaN(cents) || (mode === "exact" && cents <= 0)) return void snackbar("Tapez un montant, par exemple 150 ou 152,50.", "error");
      }
      const r = await window.api.call<OpResult & { plan?: DenomLine[] }>("collect.plan", mode === "manual" ? "all" : mode, cents, kind);
      if (!r.ok || !r.plan) return void snackbar(r.message, "error");
      const s = ++seq;
      const inv = await window.api.call<OpResult & { inventory?: InventorySnapshot }>("fcc.inventory");
      if (s !== seq) return;
      preview(avail(inv), mode === "manual" ? [] : r.plan, mode === "exact" ? cents : 0);
    })
  );

  function preview(list: DenomLine[], plan: DenomLine[], target: number): void {
    const box = $("#col-preview", el);
    if (!list.length) return void (box.innerHTML = `<div class="empty"><p>Rien de disponible à collecter pour ce choix.</p></div>`);
    const key = (l: DenomLine) => `${l.devid}|${l.fv}`;
    const lines = [...list].sort((a, b) => Number(b.fv) - Number(a.fv));
    const take = new Map<string, number>(lines.map((l) => [key(l), plan.find((p) => p.fv === l.fv && p.devid === l.devid)?.piece ?? 0]));
    box.innerHTML = `<div class="pay-figs ${target ? "pay-figs-3" : ""}">
        ${target ? `<div><span>Demandé</span><strong>${money(target)}</strong></div>` : ""}
        <div><span>Sélectionné</span><strong id="col-total"></strong></div>
        ${target ? `<div id="col-gap-box"><span>Écart</span><strong id="col-gap"></strong></div>` : ""}
      </div>
      <div class="picks">${lines
        .map(
          (l) => `<div class="pick" data-key="${esc(key(l))}"><div class="pick-img">${cashImg(l, 40)}</div>
            <div class="pick-info"><b data-amt></b><small>${l.piece} en machine</small></div>
            <div class="stepper"><button class="icon-btn" data-d="-1" aria-label="Retirer">${icon("minus")}</button><b data-n></b><button class="icon-btn" data-d="1" aria-label="Ajouter">${icon("plus")}</button></div>
            <button class="btn btn-text pick-max" data-max>Max</button></div>`
        )
        .join("")}</div>
      <div class="flow-actions"><button class="btn btn-filled btn-xl btn-block" id="col-run">${icon("collect")}<span>Lancer la collecte</span></button></div>`;
    const selected = () => lines.map((l) => ({ ...l, piece: take.get(key(l)) ?? 0 })).filter((l) => l.piece > 0);
    const draw = () => {
      for (const p of $$<HTMLElement>(".pick", box)) {
        const l = lines.find((x) => key(x) === p.dataset.key)!;
        const n = take.get(key(l)) ?? 0;
        $("[data-n]", p).textContent = String(n);
        $("[data-amt]", p).textContent = money(n * Number(l.fv));
        p.classList.toggle("is-on", n > 0);
      }
      const sel = sumCents(selected());
      $("#col-total", box).textContent = money(sel);
      $<HTMLButtonElement>("#col-run", box).disabled = sel === 0 || (target > 0 && sel !== target);
      if (target) {
        const gap = sel - target;
        $("#col-gap", box).textContent = gap === 0 ? "Exact" : `${gap > 0 ? "+" : "−"} ${money(Math.abs(gap))}`;
        $("#col-gap-box", box).classList.toggle("is-ok", gap === 0);
      }
    };
    for (const p of $$<HTMLElement>(".pick", box))
      p.addEventListener("click", (e) => {
        const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
        if (!b) return;
        const l = lines.find((x) => key(x) === p.dataset.key)!;
        const cur = take.get(key(l)) ?? 0;
        take.set(key(l), b.hasAttribute("data-max") ? l.piece : Math.max(0, Math.min(l.piece, cur + Number(b.dataset.d))));
        draw();
      });
    draw();
    $("#col-run", box).addEventListener("click", async (e) => {
      const sel = selected();
      if (!sel.length) return snackbar("Rien à collecter.", "error");
      if (!(await confirm("Collecte", `Collecter ${money(sumCents(sel))} vers la cassette ?`, "Collecter"))) return;
      await busy(e.currentTarget as HTMLButtonElement, async () => {
        const r = await window.api.call<MoneyResult>("collect.run", sel);
        if (!report(r, `Collecte effectuée : ${money(r.outCents)}.`)) return;
        doneView(el, { title: "Collecte effectuée", amount: r.outCents, lines: r.outLines, again: { label: "Nouvelle collecte", run: () => renderCollect(el) } });
      });
    });
  }
}

// ------------------------------------------------------------ cassettes, cache

export function renderCassettes(el: HTMLElement): void {
  el.innerHTML = `<div class="flow">
      <p class="flow-intro">Déverrouillez pour retirer et vider la cassette après une collecte, puis reverrouillez.</p>
      ${[1, 2]
        .map(
          (u) => `<div class="card unit-card"><div class="unit-head"><span class="list-lead">${icon(u === 1 ? "cash" : "coins")}</span><h3>${u === 1 ? "Cassette des billets" : "Bac des pièces"}</h3></div>
            <div class="unit-actions"><button class="btn btn-filled btn-lg" data-unlock="${u}">${icon("lock")}<span>Déverrouiller</span></button><button class="btn btn-outlined btn-lg" data-lock="${u}">Verrouiller</button></div></div>`
        )
        .join("")}
    </div>`;
  for (const b of $$<HTMLButtonElement>("[data-unlock]", el)) b.addEventListener("click", () => void busy(b, async () => void report(await window.api.call<OpResult>("unit.unlock", Number(b.dataset.unlock)))));
  for (const b of $$<HTMLButtonElement>("[data-lock]", el)) b.addEventListener("click", () => void busy(b, async () => void report(await window.api.call<OpResult>("unit.lock", Number(b.dataset.lock)))));
}

export function renderCover(el: HTMLElement): void {
  el.innerHTML = `<div class="flow">
      <p class="flow-intro">Ouvrez le cache de sortie, retirez les billets refusés, puis refermez-le.</p>
      <div class="flow-actions">
        <button class="btn btn-filled btn-xl btn-block" data-a="cover.open">${icon("door")}<span>Ouvrir le cache</span></button>
        <button class="btn btn-outlined btn-lg btn-block" data-a="cover.close">Fermer le cache</button>
      </div>
    </div>`;
  for (const b of $$<HTMLButtonElement>("[data-a]", el)) b.addEventListener("click", () => void busy(b, async () => void report(await window.api.call<OpResult>(b.dataset.a!))));
}

// ---------------------------------------------------------------- articles

function thumb(p: Product): string {
  if (p.image) return `<img class="pthumb" src="${esc(p.image)}" alt="" loading="lazy">`;
  const initials = p.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
  let h = 0;
  for (const c of p.name) h = (h * 7 + c.charCodeAt(0) * 47) % 360;
  return `<span class="pthumb pthumb-none" style="--h:${h}">${esc(initials || "?")}</span>`;
}

/** Photo choisie (appareil photo ou galerie), réduite à 320 px et convertie en JPEG. */
function pickPhoto(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      const url = URL.createObjectURL(f);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 320 / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = () => (URL.revokeObjectURL(url), resolve(null));
      img.src = url;
    };
    input.click();
  });
}

async function editProduct(p: Product | null): Promise<boolean> {
  const cats = await window.api.call<string[]>("products.categories");
  let image = p?.image ?? "";
  const saved = await sheet<boolean>(
    { title: p ? "Modifier l'article" : "Nouvel article", foot: `${p ? `<button class="btn btn-danger-tonal btn-lg" data-del>${icon("trash")}<span>Supprimer</span></button>` : ""}<button class="btn btn-filled btn-lg" data-save>Enregistrer</button>` },
    (body, close, sh) => {
      body.innerHTML = `<form class="form-stack sheet-pad" id="pf">
          <div class="pf-photo"><div class="pf-preview" id="pf-prev"></div>
            <div class="pf-photo-actions"><button type="button" class="btn btn-tonal" id="pf-pick">${icon("grid")}<span>Choisir une photo</span></button><button type="button" class="btn btn-text" id="pf-clear">Retirer</button></div></div>
          <div class="field"><label for="pf-name">Nom de l'article</label><input id="pf-name" name="name" required maxlength="120" value="${esc(p?.name ?? "")}" placeholder="ex. Croissant"></div>
          <div class="field"><label for="pf-price">Prix (€)</label><input id="pf-price" name="price" inputmode="decimal" required value="${p ? (p.priceCents / 100).toFixed(2).replace(".", ",") : ""}" placeholder="ex. 1,20"></div>
          <div class="field"><label for="pf-cat">Rayon / catégorie</label><input id="pf-cat" name="category" maxlength="60" list="pf-cats" value="${esc(p?.category ?? "")}" placeholder="ex. Boulangerie"><datalist id="pf-cats">${cats.map((c) => `<option value="${esc(c)}">`).join("")}</datalist></div>
          <div class="field"><label for="pf-code">Code-barres (vide si l'article n'en a pas)</label><input id="pf-code" name="code" maxlength="48" inputmode="numeric" value="${esc(p && !p.code.startsWith("ART-") ? p.code : "")}"></div>
          <div class="field"><label for="pf-stock">Stock (vide pour ne pas le suivre)</label><input id="pf-stock" name="stock" type="number" inputmode="numeric" step="1" value="${typeof p?.stock === "number" ? p.stock : ""}"></div>
        </form>`;
      const prev = () => ($("#pf-prev", body).innerHTML = image ? `<img src="${image}" alt="">` : `<span class="muted">${icon("grid")}</span>`);
      prev();
      $("#pf-pick", body).addEventListener("click", async () => {
        const img = await pickPhoto();
        if (img) {
          image = img;
          prev();
        }
      });
      $("#pf-clear", body).addEventListener("click", () => {
        image = "";
        prev();
      });
      const save = async () => {
        const f = $<HTMLFormElement>("#pf", body);
        const v = Object.fromEntries(new FormData(f).entries()) as Record<string, string>;
        if (!v.name?.trim()) return snackbar("Nom de l'article obligatoire.", "error");
        const cents = readEuros(v.price ?? "");
        if (Number.isNaN(cents)) return snackbar("Prix invalide (ex. 1,20).", "error");
        const code = (v.code ?? "").trim() || (p?.code.startsWith("ART-") ? p.code : "");
        const r = await window.api.call<OpResult>("products.save", { code, name: v.name.trim(), priceCents: cents, category: v.category, image, stock: v.stock === "" ? null : Number(v.stock) }, p?.code);
        if (!r.ok) return snackbar(r.message, "error");
        close(true);
      };
      $("[data-save]", sh).addEventListener("click", () => void save());
      sh.querySelector("[data-del]")?.addEventListener("click", async () => {
        if (!p || !(await confirm("Supprimer l'article", `Supprimer « ${p.name} » du catalogue ?`, "Supprimer", true))) return;
        report(await window.api.call<OpResult>("products.remove", p.code));
        close(true);
      });
    }
  );
  if (saved) snackbar("Article enregistré.", "ok");
  return !!saved;
}

export function renderProducts(el: HTMLElement): void {
  let all: Product[] = [];
  let cat = "";
  el.innerHTML = `<div class="products-admin">
      <div class="picker-top">
        <div class="search">${icon("search")}<input type="search" id="pa-q" placeholder="Rechercher un article ou un code" autocomplete="off"></div>
        <div class="chips" id="pa-cats"></div>
      </div>
      <div class="screen-pad"><div id="pa-alerts"></div><div class="card list" id="pa-list"></div></div>
      <button class="fab" id="pa-add" aria-label="Nouvel article">${icon("plus")}<span>Nouvel article</span></button>
    </div>`;
  const q = $<HTMLInputElement>("#pa-q", el);
  const draw = () => {
    const t = q.value.trim().toLowerCase();
    const rows = all.filter((p) => (!cat || p.category === cat) && (!t || p.name.toLowerCase().includes(t) || p.code.toLowerCase().includes(t)));
    const low = all.filter((p) => typeof p.stock === "number" && p.stock <= 3);
    $("#pa-alerts", el).innerHTML = low.length ? `<div class="notice">${icon("refill")}<p><b>${low.length} article(s) à réapprovisionner :</b> ${low.slice(0, 6).map((p) => `${esc(p.name)} (${p.stock! <= 0 ? "rupture" : `reste ${p.stock}`})`).join(", ")}${low.length > 6 ? "…" : ""}</p></div>` : "";
    $("#pa-list", el).innerHTML = rows.length
      ? rows
          .slice(0, 400)
          .map(
            (p) => `<button class="list-item" data-code="${esc(p.code)}">${thumb(p)}
              <div class="list-body"><span class="list-title">${esc(p.name)}</span><span class="list-sub">${esc(p.category || "Sans rayon")}${typeof p.stock === "number" ? ` · ${p.stock <= 0 ? "rupture" : `stock ${p.stock}`}` : ""}</span></div>
              <span class="list-trail"><strong>${money(p.priceCents)}</strong></span></button>`
          )
          .join("")
      : `<div class="empty"><div class="empty-icon">${icon("grid")}</div><p>${all.length ? "Aucun article ne correspond." : "Aucun article. Appuyez sur « Nouvel article »."}</p></div>`;
    for (const b of $$<HTMLButtonElement>("[data-code]", el)) b.addEventListener("click", async () => (await editProduct(all.find((p) => p.code === b.dataset.code) ?? null)) && load());
  };
  const load = async () => {
    const r = await window.api.call<Product[]>("products.list");
    all = Array.isArray(r) ? r : [];
    const cats = [...new Set(all.map((p) => p.category ?? "").filter(Boolean))].sort((a, b) => a.localeCompare(b, "fr"));
    const box = $("#pa-cats", el);
    box.innerHTML = cats.length ? `<button class="chip ${cat ? "" : "is-on"}" data-c="">Tout</button>${cats.map((c) => `<button class="chip ${c === cat ? "is-on" : ""}" data-c="${esc(c)}">${esc(c)}</button>`).join("")}` : "";
    for (const c of $$<HTMLButtonElement>(".chip", box))
      c.addEventListener("click", () => {
        cat = c.dataset.c ?? "";
        for (const x of $$(".chip", box)) x.classList.toggle("is-on", x === c);
        draw();
      });
    draw();
  };
  q.addEventListener("input", draw);
  $("#pa-add", el).addEventListener("click", async () => (await editProduct(null)) && load());
  void load();
}
