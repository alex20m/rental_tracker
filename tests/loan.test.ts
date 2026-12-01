import { describe, expect, it } from 'vitest';
import { latestBalance, loanYear, monthsOwned, type LoanInput } from '@/lib/domain/loan';

const today = new Date('2026-11-24T12:00:00Z');

const loan = (over: Partial<LoanInput> = {}): LoanInput => ({
  purchaseDate: '',
  mode: 'monthly',
  monthlyPayment: 0,
  months: [],
  years: [],
  ...over,
});

describe('a year of the owner’s loan paid the same every month', () => {
  it('takes the monthly payment, interest and repayment together, for every month of a past year, without splitting it', () => {
    expect(loanYear(loan({ monthlyPayment: 650 }), 2025, today)).toEqual({
      payments: 7800,
      months: 12,
      interest: null,
      amortization: null,
      balance: null,
    });
  });

  it('counts only the days owned of the purchase month, from the day of the purchase, and every month after it', () => {
    // Bought on 15 September: 16 of September's 30 days (650 × 16 / 30 = 346.67), then October to December (1950).
    expect(loanYear(loan({ purchaseDate: '2025-09-15', monthlyPayment: 650 }), 2025, today)).toMatchObject({ payments: 2296.67, months: 4 });
  });

  it('counts the whole purchase month when bought on its first day', () => {
    expect(loanYear(loan({ purchaseDate: '2025-09-01', monthlyPayment: 650 }), 2025, today).payments).toBe(2600);
  });

  it('counts a single day of the purchase month when bought on its last day, by that month’s own length', () => {
    // 31 March: 1 of 31 days (620 / 31 = 20), then April to December (9 × 620 = 5580).
    expect(loanYear(loan({ purchaseDate: '2025-03-31', monthlyPayment: 620 }), 2025, today).payments).toBe(5600);
    // 29 February in a leap year: 1 of 29 days (580 / 29 = 20), then March to December (10 × 580 = 5800).
    expect(loanYear(loan({ purchaseDate: '2024-02-29', monthlyPayment: 580 }), 2024, today).payments).toBe(5820);
  });

  it('counts the year after the purchase whole, from January', () => {
    expect(loanYear(loan({ purchaseDate: '2024-09-15', monthlyPayment: 650 }), 2025, today).payments).toBe(7800);
  });

  it('splits the purchase month in the current year too, and counts on to this month', () => {
    // Bought on 11 November 2026, today 24 November: 20 of November's 30 days (600 × 20 / 30 = 400).
    expect(loanYear(loan({ purchaseDate: '2026-11-11', monthlyPayment: 600 }), 2026, today)).toMatchObject({ payments: 400, months: 1 });
  });

  it('has no payments before the purchase', () => {
    expect(loanYear(loan({ purchaseDate: '2025-09-15', monthlyPayment: 650 }), 2024, today)).toMatchObject({ payments: 0, months: 0 });
  });

  it('counts the current year to this month, and a year to come not at all', () => {
    // 24 November 2026: January to November.
    expect(loanYear(loan({ monthlyPayment: 650 }), 2026, today).payments).toBe(7150);
    expect(loanYear(loan({ monthlyPayment: 650 }), 2027, today).payments).toBe(0);
  });

  it('leaves the months entered one by one out, as they belong to the other way', () => {
    const both = loan({ monthlyPayment: 650, months: [{ month: '2025-03', interest: 200, amortization: 400 }] });
    expect(loanYear(both, 2025, today).payments).toBe(7800);
  });
});

describe('a year of the owner’s loan entered month by month', () => {
  const split = (months: LoanInput['months']) => loan({ mode: 'split', monthlyPayment: 650, months });

  it('adds up the interest and the repayment entered for the year’s months, and their sum is the payments', () => {
    const entered = split([
      { month: '2025-01', interest: 210.1, amortization: 400 },
      { month: '2025-02', interest: 195.25, amortization: 400 },
      // Another year's month is not this year's.
      { month: '2024-12', interest: 999, amortization: 999 },
    ]);
    expect(loanYear(entered, 2025, today)).toEqual({
      payments: 1205.35,
      months: 2,
      interest: 405.35,
      amortization: 800,
      balance: null,
    });
  });

  it('counts a month not entered as nothing paid, and never uses the monthly payment for it', () => {
    expect(loanYear(split([]), 2025, today)).toEqual({ payments: 0, months: 0, interest: 0, amortization: 0, balance: null });
  });

  it('adds to the cent, though the parts are binary fractions', () => {
    const entered = split([
      { month: '2025-01', interest: 0.1, amortization: 0 },
      { month: '2025-02', interest: 0.2, amortization: 0 },
    ]);
    expect(loanYear(entered, 2025, today)).toMatchObject({ interest: 0.3, payments: 0.3 });
  });
});

describe('the loan’s balance, which is only ever entered', () => {
  it('is the balance entered for the year, and none for a year without one, not carried from another', () => {
    const entered = loan({ monthlyPayment: 650, years: [{ year: 2024, balance: 50000 }] });
    expect(loanYear(entered, 2024, today).balance).toBe(50000);
    expect(loanYear(entered, 2025, today).balance).toBeNull();
  });

  it('is never worked out from the repayments', () => {
    const entered = loan({ mode: 'split', months: [{ month: '2025-01', interest: 100, amortization: 5000 }], years: [{ year: 2024, balance: 50000 }] });
    expect(loanYear(entered, 2025, today).balance).toBeNull();
  });

  it('as known in a year is the latest entered up to it, with the year it was entered for', () => {
    const entered = loan({
      years: [
        { year: 2023, balance: 52000 },
        { year: 2024, balance: 50000 },
        { year: 2026, balance: 46000 },
      ],
    });
    expect(latestBalance(entered, 2025)).toEqual({ balance: 50000, year: 2024 });
    expect(latestBalance(entered, 2026)).toEqual({ balance: 46000, year: 2026 });
    expect(latestBalance(entered, 2022)).toBeNull();
  });
});

it('is nothing at all for an owner who entered nothing', () => {
  expect(loanYear(loan(), 2025, today)).toEqual({ payments: 0, months: 12, interest: null, amortization: null, balance: null });
});

describe('the months of a year the loan is paid in, which are the ones to fill in month by month', () => {
  it('are every month of a past year, from the purchase month in the purchase year, and to this month in the current year', () => {
    expect(monthsOwned('', 2025, today)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(monthsOwned('2025-09-15', 2025, today)).toEqual([9, 10, 11, 12]);
    expect(monthsOwned('', 2026, today)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it('are none before the purchase or in a year to come', () => {
    expect(monthsOwned('2025-09-15', 2024, today)).toEqual([]);
    expect(monthsOwned('', 2027, today)).toEqual([]);
  });
});
