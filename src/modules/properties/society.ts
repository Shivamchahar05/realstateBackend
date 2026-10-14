import { z } from 'zod';

const blankToUndefined = (value: unknown) =>
  value === '' || value === null || value === undefined ? undefined : value;

export const optionalPositiveInt = (max: number) =>
  z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(max).optional());

export const societyFields = {
  reraNumber: z.preprocess(
    blankToUndefined,
    z.string().trim().min(3).max(40).optional(),
  ),
  totalTowers: optionalPositiveInt(200),
  totalUnits: optionalPositiveInt(50000),
  bhkConfigurations: z.array(z.coerce.number().int().min(1).max(10)).max(8).optional(),
};

type ListingShape = {
  propertyType?: string;
  askingPrice?: number;
  estimatedMinPrice?: number | null;
  estimatedMaxPrice?: number | null;
  reraNumber?: string | null;
  bhk?: number | null;
  carpetAreaSqft?: number | null;
  builtUpAreaSqft?: number | null;
  floor?: number | null;
  totalFloors?: number | null;
  ageYears?: number | null;
  parkingSpaces?: number | null;
  furnishing?: string;
  furnishingsInventory?: unknown;
  totalTowers?: number | null;
  totalUnits?: number | null;
  bhkConfigurations?: number[] | null;
};

/** Society listings use a price range. Unit-only fields are cleared. */
export function applyListingShape<T extends ListingShape>(input: T): T {
  if (input.propertyType === 'SOCIETY') {
    const min = input.estimatedMinPrice ?? undefined;
    return {
      ...input,
      askingPrice: min ?? input.askingPrice,
      bhk: null,
      carpetAreaSqft: null,
      builtUpAreaSqft: null,
      floor: null,
      totalFloors: null,
      ageYears: null,
      parkingSpaces: 0,
      furnishing: 'UNFURNISHED',
      furnishingsInventory: [],
      reraNumber: input.reraNumber?.trim() || null,
      bhkConfigurations: input.bhkConfigurations ?? [],
    };
  }

  if (input.propertyType) {
    return {
      ...input,
      reraNumber: null,
      totalTowers: null,
      totalUnits: null,
      bhkConfigurations: [],
    };
  }

  return input;
}

export function refineSocietyPrice(
  data: {
    propertyType?: string;
    estimatedMinPrice?: number;
    estimatedMaxPrice?: number;
  },
  ctx: z.RefinementCtx,
) {
  if (data.propertyType !== 'SOCIETY') return;

  if (data.estimatedMinPrice == null) {
    ctx.addIssue({
      code: 'custom',
      path: ['estimatedMinPrice'],
      message: 'Minimum price is required for a society',
    });
  }
  if (data.estimatedMaxPrice == null) {
    ctx.addIssue({
      code: 'custom',
      path: ['estimatedMaxPrice'],
      message: 'Maximum price is required for a society',
    });
  }
  if (
    data.estimatedMinPrice != null &&
    data.estimatedMaxPrice != null &&
    data.estimatedMaxPrice < data.estimatedMinPrice
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['estimatedMaxPrice'],
      message: 'Maximum price must be at least the minimum price',
    });
  }
}
