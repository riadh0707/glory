/**
 * Composants interactifs : messages (snackbar), panneaux du bas (bottom
 * sheet), dialogues, pages plein écran, et la pile « retour » qui relie le
 * tout au bouton Retour d'Android.
 */
import { $, esc } from "./lib";
import { icon } from "./icons";

// ------------------------------------------------------------ pile retour

/** Ce qui se ferme à l'appui sur Retour, du plus récent au plus ancien. */
const backStack: Array<() => void> = [];

export function pushBack(close: () => void): () => void {
  backStack.push(close);
  return () => {
    const i = backStack.lastIndexOf(close);
    if (i >= 0) backStack.splice(i, 1);
  };
}

/** Ferme l'élément le plus récent ; false s'il n'y avait rien à fermer. */
export function popBack(): boolean {
  const close = backStack.pop();
  if (!close) return false;
  close();
  return true;
}

export function hasOverlay(): boolean {
  return backStack.length > 0;
}

// ---------------------------------------------------------------- messages

let snackTimer = 0;

export function snackbar(message: string, kind: "info" | "ok" | "error" = "info", action?: { label: string; run: () => void }): void {
  document.querySelector(".snackbar")?.remove();
  window.clearTimeout(snackTimer);
  const el = document.createElement("div");
  el.className = `snackbar ${kind === "error" ? "is-error" : ""}`;
  el.setAttribute("role", "status");
  el.innerHTML = `<span>${esc(message)}</span>${action ? `<button class="btn btn-text">${esc(action.label)}</button>` : ""}`;
  const host = document.querySelector(".page:last-of-type") ?? document.body;
  host.appendChild(el);
  if (action) el.querySelector("button")!.addEventListener("click", () => (action.run(), el.remove()));
  snackTimer = window.setTimeout(
    () => {
      el.classList.add("is-leaving");
      setTimeout(() => el.remove(), 200);
    },
    kind === "error" ? 6000 : 3500
  );
}

export function report(r: { ok: boolean; message: string }, okMessage?: string): boolean {
  snackbar(r.ok ? (okMessage ?? r.message) : r.message, r.ok ? "ok" : "error");
  return r.ok;
}

/** Désactive le bouton pendant l'action ; toute exception devient un message. */
export async function busy<T>(btn: HTMLButtonElement | null, fn: () => Promise<T>): Promise<T | undefined> {
  if (btn) btn.disabled = true;
  try {
    return await fn();
  } catch (err) {
    snackbar(err instanceof Error ? err.message : String(err), "error");
    return undefined;
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ------------------------------------------------- panneau du bas (sheet)

export interface SheetOptions {
  title: string;
  /** Pied fixe (boutons) : HTML. */
  foot?: string;
  className?: string;
}

/** Panneau du bas (fenêtre centrée sur grand écran). Renvoie la valeur passée à close. */
export function sheet<T>(opts: SheetOptions, build: (body: HTMLElement, close: (v: T | null) => void, el: HTMLElement) => void): Promise<T | null> {
  return new Promise((resolve) => {
    const scrim = document.createElement("div");
    scrim.className = "scrim";
    const el = document.createElement("section");
    el.className = `sheet ${opts.className ?? ""}`;
    el.setAttribute("role", "dialog");
    el.setAttribute("aria-modal", "true");
    el.innerHTML = `<div class="sheet-handle"></div>
      <header class="sheet-head"><h2 class="sheet-title">${esc(opts.title)}</h2><button class="icon-btn" data-x aria-label="Fermer">${icon("close")}</button></header>
      <div class="sheet-body"></div>${opts.foot ? `<footer class="sheet-foot">${opts.foot}</footer>` : ""}`;
    document.body.append(scrim, el);
    let done = false;
    const close = (v: T | null) => {
      if (done) return;
      done = true;
      removeBack();
      el.classList.add("is-leaving");
      scrim.classList.add("is-leaving");
      setTimeout(() => (el.remove(), scrim.remove()), 220);
      resolve(v);
    };
    const removeBack = pushBack(() => close(null));
    scrim.addEventListener("click", () => close(null));
    $("[data-x]", el).addEventListener("click", () => close(null));
    build($(".sheet-body", el), close, el);
  });
}

// ---------------------------------------------------------------- dialogues

export interface DialogAction<T> {
  label: string;
  value: T;
  style?: "text" | "filled" | "danger" | "tonal";
}

export function dialog<T>(opts: { title: string; text?: string; html?: string; icon?: string; actions: Array<DialogAction<T>> }): Promise<T | null> {
  return new Promise((resolve) => {
    const scrim = document.createElement("div");
    scrim.className = "scrim";
    const el = document.createElement("div");
    el.className = `dialog ${opts.icon ? "has-icon" : ""}`;
    el.setAttribute("role", "alertdialog");
    el.setAttribute("aria-modal", "true");
    el.innerHTML = `${opts.icon ? `<div class="dialog-icon">${icon(opts.icon)}</div>` : ""}
      <h2 class="dialog-title">${esc(opts.title)}</h2>
      ${opts.text ? `<p class="dialog-text">${esc(opts.text)}</p>` : ""}${opts.html ?? ""}
      <div class="dialog-actions">${opts.actions
        .map((a, i) => `<button class="btn ${a.style === "filled" ? "btn-filled" : a.style === "danger" ? "btn-danger" : a.style === "tonal" ? "btn-tonal" : "btn-text"}" data-i="${i}">${esc(a.label)}</button>`)
        .join("")}</div>`;
    document.body.append(scrim, el);
    let done = false;
    const close = (v: T | null) => {
      if (done) return;
      done = true;
      removeBack();
      el.classList.add("is-leaving");
      scrim.classList.add("is-leaving");
      setTimeout(() => (el.remove(), scrim.remove()), 180);
      resolve(v);
    };
    const removeBack = pushBack(() => close(null));
    scrim.addEventListener("click", () => close(null));
    el.querySelectorAll<HTMLButtonElement>("[data-i]").forEach((b) => b.addEventListener("click", () => close(opts.actions[Number(b.dataset.i)].value)));
  });
}

export async function confirm(title: string, text: string, okLabel = "Confirmer", danger = false): Promise<boolean> {
  const v = await dialog<boolean>({
    title,
    text,
    actions: [
      { label: "Annuler", value: false },
      { label: okLabel, value: true, style: danger ? "danger" : "filled" },
    ],
  });
  return v === true;
}

// ------------------------------------------------------- pages plein écran

/** Page plein écran (masque la navigation). close() la retire. */
export function page(opts: { title: string; back?: boolean; actions?: string }, build: (body: HTMLElement, close: () => void, el: HTMLElement) => void): () => void {
  const el = document.createElement("section");
  el.className = "page";
  el.innerHTML = `<header class="appbar">${opts.back === false ? "" : `<button class="icon-btn appbar-back" data-back aria-label="Retour">${icon("back")}</button>`}
      <h1 class="appbar-title">${esc(opts.title)}</h1>${opts.actions ?? ""}</header>
      <div class="content"></div>`;
  document.body.appendChild(el);
  document.body.classList.add("no-nav");
  let done = false;
  const close = () => {
    if (done) return;
    done = true;
    removeBack();
    el.remove();
    if (!document.querySelector(".page")) document.body.classList.remove("no-nav");
  };
  const removeBack = opts.back === false ? () => undefined : pushBack(close);
  el.querySelector("[data-back]")?.addEventListener("click", close);
  build($(".content", el), close, el);
  return close;
}
