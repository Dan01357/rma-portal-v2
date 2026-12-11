import { supabase } from '../../_lib/supabase.js';
import { requireApiKey, sendJson, setCorsHeaders } from '../../_lib/auth.js';

export default async function handler(req, res) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const client = await requireApiKey(req, res);
  if (!client) return;

  // 1. GET: Search / list products
  if (req.method === 'GET') {
    try {
      const { barcode, code, search, limit = '50', offset = '0' } = req.query;

      const numLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
      const numOffset = Math.max(parseInt(offset, 10) || 0, 0);

      let query = supabase
        .from('products')
        .select('*', { count: 'exact' });

      if (barcode) {
        query = query.eq('barcode', barcode.trim());
      }
      if (code) {
        query = query.ilike('code', code.trim());
      }
      if (search) {
        query = query.or(`name.ilike.%${search}%,code.ilike.%${search}%,barcode.ilike.%${search}%`);
      }

      query = query
        .order('name', { ascending: true })
        .range(numOffset, numOffset + numLimit - 1);

      const { data, count, error } = await query;

      if (error) {
        return sendJson(res, 500, { success: false, error: 'DATABASE_ERROR', message: error.message });
      }

      return sendJson(res, 200, {
        success: true,
        client: client.name,
        total: count || 0,
        limit: numLimit,
        offset: numOffset,
        data: data || []
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: 'SERVER_ERROR', message: err.message });
    }
  }

  // 2. POST: Create or upsert product
  if (req.method === 'POST') {
    try {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch (e) {}
      }

      const {
        id,
        barcode,
        name,
        code,
        price = 0,
        price_with_vat = 0,
        supplier_name = 'Savemore',
        brand_name,
        unit_name = 'pc',
        image_url
      } = body || {};

      if (!barcode || !name) {
        return sendJson(res, 400, {
          success: false,
          error: 'VALIDATION_ERROR',
          message: '"barcode" and "name" are required.'
        });
      }

      const cleanBarcode = String(barcode).trim();
      const cleanCode = code ? String(code).trim() : null;

      // Match existing row by numeric id OR unique barcode (1 Barcode = 1 Row; 1 SKU = Many Barcodes)
      let existingRow = null;
      if (id !== undefined && id !== null && /^\d+$/.test(String(id).trim())) {
        const { data: byId } = await supabase
          .from('products')
          .select('id, barcode, code')
          .eq('id', Number(id))
          .limit(1);
        if (byId && byId.length > 0) existingRow = byId[0];
      }
      if (!existingRow) {
        const { data: byBarcode } = await supabase
          .from('products')
          .select('id, barcode, code')
          .eq('barcode', cleanBarcode)
          .limit(1);
        if (byBarcode && byBarcode.length > 0) existingRow = byBarcode[0];
      }

      const payload = {
        barcode: cleanBarcode,
        name: String(name).trim(),
        code: cleanCode,
        price: parseFloat(price) || 0,
        price_with_vat: parseFloat(price_with_vat) || 0,
        supplier_name: supplier_name ? String(supplier_name).trim() : 'Savemore',
        brand_name: brand_name ? String(brand_name).trim() : null,
        unit_name: unit_name || 'pc',
        image_url: image_url || null,
        is_verified: true,
        updated_at: new Date().toISOString()
      };

      let data = null;
      let error = null;

      if (existingRow?.id) {
        const resUpd = await supabase
          .from('products')
          .update(payload)
          .eq('id', existingRow.id)
          .select('*')
          .single();
        data = resUpd.data;
        error = resUpd.error;
      } else {
        const resIns = await supabase
          .from('products')
          .insert(payload)
          .select('*')
          .single();
        data = resIns.data;
        error = resIns.error;
      }

      if (error) {
        return sendJson(res, 500, { success: false, error: 'UPSERT_ERROR', message: error.message });
      }

      return sendJson(res, existingRow ? 200 : 201, {
        success: true,
        message: `Product ${data.name} (${data.barcode}${data.code ? ` / ${data.code}` : ''}) ${existingRow ? 'updated' : 'created'} successfully by ${client.name}.`,
        data
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: 'SERVER_ERROR', message: err.message });
    }
  }

  return sendJson(res, 405, { success: false, error: 'METHOD_NOT_ALLOWED', message: `Method ${req.method} not allowed.` });
}
