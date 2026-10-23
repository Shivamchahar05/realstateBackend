import { Op, UniqueConstraintError, type WhereOptions } from 'sequelize';
import { NotFoundError } from '../../common/errors/AppError.js';
import { BlogPost, User } from '../../db/models/index.js';
import { deleteObject } from '../storage/object-storage.js';
import type { BlogPost as BlogPostModel } from '../../db/models/blog-post.model.js';

const authorInclude = [{ model: User, as: 'author', attributes: ['id', 'fullName'] }];

export interface BlogWriteInput {
  title?: string;
  slug?: string | null;
  excerpt?: string;
  body?: string;
  coverImageUrl?: string | null;
  category?: string;
  tags?: string[];
  city?: string | null;
  locality?: string | null;
  status?: 'DRAFT' | 'PUBLISHED';
  featured?: boolean;
  seoTitle?: string | null;
  seoDescription?: string | null;
}

function slugify(value: string): string {
  const base = value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return base || 'post';
}

function authorName(post: BlogPostModel): string {
  if (post.sourceUrl) return 'ET Realty';
  const author = post.get('author') as { fullName?: string } | null;
  return author?.fullName || 'Titlefolio';
}

function toCard(post: BlogPostModel) {
  return {
    id: post.id,
    title: post.title,
    slug: post.slug,
    excerpt: post.excerpt,
    coverImageUrl: post.coverImageUrl,
    category: post.category,
    tags: post.tags ?? [],
    city: post.city,
    locality: post.locality,
    featured: post.featured,
    publishedAt: post.publishedAt,
    authorName: authorName(post),
  };
}

function toAdmin(post: BlogPostModel) {
  return {
    ...toCard(post),
    body: post.body,
    sourceUrl: post.sourceUrl ?? null,
    seoTitle: post.seoTitle,
    seoDescription: post.seoDescription,
    status: post.status,
    createdAt: post.createdAt,
    updatedAt: post.updatedAt,
  };
}

async function uniqueSlug(base: string, ignoreId?: string): Promise<string> {
  let slug = base;
  let n = 2;
  while (true) {
    const existing = await BlogPost.findOne({ where: { slug } });
    if (!existing || existing.id === ignoreId) return slug;
    slug = `${base}-${n++}`;
  }
}

function removeCoverFile(url: string | null | undefined): void {
  void deleteObject(url);
}

async function queryPosts(params: {
  page: number;
  limit: number;
  skip: number;
  publishedOnly: boolean;
  category?: string;
  city?: string;
  locality?: string;
  search?: string;
  status?: 'DRAFT' | 'PUBLISHED';
}) {
  const where: WhereOptions = {};
  if (params.publishedOnly) {
    where['status'] = 'PUBLISHED';
  } else if (params.status) {
    where['status'] = params.status;
  }
  if (params.category) where['category'] = params.category;
  if (params.city) where['city'] = { [Op.iLike]: params.city };
  if (params.locality) where['locality'] = { [Op.iLike]: params.locality };
  if (params.search) {
    Object.assign(where, {
      [Op.or]: [
        { title: { [Op.iLike]: `%${params.search}%` } },
        { excerpt: { [Op.iLike]: `%${params.search}%` } },
      ],
    });
  }

  const { rows, count } = await BlogPost.findAndCountAll({
    where,
    include: authorInclude,
    order: [
      ['featured', 'DESC'],
      ['publishedAt', 'DESC'],
      ['createdAt', 'DESC'],
    ],
    offset: params.skip,
    limit: params.limit,
    distinct: true,
  });

  return { rows, total: count, page: params.page, limit: params.limit };
}

