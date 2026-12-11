-- ==============================================================================
-- MIGRATION: Flexible Many-to-Many SKU <-> Barcode Mapping & Admin Default Match
-- Table: public.products
-- Safe, backward-compatible, idempotent migration (zero downtime)
-- ==============================================================================

-- 1. Drop the strict single-column UNIQUE constraint/index on public.products(barcode)
ALTER TABLE public.products DROP CONSTRAINT IF EXISTS products_barcode_key;

DO $$
DECLARE
  con_rec RECORD;
  idx_rec RECORD;
BEGIN
  -- Defensively drop any other single-column UNIQUE constraint solely on (barcode)
  FOR con_rec IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public'
      AND t.relname = 'products'
      AND c.contype = 'u'
      AND array_length(c.conkey, 1) = 1
      AND (
        SELECT a.attname
        FROM pg_attribute a
        WHERE a.attrelid = t.oid AND a.attnum = c.conkey[1]
      ) = 'barcode'
  LOOP
    EXECUTE format('ALTER TABLE public.products DROP CONSTRAINT IF EXISTS %I', con_rec.conname);
  END LOOP;

  -- Defensively drop any standalone single-column UNIQUE index solely on (barcode)
  -- (excluding our new partial default index idx_products_default_per_barcode)
  FOR idx_rec IN
    SELECT indexname
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'products'
      AND indexname <> 'idx_products_default_per_barcode'
      AND indexdef ILIKE 'CREATE UNIQUE INDEX %'
      AND indexdef ~* '\(barcode\)\s*$'
  LOOP
    EXECUTE format('DROP INDEX IF EXISTS public.%I', idx_rec.indexname);
  END LOOP;
END $$;

-- 2. Add composite uniqueness index on (barcode, COALESCE(code, ''))
--    Allows 1 Barcode -> Multiple SKUs AND 1 SKU -> Multiple Barcodes,
--    while preventing duplicate identical (barcode, code) pairs.
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_barcode_code_unique
  ON public.products (barcode, COALESCE(code, ''));

-- Ensure non-unique lookup indexes exist for fast queries
CREATE INDEX IF NOT EXISTS idx_products_barcode ON public.products (barcode);
CREATE INDEX IF NOT EXISTS idx_products_code_lower ON public.products (LOWER(code));

-- 3. Add Admin-configurable Default Matching columns
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS is_default_for_barcode boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_default_for_sku boolean NOT NULL DEFAULT false;

-- 4. Partial unique indexes guaranteeing at most one default per barcode and per SKU
CREATE UNIQUE INDEX IF NOT EXISTS idx_products_default_per_barcode
  ON public.products (barcode)
  WHERE is_default_for_barcode = true;

CREATE UNIQUE INDEX IF NOT EXISTS idx_products_default_per_sku
  ON public.products (LOWER(code))
  WHERE is_default_for_sku = true AND code IS NOT NULL AND TRIM(code) <> '';

-- 5. Zero-downtime idempotent backfill for existing rows
-- 5a. Mark best row per barcode as is_default_for_barcode = true (if none set yet)
WITH ranked_by_barcode AS (
  SELECT
    id,
    barcode,
    ROW_NUMBER() OVER (
      PARTITION BY barcode
      ORDER BY
        COALESCE(is_verified, true) DESC,
        updated_at DESC NULLS LAST,
        id DESC
    ) AS rn
  FROM public.products
  WHERE barcode IS NOT NULL
    AND TRIM(barcode) <> ''
    AND barcode NOT LIKE '__CONFIG_%'
    AND COALESCE(name, '') NOT LIKE '[DELETED]%'
    AND barcode NOT IN (
      SELECT DISTINCT barcode
      FROM public.products
      WHERE is_default_for_barcode = true
    )
)
UPDATE public.products p
SET is_default_for_barcode = true
FROM ranked_by_barcode r
WHERE p.id = r.id AND r.rn = 1;

-- 5b. Mark best row per SKU (case-insensitive) as is_default_for_sku = true (if none set yet)
WITH ranked_by_sku AS (
  SELECT
    id,
    LOWER(code) AS sku_key,
    ROW_NUMBER() OVER (
      PARTITION BY LOWER(code)
      ORDER BY
        COALESCE(is_verified, true) DESC,
        updated_at DESC NULLS LAST,
        id DESC
    ) AS rn
  FROM public.products
  WHERE code IS NOT NULL
    AND TRIM(code) <> ''
    AND barcode NOT LIKE '__CONFIG_%'
    AND COALESCE(name, '') NOT LIKE '[DELETED]%'
    AND LOWER(code) NOT IN (
      SELECT DISTINCT LOWER(code)
      FROM public.products
      WHERE is_default_for_sku = true
        AND code IS NOT NULL
        AND TRIM(code) <> ''
    )
)
UPDATE public.products p
SET is_default_for_sku = true
FROM ranked_by_sku r
WHERE p.id = r.id AND r.rn = 1;
