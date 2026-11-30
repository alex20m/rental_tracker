import { expect, test } from './fixtures';
import { alert, section } from './nav';

type Page = import('@playwright/test').Page;
type Locator = import('@playwright/test').Locator;

/** The year the clock is set in, so the page opens on it. */
const YEAR = 2025;

const hero = (page: Page) => page.locator('.hero');
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const form = (page: Page) => region(page, 'Your loan and value');
const save = (page: Page) => form(page).getByRole('button', { name: 'Save', exact: true });

async function openInvestment(page: Page) {
  await page.clock.setFixedTime(new Date(`${YEAR}-12-15T12:00:00`));
  await page.goto('/');
  await section(page, 'Investment');
}

/**
 * Opens an "i" and returns its bubble. The bubble closes on scroll, and a click
 * that first has to scroll the button into view can be followed by that scroll's
 * own event; so the button is brought into view and left to settle first, as a
 * person would have scrolled to it before tapping.
 */
async function openInfo(page: Page, button: Locator) {
  await button.scrollIntoViewIfNeeded();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await button.click();
  return page.getByRole('note');
}

/** A style length of each element, in percent, to a tenth. */
const lengths = (marks: Locator, side: 'width' | 'height') =>
  marks.evaluateAll((els, s) => els.map((e) => Math.round(parseFloat((e as HTMLElement).style[s as 'width']) * 10) / 10), side);

/**
 * Bought in June 2024 for 100 000 € (120 000 € debt-free) with 80 000 € of loan, paid at 500 € a month: seven
 * months in 2024, and 6 300 € in 2025 as the bank's statement has it. 800 € of rent each year, a 200 € repair in
 * March 2025.
 */
const bought = {
  mySale: { purchaseDate: '2024-06-01', purchasePrice: 100000, saleDate: '', salePrice: 0, saleCosts: 0 },
  acquisitionCosts: [
    { id: 'tt', date: '2024-06-01', kind: 'transfer_tax' as const, description: '', amount: 1500, hasPhoto: false },
    { id: 'fee', date: '2024-06-01', kind: 'purchase_fees' as const, description: '', amount: 500, hasPhoto: false },
  ],
  myInvestment: { loanAmount: 80000, marketValue: 110000, debtShare: 20000, monthlyPayment: 500 },
  myLoanYears: [
    { year: 2024, payments: null, balance: 78000 },
    { year: 2025, payments: 6300, balance: 74000 },
  ],
  rents: [
    { month: '2024-07', status: 'paid' as const, amount: 800, receivedDate: '2024-07-02', note: '' },
    { month: '2025-01', status: 'paid' as const, amount: 800, receivedDate: '2025-01-02', note: '' },
  ],
  costs: [{ id: 'c1', date: '2025-03-01', category: 'repairs' as const, description: '', amount: 200, hasReceipt: false }],
};

