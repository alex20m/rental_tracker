/**
 * Everything the app stores, behind one rule: **a user reaches an apartment
 * only through their own row in apartment_owners.** Each function takes the
 * acting user's id and checks ownership of the one apartment it touches, and
 * every child row (rent, cost, receipt, invite) is addressed through its
 * apartment, so an id copied from someone else's apartment matches nothing.
 *
 * "Not yours" and "does not exist" deliberately produce the same answer, so
 * probing ids tells an outsider nothing.
 *
 * Statements that move ownership shares around are written as single
 * statements, so the shares of an apartment never pass through a state where
 * they do not add up — Postgres runs one statement atomically, and the HTTP
 * driver the app uses has no multi-statement session to wrap in a transaction.
 */

import type {
  AcquisitionCost,
  ApartmentSettings,
  ApartmentView,
  CostCategory,
  CostEntry,
  InvestmentDetails,
  LoanMonth,
  LoanYear,
  LoanYearSave,
  Owner,
  PendingInvite,
  PortfolioItem,
  RecurringEntry,
  RentEntry,
  RentStatus,
  SaleDetails,
} from '@/lib/domain/types';
import { nextMonth, repeatDay } from '@/lib/domain/recurring';
import { parseChecklist, serializeChecklist, type ChecklistItem } from '@/lib/domain/apartmentChecklist';

/** Just enough of a Postgres client: Neon's HTTP driver in the app, PGlite in tests. */
export interface Queryable {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
}

export interface Actor {
  userId: string;
  email: string;
}

