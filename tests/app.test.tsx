// @vitest-environment jsdom
import { cleanup, screen, within } from '@testing-library/react';
import { render } from './support/render';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubMatchMedia } from './support/matchMedia';
import RentalApp from '@/components/RentalApp';
import {
  defaultSettings,
  type ApartmentView,
  type CostEntry,
  type PortfolioItem,
  type RentEntry,
} from '@/lib/domain/types';

const m = vi.hoisted(() => ({
  me: vi.fn(),
  portfolio: vi.fn(),
  apartment: vi.fn(),
  createApartment: vi.fn(),
  putRent: vi.fn(),
  createCost: vi.fn(),
  replace: vi.fn(),
}));

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: m.replace, refresh: vi.fn() }) }));
vi.mock('@/lib/client/authClient', () => ({ authClient: () => ({ signOut: vi.fn().mockResolvedValue({}) }) }));
vi.mock('@/lib/client/declaration', () => ({ buildPackage: vi.fn(), buildPdf: vi.fn() }));
vi.mock('@/lib/client/api', () => {
  class ApiError extends Error {
    constructor(
      message: string,
      readonly status: number,
    ) {
      super(message);
    }
  }
  return {
    ApiError,
    api: {
      me: m.me,
      portfolio: m.portfolio,
      apartment: m.apartment,
      createApartment: m.createApartment,
      putRent: m.putRent,
      createCost: m.createCost,
      receiptUrl: (id: string, c: string) => `/r/${id}/${c}`,
    },
    compressImage: vi.fn(),
    download: vi.fn(),
  };
});

/** An exact accessible name, where any space may be one of the non-breaking ones Intl puts in amounts. */
const named = (text: string) => new RegExp('^' + text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s') + '$');

const paid = (month: string, amount = 700): RentEntry => ({
  month,
  status: 'paid',
  amount,
  receivedDate: `${month}-03`,
  note: '',
});

function view(id: string, name: string, over: Partial<ApartmentView> = {}): ApartmentView {
  return {
    id,
    settings: { ...defaultSettings, name, address: `${name} street 1`, purchasePrice: 100000, monthlyRent: 700 },
    rents: ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06'].map((mo) => paid(mo)),
    costs: [],
    owners: [{ userId: 'u1', email: 'me@example.test', sharePct: 100 }],
    invites: [],
    recurring: [],
    checklist: [],
    acquisitionCosts: [],
    mySale: null,
    myPurchaseHasPhoto: false,
    myInvestment: null,
    myLoanYears: [],
    myLoanMonths: [],
    mySharePct: 100,
    ...over,
  };
}

const item = (v: ApartmentView): PortfolioItem => ({
  id: v.id,
  name: v.settings.name,
  address: v.settings.address,
  mySharePct: v.mySharePct,
  ownerCount: v.owners.length,
});

function serve(views: ApartmentView[], { name = 'Maija Meikäläinen', emailVerified = true } = {}) {
  m.me.mockResolvedValue({ userId: 'u1', name, email: 'me@example.test', emailVerified });
  m.portfolio.mockResolvedValue({ apartments: views.map(item), emailVerified });
  m.apartment.mockImplementation(async (id: string) => views.find((v) => v.id === id));
}

const user = () => userEvent.setup();

/** The year picker in the top bar, and the years its list offers once opened. */
const yearPicker = () => screen.getByRole('combobox', { name: 'Tax year' });
async function yearsOffered() {
  await user().click(yearPicker());
  const years = within(screen.getByRole('listbox', { name: 'Tax year' }))
    .getAllByRole('option')
    .map((o) => o.textContent);
  await user().click(yearPicker());
  return years;
}
async function pickYear(year: string) {
  await user().click(yearPicker());
  await user().click(within(screen.getByRole('listbox', { name: 'Tax year' })).getByRole('option', { name: year }));
}

/** Rent and Costs share the "Rent & costs" tab: open it, then pick one with its switch. */
async function openLedger(which: 'Rent' | 'Costs') {
  await user().click(await screen.findByRole('button', { name: 'Rent & costs' }));
  await user().click(
    within(screen.getByRole('radiogroup', { name: 'Rent or costs' })).getByRole('radio', { name: which }),
  );
}

beforeEach(() => {
  stubMatchMedia();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-06-15T12:00:00'));
  localStorage.clear();
  Object.values(m).forEach((f) => f.mockReset());
});

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  vi.useRealTimers();
});