test.describe('the apartment as your investment', () => {
  test('opens on the key figures before tax: cash flow and profit, then income, costs, net operating income, yields and occupancy', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, bought);
    await openInvestment(page);

    // 800 of rent less the 200 € repair; then 6 300 € to the bank.
    await expect(page.getByTestId('cash-flow')).toHaveText('−5 700,00 €');
    await expect(page.getByTestId('cash-flow')).toHaveClass(/neg/);
    await expect(page.getByTestId('profit')).toHaveText('600,00 €');
    await expect(page.getByTestId('profit')).not.toHaveClass(/neg/);
    await expect(hero(page).locator('.kpi')).toHaveText([
      'Rental income800 €',
      'Costs200 €',
      // One month let at 800 €, as a year: 9 600 € against 120 000 € debt-free, and with 1 500 € of transfer tax.
      'Gross yield8 %',
      'Net yield7,9 %',
      'Net operating income600 €',
      'Occupancy100 %',
    ]);
    // Income beside costs and gross beside net yield, two across at any width.
    const tops = await hero(page).locator('.kpi').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
    expect(tops[1]).toBe(tops[0]);
    expect(tops[3]).toBe(tops[2]);

    // Every figure explains itself behind an "i", not on the page.
    const info = await openInfo(page, hero(page).getByRole('button', { name: 'About Net operating income' }));
    await expect(info).toContainText('before financing charges, renovations, your loan and tax');
    await page.keyboard.press('Escape');
    // The profit says what it leaves out, and why the interest is not counted here.
    const profit = await openInfo(page, hero(page).getByRole('button', { name: 'About Profit before tax' }));
    await expect(profit).toContainText('Your own loan and the tax are not in it');
    await expect(profit).toContainText('the bank reports its interest to the Tax Administration');
  });

  /** Where each of the page's sections sits: the opening and every card. */
  const boxes = (page: Page) =>
    page.locator('main > section').evaluateAll((els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { left: Math.round(r.left), top: Math.round(r.top), width: Math.round(r.width) };
      }),
    );

  test.describe('on a laptop', () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('sits in two columns from the top, like Home and Tax, the opening heading the left one', async ({ page, api }) => {
      api.addApartment({ name: 'Flat' }, bought);
      await openInvestment(page);
      await expect(hero(page)).toBeVisible();

      const [opening, ...cards] = await boxes(page);
      const columns = [...new Set([opening!, ...cards].map((b) => b.left))].sort((a, b) => a - b);
      expect(columns).toHaveLength(2);
      // Not a band across the page: the opening is one column wide, at the top of the left one.
      expect(opening!.left).toBe(columns[0]);
      expect(opening!.width).toBe(cards[0]!.width);
      expect(opening!.top).toBeLessThanOrEqual(Math.min(...cards.map((c) => c.top)));
    });
  });

  test.describe('in Swedish on a narrow phone', () => {
    test.use({ locale: 'sv-SE', viewport: { width: 360, height: 800 } });

    test('lines the loan fields up in their rows, though a label beside them wraps', async ({ page, api }) => {
      api.addApartment({ name: 'Flat' }, bought);
      await page.clock.setFixedTime(new Date(`${YEAR}-12-15T12:00:00`));
      await page.goto('/');
      await page.getByRole('button', { name: 'Meny', exact: true }).click();
      await page.getByRole('navigation', { name: 'Avsnitt' }).getByRole('button', { name: 'Investering', exact: true }).click();

      const top = (label: string) => page.getByLabel(label, { exact: true }).evaluate((e) => Math.round(e.getBoundingClientRect().top));
      // A label that takes two lines at this width still leaves its field level with the one beside it.
      expect(await top('Lånesaldo 31.12.2025 (€)')).toBe(await top('Lånebetalningar 2025 (€)'));
      expect(await top('Andel av bolagslån vid köpet (€)')).toBe(await top('Lån vid köpet (€)'));
      expect(await top('Uppskattat värde nu (€)')).toBe(await top('Månadsbetalning till banken (€)'));
    });
  });

  test.describe('on a phone', () => {
    test.use({ viewport: { width: 400, height: 800 } });

    test('is one column, a section under another', async ({ page, api }) => {
      api.addApartment({ name: 'Flat' }, bought);
      await openInvestment(page);
      await expect(hero(page)).toBeVisible();

      const all = await boxes(page);
      expect(new Set(all.map((b) => b.left)).size).toBe(1);
      expect(all.map((b) => b.top)).toEqual([...all.map((b) => b.top)].sort((a, b) => a - b));
    });
  });

  test('draws the rent and the costs month by month, a month in words when pointed at or focused', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, bought);
    await openInvestment(page);

    const monthly = region(page, 'Income and costs 2025');
    const readout = monthly.locator('.mc-readout');
    await expect(readout).toHaveText('2025: rent 800,00 €, costs 200,00 €. Point at or tap a month.');
    await expect(monthly.locator('.mc-month')).toHaveCount(12);
    // January's rent is the tallest bar; March's repair a quarter of it.
    expect(await lengths(monthly.locator('.mc-month').nth(0).locator('i'), 'height')).toEqual([100, 0]);
    expect(await lengths(monthly.locator('.mc-month').nth(2).locator('i'), 'height')).toEqual([0, 25]);

    const january = monthly.getByRole('button', { name: 'January 2025: rent 800,00 €, costs 0,00 €.' });
    await january.hover();
    await expect(readout).toHaveText('January 2025: rent 800,00 €, costs 0,00 €.');
    await expect(january).toHaveClass(/on/);
    await page.mouse.move(0, 0);
    await expect(readout).toHaveText('2025: rent 800,00 €, costs 200,00 €. Point at or tap a month.');

    const march = monthly.getByRole('button', { name: 'March 2025: rent 0,00 €, costs 200,00 €.' });
    await march.focus();
    await expect(readout).toHaveText('March 2025: rent 0,00 €, costs 200,00 €.');
    await march.blur();
    await expect(readout).toHaveText('2025: rent 800,00 €, costs 200,00 €. Point at or tap a month.');
  });

  test('works the income statement out from the rent to the cash flow, with no tax in it', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, bought);
    await openInvestment(page);

    const statement = region(page, 'Income statement 2025');
    await expect(statement.locator('.kv')).toHaveText([
      'Rental income800,00 €',
      'Running costs−200,00 €',
      'Net operating income600,00 €',
      'Profit before tax600,00 €',
      'Loan payments−6 300,00 €',
      'Cash flow−5 700,00 €',
      'Loan left at the end of 202574 000,00 €',
    ]);
    const info = await openInfo(page, statement.getByRole('button', { name: 'About Loan payments' }));
    await expect(info).toContainText('interest and repayment together');
  });

  test('gives more key figures: the cash flow a month, the debt coverage, the running costs’ share and the value growth', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, bought);
    await openInvestment(page);

    await expect(region(page, 'More key figures 2025').locator('.kpi')).toHaveText([
      // −5 700 € over the twelve months of 2025.
      'Cash flow a month−475 €',
      // 600 € of net operating income against 6 300 € paid to the bank.
      'Debt service coverage0,1 ×',
      'Running cost ratio25 %',
      'Value growth10 %',
    ]);
  });

  test('lists the costs by kind, the largest first, each a bar against the largest', async ({ page, api }) => {
    api.addApartment(
      { name: 'Flat' },
      {
        costs: [
          { id: 'a', date: '2025-03-01', category: 'repairs', description: '', amount: 200, hasReceipt: false },
          { id: 'b', date: '2025-04-01', category: 'improvement', description: '', amount: 800, hasReceipt: false },
          { id: 'c', date: '2025-05-01', category: 'repairs', description: '', amount: 200, hasReceipt: false },
        ],
      },
    );
    await openInvestment(page);

    const kinds = region(page, 'Costs by kind 2025');
    await expect(kinds.locator('li')).toHaveText(['Basic improvement800,00 €', 'Repairs & upkeep400,00 €']);
    expect(await lengths(kinds.locator('.kind-bar i'), 'width')).toEqual([100, 50]);
  });

  test('compares the cash flow of each year, the year looked at marked', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, bought);
    await openInvestment(page);

    const years = region(page, 'Cash flow by year');
    // 2024: 800 € of rent less seven months at 500 €.
    await expect(years.locator('.pc-labels li')).toHaveText(['2024−2 700 €', '2025−5 700 €']);
    await expect(years.locator('.pc-labels li.now')).toHaveText('2025−5 700 €');
    await expect(years.locator('.pc-col i').first()).toHaveClass(/down/);
    await expect(years.locator('.kv')).toHaveText('In all 2024–2025−8 400,00 €');
  });

  test('sets the value against the loan, with what is yours and the returns on your own money', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, bought);
    await openInvestment(page);

    const value = region(page, 'Value and loan');
    await expect(value.locator('.legend')).toHaveText('Your equity 36 000,00 €Loan 74 000,00 €');
    expect(await value.locator('.equity i.quiet').evaluate((e) => (e as HTMLElement).style.width)).toBe('67.3%');
    await expect(value.locator('.kpi')).toHaveText([
      'Estimated value110 000 €',
      'Loan74 000 €',
      'Loan to value67,3 %',
      // −5 700 € against 22 000 € of own money.
      'Cash-on-cash return−25,9 %',
    ]);
  });

  test('keeps the full account since the purchase further down', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, bought);
    await openInvestment(page);

    const since = region(page, 'Since you bought it');
    await expect(since.locator('.kv')).toHaveText([
      'Debt-free price120 000,00 €',
      'Invested (price and acquisition costs)102 000,00 €',
      'Loan at the purchase−80 000,00 €',
      'Your own money put in22 000,00 €',
      'Profit before tax, in all1 400,00 €',
      'Loan payments, in all−9 800,00 €',
      'Cash flow, in all−8 400,00 €',
      'Change in value10 000,00 €',
      // −8 400 € of cash flow, and 36 000 € of equity now against 22 000 € put in.
      'Total return5 600,00 €',
    ]);

    await expect(page.getByLabel('Loan at the purchase (€)')).toHaveValue('80000');
    await expect(page.getByLabel('Estimated value now (€)')).toHaveValue('110000');
    await expect(page.getByLabel('Share of the company’s loan at purchase (€)')).toHaveValue('20000');
    await expect(page.getByLabel('Monthly payment to the bank (€)')).toHaveValue('500');
    await expect(page.getByLabel('Loan payments in 2025 (€)')).toHaveValue('6300');
    await expect(page.getByLabel('Loan left 31.12.2025 (€)')).toHaveValue('74000');
    await expect(form(page).getByText('Saved', { exact: true })).toBeVisible();
    await expect(save(page)).toBeDisabled();
  });

  test('counts an improvement in full in the year paid, and shows a dash for what it cannot divide by', async ({ page, api }) => {
    api.addApartment(
      { name: 'Flat' },
      {
        rents: [{ month: '2024-06', status: 'paid', amount: 500, receivedDate: '2024-06-02', note: '' }],
        costs: [{ id: 'c1', date: '2025-04-01', category: 'improvement', description: '', amount: 3000, hasReceipt: false }],
      },
    );
    await openInvestment(page);

    await expect(page.getByTestId('profit')).toHaveText('−3 000,00 €');
    await expect(page.getByTestId('profit')).toHaveClass(/neg/);
    // No price and no month logged this year: nothing to divide by.
    await expect(hero(page).locator('.kpi .v')).toHaveText(['0 €', '3 000 €', '—', '—', '0 €', '—']);

    const statement = region(page, 'Income statement 2025');
    await expect(statement).toContainText('Basic improvements and furniture−3 000,00 €');
    await expect(statement).toContainText('Loan payments0,00 €');
    await expect(statement).not.toContainText('Financing charges');
    await expect(statement).not.toContainText('Loan left');

    // No purchase date: the whole year counts for the cash flow a month. No loan, no rent, no value: dashes.
    await expect(region(page, 'More key figures 2025').locator('.kpi .v')).toHaveText(['−250 €', '—', '—', '—']);

    const years = region(page, 'Cash flow by year');
    await expect(years.locator('.pc-labels li')).toHaveText(['2024500 €', '2025−3 000 €']);
    await expect(years.locator('.pc-col i').nth(1)).toHaveClass(/down/);

    const value = region(page, 'Value and loan');
    await expect(value).toContainText('Add the estimated value below to see your equity.');
    await expect(value.locator('.equity')).toHaveCount(0);
    await expect(value.locator('.kpi .v')).toHaveText(['—', '—', '—', '—']);
    const since = region(page, 'Since you bought it');
    await expect(since).not.toContainText('Loan at the purchase');
    await expect(since).not.toContainText('Total return');
    await expect(form(page).getByText('Saved', { exact: true })).toHaveCount(0);
  });

  test('keeps the financing charge apart from the running costs, and loan interest logged before out of it all', async ({ page, api }) => {
    api.addApartment(
      { name: 'Flat' },
      {
        rents: [{ month: '2025-01', status: 'paid', amount: 1000, receivedDate: '2025-01-02', note: '' }],
        costs: [
          { id: 'c1', date: '2025-02-01', category: 'financing_charge', description: '', amount: 150, hasReceipt: false },
          { id: 'c2', date: '2025-02-01', category: 'loan_interest', description: '', amount: 100, hasReceipt: false },
        ],
      },
    );
    await openInvestment(page);

    const statement = region(page, 'Income statement 2025');
    // Net operating income is before the financing charge; the charge comes after it.
    await expect(statement).toContainText('Net operating income1 000,00 €');
    await expect(statement).toContainText('Financing charges−150,00 €');
    await expect(statement).toContainText('Profit before tax850,00 €');
    await expect(region(page, 'Costs by kind 2025').locator('li')).toHaveText(['Financing charge150,00 €']);
  });

  test('shows the empty year plainly for an apartment with nothing logged yet', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' });
    await openInvestment(page);

    await expect(page.getByTestId('profit')).toHaveText('0,00 €');
    await expect(page.getByTestId('cash-flow')).toHaveText('0,00 €');
    // Nothing went out: a plain zero, without a minus.
    await expect(region(page, 'Income statement 2025').locator('.kv')).toHaveText([
      'Rental income0,00 €',
      'Running costs0,00 €',
      'Net operating income0,00 €',
      'Profit before tax0,00 €',
      'Loan payments0,00 €',
      'Cash flow0,00 €',
    ]);
    await expect(region(page, 'Income and costs 2025').locator('.mc-readout')).toHaveText(
      '2025: rent 0,00 €, costs 0,00 €. Point at or tap a month.',
    );
    await expect(region(page, 'Costs by kind 2025')).toContainText('No costs logged this year.');
    await expect(region(page, 'Cash flow by year')).toHaveCount(0);
    await expect(page.getByLabel('Loan at the purchase (€)')).toHaveValue('');
  });

  test.describe('in Swedish', () => {
    test.use({ locale: 'sv-SE' });

    test('opens the sentence about a month with a capital, though Swedish writes the month in lower case', async ({ page, api }) => {
      api.addApartment({ name: 'Flat' }, bought);
      await page.clock.setFixedTime(new Date(`${YEAR}-12-15T12:00:00`));
      await page.goto('/');
      const toggle = page.getByRole('button', { name: 'Meny', exact: true });
      const nav = page.getByRole('navigation', { name: 'Avsnitt' });
      await toggle.or(nav).first().waitFor();
      if (await toggle.isVisible()) await toggle.click();
      await nav.getByRole('button', { name: 'Investering', exact: true }).click();

      const monthly = region(page, 'Intäkter och kostnader 2025');
      await monthly.getByRole('button', { name: /^Januari 2025/ }).focus();
      await expect(monthly.locator('.mc-readout')).toHaveText('Januari 2025: hyra 800,00 €, kostnader 0,00 €.');
    });
  });

  test('saves the loan, the value and the year’s statement, and then only what changed', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' });
    await openInvestment(page);
    await expect(save(page)).toBeDisabled();

    await page.getByLabel('Loan at the purchase (€)').fill('80000');
    await page.getByLabel('Estimated value now (€)').fill('120000');
    await page.getByLabel('Share of the company’s loan at purchase (€)').fill('15000');
    await page.getByLabel('Monthly payment to the bank (€)').fill('650');
    await page.getByLabel('Loan payments in 2025 (€)').fill('7000');
    await page.getByLabel('Loan left 31.12.2025 (€)').fill('77000.5');
    await save(page).click();

    await expect(form(page).getByText('Saved', { exact: true })).toBeVisible();
    expect(api.callsTo('PUT')).toEqual([
      {
        call: `PUT /api/apartments/${apt.id}/investment`,
        body: { loanAmount: 80000, marketValue: 120000, debtShare: 15000, monthlyPayment: 650 },
      },
      { call: `PUT /api/apartments/${apt.id}/investment/loan/2025`, body: { payments: 7000, balance: 77000.5 } },
    ]);
    await expect(region(page, 'Income statement 2025')).toContainText('Loan payments−7 000,00 €');
    await expect(region(page, 'Income statement 2025')).toContainText('Loan left at the end of 202577 000,50 €');
    await expect(region(page, 'Value and loan').locator('.kpi').first()).toHaveText('Estimated value120 000 €');

    api.calls.length = 0;
    await page.getByLabel('Estimated value now (€)').fill('125000');
    await save(page).click();
    await expect(form(page).getByText('Saved', { exact: true })).toBeVisible();
    expect(api.callsTo('PUT')).toEqual([
      {
        call: `PUT /api/apartments/${apt.id}/investment`,
        body: { loanAmount: 80000, marketValue: 125000, debtShare: 15000, monthlyPayment: 650 },
      },
    ]);

    // The year's payments emptied are not given, not zero: the monthly payment counts again, all twelve months.
    api.calls.length = 0;
    await page.getByLabel('Loan payments in 2025 (€)').fill('');
    await save(page).click();
    await expect(form(page).getByText('Saved', { exact: true })).toBeVisible();
    expect(api.callsTo('PUT')).toEqual([
      { call: `PUT /api/apartments/${apt.id}/investment/loan/2025`, body: { payments: null, balance: 77000.5 } },
    ]);
    await expect(region(page, 'Income statement 2025')).toContainText('Loan payments−7 800,00 €');
  });

  test('forgets the loan and the value once every field is emptied', async ({ page, api }) => {
    const apt = api.addApartment(
      { name: 'Flat' },
      {
        myInvestment: { loanAmount: 80000, marketValue: 0, debtShare: 0, monthlyPayment: 0 },
        myLoanYears: [{ year: 2025, payments: 1000, balance: 79000 }],
      },
    );
    await openInvestment(page);
    await expect(page.getByLabel('Estimated value now (€)')).toHaveValue('');
    const value = region(page, 'Value and loan');
    await expect(value.locator('.kpi').nth(1)).toHaveText('Loan79 000 €');

    for (const label of ['Loan at the purchase (€)', 'Loan payments in 2025 (€)', 'Loan left 31.12.2025 (€)']) {
      await page.getByLabel(label).fill('');
    }
    await save(page).click();

    // The loan goes from the page only once both are saved and read back. The button is no sign:
    // it is disabled while saving as well as once there is nothing left to save.
    await expect(value.locator('.kpi').nth(1)).toHaveText('Loan—');
    await expect(region(page, 'Income statement 2025')).not.toContainText('Loan left');
    await expect(save(page)).toBeDisabled();
    await expect(form(page).getByText('Saved', { exact: true })).toHaveCount(0);
    expect(apt.myInvestment).toBeNull();
    expect(apt.myLoanYears).toEqual([]);
  });

  test('keeps each year’s statement to its year, and carries the last balance into a year without one', async ({ page, api }) => {
    api.addApartment(
      { name: 'Flat' },
      {
        myLoanYears: [
          { year: 2024, payments: 1000, balance: 50000 },
          { year: 2026, payments: 500, balance: 49500 },
        ],
      },
    );
    await openInvestment(page);
    await expect(page.getByLabel('Loan payments in 2025 (€)')).toHaveValue('');
    await expect(region(page, 'Income statement 2025')).toContainText('Loan left at the end of 202550 000,00 €');

    // 2024 is offered only because the loan has a statement for it.
    await page.getByLabel('Tax year').selectOption('2024');

    await expect(page.getByLabel('Loan payments in 2024 (€)')).toHaveValue('1000');
    await expect(page.getByLabel('Loan left 31.12.2024 (€)')).toHaveValue('50000');
    await expect(region(page, 'Income statement 2024')).toContainText('Loan payments−1 000,00 €');

    await page.getByLabel('Loan payments in 2024 (€)').fill('1200');
    await page.getByLabel('Tax year').selectOption('2025');
    // Typed but not saved, for another year: gone, not carried over.
    await expect(page.getByLabel('Loan payments in 2025 (€)')).toHaveValue('');

    // A year still to come has its statement, but no months behind it yet.
    await page.getByLabel('Tax year').selectOption('2026');
    await expect(page.getByLabel('Loan payments in 2026 (€)')).toHaveValue('500');
    await expect(region(page, 'Income statement 2026')).toBeVisible();
    await expect(region(page, 'Income and costs 2026')).toHaveCount(0);
  });

  test('says why the loan could not be saved and keeps what was typed', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' });
    await openInvestment(page);
    api.failNext('PUT', /\/investment$/, { status: 503, body: { error: 'Try again shortly' } });

    await page.getByLabel('Loan at the purchase (€)').fill('80000');
    await save(page).click();

    await expect(alert(page)).toHaveText('Try again shortly');
    await expect(page.getByLabel('Loan at the purchase (€)')).toHaveValue('80000');
    await expect(save(page)).toBeEnabled();
    expect(apt.myInvestment).toBeNull();
  });
});
