'use client';

import { Fragment, useState, type ReactNode } from 'react';
import type { ApartmentView, LoanMode } from '@/lib/domain/types';
import { api } from '@/lib/client/api';
import { cashByMonth, costsByCategory, investmentSummary, loanMonthsOf, type CashMonth } from '@/lib/domain/investment';
import { eur, pct, round2 } from '@/lib/domain/tax';
import { eurWhole, monthsShort, monthTitle } from '@/lib/ui/format';
import { columnChart, shareOfLargest } from '@/lib/ui/charts';
import { useI18n } from '@/components/I18nProvider';
import { ErrorNote, Heading, Info, Label, Money, Segmented } from '@/components/ui';

type Props = { apt: ApartmentView; year: number; onChanged: () => Promise<void> };

const text = (n: number) => (n ? String(n) : '');
/** A figure that may be left out: empty when it is, and zero kept as zero. */
const given = (n: number | null) => (n === null ? '' : String(n));
const entered = (v: string) => (v === '' ? null : Number(v));
/** A month of `year` as the API keys it. */
const monthKey = (year: number, m: number) => `${year}-${String(m).padStart(2, '0')}`;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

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
 */
export default function Investment({ apt, year, onChanged }: Props) {
  const { t } = useI18n();
  const s = investmentSummary(apt, year);
  const y = s.year;
  const costs = round2(y.runningCosts + y.investments);
  const months = cashByMonth(apt, year);
  const kinds = costsByCategory(apt, year);
  const kindBars = shareOfLargest(kinds.map((k) => k.amount));
  const cashYears = columnChart(s.years.map((r) => r.cashFlow));
  const ratio = (n: number | null) => (n === null ? '—' : pct(n));

  /** A key figure: its name with its explanation behind an "i", its value, and where the value comes from when it matters. */
  const kpi = (label: string, info: string, value: ReactNode, note?: string) => (
    <div className="kpi" key={label}>
      <div className="l">
        {label}
        <Info about={label}>{info}</Info>
      </div>
      <div className="v num">{value}</div>
      {note && <div className="note">{note}</div>}
    </div>
  );

  return (
    <>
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
          {kpi(t('inv.kpi.gross'), t('inv.kpi.grossInfo'), ratio(s.ratios.grossYield))}
          {kpi(t('inv.kpi.net'), t('inv.kpi.netInfo'), ratio(s.ratios.netYield))}
        </div>
      </section>

      {months.length > 0 && (
        // Keyed by the year, so a month picked in one year is not carried into another.
        <MonthlyChart key={year} months={months} year={year} rent={y.rentIncome} costs={costs} />
      )}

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
          {kpi(t('inv.kpi.ltv'), t('inv.kpi.ltvInfo'), ratio(s.ratios.loanToValue))}
          {kpi(t('inv.kpi.coc'), t('inv.kpi.cocInfo'), ratio(s.ratios.cashOnCash))}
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

      <LoanForm key={year} apt={apt} year={year} onChanged={onChanged} />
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
 * The viewer's own loan and estimated value, and the chosen year's loan:
 * everything here is filled in by them, and saved with one button. The
 * loan's payments are filled in one of two ways (see ./loan); month by month,
 * the year's sums are shown apart, in a box of their own, as they type. A balance left
 * empty is not given, which is not the same as zero.
 */
function LoanForm({ apt, year, onChanged }: Props) {
  const { t, lang } = useI18n();
  const keptDetails = apt.myInvestment ?? {
    loanAmount: 0,
    marketValue: 0,
    debtShare: 0,
    loanMode: 'monthly' as LoanMode,
    monthlyPayment: 0,
  };
  const keptBalance = apt.myLoanYears.find((l) => l.year === year)?.balance ?? null;
  const owned = loanMonthsOf(apt, year);
  const keptMonth = (m: number) => apt.myLoanMonths.find((x) => x.month === monthKey(year, m));
  const [loanAmount, setLoanAmount] = useState(text(keptDetails.loanAmount));
  const [marketValue, setMarketValue] = useState(text(keptDetails.marketValue));
  const [debtShare, setDebtShare] = useState(text(keptDetails.debtShare));
  const [mode, setMode] = useState<LoanMode>(keptDetails.loanMode);
  const [monthlyPayment, setMonthlyPayment] = useState(text(keptDetails.monthlyPayment));
  const [balance, setBalance] = useState(given(keptBalance));
  const [months, setMonths] = useState(() =>
    Object.fromEntries(
      owned.map((m) => [m, { interest: given(keptMonth(m)?.interest ?? null), amortization: given(keptMonth(m)?.amortization ?? null) }]),
    ),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const details = {
    loanAmount: Number(loanAmount),
    marketValue: Number(marketValue),
    debtShare: Number(debtShare),
    loanMode: mode,
    monthlyPayment: Number(monthlyPayment),
  };
  const monthly = owned.map((m) => ({ month: m, interest: Number(months[m]!.interest), amortization: Number(months[m]!.amortization) }));
  const detailsSaved =
    details.loanAmount === keptDetails.loanAmount &&
    details.marketValue === keptDetails.marketValue &&
    details.debtShare === keptDetails.debtShare &&
    details.loanMode === keptDetails.loanMode &&
    details.monthlyPayment === keptDetails.monthlyPayment;
  const monthsSaved = monthly.every(
    (m) => m.interest === (keptMonth(m.month)?.interest ?? 0) && m.amortization === (keptMonth(m.month)?.amortization ?? 0),
  );
  // Months typed in the other way are left as they were saved: the way chosen is the one saved.
  const yearSaved = entered(balance) === keptBalance && (mode === 'monthly' || monthsSaved);
  // Months are saved only in the month-by-month way, which keeps the details too.
  const anythingKept = apt.myInvestment !== null || keptBalance !== null;

  // Month by month, the year's sums, worked out from what is typed before it is saved.
  const interest = round2(monthly.reduce((a, m) => a + m.interest, 0));
  const amortization = round2(monthly.reduce((a, m) => a + m.amortization, 0));

  const save = async () => {
    setBusy(true);
    setError('');
    try {
      if (!detailsSaved) await api.saveInvestment(apt.id, details);
      if (!yearSaved)
        await api.saveLoanYear(
          apt.id,
          year,
          mode === 'split' && !monthsSaved ? { balance: entered(balance), months: monthly } : { balance: entered(balance) },
        );
      await onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  };

  const amount = (value: string, set: (v: string) => void, props: { id?: string; 'aria-label'?: string }) => (
    <input {...props} type="number" inputMode="decimal" min="0" step="0.01" value={value} onChange={(e) => set(e.target.value)} />
  );
  const field = (id: string, label: string, value: string, set: (v: string) => void, info?: ReactNode) => (
    <div>
      <Label htmlFor={id} info={info}>
        {label}
      </Label>
      {amount(value, set, { id })}
    </div>
  );
  const setMonth = (m: number, part: 'interest' | 'amortization') => (v: string) =>
    setMonths((all) => ({ ...all, [m]: { ...all[m]!, [part]: v } }));
  const names = monthsShort(lang);

  return (
    <section className="panel" aria-label={t('inv.details')}>
      <Heading
        info={<Info about={t('inv.detailsAbout')}>{t('inv.detailsInfo')}</Info>}
        action={detailsSaved && yearSaved && anythingKept ? <span className="chip">{t('sale.saved')}</span> : undefined}
      >
        {t('inv.details')}
      </Heading>
      <div className="cols fields">
        {field('inv-loan', t('inv.loanAmount'), loanAmount, setLoanAmount)}
        {field(
          'inv-debt-share',
          t('inv.debtShare'),
          debtShare,
          setDebtShare,
          <Info about={t('inv.debtShareAbout')}>{t('inv.debtShareInfo')}</Info>,
        )}
      </div>
      <div className="cols fields">
        {field('inv-value', t('inv.marketValue'), marketValue, setMarketValue)}
        {field('inv-balance', t('inv.balance', { year }), balance, setBalance)}
      </div>

      <h3 className="group-head">{t('inv.paymentsHead', { year })}</h3>
      <Segmented<LoanMode>
        label={t('inv.mode')}
        value={mode}
        options={[
          { value: 'monthly', label: t('inv.mode.monthly') },
          { value: 'split', label: t('inv.mode.split') },
        ]}
        onChange={setMode}
      />
      {mode === 'monthly' ? (
        field('inv-monthly', t('inv.monthlyPayment'), monthlyPayment, setMonthlyPayment)
      ) : owned.length === 0 ? (
        <p className="msg">{t('inv.noMonths', { year })}</p>
      ) : (
        <div className="loan-months" role="group" aria-label={t('inv.paymentsHead', { year })}>
          <span className="lm-head">{t('inv.col.month')}</span>
          <span className="lm-head">{t('inv.col.interest')}</span>
          <span className="lm-head">{t('inv.col.amortization')}</span>
          {owned.map((m) => {
            const month = monthTitle(monthKey(year, m), lang);
            return (
              <Fragment key={m}>
                <span className="lm-month">{names[m - 1]}</span>
                {amount(months[m]!.interest, setMonth(m, 'interest'), { 'aria-label': t('inv.interestOf', { month }) })}
                {amount(months[m]!.amortization, setMonth(m, 'amortization'), { 'aria-label': t('inv.amortizationOf', { month }) })}
              </Fragment>
            );
          })}
        </div>
      )}

      {mode === 'split' && (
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

      <ErrorNote message={error} />
      <div className="form-foot">
        <button className="btn primary small" disabled={busy || (detailsSaved && yearSaved)} onClick={save}>
          {t('common.save')}
        </button>
      </div>
    </section>
  );
}
