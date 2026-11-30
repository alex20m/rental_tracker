'use client';

import { useState } from 'react';
import { computeTax, deductionsOf, eur, ownerShare, pct, portfolioTotals, withLoanInterest } from '@/lib/domain/tax';
import { deductibleLoanInterest } from '@/lib/domain/investment';
import type { ApartmentView, PortfolioItem } from '@/lib/domain/types';
import type { Account } from '@/components/RentalApp';
import { VerifyNotice } from '@/components/Notices';
import { eurWhole } from '@/lib/ui/format';
import { ruleParams } from '@/lib/ui/ruleParams';
import { useI18n } from '@/components/I18nProvider';
import AddApartment from '@/components/AddApartment';
import { Heading, Icon, Info, Money } from '@/components/ui';

type Props = {
  items: PortfolioItem[];
  details: Record<string, ApartmentView>;
  year: number;
  account: Account;
  onOpen: (id: string) => void;
  /** A new apartment exists; the portfolio is reloaded and it is opened. */
  onCreated: (id: string) => Promise<void>;
};

/** Your share of every apartment, added together — what your own tax return sees. */
export default function Portfolio({ items, details, year, account, onOpen, onCreated }: Props) {
  const { t, lang } = useI18n();
  const [adding, setAdding] = useState(false);
  const shares = items.flatMap((i) => {
    const d = details[i.id];
    return d ? [{ item: i, share: withLoanInterest(ownerShare(computeTax(d, year), d.mySharePct), deductibleLoanInterest(d, year)) }] : [];
  });
  const total = portfolioTotals(shares.map((s) => s.share), year);

  return (
    <>
      <VerifyNotice account={account} />

      <section className="hero">
        <div className="label">
          {t('portfolio.net', { year })}
          <Info about={t('home.netAbout')}>{t('portfolio.netInfo')}</Info>
        </div>
        <div className={'big ' + (total.netIncome < 0 ? 'neg' : '')} data-testid="net-income">
          <Money value={total.netIncome} />
        </div>
        <div className="stats">
          <div className="stat">
            <div className="v">{eurWhole(total.rentIncome)}</div>
            <div className="l">{t('common.rent')}</div>
          </div>
          <div className="stat">
            <div className="v">{eurWhole(deductionsOf(total))}</div>
            <div className="l">{t('home.deductions')}</div>
          </div>
          <div className="stat">
            <div className="v">{eurWhole(total.estimatedTax)}</div>
            <div className="l">
              {t('home.estTax')}
              <Info about={t('home.estTaxAbout')}>{t('portfolio.estTaxInfo', ruleParams(year, lang))}</Info>
            </div>
          </div>
        </div>
      </section>

      <section className="panel">
        <Heading>{t('portfolio.apartments')}</Heading>
        <ul className="list">
          {items.map((i) => {
            const s = shares.find((x) => x.item.id === i.id)?.share;
            return (
              <li key={i.id}>
                <button className="row-btn" onClick={() => onOpen(i.id)}>
                  {Icon.building}
                  <div className="main">
                    <div className="t">{i.name}</div>
                    <div className="s">
                      {i.mySharePct === 100 ? t('common.yours') : t('portfolio.youOwn', { pct: pct(i.mySharePct) })}
                      {i.ownerCount > 1 ? t('portfolio.owners', { n: i.ownerCount }) : ''}
                    </div>
                    {i.address && <div className="s">{i.address}</div>}
                  </div>
                  {s && (
                    <div
                      className={'strong num ' + (s.netIncome < 0 ? 'neg' : '')}
                      title={t('portfolio.netTitle', { year })}
                    >
                      {eur(s.netIncome)}
                    </div>
                  )}
                  {Icon.right}
                </button>
              </li>
            );
          })}
        </ul>
        {adding ? (
          <div style={{ marginTop: 16 }}>
            <AddApartment autoFocus onCreated={onCreated} />
          </div>
        ) : (
          <button className="btn quiet block" style={{ marginTop: 12 }} onClick={() => setAdding(true)}>
            {Icon.plus}
            {t('nav.newApartment')}
          </button>
        )}
      </section>
    </>
  );
}
