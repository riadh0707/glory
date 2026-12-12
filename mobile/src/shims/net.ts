/**
 * Remplaçant mobile de « net », limité à ce que le code commun utilise :
 *  - écouteur d'événements (core/event-listener) : createServer, listen,
 *    close, connexions entrantes avec les événements data / close / error ;
 *  - test de liaison (main/cashier.ts) : net.connect({ host, port, timeout }).
 * S'appuie sur le module natif FccNet (un seul écouteur à la fois).
 */
import { Buffer } from "buffer";
import { getNative, nodeError, TcpEvent } from "../platform/native";

type Listener = (...args: any[]) => void;

class Emitter {
  private readonly listeners = new Map<string, Listener[]>();
  on(ev: string, fn: Listener): this {
    (this.listeners.get(ev) ?? this.listeners.set(ev, []).get(ev)!).push(fn);
    return this;
  }
  once(ev: string, fn: Listener): this {
    const w: Listener = (...a) => {
      this.off(ev, w);
      fn(...a);
    };
    return this.on(ev, w);
  }
  off(ev: string, fn: Listener): this {
    this.listeners.set(ev, (this.listeners.get(ev) ?? []).filter((f) => f !== fn));
    return this;
  }
  removeListener(ev: string, fn: Listener): this {
    return this.off(ev, fn);
  }
  emit(ev: string, ...args: unknown[]): boolean {
    const l = this.listeners.get(ev) ?? [];
    for (const f of [...l]) f(...args);
    return l.length > 0;
  }
}

export class Socket extends Emitter {
  remoteAddress?: string;
  remotePort?: number;
  destroyed = false;
  readyState: "open" | "closed" = "open";
  constructor(private readonly id: number) {
    super();
  }
  destroy(): this {
    if (!this.destroyed) {
      this.destroyed = true;
      this.readyState = "closed";
      if (this.id > 0) void getNative().tcpDestroy(this.id).catch(() => undefined);
    }
    return this;
  }
  end(): this {
    return this.destroy();
  }
  setTimeout(): this {
    return this;
  }
  write(): boolean {
    return false;
  }
}

// ------------------------------------------------------------------ écouteur

let active: Server | null = null;
let hooked = false;
const sockets = new Map<number, Socket>();

function dispatch(e: TcpEvent): void {
  if (e.type === "open") {
    if (!active?.listening) {
      void getNative().tcpDestroy(e.id).catch(() => undefined);
      return;
    }
    const s = new Socket(e.id);
    // Comme Node sous Windows : adresse IPv4 présentée en IPv6 mappé.
    s.remoteAddress = e.remoteAddress.includes(":") ? e.remoteAddress : `::ffff:${e.remoteAddress}`;
    s.remotePort = e.remotePort;
    sockets.set(e.id, s);
    active.emit("connection", s);
    return;
  }
  const s = sockets.get(e.id);
  if (!s) return;
  if (e.type === "data") s.emit("data", Buffer.from(e.data, "base64"));
  else if (e.type === "error") s.emit("error", nodeError(e.message));
  else if (e.type === "close") {
    sockets.delete(e.id);
    s.destroyed = true;
    s.readyState = "closed";
    s.emit("close", false);
  }
}

export class Server extends Emitter {
  listening = false;
  private port = 0;

  constructor(onConnection?: (s: Socket) => void) {
    super();
    if (onConnection) this.on("connection", onConnection);
  }

  listen(port: number, ...rest: unknown[]): this {
    const cb = rest.find((x) => typeof x === "function") as (() => void) | undefined;
    if (!hooked) {
      getNative().onTcp(dispatch);
      hooked = true;
    }
    this.port = port;
    getNative()
      .tcpListen(port)
      .then(() => {
        this.listening = true;
        active = this;
        this.emit("listening");
        cb?.();
      })
      .catch((err: Error) => this.emit("error", err));
    return this;
  }

  address(): { port: number; address: string; family: string } {
    return { port: this.port, address: "::", family: "IPv6" };
  }

  close(cb?: (err?: Error) => void): this {
    this.listening = false;
    if (active === this) active = null;
    void getNative()
      .tcpCloseServer()
      .then(() => {
        this.emit("close");
        cb?.();
      })
      .catch((e: Error) => cb?.(e));
    return this;
  }
}

export function createServer(onConnection?: (s: Socket) => void): Server {
  return new Server(onConnection);
}

// ------------------------------------------------------------- test de liaison

export function connect(opts: { host: string; port: number; timeout?: number }, cb?: () => void): Socket {
  const s = new Socket(0);
  if (cb) s.once("connect", cb);
  void getNative()
    .tcpProbe(opts.host, opts.port, opts.timeout ?? 10_000)
    .then((r) => {
      if (s.destroyed) return;
      if (r.ok) s.emit("connect");
      else if (r.timeout) s.emit("timeout");
      else s.emit("error", nodeError(r.error ?? "connect ECONNREFUSED"));
    })
    .catch((e: Error) => s.emit("error", e));
  return s;
}

export const createConnection = connect;
export default { createServer, connect, createConnection, Server, Socket };
