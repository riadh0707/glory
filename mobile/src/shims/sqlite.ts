/**
 * Remplaçant mobile de « node:sqlite » (DatabaseSync) au-dessus de sql.js
 * (SQLite compilé pour le web) : même moteur, mêmes requêtes que sous
 * Windows, mêmes fichiers .db.
 *
 * La base vit en mémoire et son fichier est réécrit après chaque
 * modification : tout de suite pour la caisse (caisse.db : ventes,
 * relevés), regroupé toutes les 2 s pour l'historique technique.
 */
import type { Database, SqlJsStatic, SqlValue } from "sql.js";
import { existsSync, readFileSync, writeFileSync } from "./fs";

let SQL: SqlJsStatic | null = null;
const openDbs = new Set<DatabaseSync>();

/** Enregistre tout de suite les bases modifiées (appli mise en arrière-plan ou fermée). */
export function saveAllNow(): void {
  for (const db of openDbs) db.saveIfDirty();
}

/** Charge le moteur SQLite (WebAssembly). À appeler avant le code commun. */
export async function initSqlite(init: () => Promise<SqlJsStatic>): Promise<void> {
  SQL = await init();
}

/** Historique technique gardé sur l'appareil (le fichier est réécrit en entier à chaque enregistrement). */
const HISTORY_KEEP_DAYS = 30;

const MUTATING = /^\s*(insert|update|delete|replace|create|drop|alter|vacuum|pragma\s+\w+\s*=)/i;

export class StatementSync {
  constructor(private readonly owner: DatabaseSync, private readonly sql: string) {}

  // Préparée à chaque exécution : sql.js libère les requêtes préparées
  // quand la base est exportée (enregistrement du fichier).
  private withStmt<T>(params: unknown[], fn: (s: ReturnType<Database["prepare"]>) => T): T {
    const st = this.owner.raw().prepare(this.sql);
    try {
      if (params.length) st.bind(params as SqlValue[]);
      return fn(st);
    } finally {
      st.free();
    }
  }

  run(...params: unknown[]): { changes: number; lastInsertRowid: number } {
    const db = this.owner.raw();
    this.withStmt(params, (st) => {
      while (st.step()) {
        /* résultat ignoré */
      }
    });
    const changes = db.getRowsModified();
    const last = db.exec("SELECT last_insert_rowid()")[0]?.values[0]?.[0];
    if (MUTATING.test(this.sql)) this.owner.markDirty();
    return { changes, lastInsertRowid: Number(last ?? 0) };
  }

  all(...params: unknown[]): Array<Record<string, unknown>> {
    return this.withStmt(params, (st) => {
      const rows: Array<Record<string, unknown>> = [];
      while (st.step()) rows.push(st.getAsObject() as Record<string, unknown>);
      return rows;
    });
  }

  get(...params: unknown[]): Record<string, unknown> | undefined {
    return this.withStmt(params, (st) => (st.step() ? (st.getAsObject() as Record<string, unknown>) : undefined));
  }
}

export class DatabaseSync {
  private db: Database | null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly delayMs: number;

  constructor(private readonly path: string) {
    if (!SQL) throw new Error("Moteur SQLite non chargé.");
    this.db = existsSync(path) ? new SQL.Database(new Uint8Array(readFileSync(path))) : new SQL.Database();
    this.delayMs = /caisse\.db$/i.test(path) ? 0 : 2000;
    if (/glory-client\.db$/i.test(path)) this.pruneHistory();
    openDbs.add(this);
  }

  saveIfDirty(): void {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = null;
    this.save();
  }

  get isOpen(): boolean {
    return this.db !== null;
  }

  raw(): Database {
    if (!this.db) throw Object.assign(new Error("database is not open"), { code: "ERR_INVALID_STATE" });
    return this.db;
  }

  exec(sql: string): void {
    this.raw().exec(sql);
    if (MUTATING.test(sql)) this.markDirty();
  }

  prepare(sql: string): StatementSync {
    this.raw();
    return new StatementSync(this, sql);
  }

  markDirty(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.save();
    }, this.delayMs);
  }

  save(): void {
    if (!this.db) return;
    writeFileSync(this.path, this.db.export());
  }

  close(): void {
    if (!this.db) return;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.save();
    this.db.close();
    this.db = null;
    openDbs.delete(this);
  }

  private pruneHistory(): void {
    try {
      const limit = new Date(Date.now() - HISTORY_KEEP_DAYS * 86400_000).toISOString();
      this.raw().run("DELETE FROM session_events WHERE ts < ?", [limit]);
      if (this.raw().getRowsModified() > 0) this.markDirty();
    } catch {
      /* table pas encore créée */
    }
  }
}

export default { DatabaseSync, StatementSync };
