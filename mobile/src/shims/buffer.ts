/**
 * « Buffer » de l'appli : la bibliothèque buffer (version web), complétée de
 * l'encodage « base64url » qu'elle ne connaît pas et que la licence utilise
 * (jeton signé : Buffer.from(x, "base64url"), toString("base64url")).
 */
import { Buffer } from "../../node_modules/buffer/index.js";

const toBase64 = (s: string) => {
  const b = s.replace(/-/g, "+").replace(/_/g, "/");
  return b + "=".repeat((4 - (b.length % 4)) % 4);
};

const B = Buffer as unknown as {
  from: (...a: unknown[]) => Buffer;
  isEncoding: (e: string) => boolean;
  byteLength: (...a: unknown[]) => number;
  prototype: { toString: (...a: unknown[]) => string };
  __base64url?: boolean;
};

if (!B.__base64url) {
  B.__base64url = true;
  const from = B.from;
  B.from = function (value: unknown, enc?: unknown, len?: unknown) {
    if (typeof value === "string" && enc === "base64url") return from.call(Buffer, toBase64(value), "base64");
    return from.call(Buffer, value, enc, len);
  };
  const isEncoding = B.isEncoding;
  B.isEncoding = (e: string) => String(e).toLowerCase() === "base64url" || isEncoding.call(Buffer, e);
  const byteLength = B.byteLength;
  B.byteLength = function (value: unknown, enc?: unknown) {
    if (typeof value === "string" && enc === "base64url") return byteLength.call(Buffer, toBase64(value), "base64");
    return byteLength.call(Buffer, value, enc);
  };
  const toString = B.prototype.toString;
  B.prototype.toString = function (this: Buffer, enc?: unknown, start?: unknown, end?: unknown) {
    if (enc === "base64url") return toString.call(this, "base64", start, end).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return toString.call(this, enc, start, end);
  };
}

export { Buffer };
export const kMaxLength = 0x7fffffff;
export default { Buffer };
