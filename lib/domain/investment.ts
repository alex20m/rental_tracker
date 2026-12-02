import { computeTax, letPartOf, ownerPartOf, ownerShare, round2 } from './tax';
import { latestBalance, loanYear, monthsOwned, monthsPaid, type LoanInput } from './loan';
import { CATEGORIES, type ApartmentView, type CostCategory, type CostEntry } from './types';

/**
 * The apartment as an investment, for one owner, before tax: what it earned
 * them after every cost, what was left on their account once the bank was
 * paid, and what it has given since they bought it.
 *
 * It is not the tax calculation, and no tax is in it. Every cost counts in
 * full in the year it was paid (a basic improvement and furniture too, which
 * the tax spreads over years, and a cost the tax refuses) because the money
 * left then. The owner's own loan is not a cost of the flat: what they pay the
 * bank comes off the cash flow (see ./loan). The interest and the repayment
 * are known apart only when the owner entered them so; the app never splits a
 * payment, and never works a balance out. Every amount is the owner's own part: the
 * apartment's figures by their share, and their own loan and value.
 */

export type InvestmentLedger = Pick<
  ApartmentView,
  | 'settings'
  | 'rents'
  | 'costs'
  | 'mySharePct'
  | 'mySale'
  | 'acquisitionCosts'
  | 'myInvestment'
  | 'myLoanYears'
  | 'myLoanMonths'
>;

/** The flows of one year, or of several summed. */
export interface InvestmentFlows {
  /** The rent received. */
  rentIncome: number;
  /** Every cost paid, except improvements and furniture: the financing charges included. */
  runningCosts: number;
  /** Basic improvements and furniture, in full in the year paid. */
  investments: number;
  /** The rent less every cost, before the owner's loan and before tax. */
  profitBeforeTax: number;
  /** What the owner paid their bank, interest and repayment together. */
  loanPayments: number;
  /** What was left on the account, before tax: the profit less the loan payments. */
  cashFlow: number;
}

export interface InvestmentYear extends InvestmentFlows {
  year: number;
  /** Of the loan payments, the interest and the repayment; null when the loan is paid the same every month. */
  loanInterest: number | null;
  loanAmortization: number | null;
  /** How many months the loan payments are made of: the months owned, or the months entered one by one. */
  loanMonths: number;
  /** The loan left at the end of the year as entered for it; null when none was. */
  loanBalance: number | null;
  /** The months of the year logged at all: paid, vacant or unpaid. */
  monthsLogged: number;
  /** The maintenance charges paid in the year (hoitovastike), the one cost the brokers' net yield takes off. */
  maintenanceCharges: number;
}

/** Key figures, in percent to a tenth; null when a figure they need is missing or nothing. */
export interface InvestmentRatios {
  /**
   * As Finnish brokers count it: a year's rent against the debt-free price
   * (the price and the flat's share of the housing company's loan). The year's
   * rent is made a whole year's by the months logged in it.
   */
  grossYield: number | null;
  /**
   * As Finnish brokers and Suomen Vuokranantajat count it: a year's rent less
   * the maintenance charges, against the debt-free price and the transfer tax.
   * The financing charges are not taken off: they pay the company's loan, which
   * is already in the debt-free price. Nor is the owner's own loan.
   */
  netYield: number | null;
  /**
   * Cash-on-cash: the year's cash flow against the owner's own money in it.
   * Both are after the loan, so they compare; the profit before the loan would
   * belong against the whole price, which the yields already are.
   */
  cashOnCash: number | null;
  /** The loan against the estimated value. */
  loanToValue: number | null;
}

export interface InvestmentSummary {
  /** The year looked at. */
  year: InvestmentYear;
  /** Every year from the purchase (or the first thing logged) to the year looked at. */
  years: InvestmentYear[];
  /** Those years summed. */
  totals: InvestmentFlows;
  purchasePrice: number;
  /** The purchase price and the flat's share of the housing company's loan at the purchase. */
  debtFreePrice: number;
  /** The purchase price and the acquisition costs. */
  invested: number;
  /** Borrowed for the purchase; 0 when not given. */
  loanAmount: number;
  /** Invested less the loan: the owner's own money put in. */
  equityInvested: number;
  /** The year looked at's balance (see `InvestmentYear`). */
  loanBalance: number | null;
  /** What is owed: the latest balance entered up to the year looked at, or what was borrowed while none is. */
  loanNow: number;
  /** The year of the balance `loanNow` is; null when it is the loan at the purchase. */
  loanNowFrom: number | null;
  /** The owner's estimate of what their part is worth; null when not given. */
  marketValue: number | null;
  /** The estimate less what is owed. */
  equityNow: number | null;
  /** The equity now less the own money put in: the value's growth and the loan repaid. */
  equityGain: number | null;
  /** Before tax: the cash flow of every year, and the equity gained. */
  totalReturn: number | null;
  ratios: InvestmentRatios;
}

