/**
 * Remplaçant mobile de « crypto », limité à ce que le code commun utilise :
 *  - utilisateurs : scryptSync (code PIN), randomBytes, timingSafeEqual ;
 *  - licence : createHash("sha256"), createPublicKey + verify (Ed25519).
 * Mêmes paramètres que Node (scrypt N=16384, r=8, p=1) : les codes PIN
 * enregistrés sont compatibles avec la version Windows.
 */
import { Buffer } from "buffer";
import { sha256 } from "@noble/hashes/sha2.js";
import { sha512 } from "@noble/hashes/sha2.js";
import { scrypt } from "@noble/hashes/scrypt.js";
import * as ed from "@noble/ed25519";

ed.hashes.sha512 = (m: Uint8Array) => sha512(m);

const bytes = (x: unknown, enc?: string): Uint8Array =>
  typeof x === "string" ? Buffer.from(x, (enc ?? "utf8") as BufferEncoding) : x instanceof Uint8Array ? x : Buffer.from(String(x));

export function randomBytes(n: number): Buffer {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return Buffer.from(b);
}

export function randomUUID(): string {
  return globalThis.crypto.randomUUID();
}

export function scryptSync(password: unknown, salt: unknown, keylen: number, opts: { N?: number; r?: number; p?: number; cost?: number; blockSize?: number; parallelization?: number } = {}): Buffer {
  const N = opts.N ?? opts.cost ?? 16384;
  const r = opts.r ?? opts.blockSize ?? 8;
  const p = opts.p ?? opts.parallelization ?? 1;
  return Buffer.from(scrypt(bytes(password), bytes(salt), { N, r, p, dkLen: keylen }));
}

export function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) throw new RangeError("Input buffers must have the same byte length");
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

class Hash {
  private chunks: Uint8Array[] = [];
  constructor(private readonly algo: string) {
    if (algo !== "sha256" && algo !== "sha512") throw new Error(`Hachage non disponible sur mobile : ${algo}`);
  }
  update(data: unknown, enc?: string): this {
    this.chunks.push(bytes(data, enc));
    return this;
  }
  digest(enc?: string): any {
    const all = Buffer.concat(this.chunks.map((c) => Buffer.from(c)));
    const out = Buffer.from(this.algo === "sha256" ? sha256(all) : sha512(all));
    return enc ? out.toString(enc as BufferEncoding) : out;
  }
}

export function createHash(algo: string): Hash {
  return new Hash(algo);
}

/** Clé publique Ed25519 : les 32 derniers octets de la structure SPKI (DER). */
export interface KeyObject {
  type: "public";
  asymmetricKeyType: "ed25519";
  raw: Uint8Array;
}

export function createPublicKey(input: { key: Uint8Array; format?: string; type?: string }): KeyObject {
  const der = bytes(input.key);
  if (der.length !== 44) throw new Error("Clé publique Ed25519 (SPKI DER) attendue.");
  return { type: "public", asymmetricKeyType: "ed25519", raw: der.slice(der.length - 32) };
}

export function verify(_algo: null | undefined | string, data: Uint8Array, key: KeyObject, signature: Uint8Array): boolean {
  try {
    return ed.verify(bytes(signature), bytes(data), key.raw);
  } catch {
    return false;
  }
}

export default { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash, createPublicKey, verify };
