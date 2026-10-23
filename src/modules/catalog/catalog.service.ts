import { Op } from 'sequelize';
import {
  Document,
  Inspection,
  Property,
  PropertyMedia,
  User,
} from '../../db/models/index.js';
import { NotFoundError } from '../../common/errors/AppError.js';
import { buildVerificationReport } from './verification-summary.js';

const publicInclude = [
  { model: User, as: 'seller', attributes: ['id', 'fullName'] },
  { model: PropertyMedia, as: 'media' },
];

function whatsappDigits(phone: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  return null;
}

function maskPhone(phone: string): string {
  const local = phone.replace(/\D/g, '').slice(-10);
  if (local.length < 10) return 'Hidden';
  return `${local.slice(0, 2)}XXXXX${local.slice(-3)}`;
}

function withSellerContact(property: Property) {
  const json = property.toJSON() as Record<string, unknown>;
  const seller = property.get('seller') as { phone?: string | null } | null;
  const digits = seller?.phone ? whatsappDigits(seller.phone) : null;
  const sellerJson = json['seller'];
  if (sellerJson && typeof sellerJson === 'object') {
    delete (sellerJson as Record<string, unknown>)['phone'];
  }
  if (!digits || !seller?.phone) {
    json['sellerContact'] = null;
    return json;
  }
  const text = `Hi, I am interested in ${property.title} (${property.propertyCode}) on Titlefolio.`;
  json['sellerContact'] = {
    maskedPhone: maskPhone(seller.phone),
    telUrl: `tel:+${digits}`,
    whatsappUrl: `https://wa.me/${digits}?text=${encodeURIComponent(text)}`,
  };
  return json;
}

const INSIGHT_CITIES = ['Gurgaon', 'Noida', 'Delhi', 'Faridabad'] as const;

function canonicalCity(value: string): (typeof INSIGHT_CITIES)[number] | null {
  const key = value.trim().toLowerCase();
  if (key === 'gurgaon' || key === 'gurugram') return 'Gurgaon';
  if (key === 'noida') return 'Noida';
  if (key === 'delhi' || key === 'new delhi') return 'Delhi';
  if (key === 'faridabad') return 'Faridabad';
  return null;
}

function insightPrice(row: {
  propertyType: string;
  askingPrice: number | string | null;
  estimatedMinPrice: number | string | null;
  estimatedMaxPrice: number | string | null;
}): number | null {
  if (row.propertyType === 'SOCIETY' && row.estimatedMinPrice && row.estimatedMaxPrice) {
    const min = Number(row.estimatedMinPrice);
    const max = Number(row.estimatedMaxPrice);
    if (min > 0 && max >= min) return Math.round((min + max) / 2);
  }
  const asking = Number(row.askingPrice);
  return asking > 0 ? asking : null;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export const catalogService = {
  async listLive(params: {
    page: number;
    limit: number;
    skip: number;
    city?: string;
    locality?: string;
    propertyType?: string;
    minPrice?: number;
    maxPrice?: number;
    search?: string;
  }) {
    const where: Record<string | symbol, unknown> = {
      listingStatus: 'LIVE',
      verificationStatus: 'VERIFIED',
    };

    if (params.city) where['city'] = { [Op.iLike]: params.city };
    if (params.locality) where['locality'] = { [Op.iLike]: `%${params.locality}%` };
    if (params.propertyType) where['propertyType'] = params.propertyType;

    if (params.minPrice || params.maxPrice) {
      where['askingPrice'] = {
        ...(params.minPrice ? { [Op.gte]: params.minPrice } : {}),
        ...(params.maxPrice ? { [Op.lte]: params.maxPrice } : {}),
      };
    }

    if (params.search) {
      where[Op.or] = [
        { title: { [Op.iLike]: `%${params.search}%` } },
        { propertyCode: { [Op.iLike]: `%${params.search}%` } },
        { address: { [Op.iLike]: `%${params.search}%` } },
        { locality: { [Op.iLike]: `%${params.search}%` } },
      ];
    }

    const { rows: items, count: total } = await Property.findAndCountAll({
      where,
      include: publicInclude,
      order: [['updatedAt', 'DESC']],
      offset: params.skip,
      limit: params.limit,
      distinct: true,
    });

    return { items, total, page: params.page, limit: params.limit };
  },

  async priceInsights() {
    const rows = await Property.findAll({
      where: { listingStatus: 'LIVE', verificationStatus: 'VERIFIED' },
      attributes: [
        'city',
        'locality',
        'propertyType',
        'askingPrice',
        'estimatedMinPrice',
        'estimatedMaxPrice',
      ],
    });

    const grouped = new Map<string, { prices: number[]; localities: Map<string, number[]> }>();
    for (const city of INSIGHT_CITIES) {
      grouped.set(city, { prices: [], localities: new Map() });
    }

    for (const row of rows) {
      const city = canonicalCity(row.city);
      const price = insightPrice(row);
      if (!city || price == null) continue;
      const bucket = grouped.get(city)!;
      bucket.prices.push(price);
      const locality = row.locality?.trim();
      if (!locality) continue;
      const localPrices = bucket.localities.get(locality) ?? [];
      localPrices.push(price);
      bucket.localities.set(locality, localPrices);
    }

    return {
      cities: INSIGHT_CITIES.map((city) => {
        const bucket = grouped.get(city)!;
        const localities = [...bucket.localities.entries()]
          .map(([name, prices]) => ({
            name,
            count: prices.length,
            median: median(prices),
          }))
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
          .slice(0, 4);
        return {
          city,
          count: bucket.prices.length,
          min: bucket.prices.length ? Math.min(...bucket.prices) : null,
          max: bucket.prices.length ? Math.max(...bucket.prices) : null,
          median: median(bucket.prices),
          localities,
        };
      }),
    };
  },

  async getLiveById(id: string) {
    const property = await Property.findOne({
      where: { id, listingStatus: 'LIVE', verificationStatus: 'VERIFIED' },
      include: [
        { model: User, as: 'seller', attributes: ['id', 'fullName', 'phone'] },
        { model: PropertyMedia, as: 'media' },
        {
          model: Document,
          as: 'documents',
          attributes: ['category', 'status'],
          separate: true,
        },
        {
          model: Inspection,
          as: 'inspections',
          attributes: ['status', 'completedAt'],
          separate: true,
        },
      ],
    });

    if (!property) {
      throw new NotFoundError('Property');
    }

    const json = withSellerContact(property);
    const documents = (json['documents'] as { category: string; status: string }[] | undefined) ?? [];
    const inspections =
      (json['inspections'] as { status?: string; completedAt?: string | null }[] | undefined) ?? [];
    const inspectionCompleted = inspections.some(
      (visit) => visit.status === 'COMPLETED' || Boolean(visit.completedAt),
    );
    json['verificationReport'] = buildVerificationReport({
      verifiedOn: (json['lastVerifiedAt'] as Date | string | null) ?? null,
      documents,
      inspectionCompleted,
    });
    delete json['documents'];
    delete json['inspections'];
    delete json['healthReport'];
    return json;
  },
};
