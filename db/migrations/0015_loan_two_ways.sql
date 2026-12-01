-- The owner's loan entered one of two ways: the same payment every month
-- (investments.monthly_payment), or the interest and the repayment of each
-- month apart (loan_months). The balance at the end of a year is only ever
-- entered, so loan_years keeps that alone; a year's total payments are no
-- longer entered, they are summed from one way or the other.
--
-- Dropping loan_years.payments at once is safe only because 0014 added it on
-- a branch that has not reached the default branch: no deployment serving the
-- real app reads it.

alter table investments
  add column loan_mode text not null default 'monthly' check (loan_mode in ('monthly', 'split'));

delete from loan_years where balance is null;

alter table loan_years
  drop column payments,
  alter column balance set not null;

create table loan_months (
  apartment_id  uuid          not null references apartments (id) on delete cascade,
  user_id       text          not null,
  month         date          not null check (extract(day from month) = 1),
  interest      numeric(12,2) not null check (interest >= 0),
  amortization  numeric(12,2) not null check (amortization >= 0),
  primary key (apartment_id, user_id, month)
);
