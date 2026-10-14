import { Op } from 'sequelize';
import {
  Document,
  Property,
  PropertyHealthReport,
  PropertyMedia,
  User,
  VerificationHistory,
  sequelize,
} from '../../db/models/index.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../../common/errors/AppError.js';
import { slugifyCode } from '../../common/utils/helpers.js';
import { auditService } from '../audit/audit.service.js';
import { propertyService } from '../properties/property.service.js';
import { applyListingShape } from '../properties/society.js';
import type { SellerCreatePropertyInput, SellerUpdatePropertyInput } from './seller.schema.js';

const sellerInclude = [
  { model: User, as: 'lawyer', attributes: ['id', 'fullName', 'email'] },
  { model: User, as: 'inspector', attributes: ['id', 'fullName', 'email'] },
  { model: PropertyMedia, as: 'media' },
  { model: PropertyHealthReport, as: 'healthReport' },
];

async function assertSellerOwns(propertyId: string, sellerId: string) {
  const property = await Property.findByPk(propertyId);
  if (!property) {
    throw new NotFoundError('Property');
  }
  if (property.sellerId !== sellerId) {
    throw new ForbiddenError('You can only manage your own properties');
  }
  return property;
}

export const sellerService = {
  async listMine(
    sellerId: string,
    params: { page: number; limit: number; skip: number; search?: string },
  ) {
    const where: Record<string | symbol, unknown> = { sellerId };

    if (params.search) {
      where[Op.or] = [
        { title: { [Op.iLike]: `%${params.search}%` } },
        { propertyCode: { [Op.iLike]: `%${params.search}%` } },
        { locality: { [Op.iLike]: `%${params.search}%` } },
      ];
    }

    const { rows: items, count: total } = await Property.findAndCountAll({
      where,
      include: sellerInclude,
      order: [['updatedAt', 'DESC']],
      offset: params.skip,
      limit: params.limit,
      distinct: true,
    });

    return { items, total, page: params.page, limit: params.limit };
  },

  async getMine(propertyId: string, sellerId: string) {
    await assertSellerOwns(propertyId, sellerId);
    return propertyService.getById(propertyId);
  },

  async create(input: SellerCreatePropertyInput, sellerId: string) {
    const shaped = applyListingShape(input);
    const property = await sequelize.transaction(async (t) => {
      const created = await Property.create(
        {
          propertyCode: slugifyCode('GW'),
          title: shaped.title,
          description: shaped.description ?? null,
          propertyType: shaped.propertyType,
          city: shaped.city,
          locality: shaped.locality,
          address: shaped.address,
          state: shaped.state,
          pincode: shaped.pincode ?? null,
          latitude: shaped.latitude ?? null,
          longitude: shaped.longitude ?? null,
          bhk: shaped.bhk ?? null,
          carpetAreaSqft: shaped.carpetAreaSqft ?? null,
          builtUpAreaSqft: shaped.builtUpAreaSqft ?? null,
          floor: shaped.floor ?? null,
          totalFloors: shaped.totalFloors ?? null,
          ageYears: shaped.ageYears ?? null,
          parkingSpaces: shaped.parkingSpaces ?? 0,
          furnishing: shaped.furnishing ?? 'UNFURNISHED',
          readyToMove: shaped.readyToMove ?? true,
          furnishingsInventory: shaped.furnishingsInventory ?? [],
          amenities: shaped.amenities ?? [],
          nearbyPlaces: shaped.nearbyPlaces ?? [],
          reraNumber: shaped.reraNumber ?? null,
          totalTowers: shaped.totalTowers ?? null,
          totalUnits: shaped.totalUnits ?? null,
          bhkConfigurations: shaped.bhkConfigurations ?? [],
          askingPrice: shaped.askingPrice,
          estimatedMinPrice: shaped.estimatedMinPrice ?? null,
          estimatedMaxPrice: shaped.estimatedMaxPrice ?? null,
          trustScore: null,
          listingStatus: 'DRAFT',
          verificationStatus: 'DRAFT',
          rejectionReason: null,
          lastVerifiedAt: null,
          sellerId,
          lawyerId: null,
          inspectorId: null,
          propertyManagerId: null,
        },
        { transaction: t },
      );

      await VerificationHistory.create(
        {
          propertyId: created.id,
          fromStatus: null,
          toStatus: 'DRAFT',
          notes: 'Property listed by seller',
          actorId: sellerId,
        },
        { transaction: t },
      );

      return created;
    });

    await auditService.log({
      actorId: sellerId,
      action: 'CREATE',
      entityType: 'Property',
      entityId: property.id,
      meta: { propertyCode: property.propertyCode, source: 'seller-portal' },
    });

    return propertyService.getById(property.id);
  },

  async update(propertyId: string, input: SellerUpdatePropertyInput, sellerId: string) {
    const property = await assertSellerOwns(propertyId, sellerId);

    if (!['DRAFT', 'REVIEW_REQUIRED', 'REJECTED'].includes(property.verificationStatus)) {
      throw new ValidationError('Only draft or returned properties can be edited');
    }

    await property.update(applyListingShape(input) as never);

    await auditService.log({
      actorId: sellerId,
      action: 'UPDATE',
      entityType: 'Property',
      entityId: propertyId,
      meta: input as Record<string, unknown>,
    });

    return propertyService.getById(propertyId);
  },

  async submitForVerification(propertyId: string, sellerId: string) {
    const property = await assertSellerOwns(propertyId, sellerId);

    if (!['DRAFT', 'REVIEW_REQUIRED', 'REJECTED'].includes(property.verificationStatus)) {
      throw new ValidationError('Property is already in the verification pipeline');
    }

    const docs = await Document.count({ where: { propertyId } });
    if (docs < 1) {
      throw new ValidationError('Upload at least one ownership document before submitting');
    }

    const fromStatus = property.verificationStatus;

    await sequelize.transaction(async (t) => {
      await property.update(
        {
          verificationStatus: 'LEGAL_REVIEW',
          listingStatus: 'PENDING_VERIFICATION',
          rejectionReason: null,
        },
        { transaction: t },
      );

      await VerificationHistory.create(
        {
          propertyId,
          fromStatus,
          toStatus: 'LEGAL_REVIEW',
          notes: 'Seller submitted property with documents for legal review',
          actorId: sellerId,
        },
        { transaction: t },
      );
    });

    await auditService.log({
      actorId: sellerId,
      action: 'STATUS_CHANGE',
      entityType: 'Property',
      entityId: propertyId,
      meta: { toStatus: 'LEGAL_REVIEW' },
    });

    return propertyService.getById(propertyId);
  },
};
