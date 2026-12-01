'use client';

import { Fragment, useEffect, useState, type ReactNode } from 'react';
import type { ApartmentView, InvestmentDetails, LoanMode } from '@/lib/domain/types';
import { api } from '@/lib/client/api';
import {
  cashByMonth,
  costsByCategory,
  hasDebtShareOf,
  hasLoanOf,
  investmentGaps,
  investmentSummary,
  loanMonthsOf,
  type CashMonth,
  type InvestmentGap,
  type InvestmentLedger,
} from '@/lib/domain/investment';
import { eur, pct, round2 } from '@/lib/domain/tax';
import { eurWhole, monthsShort, monthTitle } from '@/lib/ui/format';
import { columnChart, shareOfLargest } from '@/lib/ui/charts';
import { useI18n } from '@/components/I18nProvider';
import { ErrorNote, Heading, Icon, Info, Label, Money, Segmented } from '@/components/ui';

type Props = {
  apt: ApartmentView;
  year: number;
  onChanged: () => Promise<void>;
  /** Told whether the form has changes not saved, which leaving the page would lose. */
  onUnsaved: (unsaved: boolean) => void;
};

const text = (n: number) => (n ? String(n) : '');
/** A figure that may be left out: empty when it is, and zero kept as zero. */
const given = (n: number | null) => (n === null ? '' : String(n));
const entered = (v: string) => (v === '' ? null : Number(v));
/** A month of `year` as the API keys it. */
const monthKey = (year: number, m: number) => `${year}-${String(m).padStart(2, '0')}`;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Details = Required<InvestmentDetails>;
const NO_DETAILS = { loanAmount: 0, marketValue: 0, debtShare: 0, loanMode: 'monthly' as LoanMode, monthlyPayment: 0 };

/** The details as they are saved: what a question answered no, or not yet, leaves out is none. */
const asSaved = (d: Details): Details => ({
  hasLoan: d.hasLoan,
  loanAmount: d.hasLoan ? d.loanAmount : 0,
  marketValue: d.marketValue,
  hasDebtShare: d.hasDebtShare,
  debtShare: d.hasDebtShare ? d.debtShare : 0,
  loanMode: d.hasLoan ? d.loanMode : 'monthly',
  monthlyPayment: d.hasLoan ? d.monthlyPayment : 0,
});

/** Where each thing missing is filled in: a field, or the group of a question's answers. */
const FILLED_IN: Record<InvestmentGap, string> = {
  hasLoan: 'inv-has-loan',
  loanAmount: 'inv-loan',
  balance: 'inv-balance',
  payments: 'inv-payments',
  hasDebtShare: 'inv-has-debt-share',
  debtShare: 'inv-debt-share',
  marketValue: 'inv-value',
};

/**
 * Takes the person to where a thing missing is filled in: its field, or a
 * question's first answer, brought to the middle of the screen with what it
 * asks above it, and focused. It is scrolled to on purpose, not left to the
 * focus: Safari on an iPhone does not reliably scroll to a button it focuses.
 */
function goTo(gap: InvestmentGap) {
  const target = document.getElementById(FILLED_IN[gap])!;
  const control = target instanceof HTMLInputElement ? target : target.querySelector('button')!;
  control.scrollIntoView({ block: 'center' });
  control.focus({ preventScroll: true });
}

/**
 * The apartment as the viewer's investment, for the year looked at. Another
 * year starts it afresh: what was typed in the form, and the month picked.
 */
export default function Investment(props: Props) {
  return <InvestmentYear key={props.year} {...props} />;
}

/**
 * The apartment as the viewer's investment, kept to what a landlord asks:
 * what was left on the account and what it earned (with the rent, the costs
 * and the two yields brokers quote), the year month by month and as a short
 * statement, where the costs went, the cash flow by year, and what the flat is
 * worth against the loan with the return since the purchase; the form last.
 * Every explanation is behind an "i".
 * All of it is the viewer's own part and before tax; the loan and the value
 * they enter here are theirs alone. What they pay the bank comes off the cash
 * flow, interest and repayment together, and is never split or worked out.
 *
 * What the figures need and the viewer has not filled in is hard to miss: it
 * is listed at the top, each a tap from where it is filled in, and a figure
 * counted without it says so. Until anything is saved, the form comes first.
 */
