import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { asyncHandler } from '../../common/middleware/asyncHandler.js';
import { authenticate, authorize } from '../../common/middleware/authenticate.js';
import { validate } from '../../common/middleware/validate.js';
import { ValidationError } from '../../common/errors/AppError.js';
import { parsePagination } from '../../common/utils/helpers.js';
import { param } from '../../common/utils/params.js';
import { sendSuccess } from '../../common/utils/response.js';
import { blogPostSchema, listBlogQuerySchema, updateBlogPostSchema } from './blog.schema.js';
import { blogService } from './blog.service.js';
import { saveObject } from '../storage/object-storage.js';

const coverUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.mimetype)) {
      cb(null, true);
      return;
    }
    cb(new ValidationError('Cover image must be JPG, PNG, WEBP, or GIF'));
  },
});

const admins = ['SUPER_ADMIN', 'ADMIN'] as const;

const publicRouter = Router();

publicRouter.get(
  '/posts',
  validate(listBlogQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = req.query as z.infer<typeof listBlogQuerySchema>;
    const pagination = parsePagination(query);
    const result = await blogService.listPublic({
      ...pagination,
      category: query.category,
      city: query.city,
      locality: query.locality,
      search: query.search,
      areaFallback: query.areaFallback === '1' || query.areaFallback === 'true',
    });
    sendSuccess(res, result.items, 200, {
      total: result.total,
      page: result.page,
      limit: result.limit,
    });
  }),
);

publicRouter.get(
  '/posts/:slug',
  asyncHandler(async (req, res) => {
    const post = await blogService.getPublishedBySlug(param(req.params.slug, 'slug'));
    sendSuccess(res, post);
  }),
);

const adminRouter = Router();
adminRouter.use(authenticate, authorize(...admins));

adminRouter.post(
  '/cover',
  coverUpload.single('cover'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw new ValidationError('Cover image is required');
    const url = await saveObject('blog', req.file);
    sendSuccess(res, { url }, 201);
  }),
);

adminRouter.get(
  '/',
  validate(listBlogQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const query = req.query as z.infer<typeof listBlogQuerySchema>;
    const pagination = parsePagination(query);
    const result = await blogService.listAdmin({
      ...pagination,
      category: query.category,
      search: query.search,
      status: query.status,
    });
    sendSuccess(res, result.items, 200, {
      total: result.total,
      page: result.page,
      limit: result.limit,
    });
  }),
);

adminRouter.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const post = await blogService.getAdmin(param(req.params.id, 'id'));
    sendSuccess(res, post);
  }),
);

adminRouter.post(
  '/',
  validate(blogPostSchema),
  asyncHandler(async (req, res) => {
    const post = await blogService.create(req.body, req.user!.id);
    sendSuccess(res, post, 201);
  }),
);

adminRouter.patch(
  '/:id',
  validate(updateBlogPostSchema),
  asyncHandler(async (req, res) => {
    const post = await blogService.update(param(req.params.id, 'id'), req.body);
    sendSuccess(res, post);
  }),
);

adminRouter.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const result = await blogService.remove(param(req.params.id, 'id'));
    sendSuccess(res, result);
  }),
);

export const blogPublicRoutes = publicRouter;
export const blogAdminRoutes = adminRouter;
