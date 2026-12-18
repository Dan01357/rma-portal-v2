-- =============================================================================
-- ATOMIC CROSS-DEVICE RMA NUMBERING SEQUENCE (Live & Test Mode Isolated)
-- =============================================================================
-- Safe & non-destructive:
--   - Does NOT modify or renumber any existing rows in public.rma_reports
--     (today's already-reported RMAs remain untouched).
--   - Seeds each (rma_year, is_test) counter from MAX existing numeric sequence
--     in public.rma_reports so Live Mode 2026 continues cleanly at 00269
--     (after 00268) across all phones, browsers, and REST API clients.
--   - Steady-state RPC calls execute a single-row indexed UPDATE returning 1
--     scalar INTEGER (~10 bytes egress, zero table scans on rma_reports).
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.rma_number_sequences (
  rma_year INTEGER NOT NULL,
  is_test BOOLEAN NOT NULL,
  last_seq INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (rma_year, is_test)
);

ALTER TABLE public.rma_number_sequences ENABLE ROW LEVEL SECURITY;

-- Seed from highest existing numeric sequence per (year, mode) in rma_reports
WITH parsed AS (
  SELECT
    CASE
      WHEN rma_number ~* '^RMA-TEST-\d{4}-\d+-' THEN TRUE
      ELSE FALSE
    END AS is_test,
    CASE
      WHEN rma_number ~* '^RMA-TEST-(\d{4})-(\d+)-'
        THEN (regexp_match(rma_number, '^RMA-TEST-(\d{4})-(\d+)-', 'i'))[1]::INTEGER
      WHEN rma_number ~* '^RMA-(\d{4})-(\d+)-'
        THEN (regexp_match(rma_number, '^RMA-(\d{4})-(\d+)-', 'i'))[1]::INTEGER
      ELSE NULL
    END AS rma_year,
    CASE
      WHEN rma_number ~* '^RMA-TEST-(\d{4})-(\d+)-'
        THEN (regexp_match(rma_number, '^RMA-TEST-(\d{4})-(\d+)-', 'i'))[2]::INTEGER
      WHEN rma_number ~* '^RMA-(\d{4})-(\d+)-'
        THEN (regexp_match(rma_number, '^RMA-(\d{4})-(\d+)-', 'i'))[2]::INTEGER
      ELSE NULL
    END AS seq_num
  FROM public.rma_reports
  WHERE rma_number IS NOT NULL
)
INSERT INTO public.rma_number_sequences (rma_year, is_test, last_seq, updated_at)
SELECT
  rma_year,
  is_test,
  COALESCE(MAX(seq_num), 0) AS last_seq,
  NOW()
FROM parsed
WHERE rma_year IS NOT NULL AND seq_num IS NOT NULL
GROUP BY rma_year, is_test
ON CONFLICT (rma_year, is_test)
DO UPDATE SET
  last_seq = GREATEST(public.rma_number_sequences.last_seq, EXCLUDED.last_seq),
  updated_at = NOW();

-- Atomic single-row scalar RPC with automatic new-year self-initialization
CREATE OR REPLACE FUNCTION public.get_next_rma_sequence(
  p_year INTEGER DEFAULT EXTRACT(YEAR FROM NOW())::INTEGER,
  p_is_test BOOLEAN DEFAULT FALSE
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_year INTEGER := COALESCE(p_year, EXTRACT(YEAR FROM NOW())::INTEGER);
  v_is_test BOOLEAN := COALESCE(p_is_test, FALSE);
  v_next INTEGER;
  v_seed_max INTEGER;
BEGIN
  -- Fast path: single-row PK UPDATE (row-level lock, zero scan of rma_reports)
  UPDATE public.rma_number_sequences
  SET last_seq = last_seq + 1,
      updated_at = NOW()
  WHERE rma_year = v_year
    AND is_test = v_is_test
  RETURNING last_seq INTO v_next;

  IF FOUND THEN
    RETURN v_next;
  END IF;

  -- Cold path (first submission of a new year/mode): serialize init via advisory lock
  PERFORM pg_advisory_xact_lock(hashtext('rma_seq:' || v_year::TEXT || ':' || v_is_test::TEXT));

  IF v_is_test THEN
    SELECT COALESCE(
      MAX((regexp_match(rma_number, '^RMA-TEST-' || v_year::TEXT || '-(\d+)-', 'i'))[1]::INTEGER),
      0
    )
    INTO v_seed_max
    FROM public.rma_reports
    WHERE rma_number ~* ('^RMA-TEST-' || v_year::TEXT || '-\d+-');
  ELSE
    SELECT COALESCE(
      MAX((regexp_match(rma_number, '^RMA-' || v_year::TEXT || '-(\d+)-', 'i'))[1]::INTEGER),
      0
    )
    INTO v_seed_max
    FROM public.rma_reports
    WHERE rma_number ~* ('^RMA-' || v_year::TEXT || '-\d+-');
  END IF;

  INSERT INTO public.rma_number_sequences (rma_year, is_test, last_seq, updated_at)
  VALUES (v_year, v_is_test, v_seed_max + 1, NOW())
  ON CONFLICT (rma_year, is_test)
  DO UPDATE SET
    last_seq = GREATEST(public.rma_number_sequences.last_seq, v_seed_max) + 1,
    updated_at = NOW()
  RETURNING last_seq INTO v_next;

  RETURN v_next;
END;
$$;

REVOKE ALL ON FUNCTION public.get_next_rma_sequence(INTEGER, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_next_rma_sequence(INTEGER, BOOLEAN) TO anon, authenticated, service_role;

-- Read-only verification output: confirms seeded Live & Test counters per year
SELECT rma_year, is_test, last_seq, updated_at
FROM public.rma_number_sequences
ORDER BY rma_year DESC, is_test ASC;