const FLOWS: (keyof InvestmentFlows)[] = [
  'rentIncome',
  'runningCosts',
  'investments',
  'profitBeforeTax',
  'loanPayments',
  'cashFlow',
];

const yearOf = (date: string) => Number(date.slice(0, 4));

/** A percentage to a tenth, or null when there is nothing to divide by. */
const ratio = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/**
 * A cost logged as loan interest before the loan moved to the investment page
 * is no longer a cost: the loan is paid with the owner's loan payments.
 */
const isCost = (c: CostEntry) => c.category !== 'loan_interest';

/** Whether a category improves or furnishes the flat, rather than running it. */
function isInvestment(category: CostCategory): boolean {
  const { treatment } = CATEGORIES[category];
  return treatment === 'improvement' || treatment === 'furniture';
}

/**
 * The owner's part of the costs paid in `year` up to the end of month
 * `through` (12: the whole year), by category, in the order first paid.
 * Rounded per category as the tax declaration's lines are: the category's
 * sum, its let part for a cost of the whole home, then the owner's share.
 * So where every cost is deducted as paid, the costs here are the tax's to the
 * cent, and every figure built from them adds up category by category.
 */
function categoryCosts(ledger: InvestmentLedger, year: number, through = 12): [CostCategory, number][] {
  const paid = new Map<CostCategory, number>();
  for (const c of ledger.costs) {
    if (!isCost(c) || yearOf(c.date) !== year || Number(c.date.slice(5, 7)) > through) continue;
    paid.set(c.category, (paid.get(c.category) ?? 0) + c.amount);
  }
  return [...paid].map(([category, sum]) => [
    category,
    ownerPartOf(letPartOf(category, round2(sum), ledger.settings.letSharePct), ledger.mySharePct),
  ]);
}

/** The owner's part of the costs paid in `year` up to the end of month `through`, by kind. */
function costsPaid(ledger: InvestmentLedger, year: number, through = 12) {
  const sum = (investment: boolean) =>
    round2(
      categoryCosts(ledger, year, through)
        .filter(([category]) => isInvestment(category) === investment)
        .reduce((a, [, amount]) => a + amount, 0),
    );
  return { runningCosts: sum(false), investmentCosts: sum(true) };
}

/** The owner's part of the maintenance charges paid in the year, by the let share as in the tax. */
function maintenanceOf(ledger: InvestmentLedger, year: number): number {
  return round2(
    categoryCosts(ledger, year)
      .filter(([category]) => category === 'maintenance_charge')
      .reduce((a, [, amount]) => a + amount, 0),
  );
}

/** The owner's part of the year's costs, by category, the largest first; improvements included. */
export function costsByCategory(ledger: InvestmentLedger, year: number): { category: CostCategory; amount: number }[] {
  return categoryCosts(ledger, year)
    .map(([category, amount]) => ({ category, amount }))
    .sort((a, b) => b.amount - a.amount);
}

/** The owner's purchase price: what they entered on the sale page, else their part of the apartment's. */
function purchasePriceOf(ledger: InvestmentLedger): { price: number; date: string } {
  const own = ledger.mySale;
  if (own && own.purchasePrice > 0) return { price: own.purchasePrice, date: own.purchaseDate || ledger.settings.purchaseDate };
  return {
    price: round2((ledger.settings.purchasePrice * ledger.mySharePct) / 100),
    date: own?.purchaseDate || ledger.settings.purchaseDate,
  };
}

/**
 * Whether the owner has a loan for the flat: as they answered, or, before the
 * question was asked, yes when they entered any of one; null while not known.
 */
export function hasLoanOf(ledger: InvestmentLedger): boolean | null {
  const d = ledger.myInvestment;
  if (typeof d?.hasLoan === 'boolean') return d.hasLoan;
  const entered =
    (d !== null && (d.loanAmount > 0 || d.monthlyPayment > 0)) || ledger.myLoanYears.length > 0 || ledger.myLoanMonths.length > 0;
  return entered || null;
}

