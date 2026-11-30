import { describe, expect, it } from 'vitest';
import { loanYear, type LoanInput } from '@/lib/domain/loan';

const today = new Date('2026-11-24T12:00:00Z');

const loan = (over: Partial<LoanInput> = {}): LoanInput => ({
  purchaseDate: '',
  monthlyPayment: 0,
  monthlyInterest: 0,
  monthlyAmortization: 0,
  statements: [],
  ...over,
});

describe("a year of the owner's loan, from what they entered", () => {
  it('takes one monthly payment for every month of a past year, and leaves its interest unknown', () => {
    // 650 € a month, interest and repayment together: the app does not split it.
    expect(loanYear(loan({ monthlyPayment: 650 }), 2025, today)).toEqual({
      payments: 7800,
      interest: null,
      amortization: null,
      balance: null,
    });
  });

  it('takes the interest and the repayment a month as entered, each for every month', () => {
    expect(loanYear(loan({ monthlyInterest: 210.5, monthlyAmortization: 439.5 }), 2025, today)).toEqual({
      payments: 7800,
      interest: 2526,
      amortization: 5274,
      balance: null,
    });
  });

  it('counts from the month of the purchase in the year of the purchase', () => {
    // Bought on 15 September: September to December, four months.
    expect(loanYear(loan({ purchaseDate: '2025-09-15', monthlyPayment: 650 }), 2025, today).payments).toBe(2600);
  });

  it('has no payments before the purchase', () => {
    expect(loanYear(loan({ purchaseDate: '2025-09-15', monthlyPayment: 650 }), 2024, today).payments).toBe(0);
  });

  it('counts the current year to this month, and a year to come not at all', () => {
    // 24 November 2026: January to November.
    expect(loanYear(loan({ monthlyPayment: 650 }), 2026, today).payments).toBe(7150);
    expect(loanYear(loan({ monthlyPayment: 650 }), 2027, today).payments).toBe(0);
  });

  it("uses the bank's statement for its year instead of the monthly amounts", () => {
    const entered = loan({
      monthlyPayment: 650,
      statements: [{ year: 2025, interest: 2400.25, amortization: 5399.75, balance: 92000 }],
    });
    expect(loanYear(entered, 2025, today)).toEqual({ payments: 7800, interest: 2400.25, amortization: 5399.75, balance: 92000 });
    // Another year: the monthly amounts again.
    expect(loanYear(entered, 2024, today).payments).toBe(7800);
  });

  it('takes from a statement only what it gives: with its interest alone, the payments are still the monthly ones', () => {
    // Nothing is worked out: the year's interest is the statement's, its payments the 650 € a month, and no repayment is named.
    const entered = loan({ monthlyPayment: 650, statements: [{ year: 2025, interest: 2400, amortization: null, balance: null }] });
    expect(loanYear(entered, 2025, today)).toEqual({ payments: 7800, interest: 2400, amortization: null, balance: null });
  });

  it('takes the payments from a statement alone when no monthly amount is entered', () => {
    const entered = loan({ statements: [{ year: 2025, interest: 2400, amortization: null, balance: null }] });
    expect(loanYear(entered, 2025, today)).toEqual({ payments: 2400, interest: 2400, amortization: null, balance: null });
  });

  it('keeps the monthly amounts for a year whose statement gives only the balance, and that balance', () => {
    const entered = loan({ monthlyPayment: 650, statements: [{ year: 2025, interest: null, amortization: null, balance: 92000 }] });
    expect(loanYear(entered, 2025, today)).toEqual({ payments: 7800, interest: null, amortization: null, balance: 92000 });
  });

  it('carries the last balance given into the years after it, and has none before the first', () => {
    const entered = loan({ statements: [{ year: 2024, interest: null, amortization: 1000, balance: 50000 }] });
    expect(loanYear(entered, 2026, today).balance).toBe(50000);
    expect(loanYear(entered, 2023, today).balance).toBeNull();
  });

  it('is nothing at all for an owner who entered nothing', () => {
    expect(loanYear(loan(), 2025, today)).toEqual({ payments: 0, interest: null, amortization: null, balance: null });
  });
});
