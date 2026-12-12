import { supabase } from '../../_lib/supabase.js';
import { requireApiKey, sendJson, setCorsHeaders } from '../../_lib/auth.js';
import { applyDefaultVersionToProduct, mergeProductVersionOnSave } from '../../_lib/productVersioning.js';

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
        data: (data || []).map((row) => applyDefaultVersionToProduct(row))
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
        image_url,
        version_mode = 'auto',
        version_label = '',
        set_as_default = true,
        barcode_role,
        replaces_barcode,
        replaced_by_barcode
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
          .select('*')
          .eq('id', Number(id))
          .limit(1);
        if (byId && byId.length > 0) existingRow = byId[0];
      }
      if (!existingRow) {
        const { data: byBarcode } = await supabase
          .from('products')
          .select('*')
          .eq('barcode', cleanBarcode)
          .limit(1);
        if (byBarcode && byBarcode.length > 0) existingRow = byBarcode[0];
      }

      const versionMerged = mergeProductVersionOnSave(
        existingRow,
        {
          code: cleanCode,
          name: String(name).trim(),
          price: parseFloat(price) || 0,
          price_with_vat: parseFloat(price_with_vat) || 0,
          supplier_name: supplier_name ? String(supplier_name).trim() : 'Savemore',
          brand_name: brand_name ? String(brand_name).trim() : null,
          unit_name: unit_name || 'pc',
          image_url: image_url || null
        },
        {
          mode: version_mode,
          setAsDefault: set_as_default !== false,
          label: version_label,
          updatedBy: client.name
        }
      );

      const payload = {
        barcode: cleanBarcode,
        ...versionMerged.topLevelDbFields,
        sku_versions: versionMerged.sku_versions,
        default_version_id: versionMerged.default_version_id,
        ...(barcode_role !== undefined ? { barcode_role: ['active', 'new', 'old'].includes(String(barcode_role).toLowerCase()) ? String(barcode_role).toLowerCase() : 'active' } : {}),
        ...(replaces_barcode !== undefined ? { replaces_barcode: replaces_barcode ? String(replaces_barcode).trim() : null } : {}),
        ...(replaced_by_barcode !== undefined ? { replaced_by_barcode: replaced_by_barcode ? String(replaced_by_barcode).trim() : null } : {}),
        is_verified: true,
        updated_at: new Date().toISOString()
      };

      const executeWrite = async (p) => {
        if (existingRow?.id) {
          return await supabase
            .from('products')
            .update(p)
            .eq('id', existingRow.id)
            .select('*')
            .single();
        }
        return await supabase
          .from('products')
          .insert(p)
          .select('*')
          .single();
      };

      let { data, error } = await executeWrite(payload);

      // Strip unknown columns defensively if migration hasn't run yet
      for (let attempt = 0; attempt < 6 && error; attempt++) {
        const errMsg = String(error?.message || '');
        const colMatch = errMsg.match(/Could not find the '([^']+)' column/i) || errMsg.match(/column products\.([a-zA-Z0-9_]+) does not exist/i);
        if (colMatch && colMatch[1] && colMatch[1] in payload) {
          delete payload[colMatch[1]];
          const retry = await executeWrite(payload);
          data = retry.data;
          error = retry.error;
        } else {
          break;
        }
      }

      if (error) {
        return sendJson(res, 500, { success: false, error: 'UPSERT_ERROR', message: error.message });
      }

      return sendJson(res, existingRow ? 200 : 201, {
        success: true,
        message: `Product ${data.name} (${data.barcode}${data.code ? ` / ${data.code}` : ''}) ${existingRow ? 'updated' : 'created'} successfully by ${client.name}.`,
        data: applyDefaultVersionToProduct(data)
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: 'SERVER_ERROR', message: err.message });
    }
  }

  return sendJson(res, 405, { success: false, error: 'METHOD_NOT_ALLOWED', message: `Method ${req.method} not allowed.` });
}
