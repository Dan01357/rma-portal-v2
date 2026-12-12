-- ==============================================================================
-- WHOLESALE RMA PORTAL V2 — SUPABASE DISK IO BUDGET OPTIMIZATION MIGRATION
-- Target Project: rma-system-v2 (lschluviltzsknptwgrz)
-- Execution: Copy & paste into Supabase Dashboard > SQL Editor > New query > Run
-- Safe & Idempotent: Non-destructive; safe to run multiple times.
-- ==============================================================================

-- 1. Partial index for the primary active RMA reports query:
--    WHERE status <> 'deleted' ORDER BY created_at DESC LIMIT 500
--    (Standard composite (status, created_at DESC) cannot efficiently serve <> inequality + sort.)
CREATE INDEX IF NOT EXISTS idx_rma_reports_active_created_at
  ON public.rma_reports (created_at DESC)
  WHERE status IS DISTINCT FROM 'deleted';

-- 2. Partial index for active verified catalog products:
--    WHERE is_verified = true AND name NOT LIKE '[DELETED]%' ORDER BY updated_at DESC
CREATE INDEX IF NOT EXISTS idx_products_verified_active_updated_at
  ON public.products (updated_at DESC)
  WHERE is_verified = true AND name NOT LIKE '[DELETED]%';

-- 3. Trigram GIN indexes for api/_lib/lookupHandler.js ILIKE '%keyword%' search
--    Prevents sequential scans on public.products during dock/admin keyword lookups.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_products_name_trgm
  ON public.products USING gin (name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_products_barcode_trgm
  ON public.products USING gin (barcode gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_products_code_trgm
  ON public.products USING gin (code gin_trgm_ops);

-- 4. Index for credit_memos ordering by credit_issued_at DESC
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'credit_memos' AND column_name = 'credit_issued_at'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_credit_memos_credit_issued_at
      ON public.credit_memos (credit_issued_at DESC);
  END IF;
END $$;

-- 5. Remove duplicate index on rma_settings(key) (already covered by PRIMARY KEY on key)
--    Reduces unnecessary index write IO on every rma_settings upsert.
DROP INDEX IF EXISTS public.idx_rma_settings_key;

-- 6. Refresh PostgreSQL query planner statistics
ANALYZE public.rma_reports;
ANALYZE public.products;
ANALYZE public.credit_memos;
ANALYZE public.supplier_claims;
ANALYZE public.rma_settings;
ANALYZE public.rma_invites;

-- ==============================================================================
-- 7. POST-MIGRATION DIAGNOSTIC SNAPSHOT (Read-Only Verification)
-- ==============================================================================
SELECT
  s.relname AS table_name,
  pg_size_pretty(pg_total_relation_size(s.relid)) AS total_size,
  pg_size_pretty(pg_relation_size(s.relid)) AS heap_size,
  pg_size_pretty(pg_indexes_size(s.relid)) AS index_size,
  s.n_live_tup,
  s.n_dead_tup,
  s.seq_scan,
  s.idx_scan
FROM pg_stat_user_tables s
ORDER BY pg_total_relation_size(s.relid) DESC;
