/**
 * What the API accepts. Every request body is parsed here before it reaches a
 * query, so the database only ever sees values of the right shape and range —
 * the constraints in the migration are the backstop, not the first line.
 */

import { z } from 'zod';
import {
  type CostCategory,
  ACQUISITION_KINDS,
  BUILDING_KINDS,
  COST_CATEGORIES,
  FURNISHINGS,
  PROPERTY_TYPES,
  RENT_STATUSES,
  ROOM_CLASSES,
  defaultSettings,
} from '@/lib/domain/types';
import { RULES } from '@/lib/domain/taxRules';
import { RECURRING_CATEGORIES } from '@/lib/domain/recurring';
import { CHECKLIST_ITEM_MAX, CHECKLIST_ITEMS_MAX } from '@/lib/domain/apartmentChecklist';

const isRealDate = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** YYYY-MM-DD that names a day that exists — 2025-02-30 is refused. */
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isRealDate, 'Not a real date');

/**
 * The latest month that has begun anywhere on Earth (UTC+14), as YYYY-MM. The
 * server cannot know the user's time zone, so it allows whatever month the
 * browser could legitimately be in; the browser itself blocks by local time.
 */
export const latestMonth = (now = new Date()) => new Date(now.getTime() + 14 * 3_600_000).toISOString().slice(0, 7);

const NOT_FUTURE = 'Cannot log a month that has not started yet';

export const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Expected YYYY-MM');

/** A month that has started: the ledger only records what already happened. */
export const pastOrCurrentMonth = month.refine((m) => m <= latestMonth(), NOT_FUTURE);

const hundredths = (n: number) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6;

/** Euros: non-negative, whole cents, and below what numeric(12,2) holds. */
const money = z.number().finite().min(0).max(9_999_999_999.99).refine(hundredths, 'At most two decimals');

/** A percentage with at most two decimals, matching numeric(5,2). */
export const percent = z.number().finite().min(0).max(100).refine(hundredths, 'At most two decimals');

const text = (max: number) => z.string().trim().max(max);

export const settingsSchema = z.object({
  name: text(200).min(1, 'Give the apartment a name'),
  address: text(300),
  housingCompany: text(200),
  propertyType: z.enum(PROPERTY_TYPES),
  financingChargeDeductible: z.boolean(),
  purchaseDate: z.union([z.literal(''), isoDate]),
  purchasePrice: money,
  purchaseCosts: money,
  buildingSharePct: percent,
  buildingKind: z.enum(BUILDING_KINDS),
  depreciationRate: percent,
  depreciationPrior: money,
  /** 0 = from the first rent logged; otherwise a tax year. */
  depreciationFromYear: z.union([z.literal(0), z.number().int().min(2000).max(2100)]),
  useDepreciation: z.boolean(),
  monthlyRent: money,
  furnishing: z.enum(FURNISHINGS),
  roomClass: z.enum(ROOM_CLASSES),
  belowMarketRent: z.boolean(),
  letSharePct: percent.refine((n) => n > 0, 'Something must be let'),
});

/** Creating an apartment: anything left out takes the default. */
export const newApartmentSchema = settingsSchema
  .partial()
  .strict()
  .transform((s) => ({ ...defaultSettings, ...s }))
  .pipe(settingsSchema);

export const settingsPatchSchema = settingsSchema.partial().strict();

export const rentSchema = z
  .object({
    status: z.enum(RENT_STATUSES),
    amount: money,
    receivedDate: z.union([z.literal(''), isoDate]),
    note: text(500),
  })
  .strict()
  .refine((r) => r.status !== 'paid' || (r.amount > 0 && r.receivedDate !== ''), {
    message: 'A paid month needs an amount and the date it was received',
  });

export const costSchema = z
  .object({
    /** Any real day: an expense that is still to come can be logged ahead, unlike rent, which is only logged once the month has begun. */
    date: isoDate,
    category: z.enum(COST_CATEGORIES),
    description: text(500),
    amount: money.refine((n) => n > 0, 'Amount must be more than zero'),
    /**
     * Left out, a cost is spread over the legal maximum where spreading applies.
     * Any year count up to the longest the rules ever allow is stored; the rules
     * of the cost's year narrow it when it is used (and the migration's own
     * check holds the number to 1–10: widen it if the law ever does).
     */
    spreadYears: z
      .number()
      .int()
      .min(1)
      .max(Math.max(...RULES.map(([, r]) => r.improvement.maxYears)))
      .optional(),
  })
  .strict();

/**
 * An owner's own purchase of their part, and their own sale of it, are saved
 * separately: a request carries one whole or the other, never half of one, so a
 * purchase saved years ahead is not overwritten by a sale entered later.
 */
export const purchaseSchema = z
  .object({ purchaseDate: z.union([z.literal(''), isoDate]), purchasePrice: money })
  .strict();

export const saleSchema = z
  .object({ saleDate: z.union([z.literal(''), isoDate]), salePrice: money, saleCosts: money })
  .strict();

export const salePatchSchema = z.union([purchaseSchema, saleSchema]);

