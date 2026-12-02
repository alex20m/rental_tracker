import { describe, expect, it } from 'vitest';
import {
  cashByMonth,
  costsByCategory,
  investmentGaps,
  investmentSummary,
  investmentYear,
  type InvestmentLedger,
} from '@/lib/domain/investment';
import { computeTax, ownerShare } from '@/lib/domain/tax';
import { defaultSettings, type CostEntry, type RentEntry } from '@/lib/domain/types';

const today = new Date('2026-11-24T12:00:00Z');

const rent = (month: string, amount: number, receivedDate: string): RentEntry => ({
  month,
  status: 'paid',
  amount,
  receivedDate,
  note: '',
});

const cost = (date: string, category: CostEntry['category'], amount: number): CostEntry => ({
  id: `${date}-${category}-${amount}`,
  date,
  category,
  description: '',
  amount,
  hasReceipt: false,
});

const ledger = (over: Partial<InvestmentLedger> = {}): InvestmentLedger => ({
  settings: { ...defaultSettings },
  rents: [],
  costs: [],
  mySharePct: 100,
  mySale: null,
  acquisitionCosts: [],
  myInvestment: null,
  myLoanYears: [],
  myLoanMonths: [],
  ...over,
});

describe("a year's profit", () => {
  // 2 400 € of rent received in 2025 — one of it for December 2024, none of
  // what came for December 2025 in January — against costs of every kind.
  const year2025 = ledger({
    settings: { ...defaultSettings, financingChargeDeductible: true },
    rents: [
      rent('2024-12', 800, '2025-01-05'),
      rent('2025-01', 800, '2025-01-02'),
      rent('2025-02', 800, '2025-02-02'),
      rent('2025-12', 800, '2026-01-02'),
    ],
    costs: [
      cost('2025-03-01', 'maintenance_charge', 300),
      cost('2025-04-01', 'repairs', 100),
      cost('2025-05-01', 'financing_charge', 250),
      cost('2025-06-01', 'improvement', 1000),
      cost('2025-07-01', 'furniture', 2000),
      cost('2024-07-01', 'repairs', 999),
    ],
  });

  it('counts the rent received in the year, whatever month it was for', () => {
    expect(investmentYear(year2025, 2025, today).rentIncome).toBe(2400);
  });

  it('takes every cost paid in the year, the housing company’s financing charge included', () => {
    expect(investmentYear(year2025, 2025, today).runningCosts).toBe(650);
  });

  it('takes an improvement and furniture in full in the year paid, not spread as the tax spreads them', () => {
    expect(investmentYear(year2025, 2025, today).investments).toBe(3000);
  });

  it('subtracts all of it from the rent for the profit before tax', () => {
    expect(investmentYear(year2025, 2025, today).profitBeforeTax).toBe(-1250);
  });

  it('counts a cost the tax refuses, because it was still paid', () => {
    // A financing charge the housing company funds is not deductible; it still left the account.
    const y = investmentYear(
      ledger({
        rents: [rent('2025-01', 2400, '2025-01-02')],
        costs: [cost('2025-05-01', 'financing_charge', 250)],
      }),
      2025,
      today,
    );
    expect(y.runningCosts).toBe(250);
    expect(y.profitBeforeTax).toBe(2150);
  });

  it("is the owner's part, with a cost of the whole home counted by the let share", () => {
    const y = investmentYear(
      ledger({
        settings: { ...defaultSettings, letSharePct: 60 },
        mySharePct: 50,
        rents: [rent('2025-01', 2400, '2025-01-02')],
        costs: [cost('2025-03-01', 'maintenance_charge', 300), cost('2025-04-01', 'repairs', 100)],
      }),
      2025,
      today,
    );
    // 300 × 60 % + 100 = 280, half of it the owner's.
    expect(y.rentIncome).toBe(1200);
    expect(y.runningCosts).toBe(140);
    expect(y.profitBeforeTax).toBe(1060);
  });

  it("rounds the owner's part to the cent, a half cent away from zero", () => {
    const y = investmentYear(
      ledger({ mySharePct: 50, costs: [cost('2025-04-01', 'repairs', 100.01)] }),
      2025,
      today,
    );
    expect(y.runningCosts).toBe(50.01);
  });

  it('rounds a cost of the whole home by the let share per category, as the tax declaration does, so the two agree to the cent', () => {
    // Half let: each 10,01 € charge is 5,005 €, a line of 5,01 € in the declaration. Summed first, it would be 10,01 €.
    const halfLet = ledger({
      settings: { ...defaultSettings, letSharePct: 50 },
      rents: [rent('2025-01', 1000, '2025-01-02')],
      costs: [cost('2025-03-01', 'maintenance_charge', 10.01), cost('2025-03-01', 'water_charge', 10.01)],
    });
    const y = investmentYear(halfLet, 2025, today);
    expect(y.runningCosts).toBe(10.02);
    expect(y.profitBeforeTax).toBe(989.98);
    expect(computeTax(halfLet, 2025, today).netIncome).toBe(989.98);
  });

  it("rounds the owner's part per category, as their declaration does, so the two agree to the cent", () => {
    // A half owner: each 10,01 € cost is 5,005 €, a line of 5,01 € in their declaration.
    const half = ledger({
      mySharePct: 50,
      rents: [rent('2025-01', 1000, '2025-01-02')],
      costs: [cost('2025-03-01', 'repairs', 10.01), cost('2025-03-01', 'travel', 10.01)],
    });
    const y = investmentYear(half, 2025, today);
    expect(y.runningCosts).toBe(10.02);
    expect(y.profitBeforeTax).toBe(489.98);
    expect(ownerShare(computeTax(half, 2025, today), 50).netIncome).toBe(489.98);
  });

  it('is all zero in a year with nothing in it', () => {
    expect(investmentYear(year2025, 2023, today)).toMatchObject({
      rentIncome: 0,
      runningCosts: 0,
      investments: 0,
      profitBeforeTax: 0,
      loanPayments: 0,
      cashFlow: 0,
      loanInterest: null,
      loanAmortization: null,
      loanBalance: null,
    });
  });
});

