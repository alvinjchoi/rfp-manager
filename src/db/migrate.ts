import { applyMigrations, openDatabase } from "./index";
import { getDatabasePath } from "./paths";

const dbPath = getDatabasePath();
const handle = openDatabase(dbPath);

try {
  applyMigrations(handle);
  const journalMode = String(
    handle.sqlite.pragma("journal_mode", { simple: true }),
  );
  console.log(`Migrated ${dbPath} (journal_mode=${journalMode}, fts=facts_fts)`);
} finally {
  handle.sqlite.close();
}
