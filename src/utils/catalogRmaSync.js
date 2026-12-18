import { getProcessedSupplierDocuments } from './supplierIntegrity.js';

/**
 * Pure helpers for propagating Admin Catalog product saves to linked `rma_reports`.
 *
 * Rules:
 * 1. Only RMAs with the exact same trimmed `barcode` are eligible.
 * 2. Bucket A (`pendingToResolve`):
 *    - `status === 'pending_admin_details'` OR `name` includes `'unidentified'` (case-insensitive).
 *    - Updates canonical catalog fields AND transitions `status` -> `'under_inspection'`.
 *    - Only this bucket triggers new-SKU RMA alert emails.
 * 3. Bucket B (`linkedToUpdate`):
 *    - Not in Bucket A, and (`rep.code` is blank OR saved `code` is blank OR `rep.code` matches saved `code` case-insensitively).
 *    - Updates canonical catalog fields (`name`, `code`, `price`, `price_with_vat`, `unit_name`, `ae_name`, `ae_email`)
 *      while PRESERVING existing `status` (never resets `approved`/`completed`/`resolved` RMAs)
 *      and NEVER triggering duplicate alert emails.
 * 4. Protected Historical RMAs (`skippedDifferentSku`):
 *    - Rows sharing the same barcode that have a DIFFERENT non-blank SKU are strictly untouched.
 * 5. Stream Isolation:
 *    - NEVER backfill catalog `supplier_name` onto Customer Hub (`customer_inbound`) RMAs.
 *    - Only sync `supplier_name` onto Supplier RTV (`supplier_outbound`) RMAs.
 */

export function normalizeCatalogSyncProduct(prod = {}) {
  const barcode = prod?.barcode ? String(prod.barcode).trim() : '';
  const name = prod?.name ? String(prod.name).trim() : '';
  const code = prod?.code || prod?.sku ? String(prod.code || prod.sku).trim() : '';
  const supplierName = String(prod?.supplier_name || prod?.supplierName || 'Pending Assignment').trim() || 'Pending Assignment';
  const price = Number(prod?.price || 0);
  const priceWithVat = Number(prod?.price_with_vat || prod?.priceWithVat || price || 0);
  const unitName = String(prod?.unit_name || prod?.unitName || 'pc').trim() || 'pc';
  const piecesPerCase = prod?.pieces_per_case ?? prod?.piecesPerCase ?? null;
  const aeName = prod?.ae_name || prod?.aeName || null;
  const aeEmail = prod?.ae_email || prod?.aeEmail || null;

  return {
    barcode,
    name,
    code,
    supplierName,
    price,
    priceWithVat,
    unitName,
    piecesPerCase,
    aeName,
    aeEmail
  };
}

export function isPendingOrUnidentifiedRma(rep) {
  if (!rep) return false;
  return (
    rep.status === 'pending_admin_details' ||
    String(rep.name || '').toLowerCase().includes('unidentified')
  );
}

export function classifyRmasForCatalogSync(reports = [], savedProduct = {}) {
  const prod = normalizeCatalogSyncProduct(savedProduct);
  const pendingToResolve = [];
  const linkedToUpdate = [];
  const skippedDifferentSku = [];

  if (!prod.barcode || !Array.isArray(reports)) {
    return { pendingToResolve, linkedToUpdate, skippedDifferentSku };
  }

  const savedCodeLower = prod.code.toLowerCase();

  for (const rep of reports) {
    if (!rep) continue;
    const repBarcode = String(rep.barcode || '').trim();
    if (!repBarcode || repBarcode !== prod.barcode) continue;

    if (isPendingOrUnidentifiedRma(rep)) {
      pendingToResolve.push(rep);
      continue;
    }

    const repCodeLower = String(rep.code || '').trim().toLowerCase();
    const sameSkuOrBlank = !repCodeLower || !savedCodeLower || repCodeLower === savedCodeLower;

    if (sameSkuOrBlank) {
      linkedToUpdate.push(rep);
    } else {
      skippedDifferentSku.push(rep);
    }
  }

  return { pendingToResolve, linkedToUpdate, skippedDifferentSku };
}

export function buildRmaCatalogPatch(rep, savedProduct, { resolvePending = false, includePiecesPerCase = false } = {}) {
  const prod = normalizeCatalogSyncProduct(savedProduct);
  const isSupplierRep = rep?.rma_type === 'supplier_outbound';
  const patch = {
    name: prod.name || rep?.name || '',
    code: prod.code || rep?.code || null,
    price: prod.price,
    price_with_vat: prod.priceWithVat,
    unit_name: prod.unitName,
    ae_name: prod.aeName,
    ae_email: prod.aeEmail
  };

  if (resolvePending) {
    patch.status = 'under_inspection';
  }
  if (isSupplierRep && !getProcessedSupplierDocuments(rep).isProtected) {
    patch.supplier_name = prod.supplierName;
  }
  if (includePiecesPerCase) {
    patch.pieces_per_case = prod.piecesPerCase;
  }
  return patch;
}
