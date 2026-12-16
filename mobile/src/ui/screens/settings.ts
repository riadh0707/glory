/**
 * Réglages (administrateur) : une page par rubrique, comme les réglages
 * d'Android. Mêmes actions que l'interface Windows.
 */
import { $, $$, cashImg, esc, faceLabel, locale, money } from "../lib";
import { icon } from "../icons";
import { S } from "../state";
import { push } from "../shell";
import { busy, confirm, report, sheet, snackbar } from "../ui";
import { DeviceIp, pickDeviceIp } from "../../platform/device-ip";

const EURO_NOTES = [50000, 20000, 10000, 5000, 2000, 1000, 500];
const EURO_COINS = [200, 100, 50, 20, 10, 5, 2, 1];

const formObj = (f: HTMLFormElement) => Object.fromEntries(new FormData(f).entries()) as Record<string, string>;

export function renderSettings(root: HTMLElement): void {
  const items: Array<[string, string, string, string, (el: HTMLElement) => void | Promise<void>]> = [
    ["fcc", "Machine Glory", "Adresse de la machine, événements", "plug", connection],
    ["receipt", "Commerce et ticket", "Nom, coordonnées, message du ticket", "receipt", receiptPage],
    ["prefs", "Préférences", "Langue, carte, connexion automatique, verrouillage", "settings", prefs],
    ["scan", "Scanner de codes-barres", "Étiquettes de balance (poids / prix)", "search", scanPage],
    ["float", "Fond de caisse", "Billets et pièces à garder lors d'une collecte", "coins", floatPage],
    ["users", "Utilisateurs", "Vendeurs, administrateurs, codes PIN", "user", usersPage],
    ["license", "Licence", "État, code de cet appareil", "lock", licensePage],
  ];
  root.innerHTML = `<div class="screen-pad"><div class="card list settings-list">${items
    .map(([id, t, s, ic]) => `<button class="list-item" data-s="${id}"><span class="list-lead">${icon(ic)}</span><div class="list-body"><span class="list-title">${esc(t)}</span><span class="list-sub">${esc(s)}</span></div>${icon("chevron")}</button>`)
    .join("")}</div></div>`;
  for (const b of $$<HTMLButtonElement>("[data-s]", root)) {
    const it = items.find((x) => x[0] === b.dataset.s)!;
    b.addEventListener("click", () => push(`settings-${it[0]}`, it[1], it[4]));
  }
}

function page(el: HTMLElement, inner: string): void {
  el.innerHTML = `<div class="screen-pad settings-page">${inner}</div>`;
}

// ------------------------------------------------------------- machine

/** Adresse de la tablette saisie à la main (sinon automatique). Lu aussi par backend/boot.ts. */
const MANUAL_IP_KEY = "medacash.callbackIpManual";
function manualIp(): boolean {
  try {
    return localStorage.getItem(MANUAL_IP_KEY) === "1";
  } catch {
    return false;
  }
}
function setManualIp(on: boolean): void {
  try {
    if (on) localStorage.setItem(MANUAL_IP_KEY, "1");
    else localStorage.removeItem(MANUAL_IP_KEY);
  } catch {
    /* stockage indisponible */
  }
}

