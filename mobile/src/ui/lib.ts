/**
 * Outils communs de l'interface mobile : sélecteurs, échappement, formats
 * (montants, dates, billets et pièces). Mêmes règles que l'interface Windows
 * (client/src/ui/lib.ts) pour que les deux affichent les mêmes chiffres.
 */

/** Langue de l'interface : fournie par i18n.js (traduction néerlandaise de MedaCash Windows). */
declare const LOCALE: string;
export const locale = (): string => (typeof LOCALE === "string" ? LOCALE : "fr-BE");

export const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T => root.querySelector(sel) as T;
export const $$ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document): T[] => Array.from(root.querySelectorAll(sel)) as T[];

export function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

let moneyFmt: Intl.NumberFormat | null = null;

/** 1234 → « 12,34 € ». */
export function money(cents: number | null | undefined): string {
  moneyFmt ??= new Intl.NumberFormat(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${moneyFmt.format((cents ?? 0) / 100)} €`;
}

/** Valeur faciale : 2000 → « 20 € », 50 → « 50 c ». */
export function faceLabel(fv: string | number): string {
  const n = Number(fv);
  return n >= 100 ? `${n / 100} €` : `${n} c`;
}

/** « 12,5 » → 1250 centimes. */
export function parseAmount(text: string): number {
  if (!text) return 0;
  const [eur, dec = ""] = text.split(",");
  return Number(eur || "0") * 100 + Number((dec + "00").slice(0, 2));
}

/** Montant en cours de saisie : les décimales pas encore tapées en grisé. */
export function amountDisplay(text: string): string {
  if (!text) return `0<span class="dim">,00</span> €`;
  const [eur, dec] = text.split(",");
  const eurFmt = Number(eur || "0").toLocaleString(locale());
  if (dec === undefined) return `${eurFmt}<span class="dim">,00</span> €`;
  return `${eurFmt},${dec}<span class="dim">${"00".slice(dec.length)}</span> €`;
}

export function sumCents(lines: DenomLine[]): number {
  return lines.reduce((s, l) => s + l.piece * Number(l.fv), 0);
}

export function aggregateLines(lines: DenomLine[]): DenomLine[] {
  const map = new Map<string, DenomLine>();
  for (const l of lines) {
    const key = `${l.cc}|${l.fv}`;
    const cur = map.get(key) ?? { ...l, piece: 0 };
    cur.piece += l.piece;
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => Number(b.fv) - Number(a.fv));
}

export function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function hhmm(iso: string | Date): string {
  return new Date(iso).toLocaleTimeString(locale(), { hour: "2-digit", minute: "2-digit" });
}

export function longDate(d = new Date()): string {
  const s = d.toLocaleDateString(locale(), { weekday: "long", day: "numeric", month: "long" });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------------------------------------------------------------- espèces

const NOTE_IMAGES = new Set([500, 1000, 2000, 5000, 10000, 20000, 50000]);
/** Diamètre réel des pièces (mm) : proportions respectées à l'écran. */
const COIN_MM: Record<number, number> = { 1: 16.25, 2: 18.75, 5: 21.25, 10: 19.75, 20: 22.25, 50: 24.25, 100: 23.25, 200: 25.75 };

export function isCoin(l: DenomLine): boolean {
  return l.devid === "2" || Number(l.fv) < 500;
}

/** Image d'un billet ou d'une pièce (spécimens BCE, pièces détourées). */
export function cashImg(l: DenomLine, size = 34): string {
  const n = Number(l.fv);
  const label = faceLabel(n);
  if (isCoin(l)) {
    const mm = COIN_MM[n];
    if (!mm) return `<span class="coin-none">${label}</span>`;
    const px = Math.round((mm / 25.75) * size);
    return `<span class="coin" style="width:${size}px;height:${size}px"><img src="img/coin-${n}.png" alt="${label}" width="${px}" height="${px}" draggable="false"></span>`;
  }
  if (!NOTE_IMAGES.has(n)) return `<span class="note-none">${label}</span>`;
  return `<img class="note" style="height:${size}px" src="img/note-${n}.jpg" alt="${label}" draggable="false">`;
}

/** Rangée « billets et pièces » (× nombre). */
export function cashRow(lines: DenomLine[]): string {
  const agg = aggregateLines(lines).filter((l) => l.piece > 0);
  if (!agg.length) return "";
  return `<div class="cash-row">${agg.map((l) => `<span class="cash-chip">${cashImg(l)}<b>× ${l.piece}</b></span>`).join("")}</div>`;
}
