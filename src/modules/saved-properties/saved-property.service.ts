import { NotFoundError } from '../../common/errors/AppError.js';
import { Property, PropertyMedia, SavedProperty } from '../../db/models/index.js';

const cardAttributes = [
  'id',
  'title',
  'locality',
  'city',
  'askingPrice',
  'propertyType',
  'trustScore',
  'bhk',
] as const;

export interface SavedPropertyCard {
  id: string;
  title: string;
  locality: string;
  city: string;
  askingPrice: number;
  propertyType: string;
  trustScore: number | null;
  bhk: number | null;
  media: Array<{ id: string; url: string; type: string; sortOrder: number }>;
}

function toCard(property: Property): SavedPropertyCard {
  const media = (property.get('media') as PropertyMedia[] | undefined) ?? [];
  return {
    id: property.id,
    title: property.title,
    locality: property.locality,
    city: property.city,
    askingPrice: Number(property.askingPrice) || 0,
    propertyType: property.propertyType,
    trustScore: property.trustScore ?? null,
    bhk: property.bhk ?? null,
    media: [...media]
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
      .map((item) => ({
        id: item.id,
        url: item.url,
        type: item.type,
        sortOrder: item.sortOrder ?? 0,
      })),
  };
}

export const savedPropertyService = {
  async list(
    userId: string,
    params: { page: number; limit: number; skip: number },
  ): Promise<{ items: SavedPropertyCard[]; total: number; page: number; limit: number }> {
    const { rows, count } = await SavedProperty.findAndCountAll({
      where: { userId },
      include: [
        {
          model: Property,
          as: 'property',
          attributes: [...cardAttributes],
          required: true,
          include: [
            {
              model: PropertyMedia,
              as: 'media',
              attributes: ['id', 'url', 'type', 'sortOrder'],
              required: false,
            },
          ],
        },
      ],
      order: [['createdAt', 'DESC']],
      offset: params.skip,
      limit: params.limit,
      distinct: true,
    });

    const items = rows.flatMap((row) => {
      const property = row.get('property') as Property | undefined;
      return property ? [toCard(property)] : [];
    });

    return { items, total: count, page: params.page, limit: params.limit };
  },

  async ids(userId: string): Promise<string[]> {
    const rows = await SavedProperty.findAll({
      where: { userId },
      attributes: ['propertyId'],
      order: [['createdAt', 'DESC']],
    });
    return rows.map((row) => row.propertyId);
  },

  async save(userId: string, propertyId: string): Promise<{ propertyId: string; saved: true }> {
    const property = await Property.findByPk(propertyId, { attributes: ['id'] });
    if (!property) {
      throw new NotFoundError('Property');
    }

    await SavedProperty.findOrCreate({
      where: { userId, propertyId },
      defaults: { userId, propertyId },
    });

    return { propertyId, saved: true };
  },

  async remove(userId: string, propertyId: string): Promise<{ propertyId: string; saved: false }> {
    await SavedProperty.destroy({ where: { userId, propertyId } });
    return { propertyId, saved: false };
  },
};
