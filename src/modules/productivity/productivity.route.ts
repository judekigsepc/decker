import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  eventCreateSchema,
  eventRangeSchema,
  eventUpdateSchema,
  idParamSchema,
  noteCreateSchema,
  noteUpdateSchema,
  reminderCreateSchema,
  taskCreateSchema,
  taskUpdateSchema,
  timerActionSchema,
  timerCreateSchema,
  type EventCreateInput,
  type EventUpdateInput,
  type NoteCreateInput,
  type NoteUpdateInput,
  type ReminderCreateInput,
  type TaskCreateInput,
  type TaskUpdateInput,
  type TimerActionInput,
  type TimerCreateInput
} from './productivity.schema';
import { ProductivityStore } from './productivity.store';

type Resource = 'notes' | 'tasks' | 'reminders' | 'events' | 'timers' | 'focus';
type ChangeNotifier = (resource: Resource) => void;

const parse = <T>(schema: z.ZodType<T>, value: unknown, response: Response): T | undefined => {
  const result = schema.safeParse(value);
  if (!result.success) {
    response.status(400).json({
      error: 'Invalid request.',
      details: result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message
      }))
    });
    return undefined;
  }
  return result.data;
};

const idFrom = (request: Request, response: Response): string | undefined => {
  const result = idParamSchema.safeParse(request.params.id);
  if (!result.success) {
    response.status(400).json({ error: 'Invalid resource id.' });
    return undefined;
  }
  return result.data;
};

const notFound = (response: Response): void => {
  response.status(404).json({ error: 'Resource not found.' });
};

export const createProductivityRouter = (
  store: ProductivityStore,
  notifyChange: ChangeNotifier
): Router => {
  const router = Router();

  router.get('/notes', (request, response) => {
    const queryResult = z.object({ q: z.string().max(200).optional() }).safeParse(request.query);
    if (!queryResult.success) {
      response.status(400).json({ error: 'Invalid note search query.' });
      return;
    }
    response.json(store.listNotes(queryResult.data.q || ''));
  });
  router.post('/notes', (request, response) => {
    const input = parse<NoteCreateInput>(noteCreateSchema, request.body, response);
    if (!input) return;
    const note = store.createNote(input);
    notifyChange('notes');
    response.status(201).json(note);
  });
  router.patch('/notes/:id', (request, response) => {
    const id = idFrom(request, response);
    if (!id) return;
    const input = parse<NoteUpdateInput>(noteUpdateSchema, request.body, response);
    if (!input) return;
    const note = store.updateNote(id, input);
    if (!note) {
      notFound(response);
      return;
    }
    notifyChange('notes');
    response.json(note);
  });
  router.delete('/notes/:id', (request, response) => {
    const id = idFrom(request, response);
    if (!id) return;
    if (!store.deleteNote(id)) {
      notFound(response);
      return;
    }
    notifyChange('notes');
    response.sendStatus(204);
  });

  router.get('/tasks', (_request, response) => {
    response.json(store.listTasks());
  });
  router.post('/tasks', (request, response) => {
    const input = parse<TaskCreateInput>(taskCreateSchema, request.body, response);
    if (!input) return;
    const task = store.createTask(input);
    notifyChange('tasks');
    response.status(201).json(task);
  });
  router.patch('/tasks/:id', (request, response) => {
    const id = idFrom(request, response);
    if (!id) return;
    const input = parse<TaskUpdateInput>(taskUpdateSchema, request.body, response);
    if (!input) return;
    const task = store.updateTask(id, input);
    if (!task) {
      notFound(response);
      return;
    }
    notifyChange('tasks');
    response.json(task);
  });
  router.delete('/tasks/:id', (request, response) => {
    const id = idFrom(request, response);
    if (!id) return;
    if (!store.deleteTask(id)) {
      notFound(response);
      return;
    }
    notifyChange('tasks');
    response.sendStatus(204);
  });

  router.get('/reminders', (_request, response) => {
    response.json(store.listReminders());
  });
  router.post('/reminders', (request, response) => {
    const input = parse<ReminderCreateInput>(reminderCreateSchema, request.body, response);
    if (!input) return;
    const reminder = store.createReminder(input);
    notifyChange('reminders');
    response.status(201).json(reminder);
  });
  router.post('/reminders/:id/dismiss', (request, response) => {
    const id = idFrom(request, response);
    if (!id) return;
    if (!store.dismissReminder(id)) {
      notFound(response);
      return;
    }
    notifyChange('reminders');
    response.sendStatus(204);
  });
  router.delete('/reminders/:id', (request, response) => {
    const id = idFrom(request, response);
    if (!id) return;
    if (!store.deleteReminder(id)) {
      notFound(response);
      return;
    }
    notifyChange('reminders');
    response.sendStatus(204);
  });

  router.get('/events', (request, response) => {
    const range = parse(eventRangeSchema, request.query, response);
    if (!range) return;
    response.json(store.listEvents(range.from, range.to));
  });
  router.post('/events', (request, response) => {
    const input = parse<EventCreateInput>(eventCreateSchema, request.body, response);
    if (!input) return;
    const event = store.createEvent(input);
    notifyChange('events');
    response.status(201).json(event);
  });
  router.patch('/events/:id', (request, response) => {
    const id = idFrom(request, response);
    if (!id) return;
    const input = parse<EventUpdateInput>(eventUpdateSchema, request.body, response);
    if (!input) return;
    if (!store.getEvent(id)) {
      notFound(response);
      return;
    }
    const event = store.updateEvent(id, input);
    if (!event) {
      response.status(400).json({ error: 'Event end must be after its start.' });
      return;
    }
    notifyChange('events');
    response.json(event);
  });
  router.delete('/events/:id', (request, response) => {
    const id = idFrom(request, response);
    if (!id) return;
    if (!store.deleteEvent(id)) {
      notFound(response);
      return;
    }
    notifyChange('events');
    response.sendStatus(204);
  });

  router.get('/timers', (_request, response) => {
    response.json(store.listTimers());
  });
  router.get('/focus/week', (_request, response) => {
    response.json(store.getFocusWeek());
  });
  router.post('/timers', (request, response) => {
    const input = parse<TimerCreateInput>(timerCreateSchema, request.body, response);
    if (!input) return;
    const timer = store.createTimer(input);
    notifyChange('timers');
    response.status(201).json(timer);
  });
  router.post('/timers/:id/action', (request, response) => {
    const id = idFrom(request, response);
    if (!id) return;
    const action = parse<TimerActionInput>(timerActionSchema, request.body, response);
    if (!action) return;
    const timer = store.updateTimer(id, action);
    if (!timer) {
      notFound(response);
      return;
    }
    notifyChange('timers');
    response.json(timer);
  });
  router.delete('/timers/:id', (request, response) => {
    const id = idFrom(request, response);
    if (!id) return;
    if (!store.deleteTimer(id)) {
      notFound(response);
      return;
    }
    notifyChange('timers');
    response.sendStatus(204);
  });

  return router;
};

export type { Resource as ProductivityResource };
