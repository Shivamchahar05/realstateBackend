import { z } from 'zod';
import { BLOG_CATEGORIES, BLOG_STATUSES } from '../../db/models/blog-post.model.js';

const optionalText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((value) => {
      if (value == null) return value;
      return value || null;
    });

export const blogPostSchema = z.object({
  title: z.string().trim().min(3).max(180),
  slug: optionalText(140),
  excerpt: z.string().trim().min(10).max(400),
  body: z.string().trim().min(20).max(20000),
  coverImageUrl: optionalText(500),
  category: z.enum(BLOG_CATEGORIES),
  tags: z.array(z.string().trim().min(1).max(40)).max(8).optional(),
  city: optionalText(100),
  locality: optionalText(100),
  status: z.enum(BLOG_STATUSES).optional(),
  featured: z.boolean().optional(),
  seoTitle: optionalText(180),
  seoDescription: optionalText(300),
});

export const updateBlogPostSchema = blogPostSchema.partial().refine((value) => Object.keys(value).length > 0, {
  message: 'At least one field is required',
});

export const listBlogQuerySchema = z.object({
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
  category: z.string().trim().optional(),
  city: z.string().trim().optional(),
  locality: z.string().trim().optional(),
  search: z.string().trim().optional(),
  status: z.enum(BLOG_STATUSES).optional(),
  areaFallback: z.string().optional(),
});
