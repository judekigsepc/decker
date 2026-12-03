import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import Database from 'better-sqlite3';
import { ProductivityStore } from './productivity.store';

let database: Database.Database;
let store: ProductivityStore;

beforeEach(() => {
  database = new Database(':memory:');
  store = new ProductivityStore(database);
});

afterEach(() => {
  database.close();
});

test('notes and task completion persist in SQLite', () => {
  const note = store.createNote({ title: 'Focus plan', content: 'Export the mix' });
  assert.ok(note);
  assert.equal(store.listNotes('mix').length, 1);
  assert.equal(store.updateNote(note.id, { content: 'Export final mix' })?.content, 'Export final mix');

  const task = store.createTask({
    title: 'Render deliverable',
    category: 'Studio',
    dueAt: null
  });
  assert.ok(task);
  assert.equal(store.updateTask(task.id, { completed: true })?.completed, true);
  assert.equal(store.listTasks()[0].completed, true);
});

test('events are range queried and reject invalid edited time ranges', () => {
  const event = store.createEvent({
    title: 'Studio review',
    description: '',
    location: 'Room B',
    startsAt: '2026-12-02T10:00:00.000Z',
    endsAt: '2026-12-02T11:00:00.000Z',
    allDay: false
  });
  assert.ok(event);
  assert.equal(store.listEvents('2026-12-02T00:00:00.000Z', '2026-12-03T00:00:00.000Z').length, 1);
  assert.equal(store.listEvents('2026-12-03T00:00:00.000Z', '2026-12-04T00:00:00.000Z').length, 0);
  assert.equal(store.updateEvent(event.id, { endsAt: '2026-12-02T09:00:00.000Z' }), null);
});

test('due reminders fire once and completed focus timers contribute to weekly totals', () => {
  const reminder = store.createReminder({
    title: 'Stretch',
    details: '',
    dueAt: '2026-12-01T10:00:00.000Z'
  });
  assert.ok(reminder);
  assert.equal(store.fireDueReminders('2026-12-01T10:01:00.000Z').length, 1);
  assert.equal(store.fireDueReminders('2026-12-01T10:02:00.000Z').length, 0);
  assert.equal(store.getReminder(reminder.id)?.status, 'fired');

  const timer = store.createTimer({
    title: 'Pomodoro Focus',
    durationSeconds: 60,
    isFocus: true,
    start: true
  });
  assert.ok(timer);
  const completedAt = new Date(Date.now() + 61000).toISOString();
  assert.deepEqual(store.completeExpiredTimers(completedAt), [timer.id]);
  assert.equal(store.getTimer(timer.id)?.status, 'completed');
  assert.equal(store.getFocusWeek(new Date(completedAt)).totalMinutes, 1);
  const sessionCount = database.prepare('SELECT COUNT(*) AS count FROM focus_sessions').get() as { count: number };
  assert.equal(sessionCount.count, 1);
  assert.deepEqual(store.completeExpiredTimers(completedAt), []);
});
