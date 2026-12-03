import { z } from 'zod';

const titleSchema = z.string().trim().min(1).max(200);
const optionalTextSchema = z.string().max(2000);
const dateTimeSchema = z.string().datetime({ offset: true });
const idSchema = z.string().uuid();

export const noteCreateSchema = z.object({
  title: titleSchema,
  content: z.string().max(50000).default('')
});

export const noteUpdateSchema = z.object({
  title: titleSchema.optional(),
  content: z.string().max(50000).optional()
}).refine((value) => Object.keys(value).length > 0);

export const taskCreateSchema = z.object({
  title: titleSchema,
  category: z.string().trim().min(1).max(80).default('Studio'),
  dueAt: dateTimeSchema.nullable().default(null)
});

export const taskUpdateSchema = z.object({
  title: titleSchema.optional(),
  category: z.string().trim().min(1).max(80).optional(),
  dueAt: dateTimeSchema.nullable().optional(),
  completed: z.boolean().optional()
}).refine((value) => Object.keys(value).length > 0);

export const reminderCreateSchema = z.object({
  title: titleSchema,
  details: optionalTextSchema.default(''),
  dueAt: dateTimeSchema
});

const eventFieldsSchema = z.object({
  title: titleSchema,
  description: optionalTextSchema.default(''),
  location: z.string().max(200).default(''),
  startsAt: dateTimeSchema,
  endsAt: dateTimeSchema,
  allDay: z.boolean()
});

export const eventCreateSchema = eventFieldsSchema.extend({
  description: optionalTextSchema.default(''),
  location: z.string().max(200).default(''),
  allDay: z.boolean().default(false)
}).refine((value) => Date.parse(value.endsAt) > Date.parse(value.startsAt), {
  path: ['endsAt'],
  message: 'Event end must be after its start.'
});

export const eventUpdateSchema = eventFieldsSchema.partial()
  .refine((value) => Object.keys(value).length > 0)
  .refine((value) => !value.startsAt || !value.endsAt || Date.parse(value.endsAt) > Date.parse(value.startsAt), {
    path: ['endsAt'],
    message: 'Event end must be after its start.'
  });

export const timerCreateSchema = z.object({
  title: titleSchema,
  durationSeconds: z.number().int().min(1).max(86400),
  isFocus: z.boolean().default(false),
  start: z.boolean().default(false)
});

export const timerActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start') }),
  z.object({ action: z.literal('pause') }),
  z.object({ action: z.literal('reset') }),
  z.object({
    action: z.literal('set-duration'),
    durationSeconds: z.number().int().min(1).max(86400)
  })
]);

export const idParamSchema = idSchema;
export const eventRangeSchema = z.object({
  from: dateTimeSchema,
  to: dateTimeSchema
}).refine((value) => Date.parse(value.to) > Date.parse(value.from));

export type NoteCreateInput = z.infer<typeof noteCreateSchema>;
export type NoteUpdateInput = z.infer<typeof noteUpdateSchema>;
export type TaskCreateInput = z.infer<typeof taskCreateSchema>;
export type TaskUpdateInput = z.infer<typeof taskUpdateSchema>;
export type ReminderCreateInput = z.infer<typeof reminderCreateSchema>;
export type EventCreateInput = z.infer<typeof eventCreateSchema>;
export type EventUpdateInput = z.infer<typeof eventUpdateSchema>;
export type TimerCreateInput = z.infer<typeof timerCreateSchema>;
export type TimerActionInput = z.infer<typeof timerActionSchema>;