describe('first run', () => {
  it('welcomes someone with no apartments and creates their first one from a single field', async () => {
    const created = view('a1', 'Flat 1');
    serve([]);
    m.createApartment.mockImplementation(async () => {
      serve([created]);
      return { id: 'a1' };
    });
    render(<RentalApp />);

    await screen.findByRole('heading', { name: 'Add your first apartment' });
    await user().type(screen.getByLabelText('Apartment name'), 'Flat 1');
    await user().click(screen.getByRole('button', { name: 'Add apartment' }));

    expect(m.createApartment).toHaveBeenCalledWith({ name: 'Flat 1' });
    expect(await screen.findByRole('heading', { name: 'Flat 1' })).toBeTruthy();
  });

  it('does not offer to add an apartment without a name', async () => {
    serve([]);
    render(<RentalApp />);
    await screen.findByRole('heading', { name: 'Add your first apartment' });
    expect((screen.getByRole('button', { name: 'Add apartment' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('moving between apartments', () => {
  const toPortfolio = async () => user().click(await screen.findByRole('button', { name: 'All apartments' }));

  it('names the apartment at the top and goes back to the portfolio from it', async () => {
    serve([view('a1', 'Alpha'), view('a2', 'Beta')]);
    render(<RentalApp />);
    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeTruthy();

    await toPortfolio();
    expect(screen.queryByRole('heading', { name: 'Alpha' })).toBeNull();
    expect(screen.getByRole('button', { name: /^Alpha/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Beta/ })).toBeTruthy();
    // No page of the apartment is current while looking at the list of all of them.
    expect(screen.queryByRole('button', { name: 'Home' })!.getAttribute('aria-current')).toBeNull();
    expect(screen.getByRole('button', { name: 'All apartments' }).getAttribute('aria-current')).toBe('page');
  });

  it('opens another apartment at its Home from the portfolio', async () => {
    serve([view('a1', 'Alpha'), view('a2', 'Beta', { rents: [paid('2026-01', 1234)] })]);
    render(<RentalApp />);
    await openLedger('Costs');
    await toPortfolio();
    await user().click(screen.getByRole('button', { name: /^Beta/ }));

    expect(screen.getByRole('heading', { name: 'Beta' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Home' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByTestId('net-income').textContent).toMatch(/1\s?234,00/);
  });

  it('adds an apartment only from the portfolio, and opens it', async () => {
    const created = view('a2', 'Beta');
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await screen.findByRole('heading', { name: 'Alpha' });
    expect(screen.queryByRole('button', { name: 'New apartment' })).toBeNull();

    await toPortfolio();
    m.createApartment.mockImplementation(async () => {
      serve([view('a1', 'Alpha'), created]);
      return { id: 'a2' };
    });
    await user().click(screen.getByRole('button', { name: 'New apartment' }));
    await user().type(screen.getByLabelText('Apartment name'), 'Beta');
    await user().click(screen.getByRole('button', { name: 'Add apartment' }));

    expect(m.createApartment).toHaveBeenCalledWith({ name: 'Beta' });
    expect(await screen.findByRole('heading', { name: 'Beta' })).toBeTruthy();
  });

  it('adds up your share of every apartment in the portfolio, with the account one tap away', async () => {
    serve([view('a1', 'Alpha'), view('a2', 'Beta', { rents: [paid('2026-01', 300)] })]);
    render(<RentalApp />);
    await toPortfolio();

    // 6 × 700 + 300 rent, nothing deducted
    expect(await screen.findByTestId('net-income')).toBeTruthy();
    expect(screen.getByTestId('net-income').textContent).toMatch(/4\s?500,00/);

    await user().click(screen.getByRole('button', { name: 'Account settings' }));
    expect(screen.getByRole('heading', { name: 'Account settings' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Account' })).toBeTruthy();
  });

  it('lists only the current year while nothing is logged for an earlier one', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await screen.findByRole('heading', { name: 'Alpha' });
    expect(await yearsOffered()).toEqual(['2026']);
  });

  it('changes the tax year from a quiet list of the years that have data', async () => {
    serve([view('a1', 'Alpha', { rents: [paid('2025-11'), ...view('a1', 'Alpha').rents] })]);
    render(<RentalApp />);
    await screen.findByRole('heading', { name: 'Alpha' });
    expect(await yearsOffered()).toEqual(['2026', '2025']);
    expect(yearPicker().textContent).toBe('2026');

    await pickYear('2025');
    expect(yearPicker().textContent).toBe('2025');
    expect(screen.getByTestId('net-income').textContent).toMatch(/700,00/);
  });
});

describe('a co-owned apartment', () => {
  const shared = () =>
    view('a1', 'Alpha', {
      mySharePct: 50,
      owners: [
        { userId: 'u1', email: 'me@example.test', sharePct: 50 },
        { userId: 'u2', email: 'bob@example.test', sharePct: 50 },
      ],
    });

  it('shows your share first and the whole apartment on request', async () => {
    serve([shared()]);
    render(<RentalApp />);
    await screen.findByRole('heading', { name: 'Alpha' });
    // 6 × 700 = 4 200 for the apartment, half of it is mine
    expect(screen.getByTestId('net-income').textContent).toMatch(/2\s?100,00/);

    // The switch is there twice: above the figures for phones and in the top bar for desktops (CSS shows one).
    // Either one switches the figures, and the other follows it.
    const onPage = within(screen.getByRole('main'));
    const inTopBar = within(screen.getByRole('banner'));
    await user().click(onPage.getByRole('radio', { name: 'Whole apartment' }));
    expect(screen.getByTestId('net-income').textContent).toMatch(/4\s?200,00/);
    expect(inTopBar.getByRole('radio', { name: 'Whole apartment' }).getAttribute('aria-checked')).toBe('true');

    await user().click(inTopBar.getByRole('radio', { name: /Your share/ }));
    expect(screen.getByTestId('net-income').textContent).toMatch(/2\s?100,00/);
    expect(onPage.getByRole('radio', { name: /Your share/ }).getAttribute('aria-checked')).toBe('true');
  });

  it('has no share toggle when you own all of it', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await screen.findByRole('heading', { name: 'Alpha' });
    expect(screen.queryByRole('radio', { name: 'Whole apartment' })).toBeNull();
  });
});

describe('the rent log', () => {
  it('logs the running month in two taps using the usual rent and today’s date', async () => {
    serve([view('a1', 'Alpha', { rents: [] })]);
    m.putRent.mockResolvedValue({});
    render(<RentalApp />);
    await openLedger('Rent');

    await user().click(screen.getByRole('button', { name: /^Jun/ }));
    const sheet = screen.getByRole('dialog', { name: 'June 2026' });
    expect((within(sheet).getByLabelText('Amount received (€)') as HTMLInputElement).value).toBe('700');
    await user().click(within(sheet).getByRole('button', { name: 'Save' }));

    expect(m.putRent).toHaveBeenCalledWith('a1', '2026-06', {
      status: 'paid',
      amount: 700,
      receivedDate: '2026-06-15',
      note: '',
    });
  });

  it('dates a month that is already over within that month, not today', async () => {
    serve([view('a1', 'Alpha', { rents: [] })]);
    m.putRent.mockResolvedValue({});
    render(<RentalApp />);
    await openLedger('Rent');

    await user().click(screen.getByRole('button', { name: /^Mar/ }));
    await user().click(within(screen.getByRole('dialog', { name: 'March 2026' })).getByRole('button', { name: 'Save' }));

    expect(m.putRent).toHaveBeenCalledWith('a1', '2026-03', {
      status: 'paid',
      amount: 700,
      receivedDate: '2026-03-01',
      note: '',
    });
  });

  it('keeps the explanation behind an info icon instead of printing it', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await openLedger('Rent');

    expect(screen.queryByText(/taxed in the year/i)).toBeNull();
    await user().click(screen.getByRole('button', { name: 'About rent timing' }));
    expect(screen.getByRole('note').textContent).toMatch(/taxed in the year/i);
  });
});

describe('costs', () => {
  it('adds a cost by typing an amount and picking a category', async () => {
    serve([view('a1', 'Alpha')]);
    m.createCost.mockResolvedValue({ id: 'c1' });
    render(<RentalApp />);
    await openLedger('Costs');
    await user().click(screen.getByRole('button', { name: 'Add cost' }));

    const sheet = screen.getByRole('dialog', { name: 'Add cost' });
    await user().type(within(sheet).getByLabelText('Amount (€)'), '45.5');
    await user().selectOptions(
      within(sheet).getByRole('combobox', { name: 'Category' }),
      within(sheet).getByRole('option', { name: 'Repairs & upkeep' }),
    );
    await user().click(within(sheet).getByRole('button', { name: 'Save' }));

    expect(m.createCost).toHaveBeenCalledWith('a1', {
      date: '2026-06-15',
      category: 'repairs',
      description: '',
      spreadYears: 10,
      amount: 45.5,
    });
  });

  it('cannot be saved without an amount', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await openLedger('Costs');
    await user().click(screen.getByRole('button', { name: 'Add cost' }));
    const sheet = screen.getByRole('dialog', { name: 'Add cost' });
    expect((within(sheet).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('explains through an info icon why the financing charge is not deductible', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await openLedger('Costs');
    await user().click(screen.getByRole('button', { name: 'Add cost' }));
    const sheet = screen.getByRole('dialog', { name: 'Add cost' });

    expect(within(sheet).queryByRole('button', { name: 'About not deductible' })).toBeNull();
    await user().selectOptions(within(sheet).getByRole('combobox', { name: 'Category' }), 'Financing charge');
    await user().click(within(sheet).getByRole('button', { name: 'About not deductible' }));
    expect(screen.getByRole('note').textContent).toMatch(/acquisition cost/);
  });

  it('shows a logged cost in the list with its date, category and amount', async () => {
    const cost: CostEntry = {
      id: 'c1',
      date: '2026-03-12',
      category: 'insurance',
      description: 'Home insurance',
      amount: 89,
      hasReceipt: false,
    };
    serve([view('a1', 'Alpha', { costs: [cost] })]);
    render(<RentalApp />);
    await openLedger('Costs');

    const row = screen.getByRole('button', { name: /Home insurance/ });
    expect(row.textContent).toContain('12 Mar');
    expect(row.textContent).toContain('Insurance');
    expect(row.textContent).toMatch(/89,00/);
  });
});

describe('the tax page', () => {
  it('has no declaration-name item to fix, because the name comes from the account', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await user().click(await screen.findByRole('button', { name: 'Tax' }));

    expect(screen.queryByText(/name (on|for) the declaration/i)).toBeNull();
  });

  it('shows every checklist item, ticked when fine', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await user().click(await screen.findByRole('button', { name: 'Tax' }));
    expect(screen.getByText('Every month logged')).toBeTruthy();
  });

  it('lists the Finnish form term behind an info icon on each expense line', async () => {
    const cost: CostEntry = {
      id: 'c1',
      date: '2026-03-12',
      category: 'maintenance_charge',
      description: '',
      amount: 200,
      hasReceipt: true,
    };
    serve([view('a1', 'Alpha', { costs: [cost] })]);
    render(<RentalApp />);
    await user().click(await screen.findByRole('button', { name: 'Tax' }));
    await user().click(screen.getByRole('button', { name: 'About Maintenance charge' }));
    expect(screen.getByRole('note').textContent).toMatch(/Hoitovastike/);
  });
});

describe('the home screen', () => {
  it('tells you what still needs doing and takes you there', async () => {
    serve([view('a1', 'Alpha', { rents: [paid('2026-01')] })]);
    render(<RentalApp />);
    await user().click(await screen.findByRole('button', { name: /5 months not logged yet/ }));
    // …and lands on the rent log, with the months still waiting to be logged
    expect(screen.getByRole('button', { name: /^Feb/ }).className).toContain('todo-m');
    expect(screen.getByRole('button', { name: 'Rent & costs' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('radio', { name: 'Rent' }).getAttribute('aria-checked')).toBe('true');
  });

  it('lists recent activity with readable months and no fake income for an unpaid month', async () => {
    const unpaid: RentEntry = { month: '2026-06', status: 'unpaid', amount: 0, receivedDate: '', note: '' };
    serve([view('a1', 'Alpha', { rents: [paid('2026-05'), unpaid] })]);
    render(<RentalApp />);

    const may = await screen.findByRole('button', { name: /Rent May 2026/ });
    expect(may.textContent).toMatch(/\+\s?700,00/);
    const jun = screen.getByRole('button', { name: /Unpaid June 2026/ });
    expect(jun.textContent).not.toMatch(/\+|0,00/);
  });

  it('shows a month’s rent and costs when its bars are tapped, and the whole year’s again on a second tap', async () => {
    const insurance: CostEntry = {
      id: 'c1',
      date: '2026-03-12',
      category: 'insurance',
      description: 'Home insurance',
      amount: 89.5,
      hasReceipt: false,
    };
    serve([view('a1', 'Alpha', { costs: [insurance] })]);
    render(<RentalApp />);

    const chart = await screen.findByRole('group', { name: named('Rent received 4 200,00 € and costs 89,50 € in 2026, by month') });
    const readout = within(chart.parentElement!).getByRole('status');
    const said = () => readout.textContent!.replace(/\s+/g, ' ');
    expect(said()).toBe('All of 2026 Rent 4 200,00 € Costs 89,50 €');

    const march = within(chart).getByRole('button', { name: named('March 2026: rent 700,00 €, costs 89,50 €') });
    expect(march.getAttribute('aria-pressed')).toBe('false');
    await user().click(march);
    expect(march.getAttribute('aria-pressed')).toBe('true');
    expect(said()).toBe('March 2026 Rent 700,00 € Costs 89,50 €');

    // Another month replaces it: one month at a time.
    const july = within(chart).getByRole('button', { name: named('July 2026: rent 0,00 €, costs 0,00 €') });
    await user().click(july);
    expect(march.getAttribute('aria-pressed')).toBe('false');
    expect(said()).toBe('July 2026 Rent 0,00 € Costs 0,00 €');

    await user().click(july);
    expect(july.getAttribute('aria-pressed')).toBe('false');
    expect(said()).toBe('All of 2026 Rent 4 200,00 € Costs 89,50 €');
  });

  it('lists the apartment’s seven places, then the portfolio and the account, with history inside Tax rather than a place of its own', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    const nav = await screen.findByRole('navigation', { name: 'Sections' });
    expect(
      within(nav)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Home', 'Rent & costs', 'Tax', 'Investment', 'Sale', 'Checklist', 'Settings', 'All apartments', 'Account settings']);
  });

  it('shows at most three to-do items and counts the rest, leading to the Tax checklist', async () => {
    serve([
      view('a1', 'Alpha', {
        settings: { ...defaultSettings, name: 'Alpha', purchasePrice: 0, propertyType: 'property', useDepreciation: true },
        rents: [paid('2026-01'), { month: '2026-02', status: 'unpaid', amount: 0, receivedDate: '', note: '' }],
        invites: [{ id: 'i1', email: 'x@example.test', sharePct: 10 }],
      }),
    ]);
    render(<RentalApp />);

    // Four things are wrong (price, months, unpaid, invite): three are listed.
    await screen.findByRole('button', { name: /4 months not logged yet/ });
    expect(document.querySelectorAll('.todo .dot')).toHaveLength(3);
    await user().click(screen.getByRole('button', { name: '1 more to check' }));
    expect(screen.getByRole('button', { name: 'Tax' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('heading', { name: 'Before you file' })).toBeTruthy();
  });

  it('offers the declaration from Home once the year is over and nothing is left to fix', async () => {
    vi.setSystemTime(new Date('2027-01-10T12:00:00'));
    const months = Array.from({ length: 12 }, (_, i) => paid(`2026-${String(i + 1).padStart(2, '0')}`));
    serve([view('a1', 'Alpha', { rents: months })]);
    render(<RentalApp />);

    await screen.findByRole('combobox', { name: 'Tax year' });
    await pickYear('2026');
    expect(screen.getByText('Ready for the 2026 declaration')).toBeTruthy();
    await user().click(screen.getByRole('button', { name: 'Prepare the 2026 declaration' }));
    expect(screen.getByRole('heading', { name: 'Before you file' })).toBeTruthy();
  });

  it('holds back the declaration from Home while its year is still running, even with nothing left to fix', async () => {
    const months = Array.from({ length: 12 }, (_, i) => paid(`2026-${String(i + 1).padStart(2, '0')}`));
    serve([view('a1', 'Alpha', { rents: months })]);
    render(<RentalApp />);

    await screen.findByRole('group', { name: /in 2026, by month/ });
    expect(screen.queryByRole('heading', { name: 'To do' })).toBeNull();
    expect(screen.queryByText('Ready for the 2026 declaration')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Prepare the 2026 declaration' })).toBeNull();
  });

  it('keeps Home to a hero and a way to start while nothing is logged this year', async () => {
    serve([view('a1', 'Alpha', { rents: [] })]);
    render(<RentalApp />);

    await screen.findByText('Nothing logged yet.');
    expect(screen.queryByRole('img', { name: /by month/ })).toBeNull();
    expect(screen.queryByText('Occupancy')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Prepare the 2026 declaration' })).toBeNull();
  });

  it('marks the active section in the bottom navigation', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    const nav = await screen.findByRole('navigation', { name: 'Sections' });
    expect(within(nav).getByRole('button', { name: 'Home' }).getAttribute('aria-current')).toBe('page');
    await user().click(within(nav).getByRole('button', { name: 'Rent & costs' }));
    expect(within(nav).getByRole('button', { name: 'Rent & costs' }).getAttribute('aria-current')).toBe('page');
    expect(within(nav).getByRole('button', { name: 'Home' }).getAttribute('aria-current')).toBeNull();
  });

  it('nudges an unverified email address toward verification', async () => {
    serve([view('a1', 'Alpha')], { emailVerified: false });
    render(<RentalApp />);
    const link = await screen.findByRole('link', { name: /Verify your email/ });
    expect(link.getAttribute('href')).toBe('/sign-in?verify=me%40example.test');
  });
});

describe('settings', () => {
  it('opens from the navigation and leaves through it', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await user().click(await screen.findByRole('button', { name: 'Settings' }));
    expect(await screen.findByRole('heading', { name: 'Apartment settings' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Settings' }).getAttribute('aria-current')).toBe('page');

    await user().click(screen.getByRole('button', { name: 'Home' }));
    expect(screen.getByRole('button', { name: 'Home' }).getAttribute('aria-current')).toBe('page');
  });

  it('only offers to save once something has changed', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await user().click(await screen.findByRole('button', { name: 'Settings' }));
    await user().click(await screen.findByRole('button', { name: /^Property details/ }));
    await screen.findByRole('heading', { name: 'Property details' });
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();

    await user().type(screen.getByLabelText('Address'), 'x');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
  });
});

describe('the navigation drawer', () => {
  const toggle = () => screen.getByRole('button', { name: 'Menu' });
  const isOpen = () => toggle().getAttribute('aria-expanded') === 'true';
  const nav = () => document.querySelector('nav.nav')!;

  it('opens from the menu button and closes with Escape, handing focus back', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await screen.findByRole('heading', { name: 'Alpha' });
    expect(isOpen()).toBe(false);
    expect(nav().getAttribute('data-open')).toBe('false');

    await user().click(toggle());
    expect(isOpen()).toBe(true);
    expect(nav().getAttribute('data-open')).toBe('true');
    expect(document.activeElement).toBe(within(nav() as HTMLElement).getByRole('button', { name: 'Home' }));

    await user().keyboard('{Escape}');
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(toggle());
  });

  it('closes when the page behind it is tapped', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await screen.findByRole('heading', { name: 'Alpha' });
    await user().click(toggle());
    await user().click(document.querySelector('.scrim')!);

    expect(isOpen()).toBe(false);
    expect(document.querySelector('.scrim')).toBeNull();
  });

  it('closes after a place is picked, and shows that place as the current one', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await screen.findByRole('heading', { name: 'Alpha' });
    await user().click(toggle());
    await user().click(screen.getByRole('button', { name: 'Tax' }));

    expect(isOpen()).toBe(false);
    expect(screen.getByRole('button', { name: 'Tax' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByText(/Taxable rental income 2026/)).toBeTruthy();
  });

  it('keeps Tab inside the open drawer, wrapping at both ends', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await screen.findByRole('heading', { name: 'Alpha' });
    await user().click(toggle());
    const buttons = within(nav() as HTMLElement).getAllByRole('button');

    await user().keyboard('{Shift>}{Tab}{/Shift}');
    expect(document.activeElement).toBe(buttons[buttons.length - 1]);
    await user().keyboard('{Tab}');
    expect(document.activeElement).toBe(buttons[0]);
    await user().keyboard('{Tab}');
    expect(document.activeElement).toBe(buttons[1]);
  });

  it('names the apartment above its places, and leaves the account below a divider', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await screen.findByRole('heading', { name: 'Alpha' });

    expect(nav().querySelector('.nav-group')!.textContent).toBe('Alpha');
    const order = [...nav().children].map((c) => c.getAttribute('role') ?? c.textContent);
    expect(order.indexOf('separator')).toBeGreaterThan(order.indexOf('Settings'));
    expect(order.indexOf('separator')).toBeLessThan(order.indexOf('Account settings'));
  });

  it('offers only the account before there is an apartment', async () => {
    serve([]);
    render(<RentalApp />);
    await screen.findByRole('heading', { name: 'Add your first apartment' });

    expect(
      within(nav() as HTMLElement)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Account settings']);
    await user().click(toggle());
    await user().click(screen.getByRole('button', { name: 'Account settings' }));
    expect(screen.getByRole('heading', { name: 'Account settings' })).toBeTruthy();
    expect(screen.queryByLabelText('Tax year')).toBeNull();
  });
});

describe('account settings and apartment settings', () => {
  it('keep to their own pages: you on one, the apartment on the other', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await user().click(await screen.findByRole('button', { name: 'Account settings' }));

    expect(screen.getByRole('heading', { name: 'Account settings' })).toBeTruthy();
    expect(screen.getByText('me@example.test')).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'English' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Owners/ })).toBeNull();

    await user().click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('heading', { name: 'Apartment settings' })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Owners/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Sign out' })).toBeNull();
  });

  it('shows no tax year on either settings page, since neither has figures', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await user().click(await screen.findByRole('button', { name: 'Account settings' }));
    expect(screen.queryByLabelText('Tax year')).toBeNull();
    await user().click(screen.getByRole('button', { name: 'Settings' }));
    expect(screen.queryByLabelText('Tax year')).toBeNull();
    await user().click(screen.getByRole('button', { name: 'Home' }));
    expect(screen.getByLabelText('Tax year')).toBeTruthy();
  });
});

describe('settings topics', () => {
  const coOwned = () =>
    view('a1', 'Alpha', {
      owners: [
        { userId: 'u1', email: 'me@example.test', sharePct: 60 },
        { userId: 'u2', email: 'bob@example.test', sharePct: 40 },
      ],
      mySharePct: 60,
      settings: {
        ...defaultSettings,
        name: 'Alpha',
        address: 'Alpha street 1',
        useDepreciation: true,
        depreciationRate: 2.5,
        propertyType: 'property',
      },
    });

  it('lists the topics with a one-line summary of each', async () => {
    serve([coOwned()]);
    render(<RentalApp />);
    await user().click(await screen.findByRole('button', { name: 'Settings' }));

    expect(screen.getByRole('button', { name: /^Owners.*2 owners, you own 60 %/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Property details.*Alpha street 1/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Advanced.*Property of my own, Building depreciation 2.5 %/ })).toBeTruthy();
  });

  it('keeps the uncommon choices off the details page, behind Advanced', async () => {
    serve([view('a1', 'Alpha')]);
    render(<RentalApp />);
    await user().click(await screen.findByRole('button', { name: 'Settings' }));
    expect(screen.getByRole('button', { name: /^Advanced.*Standard: a whole apartment in a housing company/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Building depreciation/ })).toBeNull();

    await user().click(screen.getByRole('button', { name: /^Property details/ }));
    expect(screen.getByLabelText('Address')).toBeTruthy();
    expect(screen.getByLabelText('Usual monthly rent (€)')).toBeTruthy();
    expect(screen.queryByRole('radiogroup', { name: 'Kind of property' })).toBeNull();
    expect(screen.queryByLabelText('Share of the home that is let (%)')).toBeNull();
    expect(screen.queryByRole('radiogroup', { name: 'Furniture' })).toBeNull();
    // What a flat in a housing company never needs: the purchase is for the yield and a property's depreciation.
    expect(screen.queryByLabelText('Purchase price (€)')).toBeNull();
    expect(screen.queryByLabelText('Purchase date')).toBeNull();

    await user().click(screen.getByRole('button', { name: 'Back to settings' }));
    await user().click(screen.getByRole('button', { name: /^Advanced/ }));
    expect(screen.getByLabelText('Purchase price (€)')).toBeTruthy();
    expect(screen.getByLabelText('Purchase date')).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Kind of property' })).toBeTruthy();
    expect(screen.getByLabelText('Share of the home that is let (%)')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Building depreciation' })).toBeTruthy();
  });

  it('opens one topic at a time and goes back to the list', async () => {
    serve([coOwned()]);
    render(<RentalApp />);
    await user().click(await screen.findByRole('button', { name: 'Settings' }));
    await user().click(screen.getByRole('button', { name: /^Owners/ }));

    expect(screen.getByRole('heading', { name: 'Owners' })).toBeTruthy();
    expect(screen.getByText('bob@example.test')).toBeTruthy();
    expect(screen.queryByLabelText('Address')).toBeNull();

    await user().click(screen.getByRole('button', { name: 'Back to settings' }));
    expect(screen.getByRole('heading', { name: 'Apartment settings' })).toBeTruthy();
    expect(screen.queryByText('bob@example.test')).toBeNull();
  });

  it('keeps an unsaved change while moving between topics, and still offers to save it', async () => {
    serve([coOwned()]);
    render(<RentalApp />);
    await user().click(await screen.findByRole('button', { name: 'Settings' }));
    await user().click(screen.getByRole('button', { name: /^Property details/ }));
    await user().type(screen.getByLabelText('Address'), ' B');
    await user().click(screen.getByRole('button', { name: 'Back to settings' }));

    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy();
    await user().click(screen.getByRole('button', { name: /^Property details/ }));
    expect((screen.getByLabelText('Address') as HTMLInputElement).value).toBe('Alpha street 1 B');
  });
});

describe('tax year', () => {
  it('shows one year at a time on the Tax page, with no all-years switch, and the year picker changes which year', async () => {
    serve([view('a1', 'Alpha', { rents: [paid('2024-03', 500), paid('2026-01', 700)] })]);
    render(<RentalApp />);
    await user().click(await screen.findByRole('button', { name: 'Tax' }));

    expect(screen.queryByRole('radio', { name: 'All years' })).toBeNull();
    expect(screen.queryByTestId('history-total')).toBeNull();
    expect(yearPicker().textContent).toBe('2026');
    expect(screen.getByText(/Taxable rental income 2026/)).toBeTruthy();

    await pickYear('2024');
    expect(screen.getByText(/Taxable rental income 2024/)).toBeTruthy();
  });
});