async function connection(el: HTMLElement): Promise<void> {
  const fcc = await window.api.call<FccConnectionConfig>("settings.fccGet");
  page(
    el,
    `<form class="form-stack" id="f-fcc">
      <div class="field"><label for="fc-ep">Adresse de la machine Glory</label><input id="fc-ep" name="soapEndpoint" value="${esc(fcc.soapEndpoint)}" placeholder="https://192.168.0.25/axis2/services/BrueBoxService" inputmode="url" autocapitalize="off"></div>
      <div class="field"><label>Adresse IP de cette tablette</label>
        <div class="auto-ip"><b id="fc-ip-auto">…</b><small id="fc-ip-note">Détectée automatiquement, mise à jour à chaque connexion.</small></div></div>
      <label class="switch-row"><span><b>Saisir l'adresse de la tablette à la main</b><small>Seulement si le support le demande.</small></span><input type="checkbox" class="switch" id="fc-manual" ${manualIp() ? "checked" : ""}></label>
      <div class="field" id="fc-ip-field" ${manualIp() ? "" : "hidden"}><label for="fc-ip">Adresse IP saisie à la main</label><input id="fc-ip" name="callbackIp" value="${esc(fcc.callbackIp)}" placeholder="192.168.0.15" inputmode="decimal">
        <span class="field-hint" id="fc-ips"></span></div>
      <div class="field"><label for="fc-port">Port des événements</label><input id="fc-port" name="eventTcpPort" type="number" inputmode="numeric" value="${fcc.eventTcpPort}"></div>
      <label class="switch-row"><span><b>Exiger un certificat HTTPS valide</b><small>À laisser décoché pour une machine Glory (certificat auto-signé).</small></span><input type="checkbox" class="switch" name="rejectUnauthorized" ${fcc.rejectUnauthorized ? "checked" : ""}></label>
      <div class="field"><label for="fc-user">Utilisateur de la machine</label><input id="fc-user" name="userId" value="${esc(fcc.userId)}" autocapitalize="off"></div>
      <div class="field"><label for="fc-pwd">Mot de passe de la machine</label><input id="fc-pwd" name="userPwd" type="password" value="${esc(fcc.userPwd)}"></div>
      <p class="muted small-text">Utilisateur et mot de passe ne servent que si la machine a le « Session mode » et le « User check » activés.</p>
      <button class="btn btn-filled btn-lg btn-block">Enregistrer</button>
    </form>`
  );
  // Adresses IP de la tablette (module natif) : choix automatique (comme à la
  // connexion), mis à jour quand l'adresse de la machine change.
  let deviceIps: DeviceIp[] = [];
  try {
    const cap = (window as unknown as { Capacitor?: { Plugins?: Record<string, { deviceInfo?: () => Promise<{ ips: DeviceIp[] }> }> } }).Capacitor;
    deviceIps = (await cap?.Plugins?.FccNet?.deviceInfo?.())?.ips ?? [];
  } catch {
    /* pas d'information réseau */
  }
  const ipInput = $<HTMLInputElement>("#fc-ip", el);
  const autoIp = () => pickDeviceIp(deviceIps, $<HTMLInputElement>("#fc-ep", el).value.trim(), fcc.callbackIp);
  const showAuto = () => {
    const ip = autoIp();
    $("#fc-ip-auto", el).textContent = ip || "Introuvable";
    $("#fc-ip-note", el).textContent = ip ? "Détectée automatiquement, mise à jour à chaque connexion." : "Aucune adresse : la tablette est-elle connectée au Wi-Fi ?";
  };
  showAuto();
  $("#fc-ep", el).addEventListener("input", showAuto);
  const usable = deviceIps.map((i) => i.address).filter((a) => !a.startsWith("127."));
  if (usable.length)
    $("#fc-ips", el).innerHTML = `Adresse(s) de cette tablette : ${usable.map((a) => `<button type="button" class="btn btn-text" data-ip="${esc(a)}">${esc(a)}</button>`).join(" ")}`;
  for (const b of $$<HTMLButtonElement>("[data-ip]", el)) b.addEventListener("click", () => (ipInput.value = b.dataset.ip!));
  $<HTMLInputElement>("#fc-manual", el).addEventListener("change", (e) => {
    const on = (e.currentTarget as HTMLInputElement).checked;
    $("#fc-ip-field", el).hidden = !on;
    if (on && !ipInput.value) ipInput.value = autoIp();
  });
  $<HTMLFormElement>("#f-fcc", el).addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = formObj(e.currentTarget as HTMLFormElement);
    const port = Number(v.eventTcpPort);
    if (!/^https?:\/\/.+/.test(v.soapEndpoint)) return snackbar("L'adresse doit commencer par http:// ou https://", "error");
    const manual = $<HTMLInputElement>("#fc-manual", el).checked;
    const callbackIp = manual ? v.callbackIp.trim() : autoIp();
    if (manual && !/^\d{1,3}(\.\d{1,3}){3}$/.test(callbackIp)) return snackbar("Adresse IP de la tablette invalide (ex. 192.168.0.15).", "error");
    if (!(port > 0 && port < 65536)) return snackbar("Port invalide.", "error");
    setManualIp(manual);
    await window.api.call("settings.fccSave", { soapEndpoint: v.soapEndpoint.trim(), callbackIp, eventTcpPort: port, rejectUnauthorized: !!v.rejectUnauthorized, userId: v.userId.trim(), userPwd: v.userPwd });
    snackbar(S.cashier.connection === "connected" ? "Enregistré. Reconnectez la machine pour l'appliquer." : "Enregistré.", "ok");
  });
}