export type CostInput = Omit<CostEntry, 'id' | 'hasReceipt'>;
export type RentInput = Omit<RentEntry, 'month'>;
export type AcquisitionInput = Omit<AcquisitionCost, 'id' | 'hasPhoto'>;
export type SaleInput = SaleDetails;
export type RecurringInput = {
  kind: 'cost' | 'rent';
  category?: CostCategory;
  description: string;
  amount: number;
  /** 1–28: the day of each month it books on. */
  dayOfMonth: number;
  /** The first month to book, YYYY-MM; any month up to the current one books the months since. */
  firstMonth: string;
};
export type RecurringPatch = { category?: CostCategory; description: string; amount: number; dayOfMonth: number };
/** `repeat`: also book the same again every month, from the month after this one. */
/** Repeat what is being registered every month, on `day` — by default the day of the month it was paid. */
export type RepeatOption = { repeat?: boolean; day?: number };
/** A stored photo: a cost's receipt, an acquisition cost's, or the deed of a purchase. */
export type Receipt = { contentType: string; base64: string };
export type ShareAssignment = {
  owners: { userId: string; sharePct: number }[];
  invites: { id: string; sharePct: number }[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ids arrive from URLs. Anything that is not a uuid cannot name a row. */
export const isUuid = (id: string) => UUID.test(id);

const SETTINGS_COLUMNS = `
  a.name,
  a.address,
  a.housing_company       as "housingCompany",
  a.property_type         as "propertyType",
  a.financing_charge_deductible as "financingChargeDeductible",
  coalesce(a.purchase_date::text, '') as "purchaseDate",
  a.purchase_price::float8     as "purchasePrice",
  a.purchase_costs::float8     as "purchaseCosts",
  a.building_share_pct::float8 as "buildingSharePct",
  a.building_kind         as "buildingKind",
  a.depreciation_rate::float8  as "depreciationRate",
  a.depreciation_prior::float8 as "depreciationPrior",
  a.depreciation_from_year::int as "depreciationFromYear",
  a.use_depreciation      as "useDepreciation",
  a.monthly_rent::float8  as "monthlyRent",
  a.furnishing,
  a.room_class            as "roomClass",
  a.below_market_rent     as "belowMarketRent",
  a.let_share_pct::float8 as "letSharePct"`;

const SETTINGS_FIELDS: Record<keyof ApartmentSettings, string> = {
  name: 'name',
  address: 'address',
  housingCompany: 'housing_company',
  propertyType: 'property_type',
  financingChargeDeductible: 'financing_charge_deductible',
  purchaseDate: 'purchase_date',
  purchasePrice: 'purchase_price',
  purchaseCosts: 'purchase_costs',
  buildingSharePct: 'building_share_pct',
  buildingKind: 'building_kind',
  depreciationRate: 'depreciation_rate',
  depreciationPrior: 'depreciation_prior',
  depreciationFromYear: 'depreciation_from_year',
  useDepreciation: 'use_depreciation',
  monthlyRent: 'monthly_rent',
  furnishing: 'furnishing',
  roomClass: 'room_class',
  belowMarketRent: 'below_market_rent',
  letSharePct: 'let_share_pct',
};

const SALE_FIELDS: Record<keyof SaleDetails, string> = {
  purchaseDate: 'purchase_date',
  purchasePrice: 'purchase_price',
  saleDate: 'sale_date',
  salePrice: 'sale_price',
  saleCosts: 'sale_costs',
};

const toDbValue = (key: keyof ApartmentSettings, value: unknown) =>
  key === 'purchaseDate' && value === '' ? null : value;

/** Postgres wraps base64 output at 76 characters; a data URL must not. */
const unwrapped = (photo: Receipt | undefined): Receipt | null =>
  photo ? { ...photo, base64: photo.base64.replace(/\s+/g, '') } : null;

/** Ownership shares are compared in hundredths, never as floats. */
const cents = (pct: number) => Math.round(pct * 100);

export function portfolio(db: Queryable, clock: () => Date = () => new Date()) {
  async function myShare(userId: string, apartmentId: string): Promise<number | null> {
    if (!isUuid(apartmentId)) return null;
    const rows = await db.query<{ share: number }>(
      'select share_pct::float8 as share from apartment_owners where apartment_id = $1 and user_id = $2',
      [apartmentId, userId],
    );
    return rows[0]?.share ?? null;
  }

  /**
   * Books every month a recurring entry has come due, up to the current one
   * (UTC, so no one is booked into a month that has not begun for them). Safe to
   * repeat and to run concurrently: a month already booked is skipped, a month
   * the user deleted stays deleted because the entry has moved on, and a rent
   * month the user logged themselves is left as they logged it.
   */
  async function bookDue(apartmentId: string) {
    const now = clock();
    const current = now.toISOString().slice(0, 7);
    // The last month an entry has come due: this one once its day has come, else the one before.
    const through = `case when day_of_month <= $3 then $2 else to_char(to_date($2 || '-01', 'YYYY-MM-DD') - interval '1 month', 'YYYY-MM') end`;
    const due = `(select r.*, ${through} as through from recurring_entries r where r.apartment_id = $1) r`;
    const months = `generate_series(to_date(r.next_month || '-01', 'YYYY-MM-DD'), to_date(r.through || '-01', 'YYYY-MM-DD'), interval '1 month') m`;
    const params = [apartmentId, current, now.getUTCDate()];
    await db.query(
      `insert into costs (apartment_id, date, category, description, amount, recurring_id)
       select r.apartment_id, m::date + (r.day_of_month - 1), r.category, r.description, r.amount, r.id
         from ${due}, ${months}
        where r.kind = 'cost' and r.next_month <= r.through
       on conflict do nothing`,
      params,
    );
    await db.query(
      `insert into rents (apartment_id, month, status, amount, received_date)
       select r.apartment_id, to_char(m, 'YYYY-MM'), 'paid', r.amount, m::date + (r.day_of_month - 1)
         from ${due}, ${months}
        where r.kind = 'rent' and r.next_month <= r.through
       on conflict do nothing`,
      params,
    );
    await db.query(
      `update recurring_entries e
          set next_month = to_char(to_date(d.through || '-01', 'YYYY-MM-DD') + interval '1 month', 'YYYY-MM')
         from (select id, ${through} as through from recurring_entries where apartment_id = $1) d
        where e.id = d.id and e.next_month <= d.through`,
      params,
    );
  }

  async function addRecurring(apartmentId: string, entry: RecurringInput): Promise<string | 'rent_exists'> {
    const rows = await db.query<{ id: string }>(
      `insert into recurring_entries (apartment_id, kind, category, description, amount, day_of_month, next_month)
       values ($1, $2, $3, $4, $5, $6, $7)
       on conflict do nothing
       returning id`,
      [apartmentId, entry.kind, entry.kind === 'cost' ? entry.category : null, entry.description, entry.amount, entry.dayOfMonth, entry.firstMonth],
    );
    return rows[0]?.id ?? 'rent_exists';
  }

  const owns = async (userId: string, apartmentId: string) => (await myShare(userId, apartmentId)) !== null;

  /** Erases what one owner kept for themselves in an apartment they no longer own: their sale, its photo, acquisition costs, loan and value. */
  async function forgetPersonal(apartmentId: string, userId: string) {
    await db.query('delete from sales where apartment_id = $1 and user_id = $2', [apartmentId, userId]);
    await db.query('delete from purchase_photos where apartment_id = $1 and user_id = $2', [apartmentId, userId]);
    await db.query('delete from acquisition_costs where apartment_id = $1 and user_id = $2', [apartmentId, userId]);
    await db.query('delete from investments where apartment_id = $1 and user_id = $2', [apartmentId, userId]);
    await db.query('delete from loan_years where apartment_id = $1 and user_id = $2', [apartmentId, userId]);
    await db.query('delete from loan_months where apartment_id = $1 and user_id = $2', [apartmentId, userId]);
  }

  return {
    /**
     * Turns invites addressed to this user's email into ownership. Call only
     * with an email the auth provider has verified — anyone can type any
     * address at sign-up, and an unverified one would let them claim an
     * apartment shared with somebody else.
     */
    async claimInvites(actor: Actor): Promise<number> {
      const rows = await db.query(
        `with claimed as (
           delete from apartment_invites where email = lower($2)
           returning apartment_id, share_pct
         )
         insert into apartment_owners (apartment_id, user_id, email, share_pct)
         select apartment_id, $1, lower($2), share_pct from claimed
         on conflict (apartment_id, user_id)
           do update set share_pct = least(apartment_owners.share_pct + excluded.share_pct, 100)
         returning apartment_id`,
        [actor.userId, actor.email],
      );
      return rows.length;
    },

    async list(userId: string): Promise<PortfolioItem[]> {
      return db.query<PortfolioItem>(
        `select a.id, a.name, a.address,
                o.share_pct::float8 as "mySharePct",
                (select count(*)::int from apartment_owners x where x.apartment_id = a.id) as "ownerCount"
           from apartment_owners o
           join apartments a on a.id = o.apartment_id
          where o.user_id = $1
          order by a.created_at, a.id`,
        [userId],
      );
    },

    async create(actor: Actor, settings: ApartmentSettings): Promise<string> {
      const keys = Object.keys(SETTINGS_FIELDS) as (keyof ApartmentSettings)[];
      const columns = keys.map((k) => SETTINGS_FIELDS[k]);
      const values = keys.map((k) => toDbValue(k, settings[k]));
      const placeholders = keys.map((_, i) => `$${i + 3}`);
      const rows = await db.query<{ id: string }>(
        `with a as (
           insert into apartments (created_by, ${columns.join(', ')})
           values ($1, ${placeholders.join(', ')})
           returning id
         )
         insert into apartment_owners (apartment_id, user_id, email, share_pct)
         select id, $1, lower($2), 100 from a
         returning apartment_id as id`,
        [actor.userId, actor.email, ...values],
      );
      return rows[0]!.id;
    },

    async get(userId: string, apartmentId: string): Promise<ApartmentView | null> {
      const share = await myShare(userId, apartmentId);
      if (share === null) return null;
      await bookDue(apartmentId);

      const [settingsRows, owners, invites, rents, costs, recurring, acquisitionCosts, sales, purchasePhotos, investments, loanYears, loanMonths] =
        await Promise.all([
        db.query<ApartmentSettings & { checklist: string }>(
          `select ${SETTINGS_COLUMNS}, a.checklist from apartments a where a.id = $1`,
          [apartmentId],
        ),
        db.query<Owner>(
          `select user_id as "userId", email, share_pct::float8 as "sharePct"
             from apartment_owners where apartment_id = $1 order by joined_at, user_id`,
          [apartmentId],
        ),
        db.query<PendingInvite>(
          `select id, email, share_pct::float8 as "sharePct"
             from apartment_invites where apartment_id = $1 order by created_at, id`,
          [apartmentId],
        ),
        db.query<RentEntry>(
          `select month, status, amount::float8 as amount,
                  coalesce(received_date::text, '') as "receivedDate", note
             from rents where apartment_id = $1 order by month`,
          [apartmentId],
        ),
        db.query<CostEntry>(
          `select c.id, c.date::text as date, c.category, c.description, c.amount::float8 as amount,
                  c.spread_years as "spreadYears",
                  exists (select 1 from receipts r where r.cost_id = c.id) as "hasReceipt"
             from costs c where c.apartment_id = $1 order by c.date, c.created_at`,
          [apartmentId],
        ),
        db.query<RecurringEntry>(
          // Rent first, then costs in the order they were added.
          `select id, kind, category, description, amount::float8 as amount, day_of_month as "dayOfMonth", next_month as "nextMonth"
             from recurring_entries where apartment_id = $1 order by kind desc, created_at, id`,
          [apartmentId],
        ),
        db.query<AcquisitionCost>(
          `select a.id, a.date::text as date, a.kind, a.description, a.amount::float8 as amount,
                  exists (select 1 from acquisition_photos p where p.acquisition_id = a.id) as "hasPhoto"
             from acquisition_costs a where a.apartment_id = $1 and a.user_id = $2 order by a.date, a.created_at, a.id`,
          [apartmentId, userId],
        ),
        db.query<SaleDetails>(
          `select coalesce(purchase_date::text, '') as "purchaseDate", purchase_price::float8 as "purchasePrice",
                  coalesce(sale_date::text, '') as "saleDate", sale_price::float8 as "salePrice",
                  sale_costs::float8 as "saleCosts"
             from sales where apartment_id = $1 and user_id = $2`,
          [apartmentId, userId],
        ),
        db.query('select 1 from purchase_photos where apartment_id = $1 and user_id = $2', [apartmentId, userId]),
        db.query<InvestmentDetails>(
          `select has_loan as "hasLoan", loan_amount::float8 as "loanAmount", market_value::float8 as "marketValue",
                  has_debt_share as "hasDebtShare", debt_share::float8 as "debtShare",
                  loan_mode as "loanMode", monthly_payment::float8 as "monthlyPayment"
             from investments where apartment_id = $1 and user_id = $2`,
          [apartmentId, userId],
        ),
        db.query<LoanYear>(
          `select year, balance::float8 as balance
             from loan_years where apartment_id = $1 and user_id = $2 order by year`,
          [apartmentId, userId],
        ),
        db.query<LoanMonth>(
          `select to_char(month, 'YYYY-MM') as month, interest::float8 as interest, amortization::float8 as amortization
             from loan_months where apartment_id = $1 and user_id = $2 order by month`,
          [apartmentId, userId],
        ),
      ]);
      if (!settingsRows[0]) return null;
      const { checklist, ...settings } = settingsRows[0];

      // A cost has a category and the rent has none; leave the key out rather than send null.
      for (const r of recurring) if (r.category === null) delete r.category;

      return { id: apartmentId, settings, checklist: parseChecklist(checklist), owners, invites, rents, costs, recurring, acquisitionCosts, mySale: sales[0] ?? null, myPurchaseHasPhoto: purchasePhotos.length > 0, myInvestment: investments[0] ?? null, myLoanYears: loanYears, myLoanMonths: loanMonths, mySharePct: share };
    },

    async updateSettings(userId: string, apartmentId: string, patch: Partial<ApartmentSettings>): Promise<boolean> {
      if (!(await owns(userId, apartmentId))) return false;
      const keys = (Object.keys(patch) as (keyof ApartmentSettings)[]).filter((k) => k in SETTINGS_FIELDS);
      if (keys.length === 0) return true;
      const assignments = keys.map((k, i) => `${SETTINGS_FIELDS[k]} = $${i + 2}`);
      await db.query(`update apartments set ${assignments.join(', ')} where id = $1`, [
        apartmentId,
        ...keys.map((k) => toDbValue(k, patch[k])),
      ]);
      return true;
    },

    /** Replaces the checklist every owner of the apartment shares. */
    async setChecklist(userId: string, apartmentId: string, items: ChecklistItem[]): Promise<boolean> {
      if (!(await owns(userId, apartmentId))) return false;
      await db.query('update apartments set checklist = $2 where id = $1', [apartmentId, serializeChecklist(items)]);
      return true;
    },

    /**
     * Deleting removes the apartment for every owner, so only someone who owns
     * it alone may do it. With co-owners, they leave instead.
     */
    async remove(userId: string, apartmentId: string): Promise<'deleted' | 'not_found' | 'has_co_owners'> {
      if (!(await owns(userId, apartmentId))) return 'not_found';
      const rows = await db.query(
        `delete from apartments a
          where a.id = $1
            and not exists (select 1 from apartment_owners o where o.apartment_id = a.id and o.user_id <> $2)
          returning a.id`,
        [apartmentId, userId],
      );
      return rows.length ? 'deleted' : 'has_co_owners';
    },

    async putRent(
      userId: string,
      apartmentId: string,
      month: string,
      rent: RentInput,
      { repeat, day }: RepeatOption = {},
    ): Promise<boolean> {
      if (!(await owns(userId, apartmentId))) return false;
      const paid = rent.status === 'paid';
      await db.query(
        `insert into rents (apartment_id, month, status, amount, received_date, note)
         values ($1, $2, $3, $4, $5, $6)
         on conflict (apartment_id, month) do update
           set status = excluded.status, amount = excluded.amount,
               received_date = excluded.received_date, note = excluded.note`,
        [apartmentId, month, rent.status, paid ? rent.amount : 0, paid ? rent.receivedDate : null, rent.note],
      );
      // Only a month that was paid has an amount to repeat. If rent already repeats, that stays as it is.
      if (repeat && paid) {
        await addRecurring(apartmentId, {
          kind: 'rent',
          description: '',
          amount: rent.amount,
          dayOfMonth: day ?? repeatDay(rent.receivedDate),
          firstMonth: nextMonth(month),
        });
      }
      return true;
    },

    async deleteRent(userId: string, apartmentId: string, month: string): Promise<boolean> {
      if (!(await owns(userId, apartmentId))) return false;
      await db.query('delete from rents where apartment_id = $1 and month = $2', [apartmentId, month]);
      return true;
    },

    async createCost(
      userId: string,
      apartmentId: string,
      cost: CostInput,
      { repeat, day }: RepeatOption = {},
    ): Promise<string | null> {
      if (!(await owns(userId, apartmentId))) return null;
      const rows = await db.query<{ id: string }>(
        `insert into costs (apartment_id, date, category, description, amount, spread_years)
         values ($1, $2, $3, $4, $5, $6) returning id`,
        [apartmentId, cost.date, cost.category, cost.description, cost.amount, cost.spreadYears ?? 10],
      );
      if (repeat) {
        await addRecurring(apartmentId, {
          kind: 'cost',
          category: cost.category,
          description: cost.description,
          amount: cost.amount,
          dayOfMonth: day ?? repeatDay(cost.date),
          firstMonth: nextMonth(cost.date.slice(0, 7)),
        });
      }
      return rows[0]!.id;
    },

    /** Starts booking a cost or the rent every month. 'rent_exists': the apartment's rent already repeats. */
    async createRecurring(
      userId: string,
      apartmentId: string,
      entry: RecurringInput,
    ): Promise<string | 'rent_exists' | null> {
      if (!(await owns(userId, apartmentId))) return null;
      return addRecurring(apartmentId, entry);
    },

    /** Changes what the months not booked yet will book. */
    async updateRecurring(
      userId: string,
      apartmentId: string,
      entryId: string,
      patch: RecurringPatch,
    ): Promise<boolean> {
      if (!isUuid(entryId) || !(await owns(userId, apartmentId))) return false;
      const rows = await db.query(
        `update recurring_entries
            set category = case when kind = 'cost' then coalesce($3, category) end, description = $4, amount = $5,
                day_of_month = $6
          where id = $1 and apartment_id = $2 returning id`,
        [entryId, apartmentId, patch.category ?? null, patch.description, patch.amount, patch.dayOfMonth],
      );
      return rows.length > 0;
    },

    /** Stops the booking. What it booked so far stays. */
    async deleteRecurring(userId: string, apartmentId: string, entryId: string): Promise<boolean> {
      if (!isUuid(entryId) || !(await owns(userId, apartmentId))) return false;
      const rows = await db.query('delete from recurring_entries where id = $1 and apartment_id = $2 returning id', [
        entryId,
        apartmentId,
      ]);
      return rows.length > 0;
    },

    async updateCost(userId: string, apartmentId: string, costId: string, cost: CostInput): Promise<boolean> {
      if (!isUuid(costId) || !(await owns(userId, apartmentId))) return false;
      const rows = await db.query(
        `update costs set date = $3, category = $4, description = $5, amount = $6, spread_years = $7
          where id = $1 and apartment_id = $2 returning id`,
        [costId, apartmentId, cost.date, cost.category, cost.description, cost.amount, cost.spreadYears ?? 10],
      );
      return rows.length > 0;
    },

    async deleteCost(userId: string, apartmentId: string, costId: string): Promise<boolean> {
      if (!isUuid(costId) || !(await owns(userId, apartmentId))) return false;
      const rows = await db.query('delete from costs where id = $1 and apartment_id = $2 returning id', [
        costId,
        apartmentId,
      ]);
      return rows.length > 0;
    },

    async createAcquisition(userId: string, apartmentId: string, cost: AcquisitionInput): Promise<string | null> {
      if (!(await owns(userId, apartmentId))) return null;
      const rows = await db.query<{ id: string }>(
        `insert into acquisition_costs (apartment_id, user_id, date, kind, description, amount)
         values ($1, $2, $3, $4, $5, $6) returning id`,
        [apartmentId, userId, cost.date, cost.kind, cost.description, cost.amount],
      );
      return rows[0]!.id;
    },

    async updateAcquisition(
      userId: string,
      apartmentId: string,
      acquisitionId: string,
      cost: AcquisitionInput,
    ): Promise<boolean> {
      if (!isUuid(acquisitionId) || !(await owns(userId, apartmentId))) return false;
      const rows = await db.query(
        `update acquisition_costs set date = $4, kind = $5, description = $6, amount = $7
          where id = $1 and apartment_id = $2 and user_id = $3 returning id`,
        [acquisitionId, apartmentId, userId, cost.date, cost.kind, cost.description, cost.amount],
      );
      return rows.length > 0;
    },

    async deleteAcquisition(userId: string, apartmentId: string, acquisitionId: string): Promise<boolean> {
      if (!isUuid(acquisitionId) || !(await owns(userId, apartmentId))) return false;
      const rows = await db.query(
        'delete from acquisition_costs where id = $1 and apartment_id = $2 and user_id = $3 returning id',
        [acquisitionId, apartmentId, userId],
      );
      return rows.length > 0;
    },

    /**
     * Saves the owner's own purchase, or their own sale, whichever part is given,
     * and leaves the other as it was. Nobody else's is touched or seen. A row
     * with nothing left in it is removed.
     */
    async patchSale(userId: string, apartmentId: string, part: Partial<SaleInput>): Promise<boolean> {
      if (!(await owns(userId, apartmentId))) return false;
      const keys = (Object.keys(part) as (keyof SaleInput)[]).filter((k) => k in SALE_FIELDS);
      const values = keys.map((k) => (part[k] === '' ? null : part[k]));
      const columns = keys.map((k) => SALE_FIELDS[k]);
      await db.query(
        `insert into sales (apartment_id, user_id, ${columns.join(', ')})
         values ($1, $2, ${keys.map((_, i) => `$${i + 3}`).join(', ')})
         on conflict (apartment_id, user_id) do update set ${columns.map((c) => `${c} = excluded.${c}`).join(', ')}`,
        [apartmentId, userId, ...values],
      );
      await db.query(
        `delete from sales
          where apartment_id = $1 and user_id = $2 and purchase_date is null and purchase_price = 0
            and sale_date is null and sale_price = 0 and sale_costs = 0`,
        [apartmentId, userId],
      );
      return true;
    },

    /**
     * The owner's own loan at the purchase and estimate of their part's value,
     * and their answers to whether there is a loan and a share of the company's
     * loan. A row with nothing in it is removed. An answer not sent keeps the
     * one saved: an app still open from before the questions sends none.
     */
    async putInvestment(userId: string, apartmentId: string, details: InvestmentDetails): Promise<boolean> {
      if (!(await owns(userId, apartmentId))) return false;
      const { loanMode, hasLoan = null, hasDebtShare = null, ...amounts } = details;
      // The way of entering the loan alone is worth keeping once it is not the usual one, and so is an answer.
      if (loanMode === 'monthly' && hasLoan === null && hasDebtShare === null && Object.values(amounts).every((v) => v === 0)) {
        await db.query('delete from investments where apartment_id = $1 and user_id = $2', [apartmentId, userId]);
        return true;
      }
      await db.query(
        `insert into investments (apartment_id, user_id, loan_amount, market_value, debt_share, loan_mode, monthly_payment, has_loan, has_debt_share)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         on conflict (apartment_id, user_id) do update
           set loan_amount = excluded.loan_amount, market_value = excluded.market_value, debt_share = excluded.debt_share,
               loan_mode = excluded.loan_mode, monthly_payment = excluded.monthly_payment,
               has_loan = coalesce(excluded.has_loan, investments.has_loan),
               has_debt_share = coalesce(excluded.has_debt_share, investments.has_debt_share)`,
        [apartmentId, userId, details.loanAmount, details.marketValue, details.debtShare, loanMode, details.monthlyPayment, hasLoan, hasDebtShare],
      );
      return true;
    },

    /**
     * One year of the owner's own loan: its balance (none removes it) and, when
     * given, its months, which replace the year's; a month with nothing in it
     * is not kept.
     */
    async putLoanYear(userId: string, apartmentId: string, year: number, loan: LoanYearSave): Promise<boolean> {
      if (!(await owns(userId, apartmentId))) return false;
      if (loan.balance === null) {
        await db.query('delete from loan_years where apartment_id = $1 and user_id = $2 and year = $3', [apartmentId, userId, year]);
      } else {
        await db.query(
          `insert into loan_years (apartment_id, user_id, year, balance) values ($1, $2, $3, $4)
           on conflict (apartment_id, user_id, year) do update set balance = excluded.balance`,
          [apartmentId, userId, year, loan.balance],
        );
      }
      if (loan.months) {
        const kept = loan.months.filter((m) => m.interest !== 0 || m.amortization !== 0);
        // One statement: the year's other months go and these are written, never half of it. The two touch
        // different months, so the delete and the upsert cannot collide.
        await db.query(
          `with given as (
             select make_date($3::int, v.month, 1) as month, v.interest, v.amortization
               from jsonb_to_recordset($4::jsonb) as v(month int, interest numeric, amortization numeric)
           ), gone as (
             delete from loan_months
              where apartment_id = $1 and user_id = $2
                and month >= make_date($3::int, 1, 1) and month < make_date($3::int + 1, 1, 1)
                and month not in (select month from given)
           )
           insert into loan_months (apartment_id, user_id, month, interest, amortization)
           select $1, $2, month, interest, amortization from given
           on conflict (apartment_id, user_id, month) do update
             set interest = excluded.interest, amortization = excluded.amortization`,
          [apartmentId, userId, year, JSON.stringify(kept)],
        );
      }
      return true;
    },

    /** The photo of an owner's own acquisition cost; false when the cost is not theirs. */
    async putAcquisitionPhoto(userId: string, apartmentId: string, acquisitionId: string, photo: Receipt): Promise<boolean> {
      if (!isUuid(acquisitionId) || !(await owns(userId, apartmentId))) return false;
      const rows = await db.query(
        `insert into acquisition_photos (acquisition_id, content_type, data)
         select a.id, $4, decode($5, 'base64') from acquisition_costs a
          where a.id = $1 and a.apartment_id = $2 and a.user_id = $3
         on conflict (acquisition_id) do update set content_type = excluded.content_type, data = excluded.data
         returning acquisition_id`,
        [acquisitionId, apartmentId, userId, photo.contentType, photo.base64],
      );
      return rows.length > 0;
    },

    async getAcquisitionPhoto(userId: string, apartmentId: string, acquisitionId: string): Promise<Receipt | null> {
      if (!isUuid(acquisitionId) || !(await owns(userId, apartmentId))) return null;
      const rows = await db.query<Receipt>(
        `select p.content_type as "contentType", encode(p.data, 'base64') as base64
           from acquisition_photos p join acquisition_costs a on a.id = p.acquisition_id
          where a.id = $1 and a.apartment_id = $2 and a.user_id = $3`,
        [acquisitionId, apartmentId, userId],
      );
      return unwrapped(rows[0]);
    },

    async deleteAcquisitionPhoto(userId: string, apartmentId: string, acquisitionId: string): Promise<boolean> {
      if (!isUuid(acquisitionId) || !(await owns(userId, apartmentId))) return false;
      await db.query(
        `delete from acquisition_photos p using acquisition_costs a
          where p.acquisition_id = a.id and a.id = $1 and a.apartment_id = $2 and a.user_id = $3`,
        [acquisitionId, apartmentId, userId],
      );
      return true;
    },

    /** The photo of the owner's own purchase. It is kept apart from the purchase, so it can come first. */
    async putPurchasePhoto(userId: string, apartmentId: string, photo: Receipt): Promise<boolean> {
      if (!(await owns(userId, apartmentId))) return false;
      await db.query(
        `insert into purchase_photos (apartment_id, user_id, content_type, data)
         values ($1, $2, $3, decode($4, 'base64'))
         on conflict (apartment_id, user_id) do update set content_type = excluded.content_type, data = excluded.data`,
        [apartmentId, userId, photo.contentType, photo.base64],
      );
      return true;
    },

    async getPurchasePhoto(userId: string, apartmentId: string): Promise<Receipt | null> {
      if (!(await owns(userId, apartmentId))) return null;
      const rows = await db.query<Receipt>(
        `select content_type as "contentType", encode(data, 'base64') as base64
           from purchase_photos where apartment_id = $1 and user_id = $2`,
        [apartmentId, userId],
      );
      return unwrapped(rows[0]);
    },

    async deletePurchasePhoto(userId: string, apartmentId: string): Promise<boolean> {
      if (!(await owns(userId, apartmentId))) return false;
      await db.query('delete from purchase_photos where apartment_id = $1 and user_id = $2', [apartmentId, userId]);
      return true;
    },

    async putReceipt(userId: string, apartmentId: string, costId: string, receipt: Receipt): Promise<boolean> {
      if (!isUuid(costId) || !(await owns(userId, apartmentId))) return false;
      const rows = await db.query(
        `insert into receipts (cost_id, content_type, data)
         select c.id, $3, decode($4, 'base64') from costs c where c.id = $1 and c.apartment_id = $2
         on conflict (cost_id) do update set content_type = excluded.content_type, data = excluded.data
         returning cost_id`,
        [costId, apartmentId, receipt.contentType, receipt.base64],
      );
      return rows.length > 0;
    },

    async getReceipt(userId: string, apartmentId: string, costId: string): Promise<Receipt | null> {
      if (!isUuid(costId) || !(await owns(userId, apartmentId))) return null;
      const rows = await db.query<Receipt>(
        `select r.content_type as "contentType", encode(r.data, 'base64') as base64
           from receipts r join costs c on c.id = r.cost_id
          where c.id = $1 and c.apartment_id = $2`,
        [costId, apartmentId],
      );
      return unwrapped(rows[0]);
    },

    async deleteReceipt(userId: string, apartmentId: string, costId: string): Promise<boolean> {
      if (!isUuid(costId) || !(await owns(userId, apartmentId))) return false;
      await db.query(
        'delete from receipts r using costs c where r.cost_id = c.id and c.id = $1 and c.apartment_id = $2',
        [costId, apartmentId],
      );
      return true;
    },

    /**
     * Shares the apartment with an email address, moving `sharePct` of the
     * inviter's own share to the invite. Taking it from the inviter keeps the
     * apartment's shares at 100% throughout; they can be rebalanced afterwards
     * with setShares.
     */
    async invite(
      actor: Actor,
      apartmentId: string,
      invite: { email: string; sharePct: number },
    ): Promise<
      | { ok: true; id: string }
      | { ok: false; reason: 'not_found' | 'self' | 'already_owner' | 'already_invited' | 'insufficient_share' }
    > {
      const share = await myShare(actor.userId, apartmentId);
      if (share === null) return { ok: false, reason: 'not_found' };
      // How much the inviter can give away is decided by the update below,
      // against the share as it is at that moment, not as it was read here.
      const email = invite.email.toLowerCase();
      if (email === actor.email.toLowerCase()) return { ok: false, reason: 'self' };

      const [existing] = await db.query<{ owner: boolean; invited: boolean }>(
        `select exists (select 1 from apartment_owners where apartment_id = $1 and email = $2) as owner,
                exists (select 1 from apartment_invites where apartment_id = $1 and email = $2) as invited`,
        [apartmentId, email],
      );
      if (existing?.owner) return { ok: false, reason: 'already_owner' };
      if (existing?.invited) return { ok: false, reason: 'already_invited' };

      try {
        // One statement: if the insert fails (a concurrent invite for the same
        // email), the share taken from the inviter is rolled back with it.
        const rows = await db.query<{ id: string }>(
          `with taken as (
             update apartment_owners set share_pct = share_pct - $4
              where apartment_id = $1 and user_id = $2 and share_pct >= $4
             returning apartment_id
           )
           insert into apartment_invites (apartment_id, email, share_pct, invited_by)
           select apartment_id, $3, $4, $2 from taken
           returning id`,
          [apartmentId, actor.userId, email, invite.sharePct],
        );
        if (!rows[0]) return { ok: false, reason: 'insufficient_share' };
        return { ok: true, id: rows[0].id };
      } catch (error) {
        if ((error as { code?: string }).code === '23505') return { ok: false, reason: 'already_invited' };
        throw error;
      }
    },

    /**
     * Withdraws a pending invite. Its share goes back to whoever sent it, or to
     * the person withdrawing it if the sender is no longer an owner.
     */
    async revokeInvite(userId: string, apartmentId: string, inviteId: string): Promise<boolean> {
      if (!isUuid(inviteId) || !(await owns(userId, apartmentId))) return false;
      const rows = await db.query(
        `with gone as (
           delete from apartment_invites where id = $1 and apartment_id = $2
           returning share_pct, invited_by
         ),
         returned as (
           update apartment_owners o set share_pct = least(o.share_pct + gone.share_pct, 100)
             from gone
            where o.apartment_id = $2
              and o.user_id = case
                    when exists (select 1 from apartment_owners x
                                  where x.apartment_id = $2 and x.user_id = gone.invited_by)
                    then gone.invited_by else $3 end
           returning o.user_id
         )
         select (select count(*)::int from gone) as removed`,
        [inviteId, apartmentId, userId],
      );
      return (rows[0] as { removed: number } | undefined)?.removed === 1;
    },

    /**
     * Sets every owner's and invite's share at once. The assignment must name
     * exactly the apartment's current owners and invites — so a stale form
     * cannot silently drop someone — and add up to exactly 100%.
     */
    async setShares(
      userId: string,
      apartmentId: string,
      shares: ShareAssignment,
    ): Promise<'ok' | 'not_found' | 'stale' | 'bad_total'> {
      if (!(await owns(userId, apartmentId))) return 'not_found';

      const total = [...shares.owners, ...shares.invites].reduce((a, s) => a + cents(s.sharePct), 0);
      if (total !== 10000) return 'bad_total';

      const current = await db.query<{ kind: 'owner' | 'invite'; key: string }>(
        `select 'owner' as kind, user_id as key from apartment_owners where apartment_id = $1
         union all
         select 'invite', id::text from apartment_invites where apartment_id = $1`,
        [apartmentId],
      );
      const want = new Set([
        ...shares.owners.map((o) => `owner:${o.userId}`),
        ...shares.invites.map((i) => `invite:${i.id}`),
      ]);
      const have = new Set(current.map((c) => `${c.kind}:${c.key}`));
      const sameSet =
        want.size === have.size &&
        want.size === shares.owners.length + shares.invites.length &&
        [...want].every((k) => have.has(k));
      if (!sameSet) return 'stale';

      await db.query(
        `with o as (
           update apartment_owners a set share_pct = v.share_pct
             from jsonb_to_recordset($2::jsonb) as v(user_id text, share_pct numeric)
            where a.apartment_id = $1 and a.user_id = v.user_id
           returning 1
         ),
         i as (
           update apartment_invites a set share_pct = v.share_pct
             from jsonb_to_recordset($3::jsonb) as v(id uuid, share_pct numeric)
            where a.apartment_id = $1 and a.id = v.id
           returning 1
         )
         select (select count(*) from o) as owners, (select count(*) from i) as invites`,
        [
          apartmentId,
          JSON.stringify(shares.owners.map((o) => ({ user_id: o.userId, share_pct: o.sharePct }))),
          JSON.stringify(shares.invites.map((i) => ({ id: i.id, share_pct: i.sharePct }))),
        ],
      );
      return 'ok';
    },

    /**
     * Removes an owner — another one, or yourself to leave. Only an owner whose
     * share is already 0% can be removed, so the shares never stop adding up to
     * 100% and nobody's part of the apartment disappears without being given
     * to someone first. The last owner cannot leave; they delete instead.
     */
    async removeOwner(
      userId: string,
      apartmentId: string,
      ownerId: string,
    ): Promise<'ok' | 'not_found' | 'has_share' | 'last_owner'> {
      if (!(await owns(userId, apartmentId))) return 'not_found';
      const [target] = await db.query<{ owners: number }>(
        `select (select count(*)::int from apartment_owners where apartment_id = $1) as owners
           from apartment_owners where apartment_id = $1 and user_id = $2`,
        [apartmentId, ownerId],
      );
      if (!target) return 'not_found';
      if (target.owners < 2) return 'last_owner';

      const rows = await db.query(
        `delete from apartment_owners
          where apartment_id = $1 and user_id = $2 and share_pct = 0
            and (select count(*) from apartment_owners where apartment_id = $1) > 1
          returning user_id`,
        [apartmentId, ownerId],
      );
      if (!rows.length) return 'has_share';
      await forgetPersonal(apartmentId, ownerId);
      return 'ok';
    },


    /**
     * Erases the account and everything that is only theirs. Apartments they
     * own alone are deleted (rents, costs and receipts cascade). In an
     * apartment with co-owners their share goes to the co-owner holding the
     * most, so the shares still add up to 100 and nobody else loses access.
     * Invites addressed to them go too; the sign-in identity
     * goes last, so a failure part-way leaves an account that can retry.
     */
    async deleteAccount(actor: Actor): Promise<void> {
      const { userId, email } = actor;
      await db.query(
        `delete from apartments a
          where exists (select 1 from apartment_owners o where o.apartment_id = a.id and o.user_id = $1)
            and not exists (select 1 from apartment_owners o where o.apartment_id = a.id and o.user_id <> $1)`,
        [userId],
      );
      await db.query(
        `with leaving as (
           select apartment_id, share_pct from apartment_owners where user_id = $1
         ), heirs as (
           select distinct on (o.apartment_id) o.apartment_id, o.user_id
             from apartment_owners o join leaving l using (apartment_id)
            where o.user_id <> $1
            order by o.apartment_id, o.share_pct desc, o.joined_at, o.user_id
         )
         update apartment_owners o set share_pct = o.share_pct + l.share_pct
           from heirs h join leaving l using (apartment_id)
          where o.apartment_id = h.apartment_id and o.user_id = h.user_id`,
        [userId],
      );
      await db.query('delete from sales where user_id = $1', [userId]);
      await db.query('delete from purchase_photos where user_id = $1', [userId]);
      await db.query('delete from acquisition_costs where user_id = $1', [userId]);
      await db.query('delete from investments where user_id = $1', [userId]);
      await db.query('delete from loan_years where user_id = $1', [userId]);
      await db.query('delete from loan_months where user_id = $1', [userId]);
      await db.query('delete from apartment_owners where user_id = $1', [userId]);
      await db.query('delete from apartment_invites where email = lower($1)', [email]);

      // Identity lives in the neon_auth schema of this same database; it is
      // absent on a plain Postgres. Its session and account rows cascade.
      const [auth] = await db.query<{ present: boolean }>(`select to_regclass('neon_auth."user"') is not null as present`);
      if (auth?.present) await db.query('delete from neon_auth."user" where id = $1', [userId]);
    },
  };
}

export type Portfolio = ReturnType<typeof portfolio>;
export type { CostCategory, RentStatus };
