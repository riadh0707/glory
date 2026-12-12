/**
 * Remplaçant mobile d'« axios », limité aux deux usages du code commun :
 *  - axios.create({ httpsAgent }) : transmet le réglage du certificat au
 *    client SOAP (shims/soap.ts lit defaults.httpsAgent) ;
 *  - axios.get(url, { responseType: "arraybuffer", httpsAgent, timeout }) :
 *    animations d'aide (GIF) servies par la machine.
 */
import { getNative } from "../platform/native";
import { Buffer } from "buffer";

export function create(config: Record<string, unknown> = {}): { defaults: Record<string, unknown> } {
  return { defaults: { ...config } };
}

export async function get(url: string, config: { responseType?: string; timeout?: number; httpsAgent?: { options?: { rejectUnauthorized?: boolean } } } = {}): Promise<{ status: number; data: any }> {
  const binary = config.responseType === "arraybuffer";
  const r = await getNative().httpRequest({
    url,
    method: "GET",
    headers: {},
    timeoutMs: config.timeout ?? 60_000,
    insecure: config.httpsAgent?.options?.rejectUnauthorized === false,
    responseType: binary ? "base64" : "text",
  });
  if (r.status < 200 || r.status >= 300) throw new Error(`Request failed with status code ${r.status}`);
  const data = binary ? new Uint8Array(Buffer.from(r.bodyBase64 ?? "", "base64")) : r.body;
  return { status: r.status, data };
}

export default { create, get };