function InvestmentYear({ apt, year, onChanged, onUnsaved }: Props) {
  const { t } = useI18n();
  const draft = useLoanDraft(apt, year);
  const s = investmentSummary(apt, year);
  const y = s.year;
  const costs = round2(y.runningCosts + y.investments);
  const months = cashByMonth(apt, year);
  const kinds = costsByCategory(apt, year);
  const kindBars = shareOfLargest(kinds.map((k) => k.amount));
  const cashYears = columnChart(s.years.map((r) => r.cashFlow));
  const ratio = (n: number | null) => (n === null ? '—' : pct(n));

  // The figures are what was saved, so what they lack is what is missing from it; the list follows the form as it is typed.
  const lacking = investmentGaps(apt, year);
  const lacks = (...gaps: InvestmentGap[]) => gaps.some((g) => lacking.includes(g));
  const missing = investmentGaps(draft.ledger, year);

  const unsaved = draft.unsaved;
  useEffect(() => {
    onUnsaved(unsaved);
    return () => onUnsaved(false);
  }, [unsaved, onUnsaved]);
  // A reload or a closed tab asks first too.
  useEffect(() => {
    if (!unsaved) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [unsaved]);

  /** What a figure is counted without, when it is. */
  const mark = (shown: boolean, without: string) =>
    shown ? (
      <div className="mark">
        <span className="chip warn">{without}</span>
      </div>
    ) : null;

  /** A key figure: its name with its explanation behind an "i", its value, where the value comes from when it matters, and what it lacks. */
  const kpi = (label: string, info: string, value: ReactNode, note?: string, lack?: ReactNode) => (
    <div className="kpi" key={label}>
      <div className="l">
        {label}
        <Info about={label}>{info}</Info>
      </div>
      <div className="v num">{value}</div>
      {note && <div className="note">{note}</div>}
      {lack}
    </div>
  );
  const withoutShare = mark(lacks('hasDebtShare', 'debtShare'), t('inv.without.debtShare'));
  const withoutLoan = t('inv.without.loan');

  const form = <LoanForm apt={apt} year={year} onChanged={onChanged} draft={draft} missing={missing} />;
  // Nothing saved yet: the form opens the page, since everything on it waits for it.
  const formFirst = apt.myInvestment === null;

  return (
    <>
      {missing.length > 0 && (
        <div className="notice gaps" role="region" aria-label={t('inv.gaps')}>
          {Icon.alert}
          <div>
            <p>
              <strong>{t('inv.gaps')}</strong> {t('inv.gapsLead')}
            </p>
            <ul>
              {missing.map((g) => (
                <li key={g}>
                  <button type="button" className="link" onClick={() => goTo(g)}>
                    {t(`inv.gap.${g}`, { year })}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {formFirst && form}

      <section className="hero">
        <div className="duo">
          <div>
            <div className="label">
              {t('inv.kpi.cash')}
              <Info about={t('inv.kpi.cash')}>{t('inv.kpi.cashInfo')}</Info>
            </div>
            <div className={'big ' + (y.cashFlow < 0 ? 'neg' : '')} data-testid="cash-flow">
              <Money value={y.cashFlow} />
            </div>
            {mark(lacks('hasLoan', 'payments'), t('inv.without.payments'))}
          </div>
          <div>
            <div className="label">
              {t('inv.kpi.profit')}
              <Info about={t('inv.kpi.profit')}>{t('inv.kpi.profitInfo')}</Info>
            </div>
            <div className={'big ' + (y.profitBeforeTax < 0 ? 'neg' : '')} data-testid="profit">
              <Money value={y.profitBeforeTax} />
            </div>
          </div>
        </div>
        <div className="kpis">
          {/* In pairs read together, each pair on one row: income and costs, gross and net yield. */}
          {kpi(t('inv.kpi.rent'), t('inv.kpi.rentInfo'), eurWhole(y.rentIncome))}
          {kpi(t('inv.kpi.costs'), t('inv.kpi.costsInfo'), eurWhole(costs))}
          {kpi(t('inv.kpi.gross'), t('inv.kpi.grossInfo'), ratio(s.ratios.grossYield), undefined, withoutShare)}
          {kpi(t('inv.kpi.net'), t('inv.kpi.netInfo'), ratio(s.ratios.netYield), undefined, withoutShare)}
        </div>
      </section>

      {months.length > 0 && <MonthlyChart months={months} year={year} rent={y.rentIncome} costs={costs} />}

      <section className="panel" aria-label={t('inv.statement', { year })}>
        <Heading info={<Info about={t('inv.statementAbout')}>{t('inv.statementInfo')}</Info>}>
          {t('inv.statement', { year })}
        </Heading>
        <div className="kv">
          <span>{t('inv.kpi.rent')}</span>
          <span className="num">{eur(y.rentIncome)}</span>
        </div>
        <div className="kv">
          <span>{t('inv.row.running')}</span>
          <span className="num">{eur(-y.runningCosts)}</span>
        </div>
        {y.investments !== 0 && (
          <div className="kv">
            <span>{t('inv.row.investments')}</span>
            <span className="num">{eur(-y.investments)}</span>
          </div>
        )}
        <div className="kv sum">
          <span>{t('inv.kpi.profit')}</span>
          <span className="num">{eur(y.profitBeforeTax)}</span>
        </div>
        <div className="kv">
          <span>
            {t('inv.row.payments')}
            <Info about={t('inv.row.payments')}>{t('inv.row.paymentsInfo')}</Info>
          </span>
          <span className="num">{eur(-y.loanPayments)}</span>
        </div>
        {y.loanInterest !== null && (
          <>
            <div className="kv faded">
              <span>{t('inv.row.interestPart')}</span>
              <span className="num">{eur(-y.loanInterest)}</span>
            </div>
            <div className="kv faded">
              <span>{t('inv.row.amortizationPart')}</span>
              <span className="num">{eur(-y.loanAmortization!)}</span>
            </div>
          </>
        )}
        <div className="kv sum">
          <span>{t('inv.kpi.cash')}</span>
          <span className="num">{eur(y.cashFlow)}</span>
        </div>
        {y.loanBalance !== null && (
          <div className="kv faded">
            <span>{t('inv.row.balance', { year })}</span>
            <span className="num">{eur(y.loanBalance)}</span>
          </div>
        )}
      </section>

      <section className="panel" aria-label={t('inv.kinds', { year })}>
        <Heading>{t('inv.kinds', { year })}</Heading>
        {kinds.length === 0 ? (
          <p className="msg">{t('inv.kindsNone')}</p>
        ) : (
          <ul className="kinds">
            {kinds.map((k, i) => (
              <li key={k.category}>
                <div className="kind-head">
                  <span>{t(`cat.${k.category}.label`)}</span>
                  <span className="num">{eur(k.amount)}</span>
                </div>
                <span className="kind-bar" aria-hidden="true">
                  <i style={{ width: `${kindBars[i]}%` }} />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {s.years.length > 1 && (
        <section className="panel" aria-label={t('inv.years')}>
          <Heading info={<Info about={t('inv.years')}>{t('inv.yearsInfo')}</Info>}>{t('inv.years')}</Heading>
          <div className="pc-plot" aria-hidden="true">
            <b className="pc-zero" style={{ bottom: `${cashYears.zero}%` }} />
            {cashYears.bars.map((b, i) => (
              <div className="pc-col" key={s.years[i]!.year}>
                <i className={b.down ? 'down' : undefined} style={{ bottom: `${b.bottom}%`, height: `${b.height}%` }} />
              </div>
            ))}
          </div>
          <ol className="pc-labels">
            {s.years.map((r) => (
              <li key={r.year} className={r.year === year ? 'now' : undefined}>
                {r.year}
                <b>{eurWhole(r.cashFlow)}</b>
              </li>
            ))}
          </ol>
          <div className="kv sum years-total">
            <span>{t('inv.yearsTotal', { from: s.years[0]!.year, to: year })}</span>
            <span className="num">{eur(s.totals.cashFlow)}</span>
          </div>
        </section>
      )}

      <section className="panel" aria-label={t('inv.value')}>
        <Heading info={<Info about={t('inv.value')}>{t('inv.valueInfo')}</Info>}>{t('inv.value')}</Heading>
        {s.marketValue === null ? (
          <p className="msg">{t('inv.valueNone')}</p>
        ) : (
          <>
            <div className="equity" aria-hidden="true">
              <i className="net" />
              <i className="quiet" style={{ width: `${Math.min(100, s.ratios.loanToValue!)}%` }} />
            </div>
            <div className="legend">
              <span>
                <i className="net" />
                {t('inv.legend.equity', { amount: eur(s.equityNow!) })}
              </span>
              <span>
                <i className="quiet" />
                {t('inv.legend.loan', { amount: eur(s.loanNow) })}
              </span>
            </div>
          </>
        )}
        <div className="kpis in-panel">
          {kpi(t('inv.kpi.value'), t('inv.kpi.valueInfo'), s.marketValue === null ? '—' : eurWhole(s.marketValue))}
          {kpi(
            t('inv.kpi.loan'),
            t('inv.kpi.loanInfo'),
            s.loanNow > 0 || s.loanNowFrom !== null ? eurWhole(s.loanNow) : '—',
            s.loanNowFrom !== null
              ? t('inv.kpi.loanFrom', { year: s.loanNowFrom })
              : s.loanNow > 0
                ? t('inv.kpi.loanAtPurchase')
                : undefined,
          )}
          {kpi(
            t('inv.kpi.ltv'),
            t('inv.kpi.ltvInfo'),
            ratio(s.ratios.loanToValue),
            undefined,
            // What is owed is the latest balance filled in, which needs no loan at the purchase.
            mark(lacks('hasLoan') || (lacks('loanAmount') && s.loanNowFrom === null), withoutLoan),
          )}
          {kpi(
            t('inv.kpi.coc'),
            t('inv.kpi.cocInfo'),
            ratio(s.ratios.cashOnCash),
            undefined,
            mark(lacks('hasLoan', 'loanAmount', 'payments'), withoutLoan),
          )}
        </div>
        {s.totalReturn !== null && s.years.length > 0 && (
          <div className="since">
            <div className="kv">
              <span>{t('inv.row.cashSince', { from: s.years[0]!.year })}</span>
              <span className="num">{eur(s.totals.cashFlow)}</span>
            </div>
            <div className="kv">
              <span>
                {t('inv.row.equityGain')}
                <Info about={t('inv.row.equityGain')}>
                  {t('inv.row.equityGainInfo', { now: eur(s.equityNow!), invested: eur(s.equityInvested) })}
                </Info>
              </span>
              <span className="num">{eur(s.equityGain!)}</span>
            </div>
            <div className="kv sum">
              <span>
                {t('inv.row.totalReturn')}
                <Info about={t('inv.row.totalReturn')}>{t('inv.totalReturnInfo')}</Info>
              </span>
              <span className="num">{eur(s.totalReturn)}</span>
            </div>
          </div>
        )}
      </section>

      {!formFirst && form}
    </>
  );
}

/**
 * The year's rent and costs month by month, worked the same way as the chart on
 * Home: each month is a button, a tap picks it and the legend spells out its
 * rent and costs, and a second tap goes back to the whole year, which the
 * legend shows otherwise.
 */
function MonthlyChart({ months, year, rent, costs }: { months: CashMonth[]; year: number; rent: number; costs: number }) {
  const { t, lang } = useI18n();
  // The month (1–12) whose amounts the legend spells out; null spells out the whole year.
  const [picked, setPicked] = useState<number | null>(null);
  const bars = shareOfLargest(months.flatMap((m) => [m.rentIn, m.costsOut]));
  const names = monthsShort(lang);
  const titleOf = (m: number) => monthTitle(monthKey(year, m), lang);
  const shown = months.find((m) => m.month === picked);

  return (
    <section className="panel" aria-label={t('inv.monthly', { year })}>
      <Heading info={<Info about={t('inv.monthlyAbout')}>{t('inv.monthlyInfo')}</Info>}>{t('inv.monthly', { year })}</Heading>
      <div className={'mc' + (picked === null ? '' : ' picked')}>
        {months.map((m, i) => (
          <button
            key={m.month}
            type="button"
            className={'mc-month' + (m.month === picked ? ' on' : '')}
            aria-pressed={m.month === picked}
            aria-label={t('inv.monthSays', {
              // It opens the name, and Swedish and Finnish write month names in lower case.
              month: capitalize(titleOf(m.month)),
              rent: eur(m.rentIn),
              costs: eur(m.costsOut),
            })}
            // A second tap on the same month goes back to the whole year.
            onClick={() => setPicked(m.month === picked ? null : m.month)}
          >
            <span className="mc-bars" aria-hidden="true">
              <i className="in" style={{ height: `${bars[2 * i]}%` }} />
              <i className="out" style={{ height: `${bars[2 * i + 1]}%` }} />
            </span>
            <span className="mc-name" aria-hidden="true">
              {names[m.month - 1]}
            </span>
          </button>
        ))}
      </div>
      <div className="legend" role="status">
        <span className="when">{shown ? titleOf(shown.month) : t('inv.wholeYear', { year })}</span>{' '}
        <span>
          <i />
          {t('inv.kpi.rent')} <span className="num">{eur(shown ? shown.rentIn : rent)}</span>
        </span>{' '}
        <span>
          <i className="cost" />
          {t('inv.kpi.costs')} <span className="num">{eur(shown ? shown.costsOut : costs)}</span>
        </span>
      </div>
    </section>
  );
}

/**
 * The form as typed: the viewer's own loan and estimated value, and the
 * chosen year's loan, against what is saved. It belongs to the page rather
 * than the form, because the list of what is missing at the top of the page
 * follows it as it is typed.
 */
function useLoanDraft(apt: ApartmentView, year: number) {
  const raw = { ...NO_DETAILS, ...apt.myInvestment };
  const kept = asSaved({ ...raw, hasLoan: hasLoanOf(apt), hasDebtShare: hasDebtShareOf(apt) });
  const keptBalance = apt.myLoanYears.find((l) => l.year === year)?.balance ?? null;
  const owned = loanMonthsOf(apt, year);
  const keptMonth = (m: number) => apt.myLoanMonths.find((x) => x.month === monthKey(year, m));
  const [hasLoan, setHasLoan] = useState(kept.hasLoan);
  const [hasDebtShare, setHasDebtShare] = useState(kept.hasDebtShare);
  const [loanAmount, setLoanAmount] = useState(text(raw.loanAmount));
  const [marketValue, setMarketValue] = useState(text(raw.marketValue));
  const [debtShare, setDebtShare] = useState(text(raw.debtShare));
  const [mode, setMode] = useState<LoanMode>(raw.loanMode);
  const [monthlyPayment, setMonthlyPayment] = useState(text(raw.monthlyPayment));
  const [balance, setBalance] = useState(given(keptBalance));
  const [months, setMonths] = useState(() =>
    Object.fromEntries(
      owned.map((m) => [m, { interest: given(keptMonth(m)?.interest ?? null), amortization: given(keptMonth(m)?.amortization ?? null) }]),
    ),
  );

  const details = asSaved({
    hasLoan,
    loanAmount: Number(loanAmount),
    marketValue: Number(marketValue),
    hasDebtShare,
    debtShare: Number(debtShare),
    loanMode: mode,
    monthlyPayment: Number(monthlyPayment),
  });
  const monthly = owned.map((m) => ({ month: m, interest: Number(months[m]!.interest), amortization: Number(months[m]!.amortization) }));
  const detailsSaved = (Object.keys(details) as (keyof Details)[]).every((k) => details[k] === kept[k]);
  const monthsSaved = monthly.every(
    (m) => m.interest === (keptMonth(m.month)?.interest ?? 0) && m.amortization === (keptMonth(m.month)?.amortization ?? 0),
  );
  // Without a loan the year's loan is not saved. Months typed in the other way are left as they were saved: the way chosen is the one saved.
  const yearSaved = hasLoan !== true || (entered(balance) === keptBalance && (mode === 'monthly' || monthsSaved));

  // What is saved once the form is: what the list of what is missing is worked out from.
  const ledger: InvestmentLedger = {
    ...apt,
    myInvestment: details,
    myLoanYears: [
      ...apt.myLoanYears.filter((l) => l.year !== year),
      ...(entered(balance) === null ? [] : [{ year, balance: Number(balance) }]),
    ],
    myLoanMonths: [
      ...apt.myLoanMonths.filter((m) => !m.month.startsWith(`${year}-`)),
      ...monthly
        .filter((m) => m.interest || m.amortization)
        .map((m) => ({ month: monthKey(year, m.month), interest: m.interest, amortization: m.amortization })),
    ],
  };

  /** After a save: the fields show what was saved, so a loan answered no is not still there to come back with a yes. */
  const showSaved = () => {
    setLoanAmount(text(details.loanAmount));
    setDebtShare(text(details.debtShare));
    setMode(details.loanMode);
    setMonthlyPayment(text(details.monthlyPayment));
  };

  return {
    ...{ hasLoan, setHasLoan, hasDebtShare, setHasDebtShare, loanAmount, setLoanAmount, marketValue, setMarketValue },
    ...{ debtShare, setDebtShare, mode, setMode, monthlyPayment, setMonthlyPayment, balance, setBalance, months, setMonths },
    ...{ owned, details, monthly, monthsSaved, detailsSaved, yearSaved, keptBalance, ledger, showSaved },
    unsaved: !(detailsSaved && yearSaved),
  };
}

type Draft = ReturnType<typeof useLoanDraft>;

/**
 * The viewer's own loan and estimated value, and the chosen year's loan:
 * everything here is filled in by them, and saved with one button. Two
 * questions come first, each answered yes or no: whether they have a loan,
 * and whether the flat had a share of the company's loan; a no asks for
 * nothing more of it. The loan's payments are filled in one of two ways (see
 * ./loan); month by month, the year's sums are shown apart, in a box of their
 * own, as they type. A balance left empty is not given, which is not the same
 * as zero. What is still missing is marked where it is filled in.
 */
function LoanForm({ apt, year, onChanged, draft: d, missing }: Omit<Props, 'onUnsaved'> & { draft: Draft; missing: InvestmentGap[] }) {
  const { t, lang } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Months are saved only in the month-by-month way, which keeps the details too.
  const anythingKept = apt.myInvestment !== null || d.keptBalance !== null;

  // Month by month, the year's sums, worked out from what is typed before it is saved.
  const interest = round2(d.monthly.reduce((a, m) => a + m.interest, 0));
  const amortization = round2(d.monthly.reduce((a, m) => a + m.amortization, 0));

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      if (!d.detailsSaved) await api.saveInvestment(apt.id, d.details);
      if (!d.yearSaved)
        await api.saveLoanYear(
          apt.id,
          year,
          d.mode === 'split' && !d.monthsSaved ? { balance: entered(d.balance), months: d.monthly } : { balance: entered(d.balance) },
        );
      await onChanged();
      d.showSaved();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  /** "Missing", beside what it is said of, and naming what describes it. */
  const marker = (id: string) => (
    <span className="chip warn" id={`${id}-missing`}>
      {t('inv.missing')}
    </span>
  );
  const describedBy = (id: string, gap: InvestmentGap) => (missing.includes(gap) ? `${id}-missing` : undefined);

  const amount = (value: string, set: (v: string) => void, props: { id?: string; 'aria-label'?: string; 'aria-describedby'?: string }) => (
    <input {...props} type="number" inputMode="decimal" min="0" step="0.01" value={value} onChange={(e) => set(e.target.value)} />
  );
  const field = (id: string, gap: InvestmentGap, label: string, value: string, set: (v: string) => void, info?: ReactNode) => (
    <div>
      <Label
        htmlFor={id}
        info={
          <>
            {info}
            {missing.includes(gap) && marker(id)}
          </>
        }
      >
        {label}
      </Label>
      {amount(value, set, { id, 'aria-describedby': describedBy(id, gap) })}
    </div>
  );
  /** A question answered yes or no; not answered until one is picked. */
  const question = (id: string, gap: InvestmentGap, label: string, value: boolean | null, set: (v: boolean) => void) => (
    <div>
      <Label info={missing.includes(gap) && marker(id)}>{label}</Label>
      <Segmented<'yes' | 'no'>
        id={id}
        label={label}
        describedBy={describedBy(id, gap)}
        value={value === null ? null : value ? 'yes' : 'no'}
        options={[
          { value: 'yes', label: t('common.yes') },
          { value: 'no', label: t('common.no') },
        ]}
        onChange={(v) => set(v === 'yes')}
      />
    </div>
  );
  const setMonth = (m: number, part: 'interest' | 'amortization') => (v: string) =>
    d.setMonths((all) => ({ ...all, [m]: { ...all[m]!, [part]: v } }));
  const names = monthsShort(lang);

  return (
    <section className="panel" aria-label={t('inv.details')}>
      <Heading
        info={<Info about={t('inv.detailsAbout')}>{t('inv.detailsInfo')}</Info>}
        action={d.detailsSaved && d.yearSaved && anythingKept ? <span className="chip">{t('sale.saved')}</span> : undefined}
      >
        {t('inv.details')}
      </Heading>
      {question('inv-has-loan', 'hasLoan', t('inv.hasLoan'), d.hasLoan, d.setHasLoan)}

      {d.hasLoan && (
        <>
          <div className="cols fields">
            {field('inv-loan', 'loanAmount', t('inv.loanAmount'), d.loanAmount, d.setLoanAmount)}
            {field('inv-balance', 'balance', t('inv.balance', { year }), d.balance, d.setBalance)}
          </div>

          <h3 className="group-head">
            {t('inv.paymentsHead', { year })}
            {missing.includes('payments') && <> {marker('inv-payments')}</>}
          </h3>
          <Segmented<LoanMode>
            label={t('inv.mode')}
            value={d.mode}
            options={[
              { value: 'monthly', label: t('inv.mode.monthly') },
              { value: 'split', label: t('inv.mode.split') },
            ]}
            onChange={d.setMode}
          />
          {d.mode === 'monthly' ? (
            field('inv-payments', 'payments', t('inv.monthlyPayment'), d.monthlyPayment, d.setMonthlyPayment)
          ) : d.owned.length === 0 ? (
            <p className="msg">{t('inv.noMonths', { year })}</p>
          ) : (
            <div className="loan-months" role="group" aria-label={t('inv.paymentsHead', { year })}>
              <span className="lm-head">{t('inv.col.month')}</span>
              <span className="lm-head">{t('inv.col.interest')}</span>
              <span className="lm-head">{t('inv.col.amortization')}</span>
              {d.owned.map((m, i) => {
                const month = monthTitle(monthKey(year, m), lang);
                return (
                  <Fragment key={m}>
                    <span className="lm-month">{names[m - 1]}</span>
                    {/* The first month is where the payments missing are filled in from. */}
                    {amount(d.months[m]!.interest, setMonth(m, 'interest'), {
                      id: i === 0 ? 'inv-payments' : undefined,
                      'aria-label': t('inv.interestOf', { month }),
                    })}
                    {amount(d.months[m]!.amortization, setMonth(m, 'amortization'), { 'aria-label': t('inv.amortizationOf', { month }) })}
                  </Fragment>
                );
              })}
            </div>
          )}

          {d.mode === 'split' && (
            <div className="computed" role="group" aria-label={t('inv.computed')}>
              <p className="computed-head">{t('inv.computed')}</p>
              <div className="kv">
                <span>{t('inv.computed.interest', { year })}</span>
                <span className="num">
                  <output>{eur(interest)}</output>
                </span>
              </div>
              <div className="kv">
                <span>{t('inv.computed.amortization', { year })}</span>
                <span className="num">
                  <output>{eur(amortization)}</output>
                </span>
              </div>
              <div className="kv sum">
                <span>{t('inv.computed.payments', { year })}</span>
                <span className="num">
                  <output>{eur(round2(interest + amortization))}</output>
                </span>
              </div>
            </div>
          )}
        </>
      )}

      <h3 className="group-head">{t('inv.flatHead')}</h3>
      {question('inv-has-debt-share', 'hasDebtShare', t('inv.hasDebtShare'), d.hasDebtShare, d.setHasDebtShare)}
      <div className="cols fields">
        {d.hasDebtShare &&
          field(
            'inv-debt-share',
            'debtShare',
            t('inv.debtShare'),
            d.debtShare,
            d.setDebtShare,
            <Info about={t('inv.debtShareAbout')}>{t('inv.debtShareInfo')}</Info>,
          )}
        {field('inv-value', 'marketValue', t('inv.marketValue'), d.marketValue, d.setMarketValue)}
      </div>

      <ErrorNote message={error} />
      <div className="form-foot">
        <button className="btn primary small" disabled={busy || !d.unsaved} onClick={save}>
          {t('common.save')}
        </button>
      </div>
    </section>
  );
}
