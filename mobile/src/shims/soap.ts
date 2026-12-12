/**
 * Remplaçant mobile de la bibliothèque « soap » (Node uniquement) pour le
 * client SOAP de MedaCash (client/src/core/soap-client), utilisé tel quel.
 *
 * Il n'offre que ce que ce client utilise : createClientAsync(), setEndpoint()
 * et les méthodes « XxxOperationAsync(args, { timeout }) ». Les messages sont
 * écrits et lus exactement comme le fait la bibliothèque sous Windows, grâce
 * à la table générée depuis le WSDL (tools/gen-wsdl-map.js) ; c'est vérifié
 * message par message par test/test-mini-soap (enregistrement de référence).
 */
import map from "../fcc/wsdl-map.json";
import { escapeXml, localName, parseXml, XmlNode } from "./xml";

type Leaf = "s" | "i";
interface Branch {
  l?: 1;
  t?: Leaf;
  c?: Shape;
}
type Shape = Record<string, Leaf | Branch>;
interface OpInfo {
  action: string;
  input: string;
  output: string;
  prefixed: string[];
  shape: Shape;
}

const OPS = (map as unknown as { ops: Record<string, OpInfo> }).ops;
const NS = (map as unknown as { namespace: string }).namespace;
const WSDL_NS = (map as unknown as { wsdlNamespace: string }).wsdlNamespace;

// ------------------------------------------------------------------ transport

export interface HttpRequest {
  url: string;
  body: string;
  headers: Record<string, string>;
  timeoutMs: number;
  /** true : accepter le certificat auto-signé de la machine (rejectUnauthorized=false). */
  insecure: boolean;
}
export interface HttpResponse {
  status: number;
  body: string;
}
export type HttpTransport = (req: HttpRequest) => Promise<HttpResponse>;

let transport: HttpTransport = async () => {
  throw new Error("Transport HTTP non configuré.");
};

/** Branché au démarrage : module Android natif dans l'appli, http de Node dans les tests. */
export function setTransport(t: HttpTransport): void {
  transport = t;
}

// --------------------------------------------------------------- écriture XML

function serialize(key: string, value: unknown, path: string, prefixed: Set<string>, out: string[]): void {
  if (value === undefined || value === null) return;
  if (Array.isArray(value)) {
    for (const v of value) serialize(key, v, path, prefixed, out);
    return;
  }
  const tag = (prefixed.has(path) ? "xsd1:" : "") + key;
  if (typeof value === "object") {
    const o = value as Record<string, unknown>;
    const attrs = o.attributes && typeof o.attributes === "object" ? (o.attributes as Record<string, unknown>) : {};
    let s = `<${tag}`;
    for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) s += ` ${k}="${escapeXml(String(v))}"`;
    out.push(s + ">");
    for (const [k, v] of Object.entries(o)) {
      if (k === "attributes") continue;
      if (k === "$value") out.push(escapeXml(String(v)));
      else serialize(k, v, `${path}/${k}`, prefixed, out);
    }
    out.push(`</${tag}>`);
    return;
  }
  out.push(`<${tag}>${escapeXml(String(value))}</${tag}>`);
}

export function buildEnvelope(op: OpInfo, args: Record<string, unknown>): string {
  const prefixed = new Set(op.prefixed);
  const parts: string[] = [];
  for (const [k, v] of Object.entries(args ?? {})) serialize(k, v, k, prefixed, parts);
  return (
    `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"  xmlns:tns="${WSDL_NS}" xmlns:xsd1="${NS}">` +
    `<soap:Body><xsd1:${op.input} xmlns:xsd1="${NS}">${parts.join("")}</xsd1:${op.input}></soap:Body></soap:Envelope>`
  );
}

// ---------------------------------------------------------------- lecture XML

function attributesOf(node: XmlNode): Record<string, string> | undefined {
  const a = node.attrs.filter(([k]) => k !== "xmlns" && !k.startsWith("xmlns:"));
  return a.length ? Object.fromEntries(a) : undefined;
}

function leafValue(text: string, type: Leaf): unknown {
  return type === "i" ? parseInt(text, 10) : text;
}

