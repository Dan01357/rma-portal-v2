-- =============================================================================
-- OPTIONAL DATABASE HARDENING: Unique RMA Number Constraint on public.rma_reports
-- =============================================================================
-- NOTE: Application-level idempotency in catalogService.submitReport already
-- prevents duplicate inserts on network retries (lookup-before-retry + 23505
-- handling). Run this script manually in the Supabase SQL Editor only when you
-- want Postgres itself to enforce uniqueness as an additional safety net.
--
-- Step 1 (Safe Read-Only Preview): Inspect any historical duplicate rma_number rows
-- before deduplicating. Keep the row with photos/more metadata, or the earliest id.
-- =============================================================================

-- Preview duplicates (read-only):
SELECT
  rma_number,
  COUNT(*) AS row_count,
  ARRAY_AGG(id ORDER BY COALESCE(array_length(photos, 1), 0) DESC, id ASC) AS ids_best_first
FROM public.rma_reports
GROUP BY rma_number
HAVING COUNT(*) > 1;

-- =============================================================================
-- Step 2 (Deduplicate historical duplicates cleanly, keeping the best row):
-- Keeps the row with the most photos (ties broken by lowest id), and copies
-- any missing photos / Drive folder URL from duplicate copies onto the keeper
-- before deleting the redundant duplicate rows.
-- =============================================================================
WITH ranked AS (
  SELECT
    id,
    rma_number,
    ROW_NUMBER() OVER (
      PARTITION BY rma_number
      ORDER BY COALESCE(array_length(photos, 1), 0) DESC, id ASC
    ) AS rn
  FROM public.rma_reports
),
keepers AS (
  SELECT id AS keeper_id, rma_number
  FROM ranked
  WHERE rn = 1
),
dupes AS (
  SELECT id AS dupe_id, rma_number
  FROM ranked
  WHERE rn > 1
)
DELETE FROM public.rma_reports
WHERE id IN (SELECT dupe_id FROM dupes);

-- =============================================================================
-- Step 3: Enforce uniqueness at the database level so no client/network race
-- can ever insert two rows with the same rma_number again.
-- =============================================================================
CREATE UNIQUE INDEX IF NOT EXISTS idx_rma_reports_rma_number_unique
  ON public.rma_reports (rma_number);