describe("a year's cash flow", () => {
  // 10 000 € of rent and nothing else; the loan paid as entered.
  const withLoan = (loan: Partial<Pick<InvestmentLedger, 'myLoanYears' | 'myLoanMonths'>> & { monthlyPayment?: number; split?: boolean }) =>
    ledger({
      rents: [rent('2025-01', 10000, '2025-01-02')],
      myInvestment: {
        loanAmount: 100000,
        marketValue: 0,
        debtShare: 0,
        loanMode: loan.split ? 'split' : 'monthly',
        monthlyPayment: loan.monthlyPayment ?? 0,
      },
      myLoanYears: loan.myLoanYears ?? [],
      myLoanMonths: loan.myLoanMonths ?? [],
    });

  it('takes the same payment every month off the cash flow, interest and repayment together, and leaves the profit before it', () => {
    // 650 € a month: the app does not ask how much of it is interest, and does not guess.
    const y = investmentYear(withLoan({ monthlyPayment: 650 }), 2025, today);
    expect(y.loanPayments).toBe(7800);
    expect(y.loanInterest).toBeNull();
    expect(y.loanAmortization).toBeNull();
    expect(y.profitBeforeTax).toBe(10000);
    expect(y.cashFlow).toBe(2200);
  });

  it('takes the interest and the repayment entered month by month off the cash flow, and knows each', () => {
    const y = investmentYear(
      withLoan({
        split: true,
        monthlyPayment: 650,
        myLoanMonths: [
          { month: '2025-01', interest: 250, amortization: 400 },
          { month: '2025-02', interest: 240.5, amortization: 400 },
        ],
      }),
      2025,
      today,
    );
    expect(y.loanInterest).toBe(490.5);
    expect(y.loanAmortization).toBe(800);
    expect(y.loanPayments).toBe(1290.5);
    expect(y.cashFlow).toBe(8709.5);
  });

  it('has the balance entered for its year, and none in a year without one', () => {
    const entered = withLoan({ myLoanYears: [{ year: 2024, balance: 95000 }] });
    expect(investmentYear(entered, 2024, today).loanBalance).toBe(95000);
    expect(investmentYear(entered, 2026, today).loanBalance).toBeNull();
    expect(investmentYear(entered, 2023, today).loanBalance).toBeNull();
  });

  it('leaves a loan interest logged as a cost before out of the costs: the loan is paid with the payments', () => {
    const y = investmentYear(ledger({ rents: [rent('2025-01', 1000, '2025-01-02')], costs: [cost('2025-03-01', 'loan_interest', 250)] }), 2025, today);
    expect(y.runningCosts).toBe(0);
    expect(y.profitBeforeTax).toBe(1000);
    expect(costsByCategory(ledger({ costs: [cost('2025-03-01', 'loan_interest', 250)] }), 2025)).toEqual([]);
  });
});