// ------------------------------------------------------------- ticket

async function receiptPage(el: HTMLElement): Promise<void> {
  const r = await window.api.call<ReceiptSettings>("settings.receiptGet");
  page(
    el,
    `<form class="form-stack" id="f-rc">
      <div class="field"><label for="rc-name">Nom du commerce</label><input id="rc-name" name="companyName" value="${esc(r.companyName)}"></div>
      <div class="field"><label for="rc-l2">Téléphone / TVA / adresse</label><input id="rc-l2" name="companyLine2" value="${esc(r.companyLine2)}"></div>
      <div class="field"><label for="rc-foot">Message de fin de ticket</label><input id="rc-foot" name="footerMessage" value="${esc(r.footerMessage)}"></div>
      <div class="field"><label for="rc-paper">Papier</label><select id="rc-paper" name="paperFormat">${(["58mm", "80mm", "A4"] as const).map((p) => `<option value="${p}" ${r.paperFormat === p ? "selected" : ""}>${p === "A4" ? "Feuille A4" : `Rouleau ${p.replace("mm", " mm")}`}</option>`).join("")}</select></div>
      <button class="btn btn-filled btn-lg btn-block">Enregistrer</button>
    </form>`
  );
  $<HTMLFormElement>("#f-rc", el).addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = formObj(e.currentTarget as HTMLFormElement);
    S.receipt = await window.api.call<ReceiptSettings>("settings.receiptSave", { ...r, companyName: v.companyName.trim(), companyLine2: v.companyLine2.trim(), footerMessage: v.footerMessage.trim(), paperFormat: v.paperFormat });
    snackbar("Enregistré.", "ok");
  });
}

// ------------------------------------------------------------ préférences

