/**
 * Structure de l'appli : navigation (barre du bas ou rail selon la taille),
 * barre du haut (titre, voyant de la machine, utilisateur), pile des
 * sous-écrans et bouton Retour d'Android.
 */
import { $, $$, esc } from "./lib";
import { icon } from "./icons";
import { S, clearScreenListeners, machineStatus, notifyState, onStateChange } from "./state";
import { busy, dialog, popBack, report, sheet, snackbar } from "./ui";

export interface ScreenDef {
  id: string;
  label: string;
  icon: string;
  admin?: boolean;
  render: (root: HTMLElement) => void | Promise<void>;
}

interface Route {
  id: string;
  title: string;
  render: (root: HTMLElement) => void | Promise<void>;
}

let tabs: ScreenDef[] = [];
let current = "";
const stack: Route[] = [];
let onLogout: () => Promise<void> = async () => undefined;

/** Onglets de la barre de navigation (3 à 5, comme le veut Android). */
export function setTabs(list: ScreenDef[], logout: () => Promise<void>): void {
  tabs = list;
  onLogout = logout;
}

const visibleTabs = () => tabs.filter((t) => !t.admin || S.user?.role === "admin");

export function renderShell(): void {
  const root = $("#app");
  root.className = "app";
  const initial = esc(S.user!.name.slice(0, 1).toUpperCase());
  root.innerHTML = `
    <nav class="nav" aria-label="Navigation">
      <div class="nav-brand"><img src="img/app-icon.png" alt="MedaCash"></div>
      <div class="nav-items">${visibleTabs()
        .map((t) => `<button class="nav-item" data-tab="${t.id}"><span class="nav-pill">${icon(t.icon)}</span><span>${esc(t.label)}</span></button>`)
        .join("")}</div>
      <div class="nav-foot"><button class="icon-btn" data-user aria-label="Utilisateur"><span class="avatar">${initial}</span></button></div>
    </nav>
    <div class="main">
      <header class="appbar" id="appbar">
        <button class="icon-btn appbar-back" id="appbar-back" aria-label="Retour" hidden>${icon("back")}</button>
        <h1 class="appbar-title" id="appbar-title"></h1>
        <button class="status" id="status" aria-haspopup="dialog"><span class="status-dot"></span><span class="status-text"></span></button>
        <button class="icon-btn appbar-user" data-user aria-label="Utilisateur"><span class="avatar">${initial}</span></button>
      </header>
      <main class="content" id="content"></main>
    </div>`;
  for (const b of $$<HTMLButtonElement>(".nav-item", root)) b.addEventListener("click", () => goTo(b.dataset.tab!));
  for (const b of $$<HTMLButtonElement>("[data-user]", root)) b.addEventListener("click", () => void userSheet());
  $("#status").addEventListener("click", () => void machineSheet());
  $("#appbar-back").addEventListener("click", () => back());
  const content = $("#content");
  content.addEventListener("scroll", () => $("#appbar").classList.toggle("is-scrolled", content.scrollTop > 4), { passive: true });
  renderStatus();
}

onStateChange(() => renderStatus());

/** Avatar dans la barre du haut seulement sur téléphone (sur le rail sinon). */
const css = document.createElement("style");
css.textContent = `@media (min-width: 600px) { .appbar-user { display: none; } }`;
document.head.appendChild(css);

export function renderStatus(): void {
  const el = document.getElementById("status");
  if (!el) return;
  const st = machineStatus();
  el.className = `status is-${st.tone}`;
  el.querySelector(".status-text")!.textContent = st.text;
  el.setAttribute("aria-label", `Machine : ${st.detail}`);
}

// ---------------------------------------------------------------- navigation

export function currentTab(): string {
  return current;
}

export function goTo(id: string): void {
  if (S.paying && id !== current) return void snackbar("Paiement en cours : encaissez ou annulez d'abord.", "error");
  const t = visibleTabs().find((x) => x.id === id) ?? visibleTabs()[0];
  current = t.id;
  stack.length = 0;
  stack.push({ id: t.id, title: t.label, render: t.render });
  for (const b of $$<HTMLButtonElement>(".nav-item")) b.classList.toggle("is-active", b.dataset.tab === t.id);
  show();
}

/** Ouvre un sous-écran (flèche Retour dans la barre du haut). */
export function push(id: string, title: string, render: (root: HTMLElement) => void | Promise<void>): void {
  stack.push({ id, title, render });
  show();
}

function show(): void {
  const r = stack[stack.length - 1];
  const content = $("#content");
  clearScreenListeners();
  content.scrollTop = 0;
  content.innerHTML = "";
  content.dataset.screen = r.id;
  $("#appbar-title").textContent = r.title;
  $("#appbar-back").hidden = stack.length <= 1;
  $("#appbar").classList.remove("is-scrolled");
  void Promise.resolve(r.render(content)).catch((e) => snackbar(e instanceof Error ? e.message : String(e), "error"));
}

/** Retour : panneau ouvert, puis sous-écran, puis onglet Vente. false = rien à faire (l'appli passe en arrière-plan). */
export function back(): boolean {
  if (popBack()) return true;
  if (S.paying) {
    snackbar("Paiement en cours : encaissez ou annulez d'abord.", "error");
    return true;
  }
  if (!S.user || !document.getElementById("content")) return false;
  if (stack.length > 1) {
    stack.pop();
    show();
    return true;
  }
  if (current !== visibleTabs()[0]?.id) {
    goTo(visibleTabs()[0].id);
    return true;
  }
  return false;
}

