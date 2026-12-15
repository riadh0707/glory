/**
 * Pavé numérique tactile (montant en euros ou code PIN). Accepte aussi un
 * clavier physique (chiffres, virgule, effacement, Entrée).
 */
import { icon } from "./icons";
import { parseAmount } from "./lib";

export interface Keypad {
  value(): string;
  cents(): number;
  set(v: string): void;
  lock(on: boolean): void;
  destroy(): void;
}

export function keypad(host: HTMLElement, opts: { mode: "money" | "pin"; onChange?: (text: string, cents: number) => void; onEnter?: () => void }): Keypad {
  const money = opts.mode === "money";
  const keys = ["7", "8", "9", "4", "5", "6", "1", "2", "3", money ? "," : "C", "0", "back"];
  host.classList.add("keypad");
  host.innerHTML = keys
    .map((k) =>
      k === "back"
        ? `<button class="key key-fn" data-k="back" aria-label="Effacer le dernier chiffre">${icon("backspace")}</button>`
        : `<button class="key ${k === "C" ? "key-fn" : ""}" data-k="${k}" ${k === "C" ? 'aria-label="Tout effacer"' : ""}>${k}</button>`
    )
    .join("");
  let text = "";
  const emit = () => opts.onChange?.(text, money ? parseAmount(text) : 0);

  const press = (k: string) => {
    if (k === "back") text = text.slice(0, -1);
    else if (k === "C") text = "";
    else if (k === ",") {
      if (!text.includes(",")) text = (text || "0") + ",";
    } else if (money) {
      const [eur, dec] = text.split(",");
      if (dec !== undefined) {
        if (dec.length < 2) text += k;
      } else if (eur.length < 6) text = eur === "0" ? k : text + k;
    } else if (text.length < 8) text += k;
    emit();
  };

  host.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-k]");
    if (b && !host.classList.contains("is-locked")) {
      press(b.dataset.k!);
      navigator.vibrate?.(8);
    }
  });

  const onKey = (e: KeyboardEvent) => {
    if (!host.isConnected || host.classList.contains("is-locked")) return;
    const t = e.target as HTMLElement;
    if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    if (document.querySelector(".sheet, .dialog")) return;
    if (/^\d$/.test(e.key)) press(e.key);
    else if (money && (e.key === "," || e.key === ".")) press(",");
    else if (e.key === "Backspace") press("back");
    else if (e.key === "Escape" || e.key === "Delete") {
      text = "";
      emit();
    }
    else if (e.key === "Enter") opts.onEnter?.();
    else return;
    e.preventDefault();
  };
  document.addEventListener("keydown", onKey);

  return {
    value: () => text,
    cents: () => (money ? parseAmount(text) : 0),
    set: (v: string) => {
      text = v;
      emit();
    },
    lock: (on: boolean) => host.classList.toggle("is-locked", on),
    destroy: () => document.removeEventListener("keydown", onKey),
  };
}
