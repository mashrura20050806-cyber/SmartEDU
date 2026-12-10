const { z } = require('zod');

const chatSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(['user', 'assistant']),
    content: z.string().trim().min(1).max(4000),
  }).strict()).min(1).max(20).refine((messages) => messages[messages.length - 1].role === 'user', 'The last message must come from the user.'),
  taskId: z.string().uuid().optional(),
}).strict();

const taskDraftSchema = z.object({
  topic: z.string().trim().min(3).max(300),
  level: z.string().trim().max(60).optional(),
  points: z.coerce.number().min(0).max(1000).optional(),
  minutes: z.coerce.number().int().min(1).max(600).optional(),
}).strict();

const noticeDraftSchema = z.object({
  topic: z.string().trim().min(3).max(400),
  audience: z.string().trim().max(80).optional(),
  tone: z.string().trim().max(60).optional(),
}).strict();

const feedbackSchema = z.object({ submissionId: z.string().uuid() }).strict();

const improveSchema = z.object({
  text: z.string().trim().min(3).max(4000),
  goal: z.string().trim().max(120).optional(),
}).strict();

const searchSchema = z.object({
  query: z.string().trim().min(1).max(200),
  candidates: z.array(z.object({
    id: z.string().trim().min(1).max(200),
    label: z.string().trim().min(1).max(200),
    hint: z.string().trim().max(60).optional(),
  }).strict()).min(1).max(60),
}).strict();

module.exports = {
  chatSchema, taskDraftSchema, noticeDraftSchema, feedbackSchema, improveSchema, searchSchema,
};
