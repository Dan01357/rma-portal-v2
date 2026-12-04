-- ==============================================================================
-- MIGRATION: Flatten Legacy Batch / Multi-Item RMAs into Standalone Single-Item RMAs
-- Date: 2026-12-04
-- Description:
--   Eliminates all Multi-Item Batch RMA parent/child containers while preserving
--   Single-Item Partial Quantity Splits (-B, -C, -D via parent_rma_id) and
--   Consolidated Supplier Pickup Claims (supplier_claims.items JSONB).
-- ==============================================================================

-- 1. Promote any remaining multi-item batch child rows (sharing parent's rma_number)
--    into standalone single-item RMAs with -1, -2, -3... suffixes.
WITH ranked_children AS (
  SELECT
    c.id,
    c.rma_number,
    p.gps_latitude AS p_lat,
    p.gps_longitude AS p_lng,
    p.created_at AS p_created_at,
    ROW_NUMBER() OVER (PARTITION BY c.parent_rma_id ORDER BY c.id ASC) AS seq_no
  FROM public.rma_reports c
  JOIN public.rma_reports p ON p.id = c.parent_rma_id
  WHERE p.is_parent = true
    AND c.rma_number = p.rma_number
)
UPDATE public.rma_reports r
SET
  rma_number = rc.rma_number || '-' || rc.seq_no::text,
  is_parent = false,
  parent_rma_id = NULL,
  total_items = 1,
  total_quantity = COALESCE(r.quantity, 1),
  items = '[]'::jsonb,
  gps_latitude = COALESCE(r.gps_latitude, rc.p_lat),
  gps_longitude = COALESCE(r.gps_longitude, rc.p_lng),
  created_at = COALESCE(rc.p_created_at, r.created_at)
FROM ranked_children rc
WHERE r.id = rc.id;

-- 2. Delete now-empty multi-item batch parent shell rows (only where is_parent = true)
DELETE FROM public.rma_reports
WHERE is_parent = true;

-- 3. Normalize all remaining standalone rows so no legacy batch metadata remains
UPDATE public.rma_reports
SET
  is_parent = false,
  total_items = 1,
  total_quantity = COALESCE(quantity, 1),
  items = '[]'::jsonb
WHERE is_parent IS DISTINCT FROM false
   OR total_items IS DISTINCT FROM 1
   OR (items IS NOT NULL AND jsonb_typeof(items) = 'array' AND jsonb_array_length(items) > 0);

-- 4. Clear retired public.rma_items table (kept non-destructive for legacy SQL compatibility,
--    or DROP TABLE public.rma_items CASCADE if desired in future maintenance).
DELETE FROM public.rma_items;

-- NOTE:
-- - public.rma_reports.parent_rma_id is intentionally KEPT for Single-Item Partial Quantity
--   Splits (e.g., 10 pcs -> 6 pcs Restock + 4 pcs Scrap as RMA-...-B).
-- - public.supplier_claims.items is intentionally KEPT for Consolidated Supplier Pickup
--   Debit Claims (bundling multiple separate standalone single-item RMAs onto one RTV form).