/**
 * Whether the flat had a share of the housing company's loan at the purchase:
 * as answered, or, before the question was asked, yes when one was entered.
 */
export function hasDebtShareOf(ledger: InvestmentLedger): boolean | null {
  const d = ledger.myInvestment;
  if (typeof d?.hasDebtShare === 'boolean') return d.hasDebtShare;
  return (d?.debtShare ?? 0) > 0 || null;
}

/** The owner's loan as entered, for ./loan: none at all when they answered they have none, whatever is left of one. */
function loanOf(ledger: InvestmentLedger): LoanInput {
  const purchaseDate = purchasePriceOf(ledger).date;
  if (hasLoanOf(ledger) === false) return { purchaseDate, mode: 'monthly', monthlyPayment: 0, months: [], years: [] };
  return {
    purchaseDate,
    mode: ledger.myInvestment?.loanMode ?? 'monthly',
    monthlyPayment: ledger.myInvestment?.monthlyPayment ?? 0,
    months: ledger.myLoanMonths,
    years: ledger.myLoanYears,
  };
}

/**
 * What the owner has not filled in that the figures of `year` need, in the
 * order the form asks for it. A question not answered is missing; a loan
 * answered no asks for nothing more, and nor does a flat without a share of
 * the company's loan. The balance on 31 December is asked for only once the
 * year is over (it is on the bank's annual statement), and the loan's
 * balance and payments only in a year the flat was owned in.
 */
export type InvestmentGap = 'hasLoan' | 'loanAmount' | 'balance' | 'payments' | 'hasDebtShare' | 'debtShare' | 'marketValue';

export function investmentGaps(ledger: InvestmentLedger, year: number, today: Date = new Date()): InvestmentGap[] {
  const gaps: InvestmentGap[] = [];
  const d = ledger.myInvestment;
  const hasLoan = hasLoanOf(ledger);
  if (hasLoan === null) gaps.push('hasLoan');
  if (hasLoan) {
    const loan = loanOf(ledger);
    const owned = loanMonthsOf(ledger, year, today).length > 0;
    if (!d?.loanAmount) gaps.push('loanAmount');
    if (owned && year < today.getFullYear() && loanYear(loan, year, today).balance === null) gaps.push('balance');
    // Paid the same every month, a year bought in December has no payments to ask for.
    const paid = loan.mode === 'monthly' ? monthsPaid(loan.purchaseDate, year, today) > 0 : owned;
    if (paid && loanYear(loan, year, today).payments === 0) gaps.push('payments');
  }
  const hasDebtShare = hasDebtShareOf(ledger);
  if (hasDebtShare === null) gaps.push('hasDebtShare');
  if (hasDebtShare && !d?.debtShare) gaps.push('debtShare');
  if (!d?.marketValue) gaps.push('marketValue');
  return gaps;
}

/** The months of `year` the owner paid their loan in, by number: the ones to fill in month by month. */
export const loanMonthsOf = (ledger: InvestmentLedger, year: number, today: Date = new Date()) =>
  monthsOwned(purchasePriceOf(ledger).date, year, today);

export function investmentYear(ledger: InvestmentLedger, year: number, today: Date = new Date()): InvestmentYear {
  const whole = computeTax(ledger, year, today);
  const rentIncome = ownerShare(whole, ledger.mySharePct).rentIncome;
  const { runningCosts, investmentCosts } = costsPaid(ledger, year);
  const logged = whole.paidMonths + whole.vacantMonths + whole.unpaidMonths;
  const loan = loanYear(loanOf(ledger), year, today);

  const profitBeforeTax = round2(rentIncome - runningCosts - investmentCosts);
  return {
    year,
    rentIncome,
    runningCosts,
    investments: investmentCosts,
    profitBeforeTax,
    loanPayments: loan.payments,
    cashFlow: round2(profitBeforeTax - loan.payments),
    loanInterest: loan.interest,
    loanAmortization: loan.amortization,
    loanMonths: loan.months,
    loanBalance: loan.balance,
    monthsLogged: logged,
    maintenanceCharges: maintenanceOf(ledger, year),
  };
}

/** The first year of the investment: the purchase, else the first thing logged; null when there is neither. */
function firstYear(ledger: InvestmentLedger, purchaseDate: string): number | null {
  if (purchaseDate) return yearOf(purchaseDate);
  const logged = [
    ...ledger.rents.filter((r) => r.receivedDate).map((r) => yearOf(r.receivedDate)),
    ...ledger.costs.map((c) => yearOf(c.date)),
    ...ledger.myLoanYears.map((l) => l.year),
    ...ledger.myLoanMonths.map((m) => yearOf(m.month)),
  ];
  return logged.length ? Math.min(...logged) : null;
}