async function prefs(el: HTMLElement): Promise<void> {
  const app = await window.api.call<AppSettings>("settings.appGet");
  const lang = (() => {
    try {
      return localStorage.getItem("lang") === "nl" ? "nl" : "fr";
    } catch {
      return "fr";
    }
  })();
  page(
    el,
    `<form class="form-stack" id="f-app">
      <div class="field" data-no-i18n><label for="pf-lang">Langue / Taal</label><select id="pf-lang"><option value="fr" ${lang === "fr" ? "selected" : ""}>Français</option><option value="nl" ${lang === "nl" ? "selected" : ""}>Nederlands</option></select></div>
      <label class="switch-row"><span><b>Paiement par carte</b><small>Bouton « Carte » dans la vente (terminal de paiement séparé).</small></span><input type="checkbox" class="switch" name="cardPayments" ${app.cardPayments !== false ? "checked" : ""}></label>
      <label class="switch-row"><span><b>Connexion automatique</b><small>Connecter la machine à l'ouverture de session.</small></span><input type="checkbox" class="switch" name="autoConnect" ${app.autoConnect ? "checked" : ""}></label>
      <div class="field"><label for="pf-lock">Verrouillage automatique après (minutes, 0 = jamais)</label><input id="pf-lock" name="autoLockMinutes" type="number" inputmode="numeric" min="0" value="${app.autoLockMinutes}"></div>
      <div class="field"><label for="pf-float">Fond de caisse simple, si aucune composition n'est réglée (€)</label><input id="pf-float" name="defaultFloat" type="number" inputmode="decimal" min="0" step="1" value="${app.defaultFloatCents / 100}"></div>
      <button class="btn btn-filled btn-lg btn-block">Enregistrer</button>
    </form>`
  );
  $<HTMLSelectElement>("#pf-lang", el).addEventListener("change", (e) => {
    if (S.paying) return snackbar("Paiement en cours : encaissez ou annulez d'abord.", "error");
    try {
      localStorage.setItem("lang", (e.currentTarget as HTMLSelectElement).value);
    } catch {
      /* préférence non enregistrée */
    }
    location.reload();
  });
  $<HTMLFormElement>("#f-app", el).addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = formObj(e.currentTarget as HTMLFormElement);
    S.settings = await window.api.call<AppSettings>("settings.appSave", {
      ...(S.settings ?? app),
      cardPayments: !!v.cardPayments,
      autoConnect: !!v.autoConnect,
      defaultFloatCents: Math.round(Number(v.defaultFloat || 0) * 100),
      autoLockMinutes: Number(v.autoLockMinutes || 0),
    });
    snackbar("Enregistré.", "ok");
  });
}

// ---------------------------------------------------------------- scanner

async function scanPage(el: HTMLElement): Promise<void> {
  const app = await window.api.call<AppSettings>("settings.appGet");
  page(
    el,
    `<p class="muted small-text">Scanner USB ou Bluetooth en mode « clavier » : il fonctionne dès qu'il est relié à l'appareil.</p>
    <form class="form-stack" id="f-scan">
      <label class="switch-row"><span><b>Étiquettes de balance</b><small>Lire le prix dans les codes « poids / prix » (commençant par 2).</small></span><input type="checkbox" class="switch" name="scanEmbeddedPrice" ${app.scanEmbeddedPrice ? "checked" : ""}></label>
      <div class="field"><label for="sc-pre">Préfixes de ces codes</label><input id="sc-pre" name="scanPricePrefixes" value="${esc(app.scanPricePrefixes)}" placeholder="21 22 23 24"></div>
      <button class="btn btn-filled btn-lg btn-block">Enregistrer</button>
    </form>`
  );
  $<HTMLFormElement>("#f-scan", el).addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = formObj(e.currentTarget as HTMLFormElement);
    S.settings = await window.api.call<AppSettings>("settings.appSave", { ...(S.settings ?? app), scanEmbeddedPrice: !!v.scanEmbeddedPrice, scanPricePrefixes: v.scanPricePrefixes ?? "" });
    $<HTMLInputElement>("#sc-pre", el).value = S.settings.scanPricePrefixes;
    snackbar("Enregistré.", "ok");
  });
}

// ----------------------------------------------------------- fond de caisse