export const blogService = {
  async listPublic(params: {
    page: number;
    limit: number;
    skip: number;
    category?: string;
    city?: string;
    locality?: string;
    search?: string;
    areaFallback?: boolean;
  }) {
    const run = (extra: { city?: string; locality?: string }) =>
      queryPosts({
        ...params,
        ...extra,
        publishedOnly: true,
      });

    if (params.areaFallback && params.city) {
      const local = await run({ city: params.city, locality: params.locality });
      if (local.total > 0) {
        return { items: local.rows.map(toCard), total: local.total, page: local.page, limit: local.limit };
      }
      if (params.locality) {
        const cityOnly = await run({ city: params.city });
        if (cityOnly.total > 0) {
          return {
            items: cityOnly.rows.map(toCard),
            total: cityOnly.total,
            page: cityOnly.page,
            limit: cityOnly.limit,
          };
        }
      }
      const latest = await run({});
      return { items: latest.rows.map(toCard), total: latest.total, page: latest.page, limit: latest.limit };
    }

    const result = await run({ city: params.city, locality: params.locality });
    return { items: result.rows.map(toCard), total: result.total, page: result.page, limit: result.limit };
  },

  async getPublishedBySlug(slug: string) {
    const post = await BlogPost.findOne({
      where: { slug, status: 'PUBLISHED' },
      include: authorInclude,
    });
    if (!post) throw new NotFoundError('Blog post');
    const related = await BlogPost.findAll({
      where: {
        status: 'PUBLISHED',
        id: { [Op.ne]: post.id },
        [Op.or]: [
          ...(post.locality && post.city ? [{ city: post.city, locality: post.locality }] : []),
          ...(post.city ? [{ city: post.city }] : []),
          { category: post.category },
        ],
      },
      include: authorInclude,
      order: [
        ['featured', 'DESC'],
        ['publishedAt', 'DESC'],
      ],
      limit: 3,
    });
    return { ...toAdmin(post), status: undefined, related: related.map(toCard) };
  },

  async listAdmin(params: {
    page: number;
    limit: number;
    skip: number;
    category?: string;
    search?: string;
    status?: 'DRAFT' | 'PUBLISHED';
  }) {
    const result = await queryPosts({ ...params, publishedOnly: false });
    return {
      items: result.rows.map(toAdmin),
      total: result.total,
      page: result.page,
      limit: result.limit,
    };
  },

  async getAdmin(id: string) {
    const post = await BlogPost.findByPk(id, { include: authorInclude });
    if (!post) throw new NotFoundError('Blog post');
    return toAdmin(post);
  },

  async saveNewsItem(item: {
    title: string;
    excerpt: string;
    body: string;
    coverImageUrl: string | null;
    sourceUrl: string;
    publishedAt: Date;
  }): Promise<'saved' | 'skipped'> {
    const existing = await BlogPost.findOne({ where: { sourceUrl: item.sourceUrl } });
    if (existing) {
      const cover = item.coverImageUrl;
      if (cover && existing.coverImageUrl?.includes('/thumb/') && existing.coverImageUrl !== cover) {
        existing.coverImageUrl = cover;
        await existing.save();
      }
      return 'skipped';
    }

    const slug = await uniqueSlug(slugify(item.title));
    try {
      await BlogPost.create({
        title: item.title.slice(0, 180),
        slug,
        excerpt: item.excerpt.slice(0, 400),
        body: item.body,
        coverImageUrl: item.coverImageUrl,
        category: 'News',
        tags: ['ET Realty'],
        city: null,
        locality: null,
        status: 'PUBLISHED',
        featured: false,
        seoTitle: item.title.slice(0, 180),
        seoDescription: item.excerpt.slice(0, 300),
        authorId: null,
        sourceUrl: item.sourceUrl,
        publishedAt: item.publishedAt,
      });
    } catch (error) {
      if (error instanceof UniqueConstraintError) return 'skipped';
      throw error;
    }
    return 'saved';
  },

  async create(input: BlogWriteInput, authorId: string) {
    const slug = await uniqueSlug(slugify(input.slug || input.title || 'post'));
    const status = input.status ?? 'DRAFT';
    const post = await BlogPost.create({
      title: input.title!,
      slug,
      excerpt: input.excerpt!,
      body: input.body!,
      coverImageUrl: input.coverImageUrl ?? null,
      category: input.category!,
      tags: input.tags ?? [],
      city: input.city ?? null,
      locality: input.locality ?? null,
      status,
      featured: Boolean(input.featured),
      seoTitle: input.seoTitle ?? null,
      seoDescription: input.seoDescription ?? null,
      authorId,
      publishedAt: status === 'PUBLISHED' ? new Date() : null,
    });
    return this.getAdmin(post.id);
  },

  async update(id: string, input: BlogWriteInput) {
    const post = await BlogPost.findByPk(id);
    if (!post) throw new NotFoundError('Blog post');

    if (input.slug || input.title) {
      const nextBase = slugify(input.slug || input.title || post.slug);
      if (nextBase !== post.slug) {
        post.slug = await uniqueSlug(nextBase, post.id);
      }
    }
    if (input.title !== undefined) post.title = input.title;
    if (input.excerpt !== undefined) post.excerpt = input.excerpt;
    if (input.body !== undefined) post.body = input.body;
    if (input.coverImageUrl !== undefined) {
      const nextCover = input.coverImageUrl || null;
      if (nextCover !== post.coverImageUrl) {
        removeCoverFile(post.coverImageUrl);
        post.coverImageUrl = nextCover;
      }
    }
    if (input.category !== undefined) post.category = input.category;
    if (input.tags !== undefined) post.tags = input.tags;
    if (input.city !== undefined) post.city = input.city ?? null;
    if (input.locality !== undefined) post.locality = input.locality ?? null;
    if (input.featured !== undefined) post.featured = input.featured;
    if (input.seoTitle !== undefined) post.seoTitle = input.seoTitle ?? null;
    if (input.seoDescription !== undefined) post.seoDescription = input.seoDescription ?? null;
    if (input.status !== undefined && input.status !== post.status) {
      post.status = input.status;
      if (input.status === 'PUBLISHED' && !post.publishedAt) {
        post.publishedAt = new Date();
      }
    }
    await post.save();
    return this.getAdmin(post.id);
  },

  async remove(id: string) {
    const post = await BlogPost.findByPk(id);
    if (!post) throw new NotFoundError('Blog post');
    removeCoverFile(post.coverImageUrl);
    await post.destroy();
    return { id, deleted: true };
  },
};