/** Rafraîchit l'écran affiché (ex. la machine vient de se connecter). */
export function refresh(): void {
  if (stack.length) show();
}

// ------------------------------------------------------------------ panneaux

export async function connectMachine(btn?: HTMLButtonElement | null): Promise<boolean> {
  const r = await busy(btn ?? null, () => window.api.call<OpResult>("fcc.connect"));
  if (!r) return false;
  report(r, "Machine connectée.");
  return r.ok;
}

async function machineSheet(): Promise<void> {
  await sheet<void>({ title: "Machine Glory" }, (body, close) => {
    const draw = () => {
      const st = machineStatus();
      const connected = S.cashier.connection === "connected";
      body.innerHTML = `<div class="list">
          <div class="list-item is-static"><span class="list-lead">${icon(st.tone === "err" ? "alert" : "plug")}</span>
            <div class="list-body"><span class="list-title">${esc(st.text)}</span><span class="list-sub" style="white-space:normal">${esc(st.detail)}</span></div></div>
        </div>
        <div style="padding:16px">
          <button class="btn ${connected ? "btn-outlined" : "btn-filled"} btn-lg btn-block" id="ms-conn">${icon("plug")}<span>${connected ? "Déconnecter la machine" : "Connecter la machine"}</span></button>
        </div>`;
      $("#ms-conn", body).addEventListener("click", async (e) => {
        const b = e.currentTarget as HTMLButtonElement;
        if (connected) {
          if (S.paying) return snackbar("Paiement en cours : encaissez ou annulez d'abord.", "error");
          const r = await busy(b, () => window.api.call<OpResult>("fcc.disconnect"));
          if (r) report(r);
        } else await connectMachine(b);
        close(null);
      });
    };
    draw();
  });
}

async function userSheet(): Promise<void> {
  const version = await window.api.call<string>("app.version");
  const lang = (() => {
    try {
      return localStorage.getItem("lang") === "nl" ? "nl" : "fr";
    } catch {
      return "fr";
    }
  })();
  await sheet<void>({ title: S.user!.name }, (body, close) => {
    body.innerHTML = `<div class="list">
        <div class="list-item is-static"><span class="avatar avatar-lg">${esc(S.user!.name.slice(0, 1).toUpperCase())}</span>
          <div class="list-body"><span class="list-title">${esc(S.user!.name)}</span><span class="list-sub">${S.user!.role === "admin" ? "Administrateur" : "Vendeur"}</span></div></div>
        <button class="list-item" id="us-logout"><span class="list-lead">${icon("swap")}</span><div class="list-body"><span class="list-title">Changer d'utilisateur</span></div></button>
        <button class="list-item" id="us-lang"><span class="list-lead">${icon("info")}</span><div class="list-body"><span class="list-title">Langue</span><span class="list-sub">${lang === "nl" ? "Nederlands" : "Français"}</span></div><span class="list-trail">${lang === "nl" ? "FR" : "NL"}</span></button>
        <div class="list-item is-static"><span class="list-lead">${icon("doc")}</span><div class="list-body"><span class="list-title">MedaCash mobile</span><span class="list-sub">Version ${esc(version)}</span></div></div>
      </div>`;
    $("#us-logout", body).addEventListener("click", () => {
      close(null);
      void onLogout();
    });
    $("#us-lang", body).addEventListener("click", async () => {
      if (S.paying) return snackbar("Paiement en cours : encaissez ou annulez d'abord.", "error");
      try {
        localStorage.setItem("lang", lang === "nl" ? "fr" : "nl");
      } catch {
        /* préférence non enregistrée */
      }
      location.reload();
    });
  });
}

/** Panne d'un module : message avec l'animation d'aide de la machine. */
export async function showDeviceError(devid: string): Promise<void> {
  const e = S.deviceErrors.get(devid);
  if (!e) return;
  let gif = "";
  if (e.recoveryUrl) {
    const r = await window.api.call<{ ok: boolean; dataUrl?: string }>("device.errorImage", e.recoveryUrl);
    if (r.ok && r.dataUrl) gif = `<img src="${r.dataUrl}" alt="" style="width:100%;border-radius:12px;margin-top:16px">`;
  }
  await dialog({
    title: `${e.info.module} : ${e.info.title}`,
    icon: "alert",
    html: `<p class="dialog-text">${esc(e.info.explanation || e.info.detail || "")}</p>${e.info.steps?.length ? `<ol class="dialog-text" style="padding-left:20px">${e.info.steps.map((s: string) => `<li>${esc(s)}</li>`).join("")}</ol>` : ""}${gif}`,
    actions: [
      { label: "Fermer", value: "close" },
      { label: "Réinitialiser", value: "reset", style: "filled" },
    ],
  }).then(async (v) => {
    if (v === "reset") {
      const r = await window.api.call<OpResult>("device.reset");
      report(r);
      if (r.ok) {
        S.deviceErrors.clear();
        notifyState();
      }
    }
  });
}