describe('the investment since it was bought', () => {
  // Bought in June 2024 for 100 000 € (120 000 € debt-free, with the flat's
  // 20 000 € share of the housing company's loan) with 80 000 € of loan;
  // 2 000 € of transfer tax and fees; worth 110 000 € now.
  const bought = ledger({
    mySale: { purchaseDate: '2024-06-01', purchasePrice: 100000, saleDate: '', salePrice: 0, saleCosts: 0 },
    acquisitionCosts: [
      { id: 'tt', date: '2024-06-01', kind: 'transfer_tax', description: '', amount: 1500, hasPhoto: false },
      { id: 'fee', date: '2024-06-01', kind: 'purchase_fees', description: '', amount: 500, hasPhoto: false },
    ],
    myInvestment: { loanAmount: 80000, marketValue: 110000, debtShare: 20000, loanMode: 'split', monthlyPayment: 0 },
    myLoanYears: [
      { year: 2024, balance: 78000 },
      { year: 2025, balance: 74000 },
    ],
    myLoanMonths: [
      { month: '2024-12', interest: 800, amortization: 1200 },
      { month: '2025-01', interest: 1500, amortization: 2500 },
    ],
    rents: [rent('2024-07', 800, '2024-07-02'), rent('2025-01', 800, '2025-01-02')],
    costs: [cost('2025-03-01', 'repairs', 200)],
  });

  it('lists every year from the purchase to the year looked at', () => {
    const s = investmentSummary(bought, 2025, today);
    expect(s.years.map((y) => [y.year, y.profitBeforeTax, y.cashFlow])).toEqual([
      [2024, 800, -1200],
      [2025, 600, -3400],
    ]);
  });

  it('adds the years up', () => {
    expect(investmentSummary(bought, 2025, today).totals).toEqual({
      rentIncome: 1600,
      runningCosts: 200,
      investments: 0,
      profitBeforeTax: 1400,
      loanPayments: 6000,
      cashFlow: -4600,
    });
  });

  it('counts the price and the acquisition costs as invested, and the loan off it as own money', () => {
    const s = investmentSummary(bought, 2025, today);
    expect(s.purchasePrice).toBe(100000);
    expect(s.invested).toBe(102000);
    expect(s.loanAmount).toBe(80000);
    expect(s.equityInvested).toBe(22000);
  });

  it('values the part by the estimate: the equity in it, how much it has grown, and the total return before tax', () => {
    const s = investmentSummary(bought, 2025, today);
    expect(s.marketValue).toBe(110000);
    expect(s.loanBalance).toBe(74000);
    expect(s.loanNow).toBe(74000);
    expect(s.loanNowFrom).toBe(2025);
    expect(s.equityNow).toBe(36000);
    // 36 000 of equity now for 22 000 of own money put in: the value's growth and the loan repaid.
    expect(s.equityGain).toBe(14000);
    // −4 600 on the account over the years, and that growth.
    expect(s.totalReturn).toBe(9400);
  });

  it("gives the year's yields and the loan's share of the value in percent, to a tenth", () => {
    expect(investmentSummary(bought, 2025, today).ratios).toEqual({
      grossYield: 8, // one month logged, 800 a month: 9 600 a year / 120 000 debt-free
      netYield: 7.9, // 9 600 less no maintenance charge / (120 000 + 1 500 of transfer tax)
      cashOnCash: -15.5, // −3 400 of cash flow / 22 000 of own money
      loanToValue: 67.3, // 74 000 / 110 000
    });
  });

  it('has no years and nothing summed before the purchase', () => {
    const s = investmentSummary(bought, 2023, today);
    expect(s.years).toEqual([]);
    expect(s.totals.profitBeforeTax).toBe(0);
    expect(s.totals.cashFlow).toBe(0);
  });

  it('starts from the first year with anything logged when the purchase date is not known', () => {
    const s = investmentSummary(ledger({ rents: [rent('2023-05', 500, '2023-05-02')] }), 2025, today);
    expect(s.years.map((y) => y.year)).toEqual([2023, 2024, 2025]);
  });

  it('starts, without a purchase date, from a loan month entered before anything else', () => {
    const s = investmentSummary(
      ledger({ rents: [rent('2025-05', 500, '2025-05-02')], myLoanMonths: [{ month: '2024-11', interest: 100, amortization: 200 }] }),
      2025,
      today,
    );
    expect(s.years.map((y) => y.year)).toEqual([2024, 2025]);
  });

  it('has no years at all with nothing logged and no purchase date', () => {
    expect(investmentSummary(ledger(), 2025, today).years).toEqual([]);
  });

  it("takes the owner's part of the apartment's price when they have not entered their own", () => {
    const s = investmentSummary(
      ledger({ settings: { ...defaultSettings, purchasePrice: 120000 }, mySharePct: 50 }),
      2025,
      today,
    );
    expect(s.purchasePrice).toBe(60000);
    expect(s.invested).toBe(60000);
  });

  it('leaves out what needs a figure the owner has not given', () => {
    const s = investmentSummary(
      ledger({ settings: { ...defaultSettings, purchasePrice: 120000 }, rents: [rent('2025-01', 800, '2025-01-02')] }),
      2025,
      today,
    );
    expect(s.loanAmount).toBe(0);
    expect(s.equityInvested).toBe(120000);
    expect(s.loanBalance).toBeNull();
    expect(s.marketValue).toBeNull();
    expect(s.equityNow).toBeNull();
    expect(s.equityGain).toBeNull();
    expect(s.totalReturn).toBeNull();
    expect(s.ratios.loanToValue).toBeNull();
    expect(s.ratios.grossYield).toBe(8); // 800 a month, 9 600 a year, / 120 000
    // No loan: all of it is own money. 800 left, against 120 000.
    expect(s.ratios.cashOnCash).toBe(0.7);
  });

  it('has no yields without a price', () => {
    const s = investmentSummary(ledger({ rents: [rent('2025-01', 800, '2025-01-02')] }), 2025, today);
    expect(s.ratios.grossYield).toBeNull();
    expect(s.ratios.netYield).toBeNull();
    expect(s.ratios.cashOnCash).toBeNull();
  });

  it('takes the loan at purchase as what is owed until a year-end balance is entered', () => {
    const s = investmentSummary(
      ledger({ myInvestment: { loanAmount: 50000, marketValue: 100000, debtShare: 0, loanMode: 'monthly', monthlyPayment: 0 } }),
      2025,
      today,
    );
    expect(s.loanBalance).toBeNull();
    expect(s.loanNow).toBe(50000);
    expect(s.loanNowFrom).toBeNull();
    expect(s.equityNow).toBe(50000);
    expect(s.ratios.loanToValue).toBe(50);
  });

  it('owes, in a year without a balance, the latest one entered before it, and says which year it is from, never working one out', () => {
    const s = investmentSummary(
      ledger({
        myInvestment: { loanAmount: 80000, marketValue: 100000, debtShare: 0, loanMode: 'split', monthlyPayment: 0 },
        myLoanYears: [{ year: 2024, balance: 78000 }],
        myLoanMonths: [{ month: '2025-03', interest: 100, amortization: 5000 }],
      }),
      2025,
      today,
    );
    expect(s.loanBalance).toBeNull();
    expect(s.loanNow).toBe(78000);
    expect(s.loanNowFrom).toBe(2024);
    expect(s.equityNow).toBe(22000);
  });

  it('has no return on equity when the loan covered all of it', () => {
    const s = investmentSummary(
      ledger({
        mySale: { purchaseDate: '2024-06-01', purchasePrice: 100000, saleDate: '', salePrice: 0, saleCosts: 0 },
        myInvestment: { loanAmount: 100000, marketValue: 0, debtShare: 0, loanMode: 'monthly', monthlyPayment: 0 },
        rents: [rent('2025-01', 800, '2025-01-02')],
      }),
      2025,
      today,
    );
    expect(s.equityInvested).toBe(0);
    expect(s.ratios.cashOnCash).toBeNull();
  });
});

