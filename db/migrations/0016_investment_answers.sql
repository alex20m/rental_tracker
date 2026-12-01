-- Whether the owner has a loan for the flat, and whether the flat had a share
-- of the housing company's loan at the purchase, as they answered on the
-- investment page. Null is not answered: before these, a loan or a share of 0
-- could mean either "none" or "not filled in yet", so the page could never say
-- what was missing.
--
-- Nullable columns without a default: the deployment still serving while this
-- runs names its columns on insert and update, so it neither reads nor writes
-- these, and the rows it writes are left unanswered. A row saved before them
-- reads as unanswered too; the app takes an amount entered in it as a yes.

alter table investments
  add column has_loan boolean,
  add column has_debt_share boolean;
