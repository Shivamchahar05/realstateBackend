import { z } from 'zod';

export const savePropertySchema = z.object({
  propertyId: z.string().trim().min(1).max(40),
});
