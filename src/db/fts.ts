import type Database from "better-sqlite3";

/**
 * Installs the FTS5 virtual table and sync triggers for Master Profile facts.
 * Kept separate from Drizzle schema because drizzle-kit does not model FTS5 triggers.
 */
export function ensureFactsFts(sqlite: Database.Database): void {
  sqlite.exec(`
    CREATE VIRTUAL TABLE IF NOT EXISTS facts_fts USING fts5(
      code,
      title,
      content,
      tags_json,
      source_note,
      content='facts',
      content_rowid='rowid',
      tokenize='unicode61'
    );

    CREATE TRIGGER IF NOT EXISTS facts_fts_ai AFTER INSERT ON facts BEGIN
      INSERT INTO facts_fts(rowid, code, title, content, tags_json, source_note)
      VALUES (new.rowid, new.code, new.title, new.content, new.tags_json, coalesce(new.source_note, ''));
    END;

    CREATE TRIGGER IF NOT EXISTS facts_fts_ad AFTER DELETE ON facts BEGIN
      INSERT INTO facts_fts(facts_fts, rowid, code, title, content, tags_json, source_note)
      VALUES ('delete', old.rowid, old.code, old.title, old.content, old.tags_json, coalesce(old.source_note, ''));
    END;

    CREATE TRIGGER IF NOT EXISTS facts_fts_au AFTER UPDATE ON facts BEGIN
      INSERT INTO facts_fts(facts_fts, rowid, code, title, content, tags_json, source_note)
      VALUES ('delete', old.rowid, old.code, old.title, old.content, old.tags_json, coalesce(old.source_note, ''));
      INSERT INTO facts_fts(rowid, code, title, content, tags_json, source_note)
      VALUES (new.rowid, new.code, new.title, new.content, new.tags_json, coalesce(new.source_note, ''));
    END;
  `);
}
