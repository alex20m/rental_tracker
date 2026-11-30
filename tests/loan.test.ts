import { describe, expect, it } from 'vitest';
import { loanYear, type LoanInput } from '@/lib/domain/loan';

const today = new Date('2026-11-24T12:00:00Z');

const loan = (over: Partial<LoanInput> = {}): LoanInput => ({
  purchaseDate: '',
  monthlyPayment: 0,
  years: [],
  ...over,
});

describe("a year of the owner's loan, from what they entered", () => {
  it('takes the monthly payment, interest and repayment together, for every month of a past year', () => {
    expect(loanYear(loan({ monthlyPayment: 650 }), 2025, today)).toEqual({ payments: 7800, balance: null });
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

  it("takes a year's payments as entered instead of the monthly ones, as when the payment changed", () => {
    const entered = loan({ monthlyPayment: 650, years: [{ year: 2025, payments: 8100.5, balance: null }] });
    expect(loanYear(entered, 2025, today).payments).toBe(8100.5);
    // Another year: the monthly payment again.
    expect(loanYear(entered, 2024, today).payments).toBe(7800);
  });

  it('keeps the monthly payments for a year given only its balance, and that balance', () => {
    const entered = loan({ monthlyPayment: 650, years: [{ year: 2025, payments: null, balance: 92000 }] });
    expect(loanYear(entered, 2025, today)).toEqual({ payments: 7800, balance: 92000 });
  });

  it('carries the last balance given into the years after it, and has none before the first', () => {
    const entered = loan({ years: [{ year: 2024, payments: null, balance: 50000 }] });
    expect(loanYear(entered, 2026, today).balance).toBe(50000);
    expect(loanYear(entered, 2023, today).balance).toBeNull();
  });

  it('is nothing at all for an owner who entered nothing', () => {
    expect(loanYear(loan(), 2025, today)).toEqual({ payments: 0, balance: null });
  });
});
