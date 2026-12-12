/**
 * Remplaçant mobile de « fs » (fonctions synchrones utilisées par le code
 * commun : réglages, utilisateurs, licence, catalogue, bases SQLite).
 *
 * Tous les fichiers de MedaCash sont chargés en mémoire au démarrage
 * (loadFiles) : les lectures sont donc immédiates et synchrones comme sous
 * Windows. Chaque écriture met à jour la mémoire puis est enregistrée sur
 * l'appareil (module natif MedaStore), dans l'ordre des écritures.
 *
 * Seuls les fichiers sous DATA_ROOT sont enregistrés ; les autres (ex.
 * /etc/machine-id, fourni au démarrage pour la licence) restent en mémoire.
 */
import { Buffer } from "buffer";
import { getNative } from "../platform/native";

export const DATA_ROOT = "/data";

const files = new Map<string, Uint8Array>();
const dirs = new Set<string>(["/"]);
const mtimes = new Map<string, number>();
let pending: Promise<unknown> = Promise.resolve();
let persistErrors = 0;

function norm(p: string): string {
  const parts: string[] = [];
  for (const seg of String(p).replace(/\\/g, "/").split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return "/" + parts.join("/");
}

function parent(p: string): string {
  const i = p.lastIndexOf("/");
  return i <= 0 ? "/" : p.slice(0, i);
}

function addDirs(p: string): void {
  for (let d = p; d !== "/"; d = parent(d)) dirs.add(d);
}

function storePath(p: string): string | null {
  return p.startsWith(DATA_ROOT + "/") ? p.slice(DATA_ROOT.length + 1) : null;
}

function persist(p: string, data: Uint8Array | null): void {
  const rel = storePath(p);
  if (!rel) return;
  const n = getNative();
  const b64 = data ? Buffer.from(data).toString("base64") : null;
  pending = pending
    .then(() => (b64 === null ? n.storeRemove(rel) : n.storeWrite(rel, b64)))
    .catch((e) => {
      persistErrors++;
      console.error("[fichiers] enregistrement impossible", rel, e);
    });
}

function enoent(syscall: string, p: string): Error {
  const e = new Error(`ENOENT: no such file or directory, ${syscall} '${p}'`) as Error & { code: string; errno: number; syscall: string; path: string };
  e.code = "ENOENT";
  e.errno = -2;
  e.syscall = syscall;
  e.path = p;
  return e;
}

function toBytes(data: unknown, enc?: unknown): Uint8Array {
  if (typeof data === "string") return Buffer.from(data, (typeof enc === "string" ? enc : (enc as { encoding?: string })?.encoding ?? "utf8") as BufferEncoding);
  if (data instanceof Uint8Array) return new Uint8Array(data);
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return Buffer.from(String(data));
}

function encodingOf(opt: unknown): string | undefined {
  if (typeof opt === "string") return opt;
  if (opt && typeof opt === "object") return (opt as { encoding?: string }).encoding ?? undefined;
  return undefined;
}

// ---------------------------------------------------------------- démarrage

/** Charge tous les fichiers enregistrés sur l'appareil. À appeler avant le code commun. */
export async function loadFiles(): Promise<number> {
  const list = await getNative().storeLoadAll();
  for (const f of list) {
    const p = norm(`${DATA_ROOT}/${f.path}`);
    files.set(p, new Uint8Array(Buffer.from(f.data, "base64")));
    mtimes.set(p, Date.now());
    addDirs(parent(p));
  }
  addDirs(DATA_ROOT);
  return list.length;
}

/** Fichier gardé en mémoire seulement (ex. /etc/machine-id). */
export function provideVirtualFile(p: string, content: string): void {
  const n = norm(p);
  files.set(n, Buffer.from(content, "utf8"));
  addDirs(parent(n));
}

/** Attend que toutes les écritures soient enregistrées (avant fermeture, tests). */
export async function flush(): Promise<number> {
  await pending;
  return persistErrors;
}

// --------------------------------------------------------------- API « fs »

export function existsSync(p: string): boolean {
  const n = norm(p);
  return files.has(n) || dirs.has(n);
}

export function readFileSync(p: string, opt?: unknown): any {
  const n = norm(p);
  const data = files.get(n);
  if (!data) throw enoent("open", String(p));
  const enc = encodingOf(opt);
  const buf = Buffer.from(data);
  return enc ? buf.toString(enc as BufferEncoding) : buf;
}

export function writeFileSync(p: string, data: unknown, opt?: unknown): void {
  const n = norm(p);
  if (!dirs.has(parent(n))) throw enoent("open", String(p));
  const bytes = toBytes(data, opt);
  files.set(n, bytes);
  mtimes.set(n, Date.now());
  persist(n, bytes);
}

export function appendFileSync(p: string, data: unknown, opt?: unknown): void {
  const n = norm(p);
  const prev = files.get(n) ?? new Uint8Array();
  const add = toBytes(data, opt);
  const out = new Uint8Array(prev.length + add.length);
  out.set(prev);
  out.set(add, prev.length);
  writeFileSync(n, out);
}

export function mkdirSync(p: string, opt?: { recursive?: boolean }): string | undefined {
  const n = norm(p);
  if (dirs.has(n)) {
    if (opt?.recursive) return undefined;
    const e = new Error(`EEXIST: file already exists, mkdir '${p}'`) as Error & { code: string };
    e.code = "EEXIST";
    throw e;
  }
  if (!opt?.recursive && !dirs.has(parent(n))) throw enoent("mkdir", String(p));
  addDirs(n);
  return n;
}

export function readdirSync(p: string): string[] {
  const n = norm(p);
  if (!dirs.has(n)) throw enoent("scandir", String(p));
  const prefix = n === "/" ? "/" : n + "/";
  const out = new Set<string>();
  for (const k of [...files.keys(), ...dirs]) {
    if (k.startsWith(prefix) && k !== n) out.add(k.slice(prefix.length).split("/")[0]);
  }
  return [...out].sort();
}

export function statSync(p: string, opt?: { throwIfNoEntry?: boolean }): any {
  const n = norm(p);
  const f = files.get(n);
  if (!f && !dirs.has(n)) {
    if (opt?.throwIfNoEntry === false) return undefined;
    throw enoent("stat", String(p));
  }
  const mtimeMs = mtimes.get(n) ?? Date.now();
  return { size: f ? f.length : 0, mtimeMs, mtime: new Date(mtimeMs), isFile: () => !!f, isDirectory: () => !f };
}

export function rmSync(p: string, opt?: { recursive?: boolean; force?: boolean }): void {
  const n = norm(p);
  if (files.delete(n)) {
    persist(n, null);
    return;
  }
  if (dirs.has(n)) {
    const prefix = n + "/";
    const inside = [...files.keys()].filter((k) => k.startsWith(prefix));
    if (inside.length && !opt?.recursive) throw new Error(`ENOTEMPTY: directory not empty, rmdir '${p}'`);
    for (const k of inside) {
      files.delete(k);
      persist(k, null);
    }
    for (const d of [...dirs]) if (d === n || d.startsWith(prefix)) dirs.delete(d);
    return;
  }
  if (!opt?.force) throw enoent("rm", String(p));
}

export function unlinkSync(p: string): void {
  const n = norm(p);
  if (!files.delete(n)) throw enoent("unlink", String(p));
  persist(n, null);
}

export function renameSync(a: string, b: string): void {
  const na = norm(a);
  const nb = norm(b);
  const data = files.get(na);
  if (!data) throw enoent("rename", String(a));
  files.delete(na);
  files.set(nb, data);
  mtimes.set(nb, Date.now());
  addDirs(parent(nb));
  persist(nb, data);
  persist(na, null);
}

export function copyFileSync(a: string, b: string): void {
  const data = files.get(norm(a));
  if (!data) throw enoent("copyfile", String(a));
  writeFileSync(b, new Uint8Array(data));
}

export const promises = {
  readFile: async (p: string, opt?: unknown) => readFileSync(p, opt),
  writeFile: async (p: string, d: unknown, opt?: unknown) => writeFileSync(p, d, opt),
};

export default {
  existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync, readdirSync, statSync, rmSync, unlinkSync, renameSync, copyFileSync, promises,
};
