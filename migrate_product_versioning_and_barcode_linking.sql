-- ==============================================================================
-- MIGRATION: Barcode/SKU Same-Row Versioning & Cross-Barcode Transition Linking
-- Table: public.products
-- Safe, backward-compatible, idempotent migration (zero downtime)
-- ==============================================================================

-- 1. Case A (Same Barcode, Changed SKU / Price / Description / Metadata):
--    Store historical & current versions on the same barcode row, with an
--    explicit pointer to the currently active Default version used by scanners.
--    Top-level columns on public.products are always mirrored to the active
--    Default version for 100% backwards compatibility with existing queries,
--    bulk imports, and RMA records.
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS sku_versions jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS default_version_id text;

-- 2. Case B (Changed Barcode, Same SKU / Information):
--    Separate rows per barcode, with explicit Old Barcode <-> New Barcode
--    lineage metadata so staff can clearly see barcode transitions on both rows.
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS barcode_role text DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS replaces_barcode text,
  ADD COLUMN IF NOT EXISTS replaced_by_barcode text;

-- Constrain barcode_role safely if not already constrained
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'products_barcode_role_check'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_barcode_role_check
      CHECK (barcode_role IS NULL OR barcode_role IN ('active', 'new', 'old'));
  END IF;
END $$;

-- 3. Lightweight partial indexes for fast Old <-> New barcode lineage lookups
CREATE INDEX IF NOT EXISTS idx_products_replaces_barcode
  ON public.products (replaces_barcode)
  WHERE replaces_barcode IS NOT NULL AND TRIM(replaces_barcode) <> '';

CREATE INDEX IF NOT EXISTS idx_products_replaced_by_barcode
  ON public.products (replaced_by_barcode)
  WHERE replaced_by_barcode IS NOT NULL AND TRIM(replaced_by_barcode) <> '';
