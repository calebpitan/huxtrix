-- Leaves 10% of each page of "drafts" free. Hand-written: drizzle-orm cannot express a table's
-- storage parameters.
--
-- A save rewrites a draft every few seconds and changes no indexed column, so Postgres can write the
-- new row version on the same page (a heap-only update) when the page has room. Measured on
-- postgres:17 with 500 saves: about 92% of saves were heap-only at the default of 100, and about
-- 99% at 90. See docs/internal/drafts.md.
ALTER TABLE "drafts" SET (fillfactor = 90);
