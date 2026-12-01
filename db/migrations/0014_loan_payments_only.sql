-- The loan kept simple: what the owner pays the bank, interest and repayment
-- together, and what is left. The app no longer keeps interest and repayment
-- apart (a variable rate changes through a year, and only the bank knows the
-- split), and no tax estimate counts the interest.
--
-- loan_years: a year's payments, from the interest and repayment it held;
-- those two columns go. investments: the monthly interest and repayment go,
-- the one monthly payment stays.
--
-- Removing columns at once is safe here only because 0013 added them on a
-- branch that has not reached the default branch: no deployment serving the
-- real app reads them.

alter table loan_years add column payments numeric(12,2) check (payments >= 0);

update loan_years
   set payments = coalesce(interest, 0) + coalesce(amortization, 0)
 where interest is not null or amortization is not null;

alter table loan_years
  drop column interest,
  drop column amortization;

alter table investments
  drop column monthly_interest,
  drop column monthly_amortization;
