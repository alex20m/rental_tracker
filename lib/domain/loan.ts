import { round2 } from './tax';

/**
 * The owner's loan, kept simple on purpose: what they pay the bank, interest
 * and repayment together, and what is left of it. The app never splits a
 * payment into interest and repayment (a variable rate changes through a year,
 * and only the bank knows the split), and no tax estimate counts the interest.
 * It only adds up what was entered. Every amount is the owner's own.
 */

/** A year as the owner entered it; either figure may be left out. */
export interface LoanYearEntry {
  year: number;
  /** Everything paid to the bank in the year, when it differs from the monthly payment. */
  payments: number | null;
  /** What was left of the loan at the end of the year. */
  balance: number | null;
}

export interface LoanInput {
  /** When the owner bought (YYYY-MM-DD, or '' when not known): no payments before its month. */
  purchaseDate: string;
  /** What is paid to the bank a month, interest and repayment together. */
  monthlyPayment: number;
  years: LoanYearEntry[];
}

/** A year of the loan: what was paid, and what was left at its end (from the latest balance given up to it). */
export interface LoanYearFigures {
  payments: number;
  balance: number | null;
}

/** The months of `year` the loan was paid: from the purchase month, to this month in the current year. */
export function monthsPaid(purchaseDate: string, year: number, today: Date): number {
  const thisYear = today.getFullYear();
  const last = year < thisYear ? 12 : year === thisYear ? today.getMonth() + 1 : 0;
  const bought = purchaseDate ? { year: Number(purchaseDate.slice(0, 4)), month: Number(purchaseDate.slice(5, 7)) } : null;
  if (bought && year < bought.year) return 0;
  const first = bought && year === bought.year ? bought.month : 1;
  return Math.max(last - first + 1, 0);
}

export function loanYear(loan: LoanInput, year: number, today: Date = new Date()): LoanYearFigures {
  const entered = loan.years.find((y) => y.year === year);
  const latest = loan.years.filter((y) => y.year <= year && y.balance !== null).sort((a, b) => b.year - a.year)[0];
  return {
    payments: entered?.payments ?? round2(loan.monthlyPayment * monthsPaid(loan.purchaseDate, year, today)),
    balance: latest?.balance ?? null,
  };
}
