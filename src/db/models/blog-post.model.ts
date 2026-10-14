import {
  DataTypes,
  Model,
  type CreationOptional,
  type InferAttributes,
  type InferCreationAttributes,
} from 'sequelize';
import { createId } from '../../common/utils/id.js';
import { sequelize } from '../sequelize.js';

export const BLOG_CATEGORIES = [
  'Gurgaon',
  'Noida',
  'Delhi',
  'Faridabad',
  'Home loan',
  'RERA',
  'Society',
  'Documents',
  'Buying guide',
  'News',
] as const;

export const BLOG_STATUSES = ['DRAFT', 'PUBLISHED'] as const;
export type BlogStatus = (typeof BLOG_STATUSES)[number];

export class BlogPost extends Model<InferAttributes<BlogPost>, InferCreationAttributes<BlogPost>> {
  declare id: CreationOptional<string>;
  declare title: string;
  declare slug: string;
  declare excerpt: string;
  declare body: string;
  declare coverImageUrl: string | null;
  declare category: string;
  declare tags: CreationOptional<string[] | null>;
  declare city: string | null;
  declare locality: string | null;
  declare status: CreationOptional<BlogStatus>;
  declare featured: CreationOptional<boolean>;
  declare seoTitle: string | null;
  declare seoDescription: string | null;
  declare authorId: string | null;
  declare sourceUrl: CreationOptional<string | null>;
  declare publishedAt: Date | null;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

BlogPost.init(
  {
    id: {
      type: DataTypes.STRING(30),
      primaryKey: true,
      defaultValue: () => createId(),
    },
    title: { type: DataTypes.STRING(180), allowNull: false },
    slug: { type: DataTypes.STRING(140), allowNull: false, unique: true },
    excerpt: { type: DataTypes.STRING(400), allowNull: false },
    body: { type: DataTypes.TEXT, allowNull: false },
    coverImageUrl: {
      type: DataTypes.STRING(500),
      allowNull: true,
      field: 'cover_image_url',
    },
    category: { type: DataTypes.STRING(40), allowNull: false },
    tags: { type: DataTypes.JSONB, allowNull: true, defaultValue: [] },
    city: { type: DataTypes.STRING(100), allowNull: true },
    locality: { type: DataTypes.STRING(100), allowNull: true },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: 'DRAFT',
      validate: { isIn: [BLOG_STATUSES as unknown as string[]] },
    },
    featured: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    seoTitle: { type: DataTypes.STRING(180), allowNull: true, field: 'seo_title' },
    seoDescription: { type: DataTypes.TEXT, allowNull: true, field: 'seo_description' },
    authorId: { type: DataTypes.STRING(30), allowNull: true, field: 'author_id' },
    sourceUrl: {
      type: DataTypes.STRING(500),
      allowNull: true,
      unique: true,
      field: 'source_url',
    },
    publishedAt: { type: DataTypes.DATE, allowNull: true, field: 'published_at' },
    createdAt: DataTypes.DATE,
    updatedAt: DataTypes.DATE,
  },
  {
    sequelize,
    tableName: 'blog_posts',
    indexes: [
      { fields: ['status'] },
      { fields: ['category'] },
      { fields: ['city', 'locality'] },
      { fields: ['published_at'] },
    ],
  },
);