describe('the rent and the costs month by month', () => {
  // A rent of 800 € a month, December's paid in January; a repair in February and an improvement in March.
  const spring = ledger({
    rents: [
      rent('2024-12', 800, '2025-01-05'),
      rent('2025-01', 800, '2025-01-02'),
      rent('2025-02', 800, '2025-02-02'),
      rent('2025-03', 800, '2025-03-02'),
    ],
    costs: [cost('2025-02-10', 'repairs', 300), cost('2025-03-01', 'improvement', 1200), cost('2025-03-01', 'loan_interest', 99)],
  });

  it('runs to this month in the current year, the rent in the month received and the costs in the month paid', () => {
    expect(cashByMonth(spring, 2025, new Date('2025-03-15T12:00:00Z'))).toEqual([
      { month: 1, rentIn: 1600, costsOut: 0 },
      { month: 2, rentIn: 800, costsOut: 300 },
      { month: 3, rentIn: 800, costsOut: 1200 },
    ]);
  });

  it('runs all twelve months of a past year, adding up to the year', () => {
    const months = cashByMonth(spring, 2025, today);
    expect(months).toHaveLength(12);
    const y = investmentYear(spring, 2025, today);
    expect(months.reduce((a, m) => a + m.rentIn, 0)).toBe(y.rentIncome);
    expect(months.reduce((a, m) => a + m.costsOut, 0)).toBe(y.runningCosts + y.investments);
  });

  it('has no months yet in a year that has not begun', () => {
    expect(cashByMonth(spring, 2027, today)).toEqual([]);
  });

  it("is the owner's part, rounded so the months add up to the year", () => {
    const halves = ledger({ mySharePct: 50, rents: [rent('2025-01', 100.01, '2025-01-02'), rent('2025-02', 100.01, '2025-02-02')] });
    const months = cashByMonth(halves, 2025, today);
    expect(months[0]!.rentIn).toBe(50.01);
    expect(months[1]!.rentIn).toBe(50.0);
    expect(investmentYear(halves, 2025, today).rentIncome).toBe(100.01);
  });
});

