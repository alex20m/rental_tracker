import { round2 } from './tax';

/**
 * The owner's loan, as they entered it. The app never works interest or a
 * repayment out for itself: a variable rate (Euribor) changes through a year,
 * and only the bank knows the split. It only adds up what was entered: an
 * amount a month for each month the loan was paid, or the bank's figures for a
 * year. Every amount is the owner's own.
 */

/** One year of the bank's annual statement; any figure may be left out. */
export interface LoanStatement {
  year: number;
  interest: number | null;
  amortization: number | null;
  balance: number | null;
}

export interface LoanInput {
  /** When the owner bought (YYYY-MM-DD, or '' when not known): no payments before its month. */
  purchaseDate: string;
  /** One amount a month for interest and repayment together, when they are not entered apart. */
  monthlyPayment: number;
  /** The interest a month, when it is known apart. */
  monthlyInterest: number;
  /** The repayment a month, when it is known apart. */
  monthlyAmortization: number;
  statements: LoanStatement[];
}

/** A year of the loan: what was paid, and of it what is known to be interest and repayment. */
export interface LoanYearFigures {
  /** Everything paid to the bank in the year: interest and repayment. */
  payments: number;
  /** The interest, when entered (a statement, or an amount a month); null when only a total is known. */
  interest: number | null;
  amortization: number | null;
  /** The balance at the end of the year, from the latest statement up to it; null before the first. */
  balance: number | null;
}

/** The months of `year` the loan was paid: from the purchase month, to this month in the current year. */
function monthsPaid(purchaseDate: string, year: number, today: Date): number {
  const thisYear = today.getFullYear();
  const last = year < thisYear ? 12 : year === thisYear ? today.getMonth() + 1 : 0;
  const bought = purchaseDate ? { year: Number(purchaseDate.slice(0, 4)), month: Number(purchaseDate.slice(5, 7)) } : null;
  if (bought && year < bought.year) return 0;
  const first = bought && year === bought.year ? bought.month : 1;
  return Math.max(last - first + 1, 0);
}

export function loanYear(loan: LoanInput, year: number, today: Date = new Date()): LoanYearFigures {
  const months = monthsPaid(loan.purchaseDate, year, today);
  const statement = loan.statements.find((s) => s.year === year);
  const latest = loan.statements
    .filter((s) => s.year <= year && s.balance !== null)
    .sort((a, b) => b.year - a.year)[0];

  const split = loan.monthlyInterest > 0 || loan.monthlyAmortization > 0;
  const monthlyTotal = split ? loan.monthlyInterest + loan.monthlyAmortization : loan.monthlyPayment;
  const interest = statement?.interest ?? (split ? round2(loan.monthlyInterest * months) : null);
  const amortization = statement?.amortization ?? (split ? round2(loan.monthlyAmortization * months) : null);
  const stated = (statement?.interest ?? 0) + (statement?.amortization ?? 0);

  // A statement with both figures is the year's payments; otherwise the monthly amounts are, or what a statement gives.
  const payments =
    statement && statement.interest !== null && statement.amortization !== null
      ? round2(stated)
      : monthlyTotal > 0
        ? round2(monthlyTotal * months)
        : round2(stated);

  return { payments, interest, amortization, balance: latest?.balance ?? null };
}
