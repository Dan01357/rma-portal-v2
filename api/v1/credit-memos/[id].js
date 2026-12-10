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

  const { id } = req.query;
  if (!id) {
    return sendJson(res, 400, { success: false, error: 'BAD_REQUEST', message: 'Credit Memo ID or CM Number is required in URL.' });
  }

  const cleanId = String(id).trim();
  const isNumeric = /^\d+$/.test(cleanId);

  const matchCM = (query) => {
    return isNumeric ? query.eq('id', parseInt(cleanId, 10)) : query.eq('credit_memo_number', cleanId);
  };

  // 1. GET: Fetch Credit Memo
  if (req.method === 'GET') {
    try {
      const { data, error } = await matchCM(supabase.from('credit_memos').select('*')).maybeSingle();

      if (error) {
        return sendJson(res, 500, { success: false, error: 'DATABASE_ERROR', message: error.message });
      }

      if (!data) {
        return sendJson(res, 404, { success: false, error: 'NOT_FOUND', message: `Credit Memo ${cleanId} not found.` });
      }

      return sendJson(res, 200, {
        success: true,
        data: {
          ...data,
          status: normalizeLedgerStatus(data.status),
          deduction_si_numbers: normalizeDeductionSiNumbers(data.deduction_si_numbers)
        }
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: 'SERVER_ERROR', message: err.message });
    }
  }

  // 2. PATCH: Update Credit Memo Status ('generated' | 'settled' | 'cancelled') & optional Deduction SI #(s)
  if (req.method === 'PATCH') {
    try {
      let body = req.body;
      if (typeof body === 'string') {
        try { body = JSON.parse(body); } catch {}
      }
      const { status, deduction_si_numbers, settlement_notes } = body || {};
      const normalizedStatus = status ? normalizeLedgerStatus(status) : undefined;
      const cleanSiList = deduction_si_numbers !== undefined
        ? normalizeDeductionSiNumbers(deduction_si_numbers)
        : undefined;
      const nowIso = new Date().toISOString();

      const { data: existing, error: fetchErr } = await matchCM(supabase.from('credit_memos').select('*')).maybeSingle();
      if (fetchErr) return sendJson(res, 500, { success: false, error: 'DATABASE_ERROR', message: fetchErr.message });
      if (!existing) return sendJson(res, 404, { success: false, error: 'NOT_FOUND', message: `Credit Memo ${cleanId} not found.` });

      const nextStatus = normalizedStatus || normalizeLedgerStatus(existing.status);
      const nextSiList = cleanSiList !== undefined ? cleanSiList : normalizeDeductionSiNumbers(existing.deduction_si_numbers);
      const nextNotes = settlement_notes !== undefined ? String(settlement_notes || '').trim() : String(existing.settlement_notes || '').trim();

      const { error: updErr } = await matchCM(
        supabase.from('credit_memos').update({
          status: nextStatus,
          updated_at: nowIso
        })
      );
      if (updErr) {
        return sendJson(res, 500, { success: false, error: 'UPDATE_ERROR', message: updErr.message });
      }

      // Sync status & deduction_si_numbers into rma_settings.consolidated_cm_items_store
      try {
        const { data: settingRow } = await supabase
          .from('rma_settings')
          .select('value')
          .eq('key', 'consolidated_cm_items_store')
          .maybeSingle();
        const store = (settingRow?.value && typeof settingRow.value === 'object') ? settingRow.value : {};
        const cmKey = existing.credit_memo_number;
        store[cmKey] = {
          ...(store[cmKey] || {}),
          status: nextStatus,
          deduction_si_numbers: nextSiList,
          settlement_notes: nextNotes,
          updated_by: `${client.name} (API)`,
          updated_at: nowIso
        };
        await supabase.from('rma_settings').upsert({
          key: 'consolidated_cm_items_store',
          value: store,
          updated_at: nowIso
        }, { onConflict: 'key' });
      } catch {}

      return sendJson(res, 200, {
        success: true,
        message: `Credit Memo ${existing.credit_memo_number} updated to ${nextStatus}.`,
        data: {
          ...existing,
          status: nextStatus,
          deduction_si_numbers: nextSiList,
          settlement_notes: nextNotes,
          updated_at: nowIso
        }
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: 'SERVER_ERROR', message: err.message });
    }
  }

  // 2. DELETE: Remove Credit Memo
  if (req.method === 'DELETE') {
    try {
      const { data, error } = await matchCM(
        supabase.from('credit_memos').delete().select('id, credit_memo_number, product_name')
      ).maybeSingle();

      if (error) {
        return sendJson(res, 500, { success: false, error: 'DELETE_ERROR', message: error.message });
      }

      if (!data) {
        return sendJson(res, 404, { success: false, error: 'NOT_FOUND', message: `Credit Memo ${cleanId} not found.` });
      }

      return sendJson(res, 200, {
        success: true,
        message: `Credit Memo ${data.credit_memo_number} deleted by ${client.name}.`,
        deleted: data
      });
    } catch (err) {
      return sendJson(res, 500, { success: false, error: 'SERVER_ERROR', message: err.message });
    }
  }

  return sendJson(res, 405, { success: false, error: 'METHOD_NOT_ALLOWED', message: `Method ${req.method} not allowed.` });
}