describe('the costs of a year by kind', () => {
  it('lists every kind paid in the year, the largest first, improvements and financing charges included', () => {
    const year = ledger({
      costs: [
        cost('2025-03-01', 'maintenance_charge', 300),
        cost('2025-04-01', 'repairs', 100),
        cost('2025-05-01', 'financing_charge', 250),
        cost('2025-06-01', 'improvement', 1000),
        cost('2025-07-01', 'furniture', 2000),
        cost('2025-08-01', 'repairs', 50),
        cost('2024-07-01', 'insurance', 999),
      ],
    });
    expect(costsByCategory(year, 2025)).toEqual([
      { category: 'furniture', amount: 2000 },
      { category: 'improvement', amount: 1000 },
      { category: 'maintenance_charge', amount: 300 },
      { category: 'financing_charge', amount: 250 },
      { category: 'repairs', amount: 150 },
    ]);
  });

  it("is the owner's part, a cost of the whole home by the let share", () => {
    const shared = ledger({
      settings: { ...defaultSettings, letSharePct: 60 },
      mySharePct: 50,
      costs: [cost('2025-03-01', 'maintenance_charge', 300), cost('2025-04-01', 'repairs', 100)],
    });
    expect(costsByCategory(shared, 2025)).toEqual([
      { category: 'maintenance_charge', amount: 90 },
      { category: 'repairs', amount: 50 },
    ]);
  });

  it("adds up to the year's costs to the cent", () => {
    const halfLet = ledger({
      settings: { ...defaultSettings, letSharePct: 50 },
      costs: [
        cost('2025-03-01', 'maintenance_charge', 10.01),
        cost('2025-03-01', 'water_charge', 10.01),
        cost('2025-04-01', 'improvement', 0.01),
      ],
    });
    expect(costsByCategory(halfLet, 2025)).toEqual([
      { category: 'maintenance_charge', amount: 5.01 },
      { category: 'water_charge', amount: 5.01 },
      { category: 'improvement', amount: 0.01 },
    ]);
    const y = investmentYear(halfLet, 2025, today);
    expect(y.runningCosts + y.investments).toBe(10.03);
  });

  it('is empty in a year without costs', () => {
    expect(costsByCategory(ledger(), 2025)).toEqual([]);
  });
});

