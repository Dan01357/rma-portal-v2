/**
 * Product Barcode & SKU / Metadata Versioning + Cross-Barcode Linking Utilities
 *
 * Case A — Same Barcode, Changed SKU / Price / Name / Info:
 *   - Kept on the same `products` row (1 Barcode = 1 Row).
 *   - Historical and current versions are stored in `sku_versions` (JSONB array)
 *     with `default_version_id` pointing to the active Default version.
 *   - Top-level columns on `products` always mirror the active Default version
 *     for 100% backwards compatibility with legacy queries, bulk imports, and RMAs.
 *
 * Case B — Changed Barcode, Same SKU / Info:
 *   - Stored as separate `products` rows (1 SKU -> Many Barcodes).
 *   - Explicit `barcode_role` ('active' | 'new' | 'old'), `replaces_barcode`, and
 *     `replaced_by_barcode` link Old <-> New barcodes, with deterministic
 *     chronological fallback for pre-existing shared-SKU rows.
 */

export function extractCleanBrandAndPcs(rawBrand, rawPcs = null) {
  const brandStr = String(rawBrand || '');
  const pcsMatch = brandStr.match(/\[Pcs\/Cs:(\d+)\]/i);
  const cleanBrand = brandStr.replace(/\s*\[Pcs\/Cs:\d+\]/gi, '').trim() || null;
  const candidatePcs =
    rawPcs !== undefined && rawPcs !== null && rawPcs !== ''
      ? Number(rawPcs)
      : (pcsMatch ? parseInt(pcsMatch[1], 10) : null);
  const piecesPerCase = Number.isFinite(candidatePcs) && candidatePcs > 0 ? Math.round(candidatePcs) : null;
  return { cleanBrand, piecesPerCase };
}

export function encodeBrandWithPcs(cleanBrand, piecesPerCase) {
  const base = String(cleanBrand || '').replace(/\s*\[Pcs\/Cs:\d+\]/gi, '').trim();
  const numPcs = Number(piecesPerCase);
  if (Number.isFinite(numPcs) && numPcs > 0) {
    const tag = `[Pcs/Cs:${Math.round(numPcs)}]`;
    return base ? `${base} ${tag}` : tag;
  }
  return base || null;
}

export function generateVersionId(prefix = 'v') {
  const ts = Date.now();
  const rand = Math.random().toString(36).slice(2, 6);
  return `${prefix}_${ts}_${rand}`;
}

function toSafeNumber(val, fallback = 0) {
  const n = Number(val);
  return Number.isFinite(n) ? Number(n.toFixed(2)) : fallback;
}

function toCleanString(val) {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  return s || null;
}

export function createVersionSnapshot(fields = {}, options = {}) {
  const now = options.timestamp || new Date().toISOString();
  const { cleanBrand, piecesPerCase } = extractCleanBrandAndPcs(
    fields.brand_name ?? fields.brandName ?? fields.brand,
    fields.pieces_per_case ?? fields.piecesPerCase
  );
  const price = toSafeNumber(fields.price ?? fields.unit_price ?? 0, 0);
  const rawVat = fields.price_with_vat ?? fields.priceWithVat;
  const priceWithVat =
    rawVat !== undefined && rawVat !== null && rawVat !== ''
      ? toSafeNumber(rawVat, price)
      : price;

  const supplierVal =
    toCleanString(fields.supplier_name ?? fields.supplierName ?? fields.supplier) || 'Pending Assignment';
  const unitVal = toCleanString(fields.unit_name ?? fields.unitName) || 'pc';

  return {
    version_id: toCleanString(options.versionId || fields.version_id) || generateVersionId(),
    code: toCleanString(fields.code ?? fields.sku),
    name: toCleanString(fields.name) || '',
    price,
    price_with_vat: priceWithVat,
    supplier_name: supplierVal,
    brand_name: cleanBrand,
    unit_name: unitVal,
    pieces_per_case: piecesPerCase,
    image_url: toCleanString(fields.image_url ?? fields.imageUrl),
    ae_name: toCleanString(fields.ae_name ?? fields.aeName),
    ae_email: toCleanString(fields.ae_email ?? fields.aeEmail),
    company: toCleanString(fields.company),
    is_default: Boolean(options.isDefault ?? fields.is_default),
    label: toCleanString(options.label ?? fields.label),
    created_at: fields.created_at || now,
    updated_at: options.timestamp || fields.updated_at || now,
    updated_by: toCleanString(options.updatedBy ?? fields.updated_by)
  };
}

