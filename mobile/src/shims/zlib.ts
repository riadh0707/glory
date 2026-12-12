/** Remplaçant mobile de « zlib » : seul gzipSync sert (envoi du rapport d'assistance). */
import { Buffer } from "buffer";
import { gzipSync as gz, gunzipSync as gunz } from "fflate";

export function gzipSync(data: Uint8Array | string, opts: { level?: number } = {}): Buffer {
  const input = typeof data === "string" ? Buffer.from(data, "utf8") : data;
  return Buffer.from(gz(new Uint8Array(input), { level: (opts.level ?? 6) as 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 }));
}
export function gunzipSync(data: Uint8Array): Buffer {
  return Buffer.from(gunz(new Uint8Array(data)));
}
export default { gzipSync, gunzipSync };