describe('the yields, as Finnish brokers and Suomen Vuokranantajat count them', () => {
  const bought = { purchaseDate: '2024-06-01', purchasePrice: 100000, saleDate: '', salePrice: 0, saleCosts: 0 };
  const monthly = (from: number, to: number, category: CostEntry['category'], amount: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => cost(`2025-${String(from + i).padStart(2, '0')}-05`, category, amount));
  const rents = (from: number, to: number, amount = 800) =>
    Array.from({ length: to - from + 1 }, (_, i) => {
      const m = `2025-${String(from + i).padStart(2, '0')}`;
      return rent(m, amount, `${m}-02`);
    });

  it('sets the rent against the debt-free price, and the rent less the maintenance charge against it with the transfer tax', () => {
    const s = investmentSummary(
      ledger({
        mySale: bought,
        myInvestment: { loanAmount: 0, marketValue: 0, debtShare: 20000, loanMode: 'monthly', monthlyPayment: 0 },
        acquisitionCosts: [{ id: 'tt', date: '2024-06-01', kind: 'transfer_tax', description: '', amount: 1800, hasPhoto: false }],
        rents: rents(1, 12),
        costs: [
          ...monthly(1, 12, 'maintenance_charge', 150),
          // None of these lowers the yields: water, repairs, the loan and the company's loan in the financing charge.
          ...monthly(1, 12, 'water_charge', 20),
          ...monthly(1, 12, 'financing_charge', 100),
          cost('2025-04-01', 'repairs', 500),
        ],
      }),
      2025,
      today,
    );
    expect(s.debtFreePrice).toBe(120000);
    expect(s.ratios.grossYield).toBe(8); // 9 600 / 120 000
    expect(s.ratios.netYield).toBe(6.4); // (9 600 − 1 800) / (120 000 + 1 800)
  });

  it('makes a part year a whole one, by the months logged in it', () => {
    // Let from July: six months of 800 and of a 150 maintenance charge, as twelve.
    const s = investmentSummary(
      ledger({ mySale: bought, rents: rents(7, 12), costs: monthly(7, 12, 'maintenance_charge', 150) }),
      2025,
      today,
    );
    expect(s.ratios.grossYield).toBe(9.6); // 9 600 / 100 000
    expect(s.ratios.netYield).toBe(7.8); // (9 600 − 1 800) / 100 000
  });

  it('counts a vacant month among the months, so a vacancy lowers the yield', () => {
    const vacant = { month: '2025-12', status: 'vacant' as const, amount: 0, receivedDate: '', note: '' };
    const s = investmentSummary(ledger({ mySale: bought, rents: [...rents(1, 11), vacant] }), 2025, today);
    expect(s.ratios.grossYield).toBe(8.8); // 8 800 over twelve months / 100 000
  });

  it('has no yields in a year with no month logged', () => {
    const s = investmentSummary(ledger({ mySale: bought }), 2025, today);
    expect(s.ratios.grossYield).toBeNull();
    expect(s.ratios.netYield).toBeNull();
  });
});

