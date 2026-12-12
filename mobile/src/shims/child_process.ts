/**
 * Remplaçant mobile de « child_process » : pas de programmes externes sur
 * Android. Le code commun ne s'en sert que sous Windows (relevé réseau,
 * identifiant du PC) et prévoit déjà l'échec.
 */
export function execFileSync(): never {
  throw new Error("Commande externe indisponible sur mobile.");
}
export function execFile(_file: string, _args: unknown, _opts: unknown, cb?: (err: Error, out: string, errOut: string) => void): void {
  const done = typeof _opts === "function" ? (_opts as typeof cb) : cb;
  setTimeout(() => done?.(new Error("Commande externe indisponible sur mobile."), "", ""), 0);
}
export default { execFileSync, execFile };
