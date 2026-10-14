import { Router } from 'express';
import { asyncHandler } from '../../common/middleware/asyncHandler.js';
import { authenticate } from '../../common/middleware/authenticate.js';
import { validate } from '../../common/middleware/validate.js';
import { parsePagination } from '../../common/utils/helpers.js';
import { param } from '../../common/utils/params.js';
import { sendSuccess } from '../../common/utils/response.js';
import { savePropertySchema } from './saved-property.schema.js';
import { savedPropertyService } from './saved-property.service.js';

const router = Router();

router.use(authenticate);

router.get(
  '/ids',
  asyncHandler(async (req, res) => {
    const ids = await savedPropertyService.ids(req.user!.id);
    sendSuccess(res, ids);
  }),
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const pagination = parsePagination({
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 6,
    });
    const result = await savedPropertyService.list(req.user!.id, pagination);
    sendSuccess(res, result.items, 200, {
      total: result.total,
      page: result.page,
      limit: result.limit,
    });
  }),
);

router.post(
  '/',
  validate(savePropertySchema),
  asyncHandler(async (req, res) => {
    const item = await savedPropertyService.save(req.user!.id, req.body.propertyId);
    sendSuccess(res, item, 201);
  }),
);

router.delete(
  '/:propertyId',
  asyncHandler(async (req, res) => {
    const item = await savedPropertyService.remove(
      req.user!.id,
      param(req.params.propertyId, 'propertyId'),
    );
    sendSuccess(res, item);
  }),
);

export default router;