describe('what the owner has not filled in yet', () => {
  // Bought in June 2024; today is in November 2026.
  const mySale = { purchaseDate: '2024-06-01', purchasePrice: 100000, saleDate: '', salePrice: 0, saleCosts: 0 };
  const details = {
    hasLoan: true,
    loanAmount: 80000,
    hasDebtShare: true,
    debtShare: 20000,
    marketValue: 110000,
    loanMode: 'monthly' as const,
    monthlyPayment: 500,
  };
  const complete = ledger({
    mySale,
    myInvestment: details,
    myLoanYears: [
      { year: 2024, balance: 78000 },
      { year: 2025, balance: 74000 },
    ],
  });

  it('asks for nothing once everything is filled in', () => {
    expect(investmentGaps(complete, 2025, today)).toEqual([]);
  });

  it('asks first whether there is a loan, whether the flat has a share of the company’s loan, and its value', () => {
    expect(investmentGaps(ledger({ mySale }), 2025, today)).toEqual(['hasLoan', 'hasDebtShare', 'marketValue']);
  });

  it('with a loan, asks what was borrowed, the balance at the end of a year gone by and its payments', () => {
    const loan = ledger({ mySale, myInvestment: { ...details, loanAmount: 0, monthlyPayment: 0 } });
    expect(investmentGaps(loan, 2025, today)).toEqual(['loanAmount', 'balance', 'payments']);
  });

  it('asks for no balance in the year still going, which the bank’s annual statement comes after', () => {
    expect(investmentGaps(complete, 2026, today)).toEqual([]);
  });

  it('asks for no payments of the same every month in a year bought in December, which has none, but still for its balance', () => {
    const december = { ...mySale, purchaseDate: '2024-12-10' };
    expect(investmentGaps(ledger({ mySale: december, myInvestment: { ...details, monthlyPayment: 0 } }), 2024, today)).toEqual(['balance']);
    // The next year has payments, and asks for them while none is filled in.
    expect(investmentGaps(ledger({ mySale: december, myInvestment: { ...details, monthlyPayment: 0 } }), 2025, today)).toEqual([
      'balance',
      'payments',
    ]);
  });

  it('asks nothing of the loan in a year before the purchase, nor of one still to come', () => {
    const loan = ledger({ mySale, myInvestment: { ...details, monthlyPayment: 0 } });
    expect(investmentGaps(loan, 2023, today)).toEqual([]);
    expect(investmentGaps(loan, 2027, today)).toEqual([]);
  });

  it('takes the payments month by month as filled in once a month of that year is, and not by a month of another year', () => {
    const split = (months: InvestmentLedger['myLoanMonths']) =>
      ledger({ ...complete, myInvestment: { ...details, loanMode: 'split', monthlyPayment: 500 }, myLoanMonths: months });
    expect(investmentGaps(split([{ month: '2025-03', interest: 0, amortization: 300 }]), 2025, today)).toEqual([]);
    expect(investmentGaps(split([{ month: '2024-12', interest: 100, amortization: 300 }]), 2025, today)).toEqual(['payments']);
  });

  it('asks for the share of the company’s loan when the flat has one and none is filled in', () => {
    const share = ledger({ ...complete, myInvestment: { ...details, debtShare: 0 } });
    expect(investmentGaps(share, 2025, today)).toEqual(['debtShare']);
  });

  it('with no loan and no share of the company’s loan, asks nothing of either', () => {
    const none = ledger({
      mySale,
      myInvestment: { ...details, hasLoan: false, loanAmount: 0, hasDebtShare: false, debtShare: 0, monthlyPayment: 0 },
    });
    expect(investmentGaps(none, 2025, today)).toEqual([]);
  });

  it('takes a loan or a share of the company’s loan entered before the questions were asked as a yes', () => {
    const before = ledger({
      ...complete,
      myInvestment: { loanAmount: 80000, marketValue: 110000, debtShare: 20000, loanMode: 'monthly', monthlyPayment: 500 },
    });
    expect(investmentGaps(before, 2025, today)).toEqual([]);
    // A payment, a balance or a month alone was a loan too; with nothing else, what was borrowed is asked for.
    const payment = ledger({ mySale, myInvestment: { loanAmount: 0, marketValue: 1, debtShare: 0, loanMode: 'monthly', monthlyPayment: 500 } });
    expect(investmentGaps(payment, 2026, today)).toEqual(['loanAmount', 'hasDebtShare']);
    const balance = ledger({ mySale, myLoanYears: [{ year: 2026, balance: 1000 }] });
    expect(investmentGaps(balance, 2026, today)).toEqual(['loanAmount', 'payments', 'hasDebtShare', 'marketValue']);
    const month = ledger({ mySale, myLoanMonths: [{ month: '2026-01', interest: 10, amortization: 0 }] });
    expect(investmentGaps(month, 2026, today)).toEqual(['loanAmount', 'payments', 'hasDebtShare', 'marketValue']);
  });
});

describe('an investment without a loan or a share of the company’s loan', () => {
  // Answered no, though a loan and a share were entered before: what is left of them is not counted.
  const answeredNo = ledger({
    mySale: { purchaseDate: '2024-06-01', purchasePrice: 100000, saleDate: '', salePrice: 0, saleCosts: 0 },
    rents: [rent('2025-01', 800, '2025-01-02')],
    myInvestment: {
      hasLoan: false,
      loanAmount: 80000,
      hasDebtShare: false,
      debtShare: 20000,
      marketValue: 110000,
      loanMode: 'split',
      monthlyPayment: 500,
    },
    myLoanYears: [{ year: 2025, balance: 74000 }],
    myLoanMonths: [{ month: '2025-01', interest: 1500, amortization: 2500 }],
  });

  it('pays the bank nothing and owes it nothing', () => {
    const s = investmentSummary(answeredNo, 2025, today);
    expect(s.year.loanPayments).toBe(0);
    expect(s.year.cashFlow).toBe(800);
    expect(s.year.loanBalance).toBeNull();
    expect(s.loanAmount).toBe(0);
    expect(s.loanNow).toBe(0);
    expect(s.loanNowFrom).toBeNull();
    expect(s.equityInvested).toBe(100000);
    expect(s.equityNow).toBe(110000);
  });

  it('counts the yields on the price alone', () => {
    expect(investmentSummary(answeredNo, 2025, today).debtFreePrice).toBe(100000);
  });
});
