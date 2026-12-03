import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { initializeProductivityDatabase } from './productivity.database';
import type {
  EventCreateInput,
  EventUpdateInput,
  NoteCreateInput,
  NoteUpdateInput,
  ReminderCreateInput,
  TaskCreateInput,
  TaskUpdateInput,
  TimerActionInput,
  TimerCreateInput
} from './productivity.schema';

interface NoteRow {
  id: string;
  title: string;
  content: string;
  created_at: string;
  updated_at: string;
}

interface TaskRow {
  id: string;
  title: string;
  category: string;
  due_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ReminderRow {
  id: string;
  title: string;
  details: string;
  due_at: string;
  fired_at: string | null;
  dismissed_at: string | null;
  created_at: string;
}

interface EventRow {
  id: string;
  title: string;
  description: string;
  location: string;
  starts_at: string;
  ends_at: string;
  all_day: number;
  created_at: string;
  updated_at: string;
}

interface TimerRow {
  id: string;
  title: string;
  duration_seconds: number;
  remaining_seconds: number;
  status: 'running' | 'paused' | 'completed';
  ends_at: string | null;
  is_focus: number;
  created_at: string;
  updated_at: string;
}

const nowIso = (): string => new Date().toISOString();
const addSeconds = (base: string, seconds: number): string =>
  new Date(Date.parse(base) + seconds * 1000).toISOString();

const mapNote = (row: NoteRow) => ({
  id: row.id,
  title: row.title,
  content: row.content,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

const mapTask = (row: TaskRow) => ({
  id: row.id,
  title: row.title,
  category: row.category,
  dueAt: row.due_at,
  completed: row.completed_at !== null,
  completedAt: row.completed_at,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

const mapReminder = (row: ReminderRow) => ({
  id: row.id,
  title: row.title,
  details: row.details,
  dueAt: row.due_at,
  status: row.dismissed_at ? 'dismissed' : row.fired_at ? 'fired' : 'scheduled',
  firedAt: row.fired_at,
  createdAt: row.created_at
});

const mapEvent = (row: EventRow) => ({
  id: row.id,
  title: row.title,
  description: row.description,
  location: row.location,
  startsAt: row.starts_at,
  endsAt: row.ends_at,
  allDay: row.all_day === 1,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

export const mapTimer = (row: TimerRow, now = Date.now()) => {
  const remainingSeconds = row.status === 'running' && row.ends_at
    ? Math.max(0, Math.ceil((Date.parse(row.ends_at) - now) / 1000))
    : row.remaining_seconds;
  return {
    id: row.id,
    title: row.title,
    durationSeconds: row.duration_seconds,
    remainingSeconds,
    status: row.status,
    endsAt: row.ends_at,
    isFocus: row.is_focus === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
};

export class ProductivityStore {
  constructor(private readonly database: Database.Database) {
    initializeProductivityDatabase(this.database);
  }

  listNotes(query = '') {
    const search = `%${query.trim()}%`;
    const rows = this.database.prepare(`
      SELECT * FROM notes
      WHERE title LIKE ? OR content LIKE ?
      ORDER BY updated_at DESC
    `).all(search, search) as NoteRow[];
    return rows.map(mapNote);
  }

  createNote(input: NoteCreateInput) {
    const now = nowIso();
    const id = randomUUID();
    this.database.prepare(`
      INSERT INTO notes (id, title, content, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, input.title, input.content, now, now);
    return this.getNote(id);
  }

  getNote(id: string) {
    const row = this.database.prepare('SELECT * FROM notes WHERE id = ?').get(id) as NoteRow | undefined;
    return row ? mapNote(row) : null;
  }

  updateNote(id: string, input: NoteUpdateInput) {
    const current = this.database.prepare('SELECT * FROM notes WHERE id = ?').get(id) as NoteRow | undefined;
    if (!current) return null;
    this.database.prepare(`
      UPDATE notes SET title = ?, content = ?, updated_at = ? WHERE id = ?
    `).run(input.title ?? current.title, input.content ?? current.content, nowIso(), id);
    return this.getNote(id);
  }

  deleteNote(id: string): boolean {
    return this.database.prepare('DELETE FROM notes WHERE id = ?').run(id).changes > 0;
  }

  listTasks() {
    const rows = this.database.prepare(`
      SELECT * FROM tasks ORDER BY completed_at IS NOT NULL, due_at IS NULL, due_at, created_at DESC
    `).all() as TaskRow[];
    return rows.map(mapTask);
  }

  createTask(input: TaskCreateInput) {
    const now = nowIso();
    const id = randomUUID();
    this.database.prepare(`
      INSERT INTO tasks (id, title, category, due_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, input.title, input.category, input.dueAt, now, now);
    return this.getTask(id);
  }

  getTask(id: string) {
    const row = this.database.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
    return row ? mapTask(row) : null;
  }

  updateTask(id: string, input: TaskUpdateInput) {
    const current = this.database.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
    if (!current) return null;
    const completedAt = input.completed === undefined
      ? current.completed_at
      : input.completed ? current.completed_at || nowIso() : null;
    this.database.prepare(`
      UPDATE tasks SET title = ?, category = ?, due_at = ?, completed_at = ?, updated_at = ?
      WHERE id = ?
    `).run(
      input.title ?? current.title,
      input.category ?? current.category,
      input.dueAt === undefined ? current.due_at : input.dueAt,
      completedAt,
      nowIso(),
      id
    );
    return this.getTask(id);
  }

  deleteTask(id: string): boolean {
    return this.database.prepare('DELETE FROM tasks WHERE id = ?').run(id).changes > 0;
  }

  listReminders() {
    const rows = this.database.prepare(`
      SELECT * FROM reminders WHERE dismissed_at IS NULL ORDER BY due_at ASC
    `).all() as ReminderRow[];
    return rows.map(mapReminder);
  }

  createReminder(input: ReminderCreateInput) {
    const id = randomUUID();
    this.database.prepare(`
      INSERT INTO reminders (id, title, details, due_at, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, input.title, input.details, input.dueAt, nowIso());
    return this.getReminder(id);
  }

  getReminder(id: string) {
    const row = this.database.prepare('SELECT * FROM reminders WHERE id = ?').get(id) as ReminderRow | undefined;
    return row ? mapReminder(row) : null;
  }

  dismissReminder(id: string): boolean {
    return this.database.prepare(`
      UPDATE reminders SET dismissed_at = ? WHERE id = ? AND dismissed_at IS NULL
    `).run(nowIso(), id).changes > 0;
  }

  deleteReminder(id: string): boolean {
    return this.database.prepare('DELETE FROM reminders WHERE id = ?').run(id).changes > 0;
  }

  listEvents(from: string, to: string) {
    const rows = this.database.prepare(`
      SELECT * FROM events
      WHERE starts_at < ? AND ends_at > ?
      ORDER BY starts_at ASC
    `).all(to, from) as EventRow[];
    return rows.map(mapEvent);
  }

  createEvent(input: EventCreateInput) {
    const now = nowIso();
    const id = randomUUID();
    this.database.prepare(`
      INSERT INTO events
        (id, title, description, location, starts_at, ends_at, all_day, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, input.title, input.description, input.location,
      input.startsAt, input.endsAt, input.allDay ? 1 : 0, now, now
    );
    return this.getEvent(id);
  }

  getEvent(id: string) {
    const row = this.database.prepare('SELECT * FROM events WHERE id = ?').get(id) as EventRow | undefined;
    return row ? mapEvent(row) : null;
  }

  updateEvent(id: string, input: EventUpdateInput) {
    const current = this.database.prepare('SELECT * FROM events WHERE id = ?').get(id) as EventRow | undefined;
    if (!current) return null;
    const nextStart = input.startsAt ?? current.starts_at;
    const nextEnd = input.endsAt ?? current.ends_at;
    if (Date.parse(nextEnd) <= Date.parse(nextStart)) {
      return null;
    }
    this.database.prepare(`
      UPDATE events
      SET title = ?, description = ?, location = ?, starts_at = ?, ends_at = ?,
          all_day = ?, updated_at = ?
      WHERE id = ?
    `).run(
      input.title ?? current.title,
      input.description ?? current.description,
      input.location ?? current.location,
      nextStart,
      nextEnd,
      input.allDay === undefined ? current.all_day : input.allDay ? 1 : 0,
      nowIso(),
      id
    );
    return this.getEvent(id);
  }

  deleteEvent(id: string): boolean {
    return this.database.prepare('DELETE FROM events WHERE id = ?').run(id).changes > 0;
  }

  listTimers() {
    const rows = this.database.prepare(`
      SELECT * FROM timers ORDER BY is_focus DESC, created_at DESC
    `).all() as TimerRow[];
    return rows.map((row) => mapTimer(row));
  }

  createTimer(input: TimerCreateInput) {
    const now = nowIso();
    const id = randomUUID();
    const status = input.start ? 'running' : 'paused';
    const endsAt = input.start ? addSeconds(now, input.durationSeconds) : null;
    this.database.prepare(`
      INSERT INTO timers
        (id, title, duration_seconds, remaining_seconds, status, ends_at, is_focus, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, input.title, input.durationSeconds, input.durationSeconds,
      status, endsAt, input.isFocus ? 1 : 0, now, now
    );
    return this.getTimer(id);
  }

  getTimer(id: string) {
    const row = this.database.prepare('SELECT * FROM timers WHERE id = ?').get(id) as TimerRow | undefined;
    return row ? mapTimer(row) : null;
  }

  updateTimer(id: string, action: TimerActionInput) {
    const current = this.database.prepare('SELECT * FROM timers WHERE id = ?').get(id) as TimerRow | undefined;
    if (!current) return null;
    const now = nowIso();
    let status = current.status;
    let remaining = current.status === 'running' && current.ends_at
      ? Math.max(0, Math.ceil((Date.parse(current.ends_at) - Date.parse(now)) / 1000))
      : current.remaining_seconds;
    let duration = current.duration_seconds;
    let endsAt = current.ends_at;

    if (action.action === 'start') {
      if (remaining <= 0) remaining = current.duration_seconds;
      status = 'running';
      endsAt = addSeconds(now, remaining);
    } else if (action.action === 'pause') {
      status = 'paused';
      endsAt = null;
    } else if (action.action === 'reset') {
      status = 'paused';
      remaining = current.duration_seconds;
      endsAt = null;
    } else {
      duration = action.durationSeconds;
      remaining = duration;
      status = 'paused';
      endsAt = null;
    }

    this.database.prepare(`
      UPDATE timers SET duration_seconds = ?, remaining_seconds = ?, status = ?,
        ends_at = ?, updated_at = ? WHERE id = ?
    `).run(duration, remaining, status, endsAt, now, id);
    return this.getTimer(id);
  }

  deleteTimer(id: string): boolean {
    return this.database.prepare('DELETE FROM timers WHERE id = ?').run(id).changes > 0;
  }

  completeExpiredTimers(now = nowIso()) {
    const expired = this.database.prepare(`
      SELECT * FROM timers WHERE status = 'running' AND ends_at <= ?
    `).all(now) as TimerRow[];
    if (!expired.length) return [];
    const complete = this.database.transaction((rows: TimerRow[]) => {
      for (const row of rows) {
        const result = this.database.prepare(`
          UPDATE timers SET status = 'completed', remaining_seconds = 0,
            ends_at = NULL, updated_at = ?
          WHERE id = ? AND status = 'running'
        `).run(now, row.id);
        if (result.changes && row.is_focus) {
          this.database.prepare(`
            INSERT INTO focus_sessions (id, timer_id, started_at, completed_at, duration_seconds)
            VALUES (?, ?, ?, ?, ?)
          `).run(randomUUID(), row.id, row.created_at, now, row.duration_seconds);
        }
      }
      return rows;
    });
    complete(expired);
    return expired.map((row) => row.id);
  }

  fireDueReminders(now = nowIso()) {
    const due = this.database.prepare(`
      SELECT * FROM reminders
      WHERE fired_at IS NULL AND dismissed_at IS NULL AND due_at <= ?
      ORDER BY due_at ASC
    `).all(now) as ReminderRow[];
    if (!due.length) return [];
    const fire = this.database.transaction((rows: ReminderRow[]) => {
      for (const row of rows) {
        this.database.prepare(`
          UPDATE reminders SET fired_at = ?
          WHERE id = ? AND fired_at IS NULL AND dismissed_at IS NULL
        `).run(now, row.id);
      }
    });
    fire(due);
    return due.map((row) => this.getReminder(row.id)).filter((row) => row !== null);
  }

  getFocusWeek(now = new Date()) {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    const rows = this.database.prepare(`
      SELECT completed_at, duration_seconds FROM focus_sessions WHERE completed_at >= ?
    `).all(start.toISOString()) as Array<{ completed_at: string; duration_seconds: number }>;
    const minutesByDate: Record<string, number> = {};
    for (let offset = 0; offset < 7; offset += 1) {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + offset);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      minutesByDate[key] = 0;
    }
    for (const row of rows) {
      const date = new Date(row.completed_at);
      const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      if (minutesByDate[key] !== undefined) minutesByDate[key] += row.duration_seconds / 60;
    }
    const days = Object.keys(minutesByDate).map((date) => ({
      date,
      minutes: Math.round(minutesByDate[date])
    }));
    return {
      days,
      totalMinutes: days.reduce((total, day) => total + day.minutes, 0)
    };
  }
}
