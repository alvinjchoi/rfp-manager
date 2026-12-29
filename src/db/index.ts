import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { ensureFactsFts } from "./fts";
import { getDatabasePath } from "./paths";
import * as schema from "./schema";

export type AppDatabase = BetterSQLite3Database<typeof schema>;

export interface DatabaseHandle {
  sqlite: Database.Database;
  db: AppDatabase;
}

const globalForDb = globalThis as unknown as {
  __rfpManagerDb?: DatabaseHandle;
};

export function openDatabase(dbPath: string): DatabaseHandle {
  if (dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const sqlite = new Database(dbPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");

  const db = drizzle(sqlite, { schema });
  return { sqlite, db };
}

export function applyMigrations(
  handle: DatabaseHandle,
  migrationsFolder = path.resolve(process.cwd(), "src/db/migrations"),
): void {
  if (fs.existsSync(path.join(migrationsFolder, "meta/_journal.json"))) {
    migrate(handle.db, { migrationsFolder });
  }
  ensureFactsFts(handle.sqlite);
}

/**
 * Lazily opens and migrates the singleton SQLite handle on first request.
 * Avoids touching the filesystem during `next build`.
 */
export function getDatabase(): DatabaseHandle {
  if (!globalForDb.__rfpManagerDb) {
    const handle = openDatabase(getDatabasePath());
    applyMigrations(handle);
    globalForDb.__rfpManagerDb = handle;
  }
  return globalForDb.__rfpManagerDb;
}

export function getDb(): AppDatabase {
  return getDatabase().db;
}

export function checkDatabaseHealth(): {
  ok: boolean;
  journalMode: string;
  ftsReady: boolean;
} {
  const { sqlite } = getDatabase();
  const journalMode = String(sqlite.pragma("journal_mode", { simple: true }));
  const row = sqlite
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'facts_fts'",
    )
    .get() as { name: string } | undefined;

  return {
    ok: Boolean(row?.name),
    journalMode,
    ftsReady: Boolean(row?.name),
  };
}