async function floatPage(el: HTMLElement): Promise<void> {
  const app = await window.api.call<AppSettings>("settings.appGet");
  const comp: Record<string, number> = { ...(app.floatComposition ?? {}) };
  const total = () => Object.entries(comp).reduce((s, [fv, n]) => s + Number(fv) * n, 0);
  const cell = (fv: number) => {
    const l = { cc: "EUR", fv: String(fv), devid: fv >= 500 ? "1" : "2", piece: 0 };
    return `<div class="pick" data-fv="${fv}"><div class="pick-img">${cashImg(l, 36)}</div><div class="pick-info"><b>${faceLabel(fv)}</b><small data-sum></small></div>
      <div class="stepper"><button type="button" class="icon-btn" data-d="-1" aria-label="Retirer">${icon("minus")}</button><b data-n></b><button type="button" class="icon-btn" data-d="1" aria-label="Ajouter">${icon("plus")}</button></div></div>`;
  };
  page(
    el,
    `<p class="muted small-text">Ce que la machine garde lors d'une collecte « Laisser un fond de caisse ». Tout le reste part vers la cassette.</p>
    <div class="float-total card"><span>Fond de caisse</span><strong id="fl-total"></strong></div>
    <h3 class="section-title">Billets</h3><div class="picks">${EURO_NOTES.map(cell).join("")}</div>
    <h3 class="section-title">Pièces</h3><div class="picks">${EURO_COINS.map(cell).join("")}</div>
    <div class="flow-actions"><button class="btn btn-filled btn-lg btn-block" id="fl-save">Enregistrer</button><button class="btn btn-text btn-block" id="fl-reset">Tout remettre à zéro</button></div>`
  );
  const draw = () => {
    for (const p of $$<HTMLElement>(".pick", el)) {
      const fv = Number(p.dataset.fv);
      const n = comp[fv] ?? 0;
      $("[data-n]", p).textContent = String(n);
      $("[data-sum]", p).textContent = n ? `= ${money(n * fv)}` : "Aucun";
      p.classList.toggle("is-on", n > 0);
    }
    $("#fl-total", el).textContent = total() ? money(total()) : "Non défini";
  };
  for (const p of $$<HTMLElement>(".pick", el))
    p.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-d]");
      if (!b) return;
      const fv = Number(p.dataset.fv);
      comp[fv] = Math.max(0, Math.min(5000, (comp[fv] ?? 0) + Number(b.dataset.d)));
      draw();
    });
  $("#fl-reset", el).addEventListener("click", () => {
    for (const k of Object.keys(comp)) delete comp[k];
    draw();
  });
  $("#fl-save", el).addEventListener("click", (e) =>
    void busy(e.currentTarget as HTMLButtonElement, async () => {
      const clean = Object.fromEntries(Object.entries(comp).filter(([, n]) => n > 0));
      S.settings = await window.api.call<AppSettings>("settings.appSave", { ...(S.settings ?? app), floatComposition: clean });
      snackbar(total() ? `Fond de caisse enregistré : ${money(total())}.` : "Composition retirée : le montant simple sera utilisé.", "ok");
    })
  );
  draw();
}

// ------------------------------------------------------------ utilisateurs

