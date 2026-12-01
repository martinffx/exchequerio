-- review-decision: no empty-table guard — the drop discards statements by design and stored rows held only zero placeholder totals. Reconsider if any environment holds statement rows someone needs exported.
SET LOCAL lock_timeout = '5s';--> statement-breakpoint
DROP TABLE "ledger_account_statements";
