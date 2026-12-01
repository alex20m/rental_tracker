-- How the owner pays their loan, as they enter it; the app never works the
-- interest or the repayment out for itself (a variable rate changes through a
-- year, and only the bank knows the split).
--
-- investments: one amount a month for interest and repayment together, or the
-- two a month apart. 0 is "not given".
--
-- loan_years: the bank's annual statement may give any of its figures, so each
-- is nullable, and the interest is new. Rows written so far stored 0 for a
-- figure left out; those zeros become "not given". The investment page has not
-- reached the default branch, so no deployment still serving reads these.

alter table investments
  add column monthly_payment numeric(12,2) not null default 0 check (monthly_payment >= 0),
  add column monthly_interest numeric(12,2) not null default 0 check (monthly_interest >= 0),
  add column monthly_amortization numeric(12,2) not null default 0 check (monthly_amortization >= 0);

alter table loan_years
  add column interest numeric(12,2) check (interest >= 0),
  alter column amortization drop not null,
  alter column amortization drop default,
  alter column balance drop not null,
  alter column balance drop default;

update loan_years set amortization = null where amortization = 0;
update loan_years set balance = null where balance = 0;
