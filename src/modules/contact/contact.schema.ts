import { z } from 'zod';
import { CONTACT_TOPICS } from '../../db/models/contact-message.model.js';

export const contactMessageSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email().max(180),
  phone: z
    .string()
    .trim()
    .max(20)
    .optional()
    .transform((value) => value || null),
  topic: z.enum(CONTACT_TOPICS),
  message: z.string().trim().min(10).max(2000),
});

export const listContactQuerySchema = z.object({
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
});
