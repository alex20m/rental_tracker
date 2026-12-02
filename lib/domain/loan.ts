import { round2 } from './tax';
import type { LoanMode, LoanMonth, LoanYear } from './types';

/**
 * The owner's loan as they entered it. What they pay the bank is entered one
 * of two ways: the same amount every month, interest and repayment together
 * (then the app does not know the split and never guesses it), or the
 * interest and the repayment of each month apart. The balance is only ever
 * entered, year by year, from the bank's statement: it is never worked out
 * from the repayments, nor carried into a year without one. The app works out
 * nothing but sums. Every amount is the owner's own.
 */

export interface LoanInput {
  /** When the owner bought (YYYY-MM-DD, or '' when not known): the same monthly payment is counted from the month after it. */
  purchaseDate: string;
  mode: LoanMode;
  /** What is paid to the bank a month, interest and repayment together; used only in the 'monthly' way. */
  monthlyPayment: number;
  /** The months entered one by one; used only in the 'split' way. */
  months: LoanMonth[];
  years: LoanYear[];
}

/** A year of the loan, worked out from what was entered. */
export interface LoanYearFigures {
  /** Everything paid to the bank in the year. */
  payments: number;
  /** The months it is made of: the months after the purchase month, paid the same, or the months entered one by one. */
  months: number;
  /** The interest and the repayment, known only when entered month by month. */
  interest: number | null;
  amortization: number | null;
  /** The balance entered for this year; null when none was. */
  balance: number | null;
}

/** The months of `year` the loan was paid, by number: from the purchase month, to this month in the current year. */
export function monthsOwned(purchaseDate: string, year: number, today: Date): number[] {
  const thisYear = today.getFullYear();
  const last = year < thisYear ? 12 : year === thisYear ? today.getMonth() + 1 : 0;
  const bought = purchaseDate ? { year: Number(purchaseDate.slice(0, 4)), month: Number(purchaseDate.slice(5, 7)) } : null;
  if (bought && year < bought.year) return [];
  const first = bought && year === bought.year ? bought.month : 1;
  return Array.from({ length: Math.max(last - first + 1, 0) }, (_, i) => first + i);
}

/**
 * How many months of `year` the same monthly payment is counted for: the months
 * owned, less the purchase month. The first payment is the month after the
 * purchase, and in full (bought in October: November on; in December: none that year).
 */
export function monthsPaid(purchaseDate: string, year: number, today: Date): number {
  const owned = monthsOwned(purchaseDate, year, today);
  const boughtThisYear = purchaseDate.startsWith(`${year}-`);
  return boughtThisYear ? owned.filter((m) => m !== Number(purchaseDate.slice(5, 7))).length : owned.length;
}

export function loanYear(loan: LoanInput, year: number, today: Date = new Date()): LoanYearFigures {
  const balance = loan.years.find((y) => y.year === year)?.balance ?? null;
  if (loan.mode === 'monthly') {
    const months = monthsPaid(loan.purchaseDate, year, today);
    return { payments: round2(loan.monthlyPayment * months), months, interest: null, amortization: null, balance };
  }
  const entered = loan.months.filter((m) => m.month.startsWith(`${year}-`));
  const interest = round2(entered.reduce((a, m) => a + m.interest, 0));
  const amortization = round2(entered.reduce((a, m) => a + m.amortization, 0));
  return { payments: round2(interest + amortization), months: entered.length, interest, amortization, balance };
}

/** The latest balance entered for `year` or a year before it, and the year it is for; null when there is none. */
export function latestBalance(loan: Pick<LoanInput, 'years'>, year: number): LoanYear | null {
  return loan.years.filter((y) => y.year <= year).sort((a, b) => b.year - a.year)[0] ?? null;
}
