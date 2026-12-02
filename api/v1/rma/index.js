import { supabase } from '../../_lib/supabase.js';
import { requireApiKey, sendJson, setCorsHeaders } from '../../_lib/auth.js';
import { handleRmaEmailEdit } from '../../_lib/rmaEmailEditHandler.js';
import {
  parseItemsArray,
  resolveApiReorderStatus,
  getItemNeedsReorder,
  normalizeWarehouseLocation,
  isTestRecord,
  isTrashedRecord,
  isArchivedRecord,
  buildFlatRmaItemRecord,
  buildPoItemRecord,
  buildGroupedRmaTicketRecord,
  serializeRmaListRows
} from '../../_lib/rmaApiSerializer.js';

export default async function handler(req, res) {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // Email-bound Google Identity RMA Editor route (enforces Supabase OAuth JWT + Invite Token)
  if (req.query?.action === 'email-edit') {
    return handleRmaEmailEdit(req, res);
  }

  // 1. Authenticate API Key
  const client = await requireApiKey(req, res);
  if (!client) return; // Response already sent by middleware

  // 2. GET: List RMA Reports (default ?view=flat item-level rows; optional ?view=grouped ticket header + items[])
  if (req.method === 'GET') {
    try {
      const {
        rma_type,
        status,
        barcode,
        search,
        disposition,
        condition_grade,
        warehouse_location,
        queue,
        is_parent,
        view,
        test_mode,
        is_test,
        lifecycle = 'active',
        limit = '50',
        offset = '0'
      } = req.query;

      const isTestModeRequested = test_mode === 'true' || is_test === 'true' || req.headers['x-test-mode'] === 'true';
      const rawView = String(view || '').trim().toLowerCase();
      const isPoItemsView = rawView === 'po_items' || rawView === 'compact';
      const resolvedView = isPoItemsView
        ? 'po_items'
        : ((rawView === 'grouped' || is_parent === 'true') ? 'grouped' : 'flat');
      const isParentOnly = is_parent === 'true' && rawView !== 'flat' && !isPoItemsView;

      const numLimit = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
      const numOffset = Math.max(parseInt(offset, 10) || 0, 0);

      const [{ data: rawReports, error }, { data: catalogProducts }] = await Promise.all([
        supabase.from('rma_reports').select('*').order('created_at', { ascending: false }),
        supabase.from('products').select('barcode, code, name, supplier_name, price, price_with_vat, pieces_per_case')
      ]);

      if (error) {
        console.error('[API v1 RMA GET] Query error:', error);
        return sendJson(res, 500, {
          success: false,
          error: 'DATABASE_ERROR',
          message: error.message
        });
      }

      const productByBarcode = new Map();
      (catalogProducts || []).forEach((p) => {
        if (p && p.barcode) {
          productByBarcode.set(String(p.barcode).trim(), p);
        }
      });

      const allRows = Array.isArray(rawReports) ? rawReports : [];
      // For po_items/compact, serialize as flat first so all live/test/trash/queue/search filters
      // evaluate accurately, then project each paginated record with buildPoItemRecord().
      const serializedList = serializeRmaListRows(allRows, {
        view: isPoItemsView ? 'flat' : resolvedView,
        isParentOnly,
        productByBarcode,
        queue
      });

      const FINALIZED_RESTOCK = new Set(['restocked', 'closed', 'resolved', 'scrapped', 'disposed', 'rejected', 'deleted']);
      const FINALIZED_SCRAP = new Set(['scrapped', 'disposed', 'closed', 'resolved', 'restocked', 'rejected', 'deleted']);

      const filtered = serializedList.filter((item) => {
        // Scope filter: Live Production vs Sandbox Test Mode
        const itemIsTest = isTestRecord(item);
        if (isTestModeRequested && !itemIsTest) return false;
        if (!isTestModeRequested && itemIsTest) return false;

        // Lifecycle filter: active vs archived vs trashed
        const itemIsTrashed = isTrashedRecord(item);
        const itemIsArchived = isArchivedRecord(item);
        if (lifecycle === 'trashed') {
          if (!itemIsTrashed) return false;
        } else if (lifecycle === 'archived') {
          if (!itemIsArchived) return false;
        } else {
          if (itemIsTrashed || itemIsArchived) return false;
        }

        if (rma_type && item.rma_type !== rma_type) return false;
        if (barcode) {
          const wantBc = String(barcode).trim();
          const lineMatches = resolvedView === 'grouped' && Array.isArray(item.items)
            ? item.items.some((it) => String(it?.barcode || '').trim() === wantBc)
            : String(item.barcode || '').trim() === wantBc;
          if (!lineMatches) return false;
        }

        const itemDisp = String(item.disposition || '').toLowerCase();
        const itemStatus = String(item.status || 'received_at_dock').toLowerCase().trim();
        const itemWorkflowRes = String(item.ai_document_metadata?.workflow_resolution || '').toLowerCase();
        const isOutcomeFinalized = itemWorkflowRes === 'restocked' || itemWorkflowRes === 'scrapped_no_reorder';
        const reorderInfo = resolveApiReorderStatus(item);

        if (req.query?.reorder_status) {
          const wantReorder = String(req.query.reorder_status).trim().toLowerCase();
          if (wantReorder === 'reordered' && !reorderInfo.isReordered) return false;
          if ((wantReorder === 'pending' || wantReorder === 'pending_reorder') && reorderInfo.isReordered) return false;
        }

        if (queue) {
          const cleanQueue = String(queue).trim().toLowerCase();
          const needsReorderFlag = getItemNeedsReorder(item);

          if (cleanQueue === 'restock') {
            const isRestockDisp = itemDisp.includes('restock') || itemDisp.includes('replacement stock received');
            if (!isRestockDisp) return false;
            if (FINALIZED_RESTOCK.has(itemStatus) || isOutcomeFinalized) return false;
          } else if (cleanQueue === 'reorder' || cleanQueue === 'scrap' || cleanQueue === 'scrapped') {
            const isLossDisp = itemDisp.includes('scrap') || itemDisp.includes('dispose') || itemDisp.includes('reorder') || itemDisp.includes('rtv') || itemDisp.includes('vendor') || itemDisp.includes('buffer') || itemDisp.includes('claim rejected by vendor') || itemDisp.includes('pending vendor pickup');
            const isExcluded = itemDisp.includes('restock') || itemDisp.includes('replacement stock received') || itemDisp.includes('quarantine') || itemDisp.includes('hold') || itemStatus === 'rejected' || itemDisp.includes('8- rejected');
            if (!isLossDisp || isExcluded) return false;
            if (needsReorderFlag === false) return false;
            if (reorderInfo.isReordered || FINALIZED_SCRAP.has(itemStatus) || isOutcomeFinalized) return false;
          } else if (cleanQueue === 'scrap_no_reorder') {
            const isLossDisp = itemDisp.includes('scrap') || itemDisp.includes('dispose') || itemDisp.includes('reorder') || itemDisp.includes('rtv') || itemDisp.includes('vendor') || itemDisp.includes('buffer') || itemDisp.includes('claim rejected by vendor') || itemDisp.includes('pending vendor pickup');
            const isExcluded = itemDisp.includes('restock') || itemDisp.includes('replacement stock received') || itemDisp.includes('quarantine') || itemDisp.includes('hold') || itemStatus === 'rejected' || itemDisp.includes('8- rejected');
            if (!isLossDisp || isExcluded) return false;
            if (needsReorderFlag !== false) return false;
            if (FINALIZED_SCRAP.has(itemStatus) || isOutcomeFinalized) return false;
          } else if (cleanQueue === 'rtv_debit' || cleanQueue === 'rtv') {
            const isRtv = itemDisp.includes('rtv') || itemDisp.includes('return to vendor') || itemDisp.includes('vendor') || item.rma_type === 'supplier_outbound';
            if (!isRtv) return false;
            if (['closed', 'resolved', 'rejected', 'deleted', 'restocked', 'scrapped', 'disposed'].includes(itemStatus)) return false;
          } else if (cleanQueue === 'quarantine' || cleanQueue === 'hold') {
            const isHold = itemDisp.includes('quarantine') || itemDisp.includes('hold') || itemStatus === 'quarantine' || itemStatus === 'hold';
            if (!isHold) return false;
            if (['closed', 'resolved', 'rejected', 'deleted'].includes(itemStatus)) return false;
          } else if (cleanQueue === 'rejected') {
            const isRejected = itemStatus === 'rejected' || itemDisp.includes('rejected') || itemDisp.includes('claim rejected by vendor');
            if (!isRejected) return false;
            if (['closed', 'resolved', 'deleted'].includes(itemStatus)) return false;
          }
        }

        if (status) {
          const cleanStatus = String(status).trim().toLowerCase();
          if (cleanStatus === 'pending' || cleanStatus === 'open') {
            if (FINALIZED_RESTOCK.has(itemStatus)) return false;
          } else if (cleanStatus === 'restocked') {
            if (!['restocked', 'closed', 'resolved'].includes(itemStatus)) return false;
          } else if (cleanStatus === 'scrapped' || cleanStatus === 'disposed') {
            if (!['scrapped', 'disposed'].includes(itemStatus)) return false;
          } else if (itemStatus !== cleanStatus) {
            return false;
          }
        }

        if (disposition) {
          const cleanDisp = String(disposition).trim().toLowerCase();
          if (cleanDisp.includes('restock')) {
            if (!itemDisp.includes('restock')) return false;
            if (!status && !queue && FINALIZED_RESTOCK.has(itemStatus)) return false;
          } else if (cleanDisp.includes('scrap') || cleanDisp.includes('dispose')) {
            if (!itemDisp.includes('scrap') && !itemDisp.includes('dispose')) return false;
            if (!status && !queue && FINALIZED_SCRAP.has(itemStatus)) return false;
          } else if (cleanDisp.includes('rtv') || cleanDisp.includes('return to vendor')) {
            if (!itemDisp.includes('rtv') && !itemDisp.includes('return to vendor') && !itemDisp.includes('vendor')) return false;
          } else if (!itemDisp.includes(cleanDisp)) {
            return false;
          }
        }

        if (condition_grade) {
          if (!String(item.condition_grade || '').toLowerCase().includes(String(condition_grade).trim().toLowerCase())) {
            return false;
          }
        }

        if (warehouse_location) {
          if (!String(item.warehouse_location || '').toLowerCase().includes(String(warehouse_location).trim().toLowerCase())) {
            return false;
          }
        }

        if (search) {
          const q = String(search).trim().toLowerCase();
          const lineMatch = resolvedView === 'grouped' && Array.isArray(item.items)
            ? item.items.some((it) => (
                String(it?.name || '').toLowerCase().includes(q) ||
                String(it?.sku || '').toLowerCase().includes(q) ||
                String(it?.barcode || '').toLowerCase().includes(q) ||
                String(it?.supplier_name || '').toLowerCase().includes(q)
              ))
            : false;
          const matches = lineMatch || (
            String(item.name || '').toLowerCase().includes(q) ||
            String(item.sku || '').toLowerCase().includes(q) ||
            String(item.barcode || '').toLowerCase().includes(q) ||
            String(item.rma_number || '').toLowerCase().includes(q) ||
            String(item.supplier_name || '').toLowerCase().includes(q) ||
            String(item.reporter_name || '').toLowerCase().includes(q) ||
            String(item.warehouse_location || '').toLowerCase().includes(q)
          );
          if (!matches) return false;
        }

        return true;
      });

      const paginatedData = filtered.slice(numOffset, numOffset + numLimit);
      const responseData = isPoItemsView
        ? paginatedData.map((item) => buildPoItemRecord(item))
        : paginatedData;

      return sendJson(res, 200, {
        success: true,
        client: client.name,
        view: resolvedView,
        queue: queue || null,
        total: filtered.length,
        limit: numLimit,
        offset: numOffset,
        data: responseData
      });
    } catch (err) {
      console.error('[API v1 RMA GET] Server error:', err);
      return sendJson(res, 500, {
        success: false,
        error: 'SERVER_ERROR',
        message: err.message
      });
    }
  }

  // 3. POST: Create new Single or Multi-Item Batch RMA Report
  if (req.method === 'POST') {
    try {
      let body = req.body;
      if (typeof body === 'string') {
        try {
          body = JSON.parse(body);
        } catch (e) {}
      }

      const {
        barcode,
        name,
        rma_type = 'customer_inbound',
        code,
        sku,
        quantity = 1,
        supplier_name,
        price = 0,
        price_with_vat = 0,
        unit_name = 'pc',
        status = 'received_at_dock',
        condition_grade = 'B - Damaged Packaging Only',
        disposition = 'Pending Triage',
        warehouse_location,
        inspected_by,
        reason = 'Damaged Box / Crushed Packaging',
        explanation,
        photos = [],
        reporter_name,
        reporter_contact,
        ae_name,
        ae_email,
        store_branch,
        invoice_dr_number,
        si_number,
        dr_number,
        po_number,
        expiry_date,
        batch_lot_number,
        items: rawItemsInput,
        notes
      } = body || {};

      const inputItems = parseItemsArray(rawItemsInput);
      const isBatch = inputItems.length > 1;
      const singleFallbackItem = inputItems.length === 1 ? inputItems[0] : null;
      const effBarcode = String(barcode || singleFallbackItem?.barcode || '').trim();
      const effName = String(name || singleFallbackItem?.name || singleFallbackItem?.productName || '').trim();
      const effExpiry = String(expiry_date || singleFallbackItem?.expiry_date || '').trim();
      const isItemNoBarcode = (it, bc) => {
        const cleanBc = String(bc ?? it?.barcode ?? '').trim();
        return Boolean(it?.is_unlabeled || /^NO-?LABEL/i.test(cleanBc));
      };
      const effIsNoBarcode = Boolean(
        body?.ai_document_metadata?.is_unlabeled ||
        isItemNoBarcode(singleFallbackItem, effBarcode)
      );

      if (isBatch) {
        const invalidItem = inputItems.find((it) => !it?.barcode || !(it?.name || it?.productName));
        if (invalidItem) {
          return sendJson(res, 400, {
            success: false,
            error: 'VALIDATION_ERROR',
            message: 'Every entry in "items" must include "barcode" and "name".'
          });
        }
        const missingExpiry = inputItems.find((it) => !isItemNoBarcode(it) && !String(it?.expiry_date || effExpiry || '').trim());
        if (missingExpiry) {
          return sendJson(res, 400, {
            success: false,
            error: 'MISSING_EXPIRY_DATE',
            message: 'Product expiration date ("expiry_date") is mandatory for every RMA item.'
          });
        }
      } else {
        if (!effBarcode || !effName) {
          return sendJson(res, 400, {
            success: false,
            error: 'VALIDATION_ERROR',
            message: 'Both "barcode" and "name" are required fields.'
          });
        }
        if (!effIsNoBarcode && !effExpiry) {
          return sendJson(res, 400, {
            success: false,
            error: 'MISSING_EXPIRY_DATE',
            message: 'Product expiration date ("expiry_date") is mandatory for all RMA reports across Customer Hub and Supplier RTV.'
          });
        }
      }

      const isTestMode = Boolean(body?.is_test === true || req.query.test_mode === 'true' || req.query.is_test === 'true' || req.headers['x-test-mode'] === 'true');

      // Standardized Unique RMA Number with Complete Sequence Isolation:
      // Live: RMA-[YEAR]-[5-DIGIT-ASCENDING]-[5-CHAR-ALPHANUMERIC] (e.g. RMA-2026-00001-6TYHK)
      // Test: RMA-TEST-[YEAR]-[5-DIGIT-ASCENDING]-[5-CHAR-ALPHANUMERIC] (e.g. RMA-TEST-2026-00001-6TYHK)
      const currentYear = new Date().getFullYear();
      let nextSeq = 1;
      try {
        let countQuery = supabase.from('rma_reports').select('*', { count: 'exact', head: true });
        if (isTestMode) {
          countQuery = countQuery.or('notes.ilike.%[TEST_MODE]%,rma_number.ilike.%TEST%');
        } else {
          countQuery = countQuery.not('notes', 'ilike', '%[TEST_MODE]%').not('rma_number', 'ilike', '%TEST%');
        }
        const { count } = await countQuery;
        if (typeof count === 'number' && count >= 0) {
          nextSeq = count + 1;
        }
      } catch (countErr) {
        console.warn('Count query notice for RMA sequence:', countErr.message);
      }

      const seqStr = String(nextSeq).padStart(5, '0');
      const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
      let randomSuffix = '';
      for (let i = 0; i < 5; i++) {
        randomSuffix += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      const rmaPrefix = isTestMode ? `RMA-TEST-${currentYear}` : `RMA-${currentYear}`;
      const rmaNumber = body.rma_number ? String(body.rma_number).trim() : `${rmaPrefix}-${seqStr}-${randomSuffix}`;

      if (!isTestMode && rmaNumber.includes('TEST')) {
        return sendJson(res, 400, {
          success: false,
          error: 'INVALID_LIVE_RMA_NUMBER',
          message: "Live mode RMA IDs cannot contain 'TEST' prefix. Please use standard RMA-[YEAR]-[SEQ]-[RAND] format."
        });
      }

      const effRmaType = rma_type === 'supplier_outbound' ? 'supplier_outbound' : 'customer_inbound';
      const normalizedLoc = normalizeWarehouseLocation(warehouse_location, { rma_type: effRmaType });
      const resolvedStoreBranch = effRmaType === 'supplier_outbound' ? null : (store_branch ? String(store_branch).trim() : null);

      if (isBatch) {
        const cleanItems = inputItems.map((it) => {
          const itemSku = it.sku || it.code || null;
          const unitPrice = parseFloat(it.price) || 0;
          const unitPriceVat = parseFloat(it.price_with_vat || it.priceWithVat || unitPrice) || unitPrice;
          return {
            barcode: String(it.barcode).trim(),
            code: itemSku ? String(itemSku).trim() : null,
            name: String(it.name || it.productName).trim(),
            quantity: Math.max(1, parseInt(it.quantity ?? it.qty, 10) || 1),
            unit_name: String(it.unit_name || it.unit || 'pc').trim(),
            price: unitPrice,
            price_with_vat: unitPriceVat,
            supplier_name: it.supplier_name ? String(it.supplier_name).trim() : (supplier_name || 'Pending Assignment'),
            expiry_date: String(it.expiry_date || effExpiry || '').trim() || null,
            batch_lot_number: it.batch_lot_number || null,
            reason: it.reason || reason || 'Damaged Box / Crushed Packaging',
            explanation: it.explanation ?? explanation ?? null,
            photos: Array.isArray(it.photos) ? it.photos : []
          };
        });

        const totalQty = cleanItems.reduce((s, it) => s + it.quantity, 0);
        const totalPrice = Number(cleanItems.reduce((s, it) => s + (it.price * it.quantity), 0).toFixed(2));
        const totalPriceVat = Number(cleanItems.reduce((s, it) => s + (it.price_with_vat * it.quantity), 0).toFixed(2));
        const distinctSuppliers = Array.from(new Set(cleanItems.map((it) => it.supplier_name).filter(Boolean)));
        const batchSupplier = distinctSuppliers.length === 1 ? distinctSuppliers[0] : (supplier_name || 'Mixed Suppliers');
        const allPhotos = Array.from(new Set([
          ...(Array.isArray(photos) ? photos : []),
          ...cleanItems.flatMap((it) => it.photos || [])
        ]));

        const parentPayload = {
          rma_number: rmaNumber,
          rma_type: effRmaType,
          is_parent: true,
          parent_rma_id: null,
          barcode: rmaNumber,
          code: null,
          name: `Batch Return Manifest (${cleanItems.length} items)`,
          quantity: totalQty,
          total_items: cleanItems.length,
          total_quantity: totalQty,
          supplier_name: batchSupplier,
          price: totalPrice,
          price_with_vat: totalPriceVat,
          unit_name: cleanItems.every((it) => it.unit_name === cleanItems[0].unit_name) ? cleanItems[0].unit_name : 'mixed',
          status: status || 'received_at_dock',
          condition_grade: condition_grade || 'B - Damaged Packaging Only',
          disposition: disposition || 'Pending Triage',
          warehouse_location: normalizedLoc,
          inspected_by: inspected_by ? String(inspected_by).trim() : null,
          inspected_at: inspected_by ? new Date().toISOString() : null,
          reason: `Multi-Item Defect (${cleanItems.length} items)`,
          explanation: explanation || null,
          photos: allPhotos,
          items: cleanItems,
          reporter_name: reporter_name ? String(reporter_name).trim() : client.name,
          reporter_contact: reporter_contact ? String(reporter_contact).trim() : null,
          reported_by: `${client.name} (API)`,
          ae_name: ae_name || null,
          ae_email: ae_email || null,
          store_branch: resolvedStoreBranch,
          invoice_dr_number: invoice_dr_number ? String(invoice_dr_number).trim() : null,
          si_number: si_number ? String(si_number).trim() : null,
          dr_number: dr_number ? String(dr_number).trim() : null,
          po_number: po_number ? String(po_number).trim() : null,
          expiry_date: effExpiry || cleanItems[0]?.expiry_date || null,
          ai_document_metadata: {
            ...(body.ai_document_metadata || {}),
            ...(isTestMode ? { is_test: true } : {})
          },
          notes: isTestMode ? `[TEST_MODE] ${notes || ''}`.trim() : (notes ? String(notes).trim() : `Submitted via REST API by ${client.name}`),
          created_at: new Date().toISOString()
        };

        const { data: parentRow, error: parentErr } = await supabase
          .from('rma_reports')
          .insert(parentPayload)
          .select('*')
          .single();

        if (parentErr) {
          return sendJson(res, 500, { success: false, error: 'INSERT_ERROR', message: parentErr.message });
        }

        const childRowsPayload = cleanItems.map((it) => ({
          rma_number: rmaNumber,
          parent_rma_id: parentRow.id,
          is_parent: false,
          rma_type: effRmaType,
          barcode: it.barcode,
          code: it.code,
          name: it.name,
          quantity: it.quantity,
          unit_name: it.unit_name,
          supplier_name: it.supplier_name,
          price: it.price,
          price_with_vat: it.price_with_vat,
          status: parentPayload.status,
          condition_grade: parentPayload.condition_grade,
          disposition: parentPayload.disposition,
          warehouse_location: normalizedLoc,
          reason: it.reason,
          explanation: it.explanation,
          expiry_date: it.expiry_date,
          batch_lot_number: it.batch_lot_number,
          photos: it.photos,
          si_number: parentPayload.si_number,
          dr_number: parentPayload.dr_number,
          po_number: parentPayload.po_number,
          invoice_dr_number: parentPayload.invoice_dr_number,
          store_branch: resolvedStoreBranch,
          reporter_name: parentPayload.reporter_name,
          reporter_contact: parentPayload.reporter_contact,
          reported_by: parentPayload.reported_by,
          ai_document_metadata: parentPayload.ai_document_metadata,
          notes: parentPayload.notes,
          created_at: parentPayload.created_at
        }));

        const { data: insertedChildren } = await supabase
          .from('rma_reports')
          .insert(childRowsPayload)
          .select('*');

        return sendJson(res, 201, {
          success: true,
          message: `Batch RMA report ${rmaNumber} (${cleanItems.length} items) created successfully.`,
          client: client.name,
          data: buildGroupedRmaTicketRecord({
            parentRow,
            allRows: [parentRow, ...(Array.isArray(insertedChildren) ? insertedChildren : [])]
          })
        });
      }

      const singleCode = sku ?? code ?? singleFallbackItem?.sku ?? singleFallbackItem?.code ?? null;
      const singleUnitPrice = parseFloat(singleFallbackItem?.price ?? price) || 0;
      const singlePriceVat = parseFloat(singleFallbackItem?.price_with_vat ?? price_with_vat ?? singleUnitPrice) || singleUnitPrice;
      const singleQty = parseInt(singleFallbackItem?.quantity ?? quantity, 10) || 1;
      const singleUnit = singleFallbackItem?.unit_name || singleFallbackItem?.unit || unit_name || 'pc';
      const singleSupplier = singleFallbackItem?.supplier_name || supplier_name || 'Savemore';

      const reportPayload = {
        rma_number: rmaNumber,
        rma_type: effRmaType,
        is_parent: false,
        parent_rma_id: null,
        barcode: effBarcode,
        code: singleCode ? String(singleCode).trim() : null,
        name: effName,
        quantity: singleQty,
        total_items: 1,
        total_quantity: singleQty,
        supplier_name: String(singleSupplier).trim(),
        price: singleUnitPrice,
        price_with_vat: singlePriceVat,
        unit_name: singleUnit,
        status: status || 'received_at_dock',
        condition_grade: condition_grade || 'B - Damaged Packaging Only',
        disposition: disposition || 'Pending Triage',
        warehouse_location: normalizedLoc,
        inspected_by: inspected_by ? String(inspected_by).trim() : null,
        inspected_at: inspected_by ? new Date().toISOString() : null,
        reason: singleFallbackItem?.reason || reason || 'Damaged Box / Crushed Packaging',
        explanation: singleFallbackItem?.explanation ?? explanation ?? null,
        photos: Array.isArray(photos) && photos.length > 0 ? photos : (Array.isArray(singleFallbackItem?.photos) ? singleFallbackItem.photos : []),
        items: [],
        reporter_name: reporter_name ? String(reporter_name).trim() : client.name,
        reporter_contact: reporter_contact ? String(reporter_contact).trim() : null,
        reported_by: `${client.name} (API)`,
        ae_name: ae_name || null,
        ae_email: ae_email || null,
        store_branch: resolvedStoreBranch,
        invoice_dr_number: invoice_dr_number ? String(invoice_dr_number).trim() : null,
        si_number: si_number ? String(si_number).trim() : null,
        dr_number: dr_number ? String(dr_number).trim() : null,
        po_number: po_number ? String(po_number).trim() : null,
        expiry_date: effExpiry || null,
        batch_lot_number: batch_lot_number ? String(batch_lot_number).trim() : null,
        ai_document_metadata: {
          ...(body.ai_document_metadata || {}),
          ...(isTestMode ? { is_test: true } : {})
        },
        notes: isTestMode ? `[TEST_MODE] ${notes || ''}`.trim() : (notes ? String(notes).trim() : `Reported via REST API by ${client.name}`),
        created_at: new Date().toISOString()
      };

      const { data, error } = await supabase
        .from('rma_reports')
        .insert(reportPayload)
        .select('*')
        .single();

      if (error) {
        console.error('[API v1 RMA POST] Insert error:', error);
        return sendJson(res, 500, {
          success: false,
          error: 'INSERT_ERROR',
          message: error.message
        });
      }

      return sendJson(res, 201, {
        success: true,
        message: `RMA report ${rmaNumber} created successfully.`,
        client: client.name,
        data: buildFlatRmaItemRecord({ childRow: data })
      });
    } catch (err) {
      console.error('[API v1 RMA POST] Server error:', err);
      return sendJson(res, 500, {
        success: false,
        error: 'SERVER_ERROR',
        message: err.message
      });
    }
  }

  return sendJson(res, 405, {
    success: false,
    error: 'METHOD_NOT_ALLOWED',
    message: `Method ${req.method} not allowed.`
  });
}
