import { expect, test } from './fixtures';
import { alert, pickYear, section } from './nav';

type Page = import('@playwright/test').Page;
type Locator = import('@playwright/test').Locator;

/** The year the clock is set in, so the page opens on it. */
const YEAR = 2025;

const hero = (page: Page) => page.locator('.hero');
const MONTHLY = 'Monthly payment, interest and repayment together (€)';
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const form = (page: Page) => region(page, 'Your loan and value');
const save = (page: Page) => form(page).getByRole('button', { name: 'Save', exact: true });
const LOAN_Q = 'Do you have a loan for this home?';
const SHARE_Q = 'Did the flat have a share of the company’s loan when you bought it?';
const question = (page: Page, name: string) => form(page).getByRole('radiogroup', { name, exact: true });
const answer = (page: Page, name: string, choice: 'Yes' | 'No') => question(page, name).getByRole('radio', { name: choice, exact: true }).click();
const gaps = (page: Page) => page.getByRole('region', { name: 'Missing information', exact: true });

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
 * months in 2024, twelve in 2025; the balances filled in from the bank's statements. 800 € of rent each year, a
 * 200 € repair in March 2025.
 */
const bought = {
  mySale: { purchaseDate: '2024-06-01', purchasePrice: 100000, saleDate: '', salePrice: 0, saleCosts: 0 },
  acquisitionCosts: [
    { id: 'tt', date: '2024-06-01', kind: 'transfer_tax' as const, description: '', amount: 1500, hasPhoto: false },
    { id: 'fee', date: '2024-06-01', kind: 'purchase_fees' as const, description: '', amount: 500, hasPhoto: false },
  ],
  myInvestment: { loanAmount: 80000, marketValue: 110000, debtShare: 20000, loanMode: 'monthly' as const, monthlyPayment: 500 },
  myLoanYears: [
    { year: 2024, balance: 78000 },
    { year: 2025, balance: 74000 },
  ],
  rents: [
    { month: '2024-07', status: 'paid' as const, amount: 800, receivedDate: '2024-07-02', note: '' },
    { month: '2025-01', status: 'paid' as const, amount: 800, receivedDate: '2025-01-02', note: '' },
  ],
  costs: [{ id: 'c1', date: '2025-03-01', category: 'repairs' as const, description: '', amount: 200, hasReceipt: false }],
};