export function investmentSummary(ledger: InvestmentLedger, year: number, today: Date = new Date()): InvestmentSummary {
  const current = investmentYear(ledger, year, today);
  const { price, date } = purchasePriceOf(ledger);
  const first = firstYear(ledger, date);

  const years: InvestmentYear[] = [];
  if (first !== null) for (let y = first; y <= year; y++) years.push(y === year ? current : investmentYear(ledger, y, today));

  const totals = Object.fromEntries(
    FLOWS.map((k) => [k, round2(years.reduce((a, y) => a + y[k], 0))]),
  ) as unknown as InvestmentFlows;

  const invested = round2(price + ledger.acquisitionCosts.reduce((a, c) => a + c.amount, 0));
  const debtFreePrice = round2(price + (hasDebtShareOf(ledger) === false ? 0 : (ledger.myInvestment?.debtShare ?? 0)));
  const transferTax = round2(ledger.acquisitionCosts.filter((c) => c.kind === 'transfer_tax').reduce((a, c) => a + c.amount, 0));
  // The year's figures as a whole year's, by the months logged: a part year, or one still going, then compares.
  const yearly = (n: number) => (current.monthsLogged ? (n * 12) / current.monthsLogged : 0);
  const loanAmount = hasLoanOf(ledger) === false ? 0 : (ledger.myInvestment?.loanAmount ?? 0);
  const equityInvested = round2(invested - loanAmount);
  const marketValue = ledger.myInvestment?.marketValue || null;
  // The latest balance entered; with none yet, what was borrowed is what is owed.
  const latest = latestBalance(loanOf(ledger), year);
  const owed = latest?.balance ?? loanAmount;
  const equityNow = marketValue === null ? null : round2(marketValue - owed);
  const equityGain = equityNow === null ? null : round2(equityNow - equityInvested);

  return {
    year: current,
    years,
    totals,
    purchasePrice: price,
    debtFreePrice,
    invested,
    loanAmount,
    equityInvested,
    loanBalance: current.loanBalance,
    loanNow: owed,
    loanNowFrom: latest?.year ?? null,
    marketValue,
    equityNow,
    equityGain,
    totalReturn: equityGain === null ? null : round2(totals.cashFlow + equityGain),
    ratios: {
      grossYield: current.monthsLogged ? ratio(yearly(current.rentIncome), debtFreePrice) : null,
      netYield: current.monthsLogged
        ? ratio(yearly(current.rentIncome - current.maintenanceCharges), debtFreePrice + transferTax)
        : null,
      cashOnCash: ratio(current.cashFlow, equityInvested),
      loanToValue: marketValue === null ? null : ratio(owed, marketValue),
    },
  };
}

/** One month of the year: the rent received in it and the costs paid in it. */
export interface CashMonth {
  month: number;
  rentIn: number;
  costsOut: number;
}

/**
 * The year's rent and costs month by month, to this month in the current year
 * and none in a year to come. Rent counts in the month it was received and a
 * cost in the month it was paid. Each month is the difference of the year's
 * own running sums, so the months add up to the year to the cent.
 */
export function cashByMonth(ledger: InvestmentLedger, year: number, today: Date = new Date()): CashMonth[] {
  const thisYear = today.getFullYear();
  const last = year < thisYear ? 12 : year === thisYear ? today.getMonth() + 1 : 0;
  const part = (n: number) => round2((n * ledger.mySharePct) / 100);
  const prefix = `${year}-`;

  const totals = (m: number) => {
    const rent = part(
      round2(
        ledger.rents
          .filter((r) => r.status === 'paid' && r.receivedDate.startsWith(prefix) && Number(r.receivedDate.slice(5, 7)) <= m)
          .reduce((a, r) => a + r.amount, 0),
      ),
    );
    const { runningCosts, investmentCosts } = costsPaid(ledger, year, m);
    return { rent, costs: round2(runningCosts + investmentCosts) };
  };

  const months: CashMonth[] = [];
  let before = totals(0);
  for (let m = 1; m <= last; m++) {
    const now = totals(m);
    months.push({ month: m, rentIn: round2(now.rent - before.rent), costsOut: round2(now.costs - before.costs) });
    before = now;
  }
  return months;
}
