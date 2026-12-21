import { supabase } from '../../_lib/supabase.js';
import { requireApiKey, sendJson, setCorsHeaders } from '../../_lib/auth.js';
import {
  applyDefaultVersionToProduct,
  mergeProductVersionOnSave,
  switchDefaultProductVersion
} from '../../_lib/productVersioning.js';

export default async function handler(req, res) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Gracefully route /api/v1/products/lookup to lookupHandler if invoked by dynamic router
  if (req.query?.id === 'lookup' || req.url?.includes('/lookup')) {
    const { default: lookupHandler } = await import('../../_lib/lookupHandler.js');
    return lookupHandler(req, res);
  }

  // Gracefully route /api/receiving (and /api/v1/products/receiving) to receivingLookupHandler
  if (req.query?.id === 'receiving' || req.url?.includes('/receiving')) {
    const { default: receivingLookupHandler } = await import('../../_lib/receivingLookupHandler.js');
    return receivingLookupHandler(req, res);
  }

  const client = await requireApiKey(req, res);
  if (!client) return;

  const { id } = req.query;
  if (!id) {
    return sendJson(res, 400, { success: false, error: 'BAD_REQUEST', message: 'Product ID or Barcode is required in URL.' });
  }

  const cleanId = String(id).trim();
  const isNumeric = /^\d+$/.test(cleanId);

  const resolveMatchingRows = async () => {
    if (isNumeric) {
      const { data: byId, error: errId } = await supabase
        .from('products')
        .select('*')
        .eq('id', Number(cleanId))
        .limit(1);
      if (errId) return { rows: [], error: errId, matchedById: false };
      if (byId && byId.length > 0) return { rows: byId, error: null, matchedById: true };
    }
    const { data: byBarcode, error: errB } = await supabase
      .from('products')
      .select('*')
      .eq('barcode', cleanId)
      .order('updated_at', { ascending: false })
      .limit(50);
    return { rows: byBarcode || [], error: errB, matchedById: false };
  };

  // 1. GET: Fetch product (prioritizes numeric ID, or Default Match when queried by shared barcode)
  if (req.method === 'GET') {
    try {
      const { rows, error } = await resolveMatchingRows();

      if (error) {
        return sendJson(res, 500, { success: false, error: 'DATABASE_ERROR', message: error.message });
      }

      if (!rows || rows.length === 0) {
        return sendJson(res, 404, { success: false, error: 'NOT_FOUND', message: `Product ${cleanId} not found.` });
      }

      return sendJson(res, 200, {
        success: true,
        data: applyDefaultVersionToProduct(rows[0]),
        alternateMatchesCount: Math.max(0, rows.length - 1),
        alternateMatches: rows.slice(1).map((r) => applyDefaultVersionToProduct(r))
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: 'SERVER_ERROR', message: err.message });
    }
  }

  // 2. PATCH: Update product (strictly updates resolved row by ID; handles default flag promotion)
  if (req.method === 'PATCH' || req.method === 'PUT') {
    try {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch (e) {}
      }

      const { rows, error: findErr } = await resolveMatchingRows();
      if (findErr) {
        return sendJson(res, 500, { success: false, error: 'DATABASE_ERROR', message: findErr.message });
      }
      if (!rows || rows.length === 0) {
        return sendJson(res, 404, { success: false, error: 'NOT_FOUND', message: `Product ${cleanId} not found.` });
      }

      const target = rows[0];
      const updateData = { updated_at: new Date().toISOString() };

      // Case A: Explicit Default Version Switch (without creating a new version)
      if (body?.default_version_id && !body?.name && !body?.code && body?.price === undefined) {
        try {
          const switched = switchDefaultProductVersion(target, body.default_version_id, {
            updatedBy: client.name
          });
          Object.assign(updateData, switched.topLevelDbFields, {
            sku_versions: switched.sku_versions,
            default_version_id: switched.default_version_id
          });
        } catch (vErr) {
          return sendJson(res, 400, { success: false, error: 'INVALID_VERSION', message: vErr.message });
        }
      } else {
        const metadataFields = [
          'name',
          'code',
          'price',
          'price_with_vat',
          'supplier_name',
          'brand_name',
          'unit_name',
          'image_url'
        ];
        const hasMetadataUpdate = metadataFields.some((f) => body && body[f] !== undefined);
        if (hasMetadataUpdate) {
          const incoming = {};
          for (const f of metadataFields) {
            if (body[f] !== undefined) incoming[f] = body[f];
          }
          const merged = mergeProductVersionOnSave(target, incoming, {
            mode: body?.version_mode || 'auto',
            setAsDefault: body?.set_as_default !== false,
            label: body?.version_label || '',
            updatedBy: client.name
          });
          Object.assign(updateData, merged.topLevelDbFields, {
            sku_versions: merged.sku_versions,
            default_version_id: merged.default_version_id
          });
        }
        if (body?.barcode !== undefined) updateData.barcode = body.barcode;
        if (body?.is_verified !== undefined) updateData.is_verified = body.is_verified;
        if (body?.barcode_role !== undefined) {
          updateData.barcode_role = ['active', 'new', 'old'].includes(String(body.barcode_role).toLowerCase())
            ? String(body.barcode_role).toLowerCase()
            : 'active';
        }
        if (body?.replaces_barcode !== undefined) updateData.replaces_barcode = body.replaces_barcode || null;
        if (body?.replaced_by_barcode !== undefined) updateData.replaced_by_barcode = body.replaced_by_barcode || null;
      }

      let { data, error } = await supabase
        .from('products')
        .update(updateData)
        .eq('id', target.id)
        .select('*')
        .single();

      for (let attempt = 0; attempt < 6 && error; attempt++) {
        const errMsg = String(error?.message || '');
        const colMatch = errMsg.match(/Could not find the '([^']+)' column/i) || errMsg.match(/column products\.([a-zA-Z0-9_]+) does not exist/i);
        if (colMatch && colMatch[1] && colMatch[1] in updateData) {
          delete updateData[colMatch[1]];
          const retry = await supabase.from('products').update(updateData).eq('id', target.id).select('*').single();
          data = retry.data;
          error = retry.error;
        } else {
          break;
        }
      }

      if (error) {
        return sendJson(res, 500, { success: false, error: 'UPDATE_ERROR', message: error.message });
      }

      return sendJson(res, 200, {
        success: true,
        message: `Product ${data.name} updated by ${client.name}.`,
        data: applyDefaultVersionToProduct(data)
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: 'SERVER_ERROR', message: err.message });
    }
  }

  // 3. DELETE: Remove product (strictly deletes single row by ID; refuses ambiguous shared barcode)
  if (req.method === 'DELETE') {
    try {
      const { rows, error: findErr, matchedById } = await resolveMatchingRows();
      if (findErr) {
        return sendJson(res, 500, { success: false, error: 'DATABASE_ERROR', message: findErr.message });
      }
      if (!rows || rows.length === 0) {
        return sendJson(res, 404, { success: false, error: 'NOT_FOUND', message: `Product ${cleanId} not found.` });
      }
      if (!matchedById && rows.length > 1) {
        return sendJson(res, 409, {
          success: false,
          error: 'AMBIGUOUS_BARCODE',
          message: `Barcode ${cleanId} is shared across ${rows.length} SKU mappings. Specify the numeric product ID to delete a specific mapping.`
        });
      }

      const { data, error } = await supabase
        .from('products')
        .delete()
        .eq('id', rows[0].id)
        .select('id, barcode, code, name')
        .single();

      if (error) {
        return sendJson(res, 500, { success: false, error: 'DELETE_ERROR', message: error.message });
      }

      return sendJson(res, 200, {
        success: true,
        message: `Product ${data.name} (${data.barcode}) deleted by ${client.name}.`,
        deleted: data
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: 'SERVER_ERROR', message: err.message });
    }
  }

  return sendJson(res, 405, { success: false, error: 'METHOD_NOT_ALLOWED', message: `Method ${req.method} not allowed.` });
}
