'use client';

import { nextMonth, parseDayOfMonth, repeatDay } from '@/lib/domain/recurring';
import { monthTitle } from '@/lib/ui/format';
import { useI18n } from '@/components/I18nProvider';
import { Info, Label, Switch } from '@/components/ui';

/**
 * Whether what is being registered repeats every month, and on which day.
 * `day` is null until the day is typed into, and the repeat then follows the
 * day of the month it was paid, so changing that date moves it too.
 */
export type RepeatChoice = { on: boolean; day: string | null };

export const NO_REPEAT: RepeatChoice = { on: false, day: null };

/** The day the repeat books on, or null when the typed day is not one every month has. */
export const repeatDayOf = (choice: RepeatChoice, paidOn: string): number | null => parseDayOfMonth(shownDay(choice, paidOn));

const shownDay = (choice: RepeatChoice, paidOn: string) => choice.day ?? String(repeatDay(paidOn));

/**
 * The switch that makes a new cost or rent book itself every month from the
 * month after `month`, and, once on, the day of the month it books on.
 */
export function RepeatMonthly({
  id,
  paidOn,
  month,
  value,
  onChange,
}: {
  id: string;
  paidOn: string;
  month: string;
  value: RepeatChoice;
  onChange: (v: RepeatChoice) => void;
}) {
  const { t, lang } = useI18n();
  const day = repeatDayOf(value, paidOn);
  return (
    <div style={{ marginTop: 12 }}>
      <Switch checked={value.on} onChange={(on) => onChange({ ...value, on })}>
        {t('recurring.repeat')}
      </Switch>
      {value.on && (
        <>
          <Label htmlFor={id} info={<Info about={t('recurring.dayAbout')}>{t('recurring.dayInfo')}</Info>}>
            {t('recurring.day')}
          </Label>
          <input
            id={id}
            type="number"
            inputMode="numeric"
            min="1"
            max="28"
            step="1"
            value={shownDay(value, paidOn)}
            onChange={(e) => onChange({ ...value, day: e.target.value })}
          />
          {day !== null && (
            <p className="msg">{t('recurring.repeatInfo', { day, month: monthTitle(nextMonth(month), lang) })}</p>
          )}
        </>
      )}
    </div>
  );
}
