import { supabase } from '../../_lib/supabase.js';
import { requireApiKey, sendJson, setCorsHeaders } from '../../_lib/auth.js';
import { normalizeLedgerStatus, normalizeDeductionSiNumbers } from '../../../src/utils/ledgerHelpers.js';

export default async function handler(req, res) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const client = await requireApiKey(req, res);
  if (!client) return;

  // 1. GET: List credit memos
  if (req.method === 'GET') {
    try {
      const { search, rma_number, barcode, limit = '50', offset = '0' } = req.query;

      const numLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
      const numOffset = Math.max(parseInt(offset, 10) || 0, 0);

      let query = supabase
        .from('credit_memos')
        .select('*', { count: 'exact' });

      if (rma_number) {
        query = query.eq('rma_number', rma_number.trim());
      }
      if (barcode) {
        query = query.eq('barcode', barcode.trim());
      }
      if (search) {
        query = query.or(`credit_memo_number.ilike.%${search}%,pull_out_ref.ilike.%${search}%,product_name.ilike.%${search}%,customer_ae_name.ilike.%${search}%`);
      }

      query = query
        .order('created_at', { ascending: false })
        .range(numOffset, numOffset + numLimit - 1);

      const { data, count, error } = await query;

      if (error) {
        return sendJson(res, 500, { success: false, error: 'DATABASE_ERROR', message: error.message });
      }

      const isTestRequested = req.query.test_mode === 'true' || req.query.is_test === 'true' || req.headers['x-test-mode'] === 'true';
      const statusFilter = req.query.status ? normalizeLedgerStatus(req.query.status) : null;
      const filteredData = (data || [])
        .filter(m => {
          const isTest = Boolean(
            (m.notes && m.notes.includes('[TEST_MODE]')) ||
            /^CM-TEST-/i.test(String(m.credit_memo_number || ''))
          );
          return isTestRequested ? isTest : !isTest;
        })
        .map(m => ({
          ...m,
          status: normalizeLedgerStatus(m.status),
          deduction_si_numbers: normalizeDeductionSiNumbers(m.deduction_si_numbers)
        }))
        .filter(m => (!statusFilter || m.status === statusFilter));

      return sendJson(res, 200, {
        success: true,
        client: client.name,
        test_mode: isTestRequested,
        total: filteredData.length,
        limit: numLimit,
        offset: numOffset,
        data: filteredData
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: 'SERVER_ERROR', message: err.message });
    }
  }

  // 2. POST: Issue Credit Memo
  if (req.method === 'POST') {
    try {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch (e) {}
      }

      const {
        rma_number,
        barcode,
        product_name,
        sku,
        supplier_name = 'Savemore',
        company = 'Wholesale Distribution',
        customer_ae_name,
        customer_ae_email,
        quantity = 1,
        unit_name = 'pc',
        unit_price = 0,
        pull_out_ref,
        pull_out_date,
        credit_amount,
        status,
        deduction_si_numbers,
        notes
      } = body || {};

      if (!rma_number || !barcode || !product_name || !pull_out_ref || credit_amount === undefined) {
        return sendJson(res, 400, {
          success: false,
          error: 'VALIDATION_ERROR',
          message: '"rma_number", "barcode", "product_name", "pull_out_ref", and "credit_amount" are required.'
        });
      }

      // Standardized CM Number: CM-[YEAR]-[4-DIGIT-ASCENDING]-[4-CHAR-ALPHANUMERIC]
      // Example: CM-2026-0001-6TYH
      const currentYear = new Date().getFullYear();
      let nextSeq = 1;
      try {
        const { count } = await supabase.from('credit_memos').select('*', { count: 'exact', head: true });
        if (typeof count === 'number' && count >= 0) {
          nextSeq = count + 1;
        }
      } catch (countErr) {
        console.warn('Count query notice for CM sequence:', countErr.message);
      }

      const seqStr = String(nextSeq).padStart(4, '0');
      const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
      let rand = '';
      for (let i = 0; i < 4; i++) {
        rand += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      const isTestReq = Boolean(body?.is_test === true || req.query.test_mode === 'true' || req.headers['x-test-mode'] === 'true');
      const cmNumber = `CM-${isTestReq ? 'TEST-' : ''}${currentYear}-${seqStr}-${rand}`;

      const numQty = parseFloat(quantity) || 1;
      const numUnitPrice = parseFloat(unit_price) || 0;
      const calculatedAmount = numQty * numUnitPrice;
      const finalCreditAmount = parseFloat(credit_amount) || calculatedAmount;

      const payload = {
        credit_memo_number: cmNumber,
        rma_number: String(rma_number).trim(),
        barcode: String(barcode).trim(),
        product_name: String(product_name).trim(),
        sku: sku ? String(sku).trim() : null,
        supplier_name: supplier_name || 'Savemore',
        company: company || 'Wholesale Distribution',
        customer_ae_name: customer_ae_name || null,
        customer_ae_email: customer_ae_email || null,
        quantity: numQty,
        unit_name: unit_name || 'pc',
        unit_price: numUnitPrice,
        amount: calculatedAmount,
        pull_out_ref: String(pull_out_ref).trim(),
        pull_out_date: pull_out_date || new Date().toISOString().slice(0, 10),
        credit_amount: finalCreditAmount,
        credit_issued_by: `${client.name} (API)`,
        credit_issued_at: new Date().toISOString(),
        notes: isTestReq
          ? `[TEST_MODE] ${notes || `Issued via REST API by ${client.name}`}`
          : (notes || `Issued via REST API by ${client.name}`),
        status: normalizeLedgerStatus(status || 'generated')
      };

      const cleanDeductionSis = normalizeDeductionSiNumbers(deduction_si_numbers);
      const { data, error } = await supabase
        .from('credit_memos')
        .insert(payload)
        .select('*')
        .single();

      if (error) {
        return sendJson(res, 500, { success: false, error: 'INSERT_ERROR', message: error.message });
      }

      return sendJson(res, 201, {
        success: true,
        message: `Credit Memo ${cmNumber} issued successfully by ${client.name}.`,
        data: {
          ...data,
          status: normalizeLedgerStatus(data?.status),
          deduction_si_numbers: cleanDeductionSis
        }
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: 'SERVER_ERROR', message: err.message });
    }
  }

  return sendJson(res, 405, { success: false, error: 'METHOD_NOT_ALLOWED', message: `Method ${req.method} not allowed.` });
}