test.describe('the apartment as your investment', () => {
  test('opens on the key figures before tax: cash flow and profit, then income and costs, and the two yields', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, bought);
    await openInvestment(page);

    // 800 of rent less the 200 € repair; then 12 × 500 € to the bank.
    await expect(page.getByTestId('cash-flow')).toHaveText('−5 400,00 €');
    await expect(page.getByTestId('cash-flow')).toHaveClass(/neg/);
    await expect(page.getByTestId('profit')).toHaveText('600,00 €');
    await expect(page.getByTestId('profit')).not.toHaveClass(/neg/);
    await expect(hero(page).locator('.kpi')).toHaveText([
      'Rental income800 €',
      'Costs200 €',
      // One month let at 800 €, as a year: 9 600 € against 120 000 € debt-free, and with 1 500 € of transfer tax.
      'Gross yield8 %',
      'Net yield7,9 %',
    ]);
    // Income beside costs and gross beside net yield, two across at any width.
    const tops = await hero(page).locator('.kpi').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
    expect(tops[1]).toBe(tops[0]);
    expect(tops[3]).toBe(tops[2]);

    // Every figure explains itself behind an "i", not on the page.
    const info = await openInfo(page, hero(page).getByRole('button', { name: 'About Costs' }));
    await expect(info).toContainText('renovations included. Not your own loan or the tax.');
    await page.keyboard.press('Escape');
    // The profit says what it leaves out, and why the interest is not counted here.
    const profit = await openInfo(page, hero(page).getByRole('button', { name: 'About Profit before tax' }));
    await expect(profit).toContainText('Your own loan and the tax are not in it');
    await expect(profit).toContainText('the bank reports its interest to the Tax Administration');
  });

  test('puts cash flow and profit side by side even on a narrow phone, each figure whole on one line', async ({ page, api }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    // Five-figure amounts both ways: 20 000 € of rent less the 200 € repair, then 12 × 3 000 € to the bank.
    api.addApartment(
      { name: 'Flat' },
      {
        ...bought,
        myInvestment: { ...bought.myInvestment, monthlyPayment: 3000 },
        rents: [{ month: '2025-01', status: 'paid' as const, amount: 20000, receivedDate: '2025-01-02', note: '' }],
      },
    );
    await openInvestment(page);
    await expect(page.getByTestId('cash-flow')).toHaveText('−16 200,00 €');
    await expect(page.getByTestId('profit')).toHaveText('19 800,00 €');

    const figure = (testId: string) =>
      page.getByTestId(testId).evaluate((e) => {
        const r = e.getBoundingClientRect();
        // Where the figure's own text starts and ends, which can run past its box.
        const range = document.createRange();
        range.selectNodeContents(e);
        const text = range.getBoundingClientRect();
        return { top: r.top, left: r.left, right: r.right, textRight: text.right, lines: range.getClientRects().length, height: r.height, size: parseFloat(getComputedStyle(e).fontSize) };
      });
    const cash = await figure('cash-flow');
    const profit = await figure('profit');
    // On one row, cash flow first, the two figures level with each other.
    expect(profit.top).toBe(cash.top);
    expect(profit.left).toBeGreaterThan(cash.right);
    for (const f of [cash, profit]) {
      // Whole on one line (line height 1), and not running out of its column.
      expect(f.height).toBeLessThan(f.size * 1.5);
      expect(f.textRight).toBeLessThanOrEqual(f.right + 0.5);
    }
    // Nothing pushes the page sideways.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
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
      expect(await top('Lånesaldo 31.12.2025 (€)')).toBe(await top('Lån vid köpet (€)'));
      expect(await top('Uppskattat värde nu (€)')).toBe(await top('Andel av bolagslån vid köpet (€)'));
    });
  });

  test.describe('in Finnish on a narrow phone', () => {
    test.use({ locale: 'fi-FI', viewport: { width: 360, height: 800 } });

    test('keeps cash flow and profit level beside each other, though the profit label wraps', async ({ page, api }) => {
      api.addApartment({ name: 'Flat' }, bought);
      await page.clock.setFixedTime(new Date(`${YEAR}-12-15T12:00:00`));
      await page.goto('/');
      await page.getByRole('button', { name: 'Valikko', exact: true }).click();
      await page.getByRole('navigation', { name: 'Osiot', exact: true }).getByRole('button', { name: 'Sijoitus', exact: true }).click();

      const box = (testId: string) => page.getByTestId(testId).evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect);
      // How tall a label's own words are, not its box, which the row stretches to the taller of the two.
      const wordsHeight = (text: string) =>
        hero(page)
          .locator('.label', { hasText: text })
          .evaluate((e) => {
            const range = document.createRange();
            range.selectNodeContents(e.firstChild!);
            return range.getBoundingClientRect().height;
          });
      // "Voitto ennen veroja" takes two lines in half the width; "Kassavirta" takes one.
      expect(await wordsHeight('Voitto ennen veroja')).toBeGreaterThan(1.5 * (await wordsHeight('Kassavirta')));
      const cash = await box('cash-flow');
      const profit = await box('profit');
      expect(profit.left).toBeGreaterThan(cash.right);
      expect(profit.top).toBe(cash.top);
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

  test('draws the rent and the costs month by month, a month picked with a tap and the year again with a second, as on Home', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, bought);
    await openInvestment(page);

    const monthly = region(page, 'Income and costs 2025');
    const chart = monthly.locator('.mc');
    const readout = monthly.getByRole('status');
    await expect(readout).toHaveText('All of 2025 Rental income 800,00 € Costs 200,00 €');
    await expect(monthly.locator('.mc-month')).toHaveCount(12);
    // January's rent is the tallest bar; March's repair a quarter of it.
    expect(await lengths(monthly.locator('.mc-month').nth(0).locator('i'), 'height')).toEqual([100, 0]);
    expect(await lengths(monthly.locator('.mc-month').nth(2).locator('i'), 'height')).toEqual([0, 25]);

    // Pointing at a month picks nothing: only a tap does, as on Home.
    const january = monthly.getByRole('button', { name: 'January 2025: rent 800,00 €, costs 0,00 €' });
    await january.hover();
    await expect(readout).toHaveText('All of 2025 Rental income 800,00 € Costs 200,00 €');
    await expect(chart).not.toHaveClass(/picked/);

    await january.click();
    await expect(january).toHaveAttribute('aria-pressed', 'true');
    await expect(readout).toHaveText('January 2025 Rental income 800,00 € Costs 0,00 €');
    // The picked month keeps its colour and the others step back.
    await expect(chart).toHaveClass(/picked/);
    await expect(january.locator('i').first()).toHaveCSS('opacity', '1');
    await expect(monthly.locator('.mc-month').nth(1).locator('i').first()).toHaveCSS('opacity', '0.35');
    // Moving the pointer away keeps it.
    await page.mouse.move(0, 0);
    await expect(readout).toHaveText('January 2025 Rental income 800,00 € Costs 0,00 €');

    // Another month replaces it: one month at a time.
    const march = monthly.getByRole('button', { name: 'March 2025: rent 0,00 €, costs 200,00 €' });
    await march.click();
    await expect(january).toHaveAttribute('aria-pressed', 'false');
    await expect(march).toHaveAttribute('aria-pressed', 'true');
    await expect(readout).toHaveText('March 2025 Rental income 0,00 € Costs 200,00 €');

    await march.click();
    await expect(march).toHaveAttribute('aria-pressed', 'false');
    await expect(chart).not.toHaveClass(/picked/);
    await expect(readout).toHaveText('All of 2025 Rental income 800,00 € Costs 200,00 €');
  });

  test('goes back to the whole year when another year is looked at, with no month of it picked', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, bought);
    await openInvestment(page);

    await region(page, 'Income and costs 2025').getByRole('button', { name: /^March 2025/ }).click();
    await pickYear(page, 2024);

    const monthly = region(page, 'Income and costs 2024');
    await expect(monthly.getByRole('status')).toHaveText('All of 2024 Rental income 800,00 € Costs 0,00 €');
    await expect(monthly.getByRole('button', { pressed: true })).toHaveCount(0);
  });

  test('works the income statement out from the rent to the cash flow, with no tax in it', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, bought);
    await openInvestment(page);

    const statement = region(page, 'Income statement 2025');
    await expect(statement.locator('.kv')).toHaveText([
      'Rental income800,00 €',
      'Running costs−200,00 €',
      'Profit before tax600,00 €',
      'Loan payments−6 000,00 €',
      'Cash flow−5 400,00 €',
      // Filled in, and said so: nothing else in the statement is.
      'Loan left 31.12.2025, filled in74 000,00 €',
    ]);
    const info = await openInfo(page, statement.getByRole('button', { name: 'About Loan payments' }));
    await expect(info).toContainText('the monthly payment times the months, the month of the purchase counting only for its days from the day you bought, or the interest and repayment you filled in month by month');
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
    await expect(years.locator('.pc-labels li')).toHaveText(['2024−2 700 €', '2025−5 400 €']);
    await expect(years.locator('.pc-labels li.now')).toHaveText('2025−5 400 €');
    await expect(years.locator('.pc-col i').first()).toHaveClass(/down/);
    await expect(years.locator('.kv')).toHaveText('In all 2024–2025−8 100,00 €');
  });

  test('sets the value against the loan, and closes on the return since the purchase in rows that add up', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, bought);
    await openInvestment(page);

    const value = region(page, 'Value and return');
    await expect(value.locator('.legend')).toHaveText('Your equity 36 000,00 €Loan 74 000,00 €');
    expect(await value.locator('.equity i.quiet').evaluate((e) => (e as HTMLElement).style.width)).toBe('67.3%');
    await expect(value.locator('.kpi')).toHaveText([
      'Estimated value110 000 €',
      // Where the figure comes from: the balance filled in, not worked out.
      'Loan74 000 €Balance 31.12.2025, filled in',
      'Loan to value67,3 %',
      // −5 400 € against 22 000 € of own money.
      'Cash-on-cash return−24,5 %',
    ]);
    // −8 100 € on the account, and 36 000 € of equity now for 22 000 € put in.
    await expect(value.locator('.since .kv')).toHaveText([
      'Cash flow since 2024−8 100,00 €',
      'Growth in your equity14 000,00 €',
      'Total return5 900,00 €',
    ]);
    const info = await openInfo(page, value.getByRole('button', { name: 'About Growth in your equity' }));
    await expect(info).toHaveText(
      'Your equity now, 36 000,00 €, less the money you put in yourself, 22 000,00 €: the change in the flat’s value and the loan you have repaid.',
    );
    await page.keyboard.press('Escape');
    const coc = await openInfo(page, value.getByRole('button', { name: 'About Cash-on-cash return' }));
    await expect(coc).toContainText('It is counted on the cash flow, not the profit');
  });

  test('shows the loan and the value as they were saved, and what is worked out from them apart', async ({ page, api }) => {
    api.addApartment({ name: 'Flat' }, bought);
    await openInvestment(page);

    await expect(page.getByLabel('Loan at the purchase (€)')).toHaveValue('80000');
    await expect(page.getByLabel('Estimated value now (€)')).toHaveValue('110000');
    await expect(page.getByLabel('Share of the company’s loan at purchase (€)')).toHaveValue('20000');
    await expect(form(page).getByRole('radio', { name: 'Same every month' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByLabel(MONTHLY)).toHaveValue('500');
    await expect(page.getByLabel('Loan left 31.12.2025 (€)')).toHaveValue('74000');
    // The company's loan share says what it is for, beside its field.
    const share = await openInfo(page, form(page).getByRole('button', { name: 'About the share of the company’s loan' }));
    await expect(share).toContainText('it makes the debt-free price, which the gross and net yield are counted on');
    await expect(share).toContainText('It changes nothing else: not the profit, the cash flow, your loan or the tax.');
    await page.keyboard.press('Escape');
    // Paid the same every month, there is nothing to work out in the form: the statement has the year's payments.
    await expect(form(page).getByRole('group', { name: 'Worked out' })).toHaveCount(0);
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
    await expect(hero(page).locator('.kpi .v')).toHaveText(['0 €', '3 000 €', '—', '—']);

    const statement = region(page, 'Income statement 2025');
    await expect(statement).toContainText('Basic improvements and furniture−3 000,00 €');
    await expect(statement).toContainText('Loan payments0,00 €');
    await expect(statement).not.toContainText('Loan left');

    const years = region(page, 'Cash flow by year');
    await expect(years.locator('.pc-labels li')).toHaveText(['2024500 €', '2025−3 000 €']);
    await expect(years.locator('.pc-col i').nth(1)).toHaveClass(/down/);

    const value = region(page, 'Value and return');
    await expect(value).toContainText('Add the estimated value below to see your equity.');
    await expect(value.locator('.equity')).toHaveCount(0);
    await expect(value.locator('.kpi .v')).toHaveText(['—', '—', '—', '—']);
    // No value: no return since the purchase to speak of.
    await expect(value.locator('.since')).toHaveCount(0);
    await expect(form(page).getByText('Saved', { exact: true })).toHaveCount(0);
  });

  test('counts the financing charge with the running costs, and loan interest logged before not at all', async ({ page, api }) => {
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
    await expect(statement.locator('.kv').nth(1)).toHaveText('Running costs−150,00 €');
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
      'Profit before tax0,00 €',
      'Loan payments0,00 €',
      'Cash flow0,00 €',
    ]);
    await expect(region(page, 'Income and costs 2025').getByRole('status')).toHaveText('All of 2025 Rental income 0,00 € Costs 0,00 €');
    await expect(region(page, 'Costs by kind 2025')).toContainText('No costs logged this year.');
    await expect(region(page, 'Cash flow by year')).toHaveCount(0);
    await expect(question(page, LOAN_Q).getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(page.getByLabel('Loan at the purchase (€)')).toHaveCount(0);
  });

  test.describe('in Swedish', () => {
    test.use({ locale: 'sv-SE' });

    test('names a tapped month in Swedish, in lower case in the legend and with a capital where it opens the button’s name', async ({ page, api }) => {
      api.addApartment({ name: 'Flat' }, bought);
      await page.clock.setFixedTime(new Date(`${YEAR}-12-15T12:00:00`));
      await page.goto('/');
      const toggle = page.getByRole('button', { name: 'Meny', exact: true });
      const nav = page.getByRole('navigation', { name: 'Avsnitt' });
      await toggle.or(nav).first().waitFor();
      if (await toggle.isVisible()) await toggle.click();
      await nav.getByRole('button', { name: 'Investering', exact: true }).click();

      const monthly = region(page, 'Intäkter och kostnader 2025');
      await expect(monthly.getByRole('status')).toHaveText('Hela 2025 Hyresintäkter 800,00 € Kostnader 200,00 €');
      await monthly.getByRole('button', { name: 'Januari 2025: hyra 800,00 €, kostnader 0,00 €', exact: true }).click();
      await expect(monthly.getByRole('status')).toHaveText('januari 2025 Hyresintäkter 800,00 € Kostnader 0,00 €');
    });
  });

  test('saves the loan, the value and the year’s balance, and then only what changed', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' });
    await openInvestment(page);
    await expect(save(page)).toBeDisabled();

    await answer(page, LOAN_Q, 'Yes');
    await answer(page, SHARE_Q, 'Yes');
    await page.getByLabel('Loan at the purchase (€)').fill('80000');
    await page.getByLabel('Estimated value now (€)').fill('120000');
    await page.getByLabel('Share of the company’s loan at purchase (€)').fill('15000');
    await page.getByLabel(MONTHLY).fill('650');
    await page.getByLabel('Loan left 31.12.2025 (€)').fill('77000.5');
    await save(page).click();

    await expect(form(page).getByText('Saved', { exact: true })).toBeVisible();
    expect(api.callsTo('PUT')).toEqual([
      {
        call: `PUT /api/apartments/${apt.id}/investment`,
        body: { hasLoan: true, loanAmount: 80000, marketValue: 120000, hasDebtShare: true, debtShare: 15000, loanMode: 'monthly', monthlyPayment: 650 },
      },
      { call: `PUT /api/apartments/${apt.id}/investment/loan/2025`, body: { balance: 77000.5 } },
    ]);
    const statement = region(page, 'Income statement 2025');
    await expect(statement).toContainText('Loan payments−7 800,00 €');
    // Paid the same every month, the split is not known, and is not guessed.
    await expect(statement).not.toContainText('of which');
    await expect(statement).toContainText('Loan left 31.12.2025, filled in77 000,50 €');
    await expect(region(page, 'Value and return').locator('.kpi').first()).toHaveText('Estimated value120 000 €');

    api.calls.length = 0;
    await page.getByLabel('Estimated value now (€)').fill('125000');
    await save(page).click();
    await expect(form(page).getByText('Saved', { exact: true })).toBeVisible();
    expect(api.callsTo('PUT')).toEqual([
      {
        call: `PUT /api/apartments/${apt.id}/investment`,
        body: { hasLoan: true, loanAmount: 80000, marketValue: 125000, hasDebtShare: true, debtShare: 15000, loanMode: 'monthly', monthlyPayment: 650 },
      },
    ]);

    // The balance emptied is not given, not zero.
    api.calls.length = 0;
    await page.getByLabel('Loan left 31.12.2025 (€)').fill('');
    await save(page).click();
    await expect(form(page).getByText('Saved', { exact: true })).toBeVisible();
    expect(api.callsTo('PUT')).toEqual([{ call: `PUT /api/apartments/${apt.id}/investment/loan/2025`, body: { balance: null } }]);
    await expect(statement).not.toContainText('Loan left');
  });

  test('fills the interest and the repayment in month by month, and works the year out from them as they are typed', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' });
    await openInvestment(page);

    await answer(page, LOAN_Q, 'Yes');
    await form(page).getByRole('radio', { name: 'Interest and repayment per month' }).click();
    await expect(page.getByLabel(MONTHLY)).toHaveCount(0);
    // No purchase date: every month of the year, to December.
    await expect(form(page).locator('.lm-month')).toHaveText(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
    await page.getByLabel('Interest January 2025 (€)').fill('210');
    await page.getByLabel('Repayment January 2025 (€)').fill('400');
    await page.getByLabel('Interest February 2025 (€)').fill('205.5');

    // Worked out as it is typed, before anything is saved, apart from the fields and not one of them.
    const computed = form(page).getByRole('group', { name: 'Worked out' });
    await expect(computed.locator('.kv')).toHaveText(['Interest 2025415,50 €', 'Repayment 2025400,00 €', 'Loan payments 2025815,50 €']);
    await expect(computed.getByRole('spinbutton')).toHaveCount(0);
    await save(page).click();

    await expect(form(page).getByText('Saved', { exact: true })).toBeVisible();
    const months = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, interest: 0, amortization: 0 }));
    months[0] = { month: 1, interest: 210, amortization: 400 };
    months[1] = { month: 2, interest: 205.5, amortization: 0 };
    expect(api.callsTo('PUT')).toEqual([
      {
        call: `PUT /api/apartments/${apt.id}/investment`,
        body: { hasLoan: true, loanAmount: 0, marketValue: 0, hasDebtShare: null, debtShare: 0, loanMode: 'split', monthlyPayment: 0 },
      },
      { call: `PUT /api/apartments/${apt.id}/investment/loan/2025`, body: { balance: null, months } },
    ]);
    const statement = region(page, 'Income statement 2025');
    await expect(statement).toContainText('Loan payments−815,50 €');
    await expect(statement).toContainText('of which interest−415,50 €');
    await expect(statement).toContainText('of which repayment−400,00 €');

    // A balance alone leaves the months as they were saved.
    api.calls.length = 0;
    await page.getByLabel('Loan left 31.12.2025 (€)').fill('90000');
    await save(page).click();
    await expect(form(page).getByText('Saved', { exact: true })).toBeVisible();
    expect(api.callsTo('PUT')).toEqual([{ call: `PUT /api/apartments/${apt.id}/investment/loan/2025`, body: { balance: 90000 } }]);

    // Back to the same every month: only that is saved, and the months stay for the day the way is changed back.
    api.calls.length = 0;
    await form(page).getByRole('radio', { name: 'Same every month' }).click();
    await expect(computed).toHaveCount(0);
    await page.getByLabel(MONTHLY).fill('650');
    await save(page).click();
    await expect(form(page).getByText('Saved', { exact: true })).toBeVisible();
    expect(api.callsTo('PUT')).toEqual([
      {
        call: `PUT /api/apartments/${apt.id}/investment`,
        body: { hasLoan: true, loanAmount: 0, marketValue: 0, hasDebtShare: null, debtShare: 0, loanMode: 'monthly', monthlyPayment: 650 },
      },
    ]);
    await expect(statement).toContainText('Loan payments−7 800,00 €');
    await expect(statement).not.toContainText('of which');
    await form(page).getByRole('radio', { name: 'Interest and repayment per month' }).click();
    await expect(page.getByLabel('Interest January 2025 (€)')).toHaveValue('210');
  });

  test('offers only the months the loan was paid in, and none in a year to come', async ({ page, api }) => {
    api.addApartment(
      { name: 'Flat' },
      {
        mySale: { purchaseDate: '2025-09-01', purchasePrice: 0, saleDate: '', salePrice: 0, saleCosts: 0 },
        myInvestment: { loanAmount: 50000, marketValue: 0, debtShare: 0, loanMode: 'split', monthlyPayment: 0 },
        myLoanMonths: [{ month: '2025-10', interest: 150, amortization: 300 }],
        myLoanYears: [{ year: 2026, balance: 0 }],
      },
    );
    await openInvestment(page);

    // Bought in September.
    await expect(form(page).locator('.lm-month')).toHaveText(['Sep', 'Oct', 'Nov', 'Dec']);
    await expect(page.getByLabel('Interest October 2025 (€)')).toHaveValue('150');
    await expect(page.getByLabel('Interest November 2025 (€)')).toHaveValue('');
    await expect(region(page, 'Income statement 2025')).toContainText('of which interest−150,00 €');
    // No balance filled in yet: what was borrowed, and said so.
    await expect(region(page, 'Value and return').locator('.kpi').nth(1)).toHaveText('Loan50 000 €At the purchase: no balance filled in yet');

    await pickYear(page, 2026);
    await expect(form(page)).toContainText('No months to fill in for 2026 yet.');
    await expect(form(page).locator('.loan-months')).toHaveCount(0);
    // A balance of zero filled in is a loan paid off, not one missing.
    await expect(region(page, 'Value and return').locator('.kpi').nth(1)).toHaveText('Loan0 €Balance 31.12.2026, filled in');
  });

  test('asks nothing more of a loan answered no, and counts none, whatever was filled in before', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' }, bought);
    await openInvestment(page);
    // A loan filled in before the question was asked is a yes.
    await expect(question(page, LOAN_Q).getByRole('radio', { name: 'Yes', exact: true })).toHaveAttribute('aria-checked', 'true');

    await answer(page, LOAN_Q, 'No');
    for (const label of ['Loan at the purchase (€)', 'Loan left 31.12.2025 (€)', MONTHLY]) {
      await expect(page.getByLabel(label)).toHaveCount(0);
    }
    await expect(form(page).getByRole('radiogroup', { name: 'How do you fill in the loan payments?' })).toHaveCount(0);
    await save(page).click();

    await expect(form(page).getByText('Saved', { exact: true })).toBeVisible();
    // Nothing of the year's loan is sent: with no loan, what is left of it is not counted.
    expect(api.callsTo('PUT')).toEqual([
      {
        call: `PUT /api/apartments/${apt.id}/investment`,
        body: { hasLoan: false, loanAmount: 0, marketValue: 110000, hasDebtShare: true, debtShare: 20000, loanMode: 'monthly', monthlyPayment: 0 },
      },
    ]);
    // The cash flow is the profit: nothing went to the bank, and nothing is owed it.
    await expect(page.getByTestId('cash-flow')).toHaveText('600,00 €');
    const statement = region(page, 'Income statement 2025');
    await expect(statement).toContainText('Loan payments0,00 €');
    await expect(statement).not.toContainText('Loan left');
    await expect(region(page, 'Value and return').locator('.kpi').nth(1)).toHaveText('Loan—');
    await expect(gaps(page)).toHaveCount(0);

    // A yes again asks for the loan afresh.
    await answer(page, LOAN_Q, 'Yes');
    await expect(page.getByLabel('Loan at the purchase (€)')).toHaveValue('');
    await expect(page.getByLabel('Loan at the purchase (€)')).toHaveAccessibleDescription('Missing');
  });

  test('keeps each balance to its year: never carried into a year without one, though what is owed is the latest filled in', async ({ page, api }) => {
    api.addApartment(
      { name: 'Flat' },
      {
        myLoanYears: [
          { year: 2024, balance: 50000 },
          { year: 2026, balance: 49500 },
        ],
      },
    );
    await openInvestment(page);
    await expect(page.getByLabel('Loan left 31.12.2025 (€)')).toHaveValue('');
    await expect(region(page, 'Income statement 2025')).not.toContainText('Loan left');
    await expect(region(page, 'Value and return').locator('.kpi').nth(1)).toHaveText('Loan50 000 €Balance 31.12.2024, filled in');

    // 2024 is offered only because the loan has a balance for it.
    await pickYear(page, 2024);

    await expect(page.getByLabel('Loan left 31.12.2024 (€)')).toHaveValue('50000');
    await expect(region(page, 'Income statement 2024')).toContainText('Loan left 31.12.2024, filled in50 000,00 €');

    await page.getByLabel('Loan left 31.12.2024 (€)').fill('1200');
    page.once('dialog', (d) => void d.accept());
    await pickYear(page, 2025);
    // Typed but not saved, for another year, and left on purpose: gone, not carried over.
    await expect(page.getByLabel('Loan left 31.12.2025 (€)')).toHaveValue('');

    // A year still to come has its balance, but no months behind it yet.
    await pickYear(page, 2026);
    await expect(page.getByLabel('Loan left 31.12.2026 (€)')).toHaveValue('49500');
    await expect(region(page, 'Income statement 2026')).toBeVisible();
    await expect(region(page, 'Income and costs 2026')).toHaveCount(0);
  });

  test('says why the loan could not be saved and keeps what was typed', async ({ page, api }) => {
    const apt = api.addApartment({ name: 'Flat' });
    await openInvestment(page);
    api.failNext('PUT', /\/investment$/, { status: 503, body: { error: 'Try again shortly' } });

    await answer(page, LOAN_Q, 'Yes');
    await page.getByLabel('Loan at the purchase (€)').fill('80000');
    await save(page).click();

    await expect(alert(page)).toHaveText('Try again shortly');
    await expect(page.getByLabel('Loan at the purchase (€)')).toHaveValue('80000');
    await expect(save(page)).toBeEnabled();
    expect(apt.myInvestment).toBeNull();
  });

  test.describe('what is still missing', () => {
    /** Bought in June 2024 for 100 000 €, one month let in 2025 at 800 €: nothing else filled in. */
    const justBought = {
      mySale: bought.mySale,
      rents: [{ month: '2025-01', status: 'paid' as const, amount: 800, receivedDate: '2025-01-02', note: '' }],
    };

    test('opens on the form with a list of what is missing when nothing is filled in, and marks the figures counted without it', async ({ page, api }) => {
      api.addApartment({ name: 'Flat' }, justBought);
      await openInvestment(page);

      await expect(gaps(page)).toContainText('The figures are worked out without it:');
      await expect(gaps(page).getByRole('button')).toHaveText([
        'Whether you have a loan',
        'Whether the flat had a share of the company’s loan',
        'The estimated value',
      ]);
      // The list first, then the form, then the figures.
      await expect(page.locator('main > *').first()).toHaveAttribute('aria-label', 'Missing information');
      await expect(page.locator('main > section').first()).toHaveAttribute('aria-label', 'Your loan and value');

      // Neither question is answered for you, and each says it is missing; no field of a loan until it is.
      for (const name of [LOAN_Q, SHARE_Q]) {
        await expect(question(page, name).getByRole('radio')).toHaveText(['Yes', 'No']);
        await expect(question(page, name).getByRole('radio', { checked: true })).toHaveCount(0);
        await expect(question(page, name)).toHaveAccessibleDescription('Missing');
      }
      await expect(page.getByLabel('Loan at the purchase (€)')).toHaveCount(0);
      await expect(page.getByLabel('Share of the company’s loan at purchase (€)')).toHaveCount(0);
      await expect(page.getByLabel('Estimated value now (€)')).toHaveAccessibleDescription('Missing');

      // Each figure that needs what is missing says what it is counted without.
      await expect(hero(page).locator('.duo .mark')).toHaveText(['Without loan payments']);
      await expect(hero(page).locator('.kpi')).toHaveText([
        'Rental income800 €',
        'Costs0 €',
        'Gross yield9,6 %Without the company’s loan',
        'Net yield9,6 %Without the company’s loan',
      ]);
      await expect(region(page, 'Value and return').locator('.kpi')).toHaveText([
        'Estimated value—',
        'Loan—',
        'Loan to value—Without your loan',
        'Cash-on-cash return0,8 %Without your loan',
      ]);

      // A tap on what is missing goes to it.
      await gaps(page).getByRole('button', { name: 'Whether you have a loan', exact: true }).click();
      await expect(question(page, LOAN_Q).getByRole('radio', { name: 'Yes', exact: true })).toBeFocused();
      await gaps(page).getByRole('button', { name: 'The estimated value', exact: true }).click();
      await expect(page.getByLabel('Estimated value now (€)')).toBeFocused();
    });

    test('asks for the loan and its payments once there is one, lists less as they are typed, and puts the form last once saved', async ({ page, api }) => {
      const apt = api.addApartment({ name: 'Flat' }, justBought);
      await openInvestment(page);

      await answer(page, LOAN_Q, 'Yes');
      await expect(question(page, LOAN_Q)).toHaveAccessibleDescription('');
      // The year is not over: its balance is not on a statement yet, and is not asked for.
      await expect(gaps(page).getByRole('button')).toHaveText([
        'The loan at the purchase',
        'The loan payments in 2025',
        'Whether the flat had a share of the company’s loan',
        'The estimated value',
      ]);
      await expect(page.getByLabel('Loan at the purchase (€)')).toHaveAccessibleDescription('Missing');
      await expect(page.getByLabel('Loan left 31.12.2025 (€)')).toHaveAccessibleDescription('');
      await expect(form(page).getByRole('heading', { name: 'Loan payments 2025 Missing', exact: true })).toBeVisible();

      await gaps(page).getByRole('button', { name: 'The loan payments in 2025', exact: true }).click();
      await expect(page.getByLabel(MONTHLY)).toBeFocused();
      await page.getByLabel(MONTHLY).fill('500');
      await page.getByLabel('Loan at the purchase (€)').fill('80000');
      await expect(page.getByLabel('Loan at the purchase (€)')).toHaveAccessibleDescription('');
      await expect(form(page).getByRole('heading', { name: 'Loan payments 2025', exact: true })).toBeVisible();

      await answer(page, SHARE_Q, 'Yes');
      await expect(gaps(page).getByRole('button')).toHaveText(['The share of the company’s loan', 'The estimated value']);
      await gaps(page).getByRole('button', { name: 'The share of the company’s loan', exact: true }).click();
      await expect(page.getByLabel('Share of the company’s loan at purchase (€)')).toBeFocused();
      await answer(page, SHARE_Q, 'No');
      await expect(page.getByLabel('Share of the company’s loan at purchase (€)')).toHaveCount(0);
      await page.getByLabel('Estimated value now (€)').fill('110000');
      await expect(gaps(page)).toHaveCount(0);
      // Typed but not saved: the figures are still counted without it.
      await expect(hero(page).locator('.duo .mark')).toHaveText(['Without loan payments']);

      await save(page).click();
      await expect(form(page).getByText('Saved', { exact: true })).toBeVisible();
      expect(api.callsTo('PUT')).toEqual([
        {
          call: `PUT /api/apartments/${apt.id}/investment`,
          body: { hasLoan: true, loanAmount: 80000, marketValue: 110000, hasDebtShare: false, debtShare: 0, loanMode: 'monthly', monthlyPayment: 500 },
        },
      ]);
      await expect(page.locator('.mark')).toHaveCount(0);
      await expect(page.getByTestId('cash-flow')).toHaveText('−5 200,00 €');
      // With something saved, the figures open the page again and the form is last.
      await expect(page.locator('main > section').last()).toHaveAttribute('aria-label', 'Your loan and value');
    });

    test('asks for the balance of a year gone by, and the payments of a loan filled in month by month', async ({ page, api }) => {
      api.addApartment(
        { name: 'Flat' },
        { ...bought, myInvestment: { ...bought.myInvestment, loanMode: 'split', monthlyPayment: 0 }, myLoanYears: [{ year: 2025, balance: 74000 }] },
      );
      await openInvestment(page);

      await expect(gaps(page).getByRole('button')).toHaveText(['The loan payments in 2025']);
      await expect(hero(page).locator('.duo .mark')).toHaveText(['Without loan payments']);
      await gaps(page).getByRole('button', { name: 'The loan payments in 2025', exact: true }).click();
      await expect(page.getByLabel('Interest January 2025 (€)')).toBeFocused();

      await pickYear(page, 2024);
      await expect(gaps(page).getByRole('button')).toHaveText(['The loan left on 31.12.2024', 'The loan payments in 2024']);
      await expect(page.getByLabel('Loan left 31.12.2024 (€)')).toHaveAccessibleDescription('Missing');
      await gaps(page).getByRole('button', { name: 'The loan left on 31.12.2024', exact: true }).click();
      await expect(page.getByLabel('Loan left 31.12.2024 (€)')).toBeFocused();
      // Bought in June: the first month of the year to fill in is June.
      await gaps(page).getByRole('button', { name: 'The loan payments in 2024', exact: true }).click();
      await expect(page.getByLabel('Interest June 2024 (€)')).toBeFocused();
    });

    test('a tap on what is missing scrolls to it with its question in view, even where focusing a button does not scroll', async ({
      page,
      api,
    }) => {
      // Safari on an iPhone does not reliably scroll a button it focuses into view, as Chromium does: focusing alone
      // left a person tapping "whether the flat had a share of the company's loan" at the top of the page.
      await page.addInitScript(() => {
        const focus = HTMLElement.prototype.focus;
        HTMLButtonElement.prototype.focus = function (options) {
          focus.call(this, { ...options, preventScroll: true });
        };
      });
      // Something saved, so the form is last, far below the list of what is missing.
      api.addApartment({ name: 'Flat' }, { ...bought, myInvestment: { ...bought.myInvestment, hasLoan: true, debtShare: 0 } });
      await openInvestment(page);
      await expect(page.locator('main > section').last()).toHaveAttribute('aria-label', 'Your loan and value');
      await expect(question(page, SHARE_Q)).not.toBeInViewport();

      await gaps(page).getByRole('button', { name: 'Whether the flat had a share of the company’s loan', exact: true }).click();
      await expect(question(page, SHARE_Q).getByRole('radio', { name: 'Yes', exact: true })).toBeFocused();
      // The question itself, not just its answers, and clear of the bar along the top.
      await expect(form(page).getByText(SHARE_Q, { exact: true })).toBeInViewport({ ratio: 1 });
      await expect(question(page, SHARE_Q)).toBeInViewport({ ratio: 1 });
      const top = await page.locator('.topbar').evaluate((e) => e.getBoundingClientRect().bottom);
      expect((await form(page).getByText(SHARE_Q, { exact: true }).boundingBox())!.y).toBeGreaterThanOrEqual(top);
    });

    test('asks before leaving what was typed and not saved, and keeps it when you stay', async ({ page, api }) => {
      api.addApartment({ name: 'Flat' }, bought);
      await openInvestment(page);
      const value = page.getByLabel('Estimated value now (€)');
      /** Whether leaving the page now would be stopped to ask, as the browser asks on a reload or a closed tab. */
      const asksOnUnload = () =>
        page.evaluate(() => {
          const e = new Event('beforeunload', { cancelable: true });
          window.dispatchEvent(e);
          return e.defaultPrevented;
        });
      expect(await asksOnUnload()).toBe(false);

      await value.fill('120000');
      expect(await asksOnUnload()).toBe(true);

      // Staying: the year and what was typed are kept.
      const asked: string[] = [];
      page.once('dialog', (d) => {
        asked.push(d.message());
        void d.dismiss();
      });
      await pickYear(page, 2024);
      await expect.poll(() => asked).toEqual(['Your loan and value are not saved. Leave without saving?']);
      await expect(region(page, 'Income statement 2025')).toBeVisible();
      await expect(value).toHaveValue('120000');

      page.once('dialog', (d) => void d.dismiss());
      await section(page, 'Tax');
      await expect(value).toHaveValue('120000');

      // Leaving on purpose: gone, and nothing asked once it is.
      page.once('dialog', (d) => void d.accept());
      await section(page, 'Home');
      await expect(form(page)).toHaveCount(0);
      expect(await asksOnUnload()).toBe(false);
      expect(api.callsTo('PUT')).toEqual([]);

      // Once saved, nothing is asked.
      await section(page, 'Investment');
      await value.fill('120000');
      await save(page).click();
      await expect(form(page).getByText('Saved', { exact: true })).toBeVisible();
      expect(await asksOnUnload()).toBe(false);
      page.on('dialog', () => {
        throw new Error('asked to leave a page with everything saved');
      });
      await pickYear(page, 2024);
      await expect(region(page, 'Income statement 2024')).toBeVisible();
    });
  });
});