export function parseRawVersionsArray(rawVersions) {
  if (Array.isArray(rawVersions)) return rawVersions.filter((v) => v && typeof v === 'object');
  if (typeof rawVersions === 'string' && rawVersions.trim()) {
    try {
      const parsed = JSON.parse(rawVersions);
      if (Array.isArray(parsed)) return parsed.filter((v) => v && typeof v === 'object');
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Normalizes a product's `sku_versions` array.
 * For legacy rows with empty/missing `sku_versions`, synthesizes a virtual default
 * version from the row's top-level columns so callers always get >= 1 version.
 */
export function normalizeProductVersions(product) {
  if (!product || typeof product !== 'object') return [];

  const rawList = parseRawVersionsArray(product.sku_versions);
  let normalized = [];

  if (rawList.length > 0) {
    normalized = rawList.map((entry, idx) =>
      createVersionSnapshot(entry, {
        versionId: toCleanString(entry.version_id) || `v_legacy_${idx + 1}`,
        isDefault: Boolean(entry.is_default),
        timestamp: entry.updated_at || entry.created_at || product.updated_at || product.created_at
      })
    );
  } else {
    normalized = [
      createVersionSnapshot(product, {
        versionId: toCleanString(product.default_version_id) || 'v_initial',
        isDefault: true,
        label: 'Initial Version',
        timestamp: product.updated_at || product.created_at || new Date().toISOString()
      })
    ];
  }

  // Ensure exactly one active default version
  const preferredId = toCleanString(product.default_version_id);
  let defaultIdx = preferredId
    ? normalized.findIndex((v) => v.version_id === preferredId)
    : -1;
  if (defaultIdx === -1) {
    defaultIdx = normalized.findIndex((v) => v.is_default);
  }
  if (defaultIdx === -1) {
    defaultIdx = normalized.length - 1;
  }

  return normalized.map((v, idx) => ({
    ...v,
    is_default: idx === defaultIdx
  }));
}

export function getDefaultProductVersion(product) {
  const versions = normalizeProductVersions(product);
  if (versions.length === 0) return null;
  return versions.find((v) => v.is_default) || versions[versions.length - 1];
}

/**
 * Overlays the currently selected Default version's fields onto the returned
 * product object while preserving top-level compatibility for legacy rows.
 */
export function applyDefaultVersionToProduct(product) {
  if (!product || typeof product !== 'object') return product;
  const rawList = parseRawVersionsArray(product.sku_versions);
  const versions = normalizeProductVersions(product);
  const active = versions.find((v) => v.is_default) || versions[0];
  const hasStoredVersions = rawList.length > 0;

  if (!hasStoredVersions || !active) {
    return {
      ...product,
      sku_versions: versions,
      default_version_id: active?.version_id || product.default_version_id || 'v_initial',
      versions_count: versions.length,
      versionsCount: versions.length
    };
  }

  return {
    ...product,
    code: active.code,
    sku: active.code,
    name: active.name || product.name,
    price: active.price,
    price_with_vat: active.price_with_vat,
    priceWithVat: active.price_with_vat,
    supplier_name: active.supplier_name || product.supplier_name,
    supplierName: active.supplier_name || product.supplierName || product.supplier_name,
    supplier: active.supplier_name || product.supplier || product.supplier_name,
    brand_name: active.brand_name,
    brandName: active.brand_name,
    unit_name: active.unit_name || 'pc',
    unitName: active.unit_name || 'pc',
    pieces_per_case: active.pieces_per_case,
    piecesPerCase: active.pieces_per_case,
    image_url: active.image_url !== undefined ? active.image_url : product.image_url,
    imageUrl: active.image_url !== undefined ? active.image_url : (product.imageUrl || product.image_url),
    ae_name: active.ae_name !== undefined ? active.ae_name : product.ae_name,
    ae_email: active.ae_email !== undefined ? active.ae_email : product.ae_email,
    company: active.company !== undefined ? active.company : product.company,
    sku_versions: versions,
    default_version_id: active.version_id,
    versions_count: versions.length,
    versionsCount: versions.length
  };
}

export function buildTopLevelDbFieldsFromVersion(version) {
  if (!version) return {};
  return {
    code: version.code || null,
    name: version.name || '',
    price: toSafeNumber(version.price, 0),
    price_with_vat: toSafeNumber(version.price_with_vat, toSafeNumber(version.price, 0)),
    supplier_name: version.supplier_name || 'Pending Assignment',
    brand_name: encodeBrandWithPcs(version.brand_name, version.pieces_per_case),
    unit_name: version.unit_name || 'pc',
    image_url: version.image_url || null,
    ae_name: version.ae_name || null,
    ae_email: version.ae_email || null,
    company: version.company || null
  };
}

export function hasTrackedMetadataChanged(baseFields, incomingFields) {
  if (!baseFields || !incomingFields) return true;
  const a = createVersionSnapshot(baseFields, { versionId: 'cmp_a' });
  const b = createVersionSnapshot(incomingFields, { versionId: 'cmp_b' });

  const normStr = (v) => String(v || '').trim().toLowerCase();
  if (normStr(a.code) !== normStr(b.code)) return true;
  if (normStr(a.name) !== normStr(b.name)) return true;
  if (Math.abs(a.price - b.price) > 0.005) return true;
  if (Math.abs(a.price_with_vat - b.price_with_vat) > 0.005) return true;
  if (normStr(a.supplier_name) !== normStr(b.supplier_name)) return true;
  if (normStr(a.unit_name) !== normStr(b.unit_name)) return true;
  if ((a.pieces_per_case || null) !== (b.pieces_per_case || null)) return true;
  if (normStr(a.brand_name) !== normStr(b.brand_name)) return true;
  if (normStr(a.ae_name) !== normStr(b.ae_name)) return true;
  if (normStr(a.ae_email) !== normStr(b.ae_email)) return true;
  if (normStr(a.image_url) !== normStr(b.image_url)) return true;
  return false;
}

/**
 * Merges an incoming product save into `sku_versions` for a barcode row.
 *
 * - mode === 'new_version': Always appends a new version (preserving prior snapshot).
 * - mode === 'update_in_place': Updates the currently active default version in place.
 * - mode === 'auto': Appends a new version if tracked metadata changed on an existing row;
 *   otherwise updates in place.
 */
export function mergeProductVersionOnSave(existingRow, incomingFields, options = {}) {
  const {
    mode = 'auto',
    setAsDefault = true,
    label = '',
    updatedBy = null,
    timestamp = new Date().toISOString()
  } = options;

  if (!existingRow) {
    const initialVersion = createVersionSnapshot(incomingFields, {
      versionId: generateVersionId(),
      isDefault: true,
      label: toCleanString(label) || 'Initial Version',
      updatedBy,
      timestamp
    });
    return {
      sku_versions: [initialVersion],
      default_version_id: initialVersion.version_id,
      defaultVersion: initialVersion,
      topLevelDbFields: buildTopLevelDbFieldsFromVersion(initialVersion),
      addedNewVersion: true
    };
  }

  const existingVersions = normalizeProductVersions(existingRow);
  const currentDefault = existingVersions.find((v) => v.is_default) || existingVersions[existingVersions.length - 1];
  const mergedIncoming = {
    ...currentDefault,
    ...incomingFields
  };
  const changed = hasTrackedMetadataChanged(currentDefault, mergedIncoming);
  // Never append a duplicate identical version when no tracked metadata changed
  const shouldCreateNew = (mode === 'new_version' || mode === 'auto') && changed;

  if (!shouldCreateNew) {
    const updatedList = existingVersions.map((v) => {
      if (v.version_id !== currentDefault.version_id) return v;
      return createVersionSnapshot(
        {
          ...v,
          ...mergedIncoming,
          created_at: v.created_at
        },
        {
          versionId: v.version_id,
          isDefault: true,
          label: toCleanString(label) || v.label,
          updatedBy: updatedBy || v.updated_by,
          timestamp
        }
      );
    });
    const nextDefault = updatedList.find((v) => v.is_default) || updatedList[updatedList.length - 1];
    return {
      sku_versions: updatedList,
      default_version_id: nextDefault.version_id,
      defaultVersion: nextDefault,
      topLevelDbFields: buildTopLevelDbFieldsFromVersion(nextDefault),
      addedNewVersion: false
    };
  }

  const newVersion = createVersionSnapshot(mergedIncoming, {
    versionId: generateVersionId(),
    isDefault: setAsDefault !== false,
    label: toCleanString(label) || `Version ${existingVersions.length + 1}`,
    updatedBy,
    timestamp
  });

  const nextVersions =
    setAsDefault !== false
      ? [
          ...existingVersions.map((v) => ({ ...v, is_default: false })),
          { ...newVersion, is_default: true }
        ]
      : [...existingVersions, { ...newVersion, is_default: false }];

  const activeDefault = nextVersions.find((v) => v.is_default) || newVersion;
  return {
    sku_versions: nextVersions,
    default_version_id: activeDefault.version_id,
    defaultVersion: activeDefault,
    topLevelDbFields: buildTopLevelDbFieldsFromVersion(activeDefault),
    addedNewVersion: true
  };
}

/**
 * Switches the active Default version for a barcode row and returns the updated
 * `sku_versions`, `default_version_id`, and synchronized top-level DB fields.
 */
export function switchDefaultProductVersion(existingRow, targetVersionId, options = {}) {
  const cleanTarget = toCleanString(targetVersionId);
  if (!cleanTarget) throw new Error('Target version_id is required.');

  const versions = normalizeProductVersions(existingRow);
  const exists = versions.some((v) => v.version_id === cleanTarget);
  if (!exists) {
    throw new Error(`Version "${cleanTarget}" not found on this product.`);
  }

  const timestamp = options.timestamp || new Date().toISOString();
  const updatedVersions = versions.map((v) => ({
    ...v,
    is_default: v.version_id === cleanTarget,
    updated_at: v.version_id === cleanTarget ? timestamp : v.updated_at
  }));
  const nextDefault = updatedVersions.find((v) => v.version_id === cleanTarget);

  return {
    sku_versions: updatedVersions,
    default_version_id: nextDefault.version_id,
    defaultVersion: nextDefault,
    topLevelDbFields: buildTopLevelDbFieldsFromVersion(nextDefault)
  };
}

/**
 * Removes a non-default historical version from `sku_versions`.
 * Refuses to delete the currently active Default version or the last remaining version.
 */
export function deleteProductVersionFromList(existingRow, targetVersionId) {
  const cleanTarget = toCleanString(targetVersionId);
  if (!cleanTarget) throw new Error('Target version_id is required.');

  const versions = normalizeProductVersions(existingRow);
  if (versions.length <= 1) {
    throw new Error('Cannot remove the only remaining version on this barcode.');
  }

  const target = versions.find((v) => v.version_id === cleanTarget);
  if (!target) {
    throw new Error(`Version "${cleanTarget}" not found.`);
  }
  if (target.is_default) {
    throw new Error('Cannot remove the active Default version. Switch to another Default version first.');
  }

  const remaining = versions.filter((v) => v.version_id !== cleanTarget);
  const activeDefault = remaining.find((v) => v.is_default) || remaining[remaining.length - 1];
  return {
    sku_versions: remaining,
    default_version_id: activeDefault.version_id
  };
}

/**
 * Case B — Cross-Barcode SKU Relationship Builder.
 * Groups products by shared SKU (and explicit `replaces_barcode` / `replaced_by_barcode`
 * links) and classifies each row in a barcode transition as 'old' or 'new' so both
 * rows clearly display their Old Barcode <-> New Barcode relationship.
 */
export function buildSkuBarcodeRelationships(products = []) {
  const byId = new Map();
  const byBarcode = new Map();
  if (!Array.isArray(products) || products.length === 0) {
    return { byId, byBarcode };
  }

  const skuGroups = new Map();
  const productByBarcode = new Map();

  for (const p of products) {
    if (!p) continue;
    const bc = String(p.barcode || '').trim();
    if (bc) productByBarcode.set(bc, p);
    const skuKey = String(p.code || p.sku || '').trim().toLowerCase();
    if (skuKey) {
      if (!skuGroups.has(skuKey)) skuGroups.set(skuKey, []);
      skuGroups.get(skuKey).push(p);
    }
  }

  const getChronoRank = (p) => {
    const t = p?.created_at ? new Date(p.created_at).getTime() : 0;
    const idNum = Number(p?.id) || 0;
    return [Number.isFinite(t) ? t : 0, idNum];
  };

  const compareOldestFirst = (a, b) => {
    const [ta, ida] = getChronoRank(a);
    const [tb, idb] = getChronoRank(b);
    if (ta !== tb) return ta - tb;
    return ida - idb;
  };

  for (const p of products) {
    if (!p) continue;
    const bc = String(p.barcode || '').trim();
    const skuKey = String(p.code || p.sku || '').trim().toLowerCase();
    const sameSkuList = skuKey ? (skuGroups.get(skuKey) || []) : [];
    const siblings = sameSkuList.filter((other) => String(other.barcode || '').trim() !== bc);

    const explicitRoleRaw = String(p.barcode_role || '').trim().toLowerCase();
    const explicitReplaces = String(p.replaces_barcode || '').trim();
    const explicitReplacedBy = String(p.replaced_by_barcode || '').trim();

    const replacesSet = new Set();
    const replacedBySet = new Set();
    if (explicitReplaces && explicitReplaces !== bc) replacesSet.add(explicitReplaces);
    if (explicitReplacedBy && explicitReplacedBy !== bc) replacedBySet.add(explicitReplacedBy);

    // Reverse lookup from other rows pointing to this barcode
    for (const other of products) {
      if (!other) continue;
      const otherBc = String(other.barcode || '').trim();
      if (!otherBc || otherBc === bc) continue;
      if (String(other.replaces_barcode || '').trim() === bc) {
        replacedBySet.add(otherBc);
      }
      if (String(other.replaced_by_barcode || '').trim() === bc) {
        replacesSet.add(otherBc);
      }
    }

    const isSharedSku = sameSkuList.length > 1;
    const hasExplicitLink =
      explicitRoleRaw === 'old' ||
      explicitRoleRaw === 'new' ||
      replacesSet.size > 0 ||
      replacedBySet.size > 0;

    let role = 'active';
    let isExplicitRole = false;

    if (explicitRoleRaw === 'old' || explicitRoleRaw === 'new') {
      role = explicitRoleRaw;
      isExplicitRole = true;
    } else if (replacedBySet.size > 0 && replacesSet.size === 0) {
      role = 'old';
      isExplicitRole = true;
    } else if (replacesSet.size > 0 && replacedBySet.size === 0) {
      role = 'new';
      isExplicitRole = true;
    } else if (isSharedSku) {
      // Deterministic chronological fallback for existing shared-SKU rows:
      // newest row -> 'new', older row(s) -> 'old'
      const sorted = [...sameSkuList].sort(compareOldestFirst);
      const newest = sorted[sorted.length - 1];
      if (newest && String(newest.barcode || '').trim() === bc) {
        role = 'new';
        for (const s of sorted.slice(0, -1)) {
          const sbc = String(s.barcode || '').trim();
          if (sbc && sbc !== bc) replacesSet.add(sbc);
        }
      } else {
        role = 'old';
        const newestBc = String(newest?.barcode || '').trim();
        if (newestBc && newestBc !== bc) replacedBySet.add(newestBc);
      }
    }

    // If explicitly marked 'new' or 'old' without a target barcode, populate from SKU siblings
    if (role === 'new' && replacesSet.size === 0 && siblings.length > 0) {
      siblings.forEach((s) => {
        const sbc = String(s.barcode || '').trim();
        if (sbc) replacesSet.add(sbc);
      });
    } else if (role === 'old' && replacedBySet.size === 0 && siblings.length > 0) {
      const sortedSibs = [...siblings].sort(compareOldestFirst);
      const latestSib = sortedSibs[sortedSibs.length - 1];
      const sbc = String(latestSib?.barcode || '').trim();
      if (sbc) replacedBySet.add(sbc);
    }

    const rel = {
      isSharedSku: isSharedSku || hasExplicitLink,
      sharedCount: Math.max(sameSkuList.length, 1 + replacesSet.size + replacedBySet.size),
      role,
      isExplicitRole,
      replacesBarcodes: Array.from(replacesSet),
      replacedByBarcodes: Array.from(replacedBySet),
      siblingBarcodes: siblings.map((s) => ({
        id: s.id,
        barcode: String(s.barcode || '').trim(),
        name: s.name || '',
        barcode_role: s.barcode_role || 'active',
        created_at: s.created_at || null
      }))
    };

    if (p.id !== undefined && p.id !== null) byId.set(p.id, rel);
    if (bc) byBarcode.set(bc, rel);
  }

  return { byId, byBarcode };
}
