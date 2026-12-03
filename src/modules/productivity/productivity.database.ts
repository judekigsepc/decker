import { mkdirSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import Database from 'better-sqlite3';

export const initializeProductivityDatabase = (database: Database.Database): void => {
  database.pragma('foreign_keys = ON');
  database.exec(`
    CREATE TABLE IF NOT EXISTS notes (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, content TEXT NOT NULL,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, category TEXT NOT NULL,
      due_at TEXT, completed_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reminders (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, details TEXT NOT NULL,
      due_at TEXT NOT NULL, fired_at TEXT, dismissed_at TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT NOT NULL,
      location TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
      all_day INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS timers (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, duration_seconds INTEGER NOT NULL,
      remaining_seconds INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('running', 'paused', 'completed')),
      ends_at TEXT, is_focus INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS focus_sessions (
      id TEXT PRIMARY KEY, timer_id TEXT NOT NULL, started_at TEXT NOT NULL,
      completed_at TEXT NOT NULL, duration_seconds INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS tasks_due_at_idx ON tasks(due_at);
    CREATE INDEX IF NOT EXISTS reminders_due_at_idx ON reminders(due_at);
    CREATE INDEX IF NOT EXISTS events_starts_at_idx ON events(starts_at);
    CREATE INDEX IF NOT EXISTS timers_status_ends_at_idx ON timers(status, ends_at);
    CREATE INDEX IF NOT EXISTS focus_sessions_completed_at_idx ON focus_sessions(completed_at);
  `);
};

const configuredPath = process.env.SQLITE_PATH || './data/terracotta.sqlite';
const databasePath = isAbsolute(configuredPath)
  ? configuredPath
  : resolve(process.cwd(), configuredPath);

mkdirSync(dirname(databasePath), { recursive: true });

const database = new Database(databasePath);
database.pragma('journal_mode = WAL');

export default database;