async function usersPage(el: HTMLElement): Promise<void> {
  const users = await window.api.call<PublicUser[]>("users.list");
  page(
    el,
    `<div class="card list">${users
      .map(
        (u) => `<button class="list-item" data-u="${esc(u.name)}" data-role="${u.role}"><span class="avatar">${esc(u.name.slice(0, 1).toUpperCase())}</span>
          <div class="list-body"><span class="list-title">${esc(u.name)}</span><span class="list-sub">${u.role === "admin" ? "Administrateur" : "Vendeur"}</span></div>${icon("chevron")}</button>`
      )
      .join("")}</div>
    <button class="fab" id="u-add">${icon("plus")}<span>Ajouter</span></button>`
  );
  const edit = async (name = "", role: Role = "vendeur") => {
    const saved = await sheet<boolean>(
      { title: name ? `Modifier ${name}` : "Nouvel utilisateur", foot: `${name && name !== S.user?.name ? `<button class="btn btn-danger-tonal btn-lg" data-del>Supprimer</button>` : ""}<button class="btn btn-filled btn-lg" data-save>Enregistrer</button>` },
      (body, close, sh) => {
        body.innerHTML = `<form class="form-stack sheet-pad" id="u-form">
            <div class="field"><label for="u-name">Nom</label><input id="u-name" name="name" value="${esc(name)}" ${name ? "readonly" : ""} maxlength="40"></div>
            <div class="segmented" id="u-role"><button type="button" data-r="vendeur" class="${role === "vendeur" ? "is-on" : ""}">Vendeur</button><button type="button" data-r="admin" class="${role === "admin" ? "is-on" : ""}">Administrateur</button></div>
            <div class="field"><label for="u-pin">${name ? "Nouveau code PIN" : "Code PIN"} (4 à 8 chiffres)</label><input id="u-pin" name="pin" type="password" inputmode="numeric" maxlength="8"></div>
          </form>`;
        let r = role;
        for (const b of $$<HTMLButtonElement>("#u-role button", body))
          b.addEventListener("click", () => {
            r = b.dataset.r as Role;
            for (const x of $$("#u-role button", body)) x.classList.toggle("is-on", x === b);
          });
        $("[data-save]", sh).addEventListener("click", async () => {
          const v = formObj($<HTMLFormElement>("#u-form", body));
          if (!v.name?.trim()) return snackbar("Nom obligatoire.", "error");
          if (!/^\d{4,8}$/.test(v.pin ?? "")) return snackbar("Code PIN : 4 à 8 chiffres.", "error");
          const res = await window.api.call<OpResult>("users.save", v.name.trim(), r, v.pin);
          if (!res.ok) return snackbar(res.message, "error");
          close(true);
        });
        sh.querySelector("[data-del]")?.addEventListener("click", async () => {
          if (!(await confirm("Supprimer", `Supprimer l'utilisateur ${name} ?`, "Supprimer", true))) return;
          const res = await window.api.call<OpResult>("users.delete", name);
          if (report(res, "Utilisateur supprimé.")) close(true);
        });
      }
    );
    if (saved) void usersPage(el);
  };
  $("#u-add", el).addEventListener("click", () => void edit());
  for (const b of $$<HTMLButtonElement>("[data-u]", el)) b.addEventListener("click", () => void edit(b.dataset.u!, b.dataset.role as Role));
}

// ---------------------------------------------------------------- licence

async function licensePage(el: HTMLElement): Promise<void> {
  const l = await window.api.call<LicenseStatus>("license.status");
  page(
    el,
    `<div class="card detail-rows">
      <div><span>État</span><strong class="${l.state === "valid" ? "tone-ok-text" : "tone-bad-text"}">${esc(l.message)}</strong></div>
      ${l.client ? `<div><span>Client</span><strong>${esc(l.client)}</strong></div>` : ""}
      <div><span>Validité</span><strong>${l.expiresAt ? `jusqu'au ${new Date(l.expiresAt).toLocaleDateString(locale())}` : "définitive"}</strong></div>
      ${l.keyHint ? `<div><span>Clé</span><strong>${esc(l.keyHint)}</strong></div>` : ""}
      <div><span>Code de cet appareil</span><strong class="mono">${esc(l.machineCode)}</strong></div>
      <div><span>Sans internet</span><strong>${l.refreshBy ? `contrôle avant le ${new Date(l.refreshBy).toLocaleDateString(locale())}` : l.state === "valid" ? "sans limite" : "-"}</strong></div>
    </div>
    <div class="flow-actions"><button class="btn btn-tonal btn-lg btn-block" id="lic-check">Vérifier maintenant</button><button class="btn btn-text btn-block danger-text" id="lic-remove">Retirer la licence de cet appareil</button></div>`
  );
  $("#lic-check", el).addEventListener("click", (e) =>
    void busy(e.currentTarget as HTMLButtonElement, async () => {
      const r = await window.api.call<LicenseStatus>("license.refresh");
      snackbar(r.state === "valid" ? "Licence vérifiée." : r.message, r.state === "valid" ? "ok" : "error");
      if (r.state === "valid") void licensePage(el);
    })
  );
  $("#lic-remove", el).addEventListener("click", async () => {
    if (!(await confirm("Retirer la licence", "MedaCash sera bloqué sur cet appareil jusqu'à la saisie d'une clé de produit.", "Retirer", true))) return;
    await window.api.call("license.remove");
  });
}
