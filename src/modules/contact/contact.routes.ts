import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { asyncHandler } from '../../common/middleware/asyncHandler.js';
import { authenticate, authorize } from '../../common/middleware/authenticate.js';
import { validate } from '../../common/middleware/validate.js';
import { parsePagination } from '../../common/utils/helpers.js';
import { param } from '../../common/utils/params.js';
import { sendSuccess } from '../../common/utils/response.js';
import { contactMessageSchema, listContactQuerySchema } from './contact.schema.js';
import { contactService } from './contact.service.js';

const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: { message: 'Too many messages. Try again in a few minutes.' } },
});

const publicRouter = Router();
const adminRouter = Router();

publicRouter.post(
  '/',
  contactLimiter,
  validate(contactMessageSchema),
  asyncHandler(async (req, res) => {
    const created = await contactService.create(req.body);
    sendSuccess(res, created, 201);
  }),
);

adminRouter.use(authenticate, authorize('SUPER_ADMIN', 'ADMIN'));

adminRouter.get(
  '/',
  validate(listContactQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query);
    const result = await contactService.list({ page, limit, skip });
    sendSuccess(res, result.items, 200, {
      page: result.page,
      limit: result.limit,
      total: result.total,
    });
  }),
);

adminRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const result = await contactService.remove(param(req.params.id, 'id'));
    sendSuccess(res, result);
  }),
);

export const contactPublicRoutes = publicRouter;
export const contactAdminRoutes = adminRouter;
