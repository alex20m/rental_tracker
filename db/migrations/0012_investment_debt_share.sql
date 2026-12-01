-- The owner's part of the housing company's loan on the flat at the purchase
-- (yhtiölainaosuus). With the price it makes the debt-free price, which Finnish
-- brokers and Suomen Vuokranantajat count the rental yield on.
--
-- A column with a default: the deployment still serving while this runs
-- neither reads nor writes it, and its rows get 0, which means "not given".

alter table investments
  add column debt_share numeric(12,2) not null default 0 check (debt_share >= 0);
