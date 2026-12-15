/**
 * Démarrage : licence, premier compte administrateur, choix du profil et
 * code PIN. Mêmes règles que MedaCash Windows (mêmes actions du logiciel).
 */
import { $, $$, esc } from "../lib";
import { icon } from "../icons";
import { keypad } from "../keypad";
import { busy, snackbar } from "../ui";

function shell(inner: string): HTMLElement {
  const root = $("#app");
  root.className = "auth";
  root.innerHTML = `<div class="auth-art" aria-hidden="true"><img src="img/machine.svg" alt=""></div><div class="auth-panel">${inner}</div>`;
  return root;
}

const brand = (subtitle: string) =>
  `<div class="auth-brand"><img class="auth-logo" src="img/logo.png" alt="MedaCash" draggable="false"><p class="auth-sub">${esc(subtitle)}</p></div>`;

export async function showActivation(s: LicenseStatus, next: () => void): Promise<void> {
  const root = shell(`${brand("Activation du logiciel")}
    <form class="auth-form" id="act-form">
      <p class="muted">Saisissez la clé de produit fournie avec votre licence. L'appareil doit être connecté à internet.</p>
      <div class="field"><label for="act-key">Clé de produit</label>
        <input id="act-key" class="act-key" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="GFCC-XXXXX-XXXXX-XXXXX-XXXXX" maxlength="29"></div>
      <p class="field-hint ${s.state === "none" ? "" : "is-error"}" id="act-msg">${esc(s.message)}</p>
      <button class="btn btn-filled btn-lg btn-block" id="act-go">Activer</button>
    </form>
    <div class="auth-code card"><span class="muted">Code de cet appareil</span><strong>${esc(s.machineCode)}</strong><small class="muted">À communiquer à votre fournisseur en cas de problème.</small></div>`);
  const input = $<HTMLInputElement>("#act-key", root);
  input.addEventListener("input", () => {
    const raw = input.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 24);
    input.value = raw.match(/.{1,5}/g)?.join("-") ?? "";
    if (/^GFC/.test(raw) && raw.length > 4) input.value = `GFCC-${raw.slice(4).match(/.{1,5}/g)?.join("-") ?? ""}`;
  });
  $<HTMLFormElement>("#act-form", root).addEventListener("submit", (e) => {
    e.preventDefault();
    void busy($<HTMLButtonElement>("#act-go", root), async () => {
      const r = await window.api.call<LicenseStatus>("license.activate", input.value);
      if (r.state === "valid") {
        snackbar(r.client ? `Licence activée : ${r.client}` : "Licence activée.", "ok");
        next();
      } else {
        const m = $("#act-msg", root);
        m.textContent = r.message;
        m.className = "field-hint is-error";
      }
    });
  });
}

function showSetup(next: () => void): void {
  const root = shell(`${brand("Créez le compte administrateur")}
    <form class="auth-form" id="setup">
      <div class="field"><label for="su-name">Nom</label><input id="su-name" name="name" required maxlength="40" autocomplete="off" value="Administrateur"></div>
      <div class="field"><label for="su-pin">Code PIN (4 à 8 chiffres)</label><input id="su-pin" name="pin" type="password" inputmode="numeric" required pattern="\\d{4,8}"></div>
      <div class="field"><label for="su-pin2">Confirmer le code PIN</label><input id="su-pin2" name="pin2" type="password" inputmode="numeric" required pattern="\\d{4,8}"></div>
      <button class="btn btn-filled btn-lg btn-block">Créer et continuer</button>
    </form>`);
  const form = $<HTMLFormElement>("#setup", root);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    if (String(fd.get("pin")) !== String(fd.get("pin2"))) return snackbar("Les deux codes PIN ne correspondent pas.", "error");
    const r = await window.api.call<OpResult>("users.setupFirstAdmin", String(fd.get("name")).trim(), String(fd.get("pin")));
    if (!r.ok) return snackbar(r.message, "error");
    snackbar("Compte créé.", "ok");
    next();
  });
}

/** Choix du profil puis code PIN. Appelle onLogin avec l'utilisateur connecté. */
export async function showLogin(onLogin: (u: PublicUser) => void): Promise<void> {
  const users = await window.api.call<PublicUser[]>("users.list");
  if (!Array.isArray(users)) return;
  if (users.length === 0) return showSetup(() => void showLogin(onLogin));
  const version = await window.api.call<string>("app.version");

  const root = shell(`<div class="auth-step" id="who">${brand("Choisissez votre profil")}
      <div class="auth-users">${users
        .map(
          (u) => `<button class="list-item auth-user" data-u="${esc(u.name)}"><span class="avatar">${esc(u.name.slice(0, 1).toUpperCase())}</span>
            <div class="list-body"><span class="list-title">${esc(u.name)}</span><span class="list-sub">${u.role === "admin" ? "Administrateur" : "Vendeur"}</span></div>${icon("chevron")}</button>`
        )
        .join("")}</div>
      <p class="auth-version muted">MedaCash mobile ${esc(version)}</p>
    </div>
    <div class="auth-step pin" id="pin" hidden>
      <div class="pin-head">
        <button class="icon-btn" data-back aria-label="Changer de profil">${icon("back")}</button>
      </div>
      <div class="pin-who"><span class="avatar avatar-lg" id="pin-avatar"></span><p class="pin-name" id="pin-name"></p><p class="muted">Saisissez votre code PIN</p></div>
      <div class="pin-dots" id="pin-dots"></div>
      <div class="pin-pad" id="pin-pad"></div>
      <button class="btn btn-filled btn-lg btn-block" id="pin-go" disabled>Valider</button>
    </div>`);

  let selected = "";
  const dots = $("#pin-dots", root);
  const go = $<HTMLButtonElement>("#pin-go", root);
  const pad = keypad($("#pin-pad", root), {
    mode: "pin",
    onChange: (v) => {
      dots.innerHTML = Array.from({ length: Math.max(4, v.length) }, (_, i) => `<span class="${i < v.length ? "on" : ""}"></span>`).join("");
      go.disabled = v.length < 4;
    },
    onEnter: () => void submit(),
  });
  pad.set("");

  const submit = async () => {
    if (!selected || pad.value().length < 4) return;
    go.disabled = true;
    const r = await window.api.call<{ ok: boolean; message?: string; user?: PublicUser }>("users.login", selected, pad.value());
    if (!r.ok || !r.user) {
      pad.set("");
      dots.classList.remove("shake");
      void dots.offsetWidth;
      dots.classList.add("shake");
      navigator.vibrate?.([30, 40, 30]);
      snackbar(r.message ?? "Code incorrect.", "error");
      return;
    }
    pad.destroy();
    onLogin(r.user);
  };

  const pick = (name: string) => {
    selected = name;
    $("#who", root).hidden = true;
    $("#pin", root).hidden = false;
    $("#pin-avatar", root).textContent = name.slice(0, 1).toUpperCase();
    $("#pin-name", root).textContent = name;
    pad.set("");
  };
  for (const b of $$<HTMLButtonElement>(".auth-user", root)) b.addEventListener("click", () => pick(b.dataset.u!));
  $("[data-back]", root).addEventListener("click", () => {
    selected = "";
    $("#pin", root).hidden = true;
    $("#who", root).hidden = false;
  });
  go.addEventListener("click", () => void submit());
  if (users.length === 1) pick(users[0].name);
}
