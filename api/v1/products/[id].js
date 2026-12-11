import { supabase } from '../../_lib/supabase.js';
import { requireApiKey, sendJson, setCorsHeaders } from '../../_lib/auth.js';
import lookupHandler from '../../_lib/lookupHandler.js';

export default async function handler(req, res) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Gracefully route /api/v1/products/lookup to lookupHandler if invoked by dynamic router
  if (req.query?.id === 'lookup' || req.url?.includes('/lookup')) {
    return lookupHandler(req, res);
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
      .order('is_default_for_barcode', { ascending: false })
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
        data: rows[0],
        alternateMatchesCount: Math.max(0, rows.length - 1),
        alternateMatches: rows.slice(1)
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
      const allowedFields = [
        'barcode',
        'name',
        'code',
        'price',
        'price_with_vat',
        'supplier_name',
        'brand_name',
        'unit_name',
        'image_url',
        'is_verified',
        'is_default_for_barcode',
        'is_default_for_sku'
      ];
      const updateData = { updated_at: new Date().toISOString() };

      for (const field of allowedFields) {
        if (body && body[field] !== undefined) {
          updateData[field] = body[field];
        }
      }

      const effectiveBarcode = String(updateData.barcode !== undefined ? updateData.barcode : target.barcode || '').trim();
      const effectiveCode = (updateData.code !== undefined ? updateData.code : target.code)
        ? String(updateData.code !== undefined ? updateData.code : target.code).trim()
        : null;

      if (updateData.is_default_for_barcode === true && effectiveBarcode) {
        await supabase
          .from('products')
          .update({ is_default_for_barcode: false })
          .eq('barcode', effectiveBarcode)
          .eq('is_default_for_barcode', true)
          .neq('id', target.id);
      }
      if (updateData.is_default_for_sku === true && effectiveCode) {
        await supabase
          .from('products')
          .update({ is_default_for_sku: false })
          .ilike('code', effectiveCode)
          .eq('is_default_for_sku', true)
          .neq('id', target.id);
      }

      const { data, error } = await supabase
        .from('products')
        .update(updateData)
        .eq('id', target.id)
        .select('*')
        .single();

      if (error) {
        return sendJson(res, 500, { success: false, error: 'UPDATE_ERROR', message: error.message });
      }

      return sendJson(res, 200, {
        success: true,
        message: `Product ${data.name} updated by ${client.name}.`,
        data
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