/** An owner's own loan at the purchase and their estimate of what their part is worth; 0 is "not given". */
export const investmentSchema = z
  .object({
    /** Whether the owner has a loan for the flat; null while not answered, and a page that does not ask sends none. */
    hasLoan: z.boolean().nullable().default(null),
    loanAmount: money,
    marketValue: money,
    /** Whether the flat had a share of the housing company's loan; null while not answered. */
    hasDebtShare: z.boolean().nullable().default(null),
    /** The flat's share of the housing company's loan; a page that does not ask for it yet sends none. */
    debtShare: money.default(0),
    /** How the loan's payments are entered: the same every month, or interest and repayment month by month. */
    loanMode: z.enum(['monthly', 'split']).default('monthly'),
    /** What is paid to the bank a month, interest and repayment together, in the 'monthly' way. */
    monthlyPayment: money.default(0),
  })
  .strict();

export const loanYearParam = z.string().regex(/^\d{4}$/, 'Expected a year').transform(Number).pipe(z.number().int().min(1900).max(2100));

/**
 * One year of the owner's own loan: the balance at its end, and, when given,
 * its months entered one by one, which replace that year's months. A month
 * is its number in the year, and may come only once.
 */
export const loanYearSchema = z
  .object({
    /** What was left on 31 December; null when not given. */
    balance: money.nullable(),
    months: z
      .array(z.object({ month: z.number().int().min(1).max(12), interest: money, amortization: money }).strict())
      .refine((ms) => new Set(ms.map((m) => m.month)).size === ms.length, 'A month may come only once')
      .optional(),
  })
  .strict();

/** What counts towards the cost of acquiring the owner's part, for when it is sold; any day, since it may be years old. */
export const acquisitionSchema = z
  .object({
    date: isoDate,
    kind: z.enum(ACQUISITION_KINDS),
    description: text(500),
    amount: money.refine((n) => n > 0, 'Amount must be more than zero'),
  })
  .strict();

/** The day of the month, never past the 28th so that every month has it. */
const dayOfMonth = z.number().int().min(1).max(28);

/**
 * Ask for the cost or rent being registered to repeat every month, from the
 * month after, on `repeatDayOfMonth` — or, when that is left out, on the day
 * of the month it was paid.
 */
const repeat = { repeatMonthly: z.boolean().optional(), repeatDayOfMonth: dayOfMonth.optional() };

export const newCostSchema = costSchema.safeExtend(repeat).refine(
  (c) => !c.repeatMonthly || (RECURRING_CATEGORIES as readonly string[]).includes(c.category),
  { message: 'This kind of cost cannot repeat every month', path: ['repeatMonthly'] },
);

export const newRentSchema = rentSchema.safeExtend(repeat);

const recurringAmount = money.refine((n) => n > 0, 'Amount must be more than zero');
const recurringCategory = z.enum(RECURRING_CATEGORIES as [CostCategory, ...CostCategory[]]);

/** A cost or the rent that books itself every month, from `firstMonth` (a past month books the months since). */
export const recurringSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('cost'),
      category: recurringCategory,
      description: text(500),
      amount: recurringAmount,
      dayOfMonth: dayOfMonth.default(1),
      firstMonth: month,
    })
    .strict(),
  z
    .object({
      kind: z.literal('rent'),
      description: text(500),
      amount: recurringAmount,
      dayOfMonth: dayOfMonth.default(1),
      firstMonth: month,
    })
    .strict(),
]);

export const recurringPatchSchema = z
  .object({ category: recurringCategory.optional(), description: text(500), amount: recurringAmount, dayOfMonth })
  .strict();

/** The apartment's checklist: every item a line of text and whether it is ticked. */
export const checklistSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            text: text(CHECKLIST_ITEM_MAX)
              .min(1, 'An item needs a text')
              .refine((t) => !/[\r\n]/.test(t), 'An item is one line'),
            done: z.boolean(),
          })
          .strict(),
      )
      .max(CHECKLIST_ITEMS_MAX),
  })
  .strict();

export const inviteSchema = z
  .object({
    email: z.string().trim().toLowerCase().pipe(z.email()),
    sharePct: percent.refine((n) => n > 0, 'Share must be more than zero'),
  })
  .strict();

export const sharesSchema = z
  .object({
    owners: z.array(z.object({ userId: z.string().min(1), sharePct: percent }).strict()).max(100),
    invites: z
      .array(z.object({ id: z.uuid(), sharePct: percent.refine((n) => n > 0, 'Share must be more than zero') }).strict())
      .max(100),
  })
  .strict();

const IMAGE_DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

/**
 * A receipt photo as the browser produced it. Only raster image types: an SVG
 * served back from this origin could carry script.
 */
export const receiptSchema = z
  .object({ dataUrl: z.string().max(4_000_000, 'Photo is too large').regex(IMAGE_DATA_URL, 'Not a JPEG, PNG or WebP image') })
  .strict()
  .transform(({ dataUrl }) => {
    const [, contentType, base64] = IMAGE_DATA_URL.exec(dataUrl)!;
    return { contentType: contentType!, base64: base64! };
  });