/** Convertit un élément comme la bibliothèque « soap » (types et listes selon le WSDL). */
function convert(node: XmlNode, shape: Leaf | Branch | undefined): unknown {
  const attributes = attributesOf(node);
  const leafType: Leaf | undefined = typeof shape === "string" ? shape : shape?.t;
  const childShape: Shape | undefined = typeof shape === "object" ? shape.c : undefined;
  const text = node.text.trim();

  if (node.children.length === 0) {
    if (text === "") return attributes ? { attributes } : leafType === undefined && childShape ? {} : "";
    const v = leafValue(text, leafType ?? "s");
    return attributes ? { attributes, $value: v } : v;
  }

  const obj: Record<string, unknown> = {};
  if (attributes) obj.attributes = attributes;
  for (const child of node.children) {
    const key = localName(child.name);
    const s = childShape?.[key];
    const value = convert(child, s);
    const isList = typeof s === "object" && s.l === 1;
    if (isList) {
      ((obj[key] as unknown[]) ??= []).push(value);
    } else if (key in obj) {
      // Élément répété hors liste déclarée : la bibliothèque en fait une liste.
      obj[key] = Array.isArray(obj[key]) ? [...(obj[key] as unknown[]), value] : [obj[key], value];
    } else {
      obj[key] = value;
    }
  }
  return obj;
}

function findBody(doc: XmlNode): XmlNode | undefined {
  const env = doc.children.find((c) => localName(c.name) === "Envelope");
  return env?.children.find((c) => localName(c.name) === "Body");
}

export function parseResponse(op: OpInfo, xml: string): unknown {
  const body = findBody(parseXml(xml));
  if (!body) throw new Error("Réponse SOAP illisible (pas d'enveloppe).");
  const first = body.children[0];
  if (!first) return null;
  if (localName(first.name) === "Fault") {
    const get = (n: string) => first.children.find((c) => localName(c.name) === n)?.text.trim() ?? "";
    throw new Error(`${get("faultcode")}: ${get("faultstring")}`);
  }
  return convert(first, { c: op.shape });
}

// -------------------------------------------------------------------- client

export interface ClientOptions {
  endpoint?: string;
  /** Instance « axios » de remplacement : on y lit seulement httpsAgent.options.rejectUnauthorized. */
  request?: { defaults?: { httpsAgent?: { options?: { rejectUnauthorized?: boolean } } } };
}

class MiniClient {
  private endpoint: string;
  private readonly insecure: boolean;

  constructor(options: ClientOptions) {
    this.endpoint = options.endpoint ?? "";
    this.insecure = options.request?.defaults?.httpsAgent?.options?.rejectUnauthorized === false;
    for (const [name, op] of Object.entries(OPS)) {
      (this as unknown as Record<string, unknown>)[`${name}Async`] = (args: Record<string, unknown>, opts?: { timeout?: number }) =>
        this.invoke(op, args, opts?.timeout ?? 120_000);
    }
  }

  setEndpoint(endpoint: string): void {
    this.endpoint = endpoint;
  }

  private async invoke(op: OpInfo, args: Record<string, unknown>, timeoutMs: number): Promise<[unknown, string]> {
    const res = await transport({
      url: this.endpoint,
      body: buildEnvelope(op, args),
      headers: {
        "Content-Type": "text/xml; charset=utf-8",
        SOAPAction: `"${op.action}"`,
        Accept: "text/html,application/xhtml+xml,application/xml,text/xml;q=0.9,*/*;q=0.8",
        Connection: "close",
      },
      timeoutMs,
      insecure: this.insecure,
    });
    const hasFault = /<(\w+:)?Fault[\s>]/.test(res.body);
    if ((res.status < 200 || res.status >= 300) && !hasFault) throw new Error(`Request failed with status code ${res.status}`);
    return [parseResponse(op, res.body), res.body];
  }
}

export async function createClientAsync(_wsdlPath: string, options: ClientOptions = {}): Promise<MiniClient> {
  return new MiniClient(options);
}

export type Client = MiniClient;
export { OPS as operations };
