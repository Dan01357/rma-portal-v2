/**
 * Targeted, Idempotent Live Data Repair Script for Supplier Name Split-Brain RMAs
 *
 * Usage:
 *   node scripts/repair-supplier-split-brain.mjs --dry-run   (default — read-only preview)
 *   node scripts/repair-supplier-split-brain.mjs --apply     (applies targeted single-row PATCHes)
 *
 * Egress-safe:
 * - Minimal column projection on `rma_reports` (`rma_type=eq.supplier_outbound&is_parent=eq.false`)
 *   and `supplier_claims` (`claim_number, supplier_name, status`).
 * - Repairs ONLY live, non-trashed rows where `supplier_pickup.supplier_name` (or linked `supplier_claims.supplier_name`)
 *   disagrees with `rma_reports.supplier_name` or `follow_up.supplier_name`.
 * - Appends a `SUPPLIER_SPLIT_BRAIN_REPAIRED` entry to `audit_trail` on each repaired row.
 */
import fs from 'node:fs';
import {
  isValidRealSupplierName,
  syncSupplierNameAcrossMetadata
} from '../src/utils/supplierIntegrity.js';

const applyMode = process.argv.includes('--apply');

for (const f of ['.env.local', '.env']) {
  if (fs.existsSync(f)) {
    for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) {
        process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '').trim();
      }
    }
  }
}

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY;
if (!url || !key) {
  console.error('Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in environment.');
  process.exit(1);
}

const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  'Content-Type': 'application/json'
};

const norm = (s) => String(s || '').trim().toLowerCase();

const [rmaRes, claimRes] = await Promise.all([
  fetch(
    `${url}/rest/v1/rma_reports?rma_type=eq.supplier_outbound&is_parent=eq.false&select=id,rma_number,status,supplier_name,ai_document_metadata,audit_trail&limit=1000`,
    { headers }
  ),
  fetch(
    `${url}/rest/v1/supplier_claims?select=claim_number,supplier_name,status&limit=500`,
    { headers }
  )
]);

const rows = await rmaRes.json();
const claims = await claimRes.json();
if (!Array.isArray(rows) || !Array.isArray(claims)) {
  console.error('Unexpected Supabase response:', { rows, claims });
  process.exit(1);
}

const claimByNum = new Map();
for (const c of claims) {
  if (c?.claim_number) {
    claimByNum.set(String(c.claim_number).trim().toUpperCase(), c);
  }
}

const plan = [];
for (const row of rows) {
  const rmaNum = String(row.rma_number || '').trim();
  if (!rmaNum || rmaNum.toUpperCase().includes('TEST')) continue;
  const meta = (row.ai_document_metadata && typeof row.ai_document_metadata === 'object')
    ? row.ai_document_metadata
    : {};
  if (meta.trashed_at || meta.is_trashed || String(row.status || '').toLowerCase() === 'trashed') continue;

  const pickup = (meta.supplier_pickup && typeof meta.supplier_pickup === 'object') ? meta.supplier_pickup : {};
  const followUp = (meta.follow_up && typeof meta.follow_up === 'object') ? meta.follow_up : {};
  const claimNo = String(pickup.claim_number || '').trim().toUpperCase();
  const linkedClaim = claimNo ? claimByNum.get(claimNo) : null;

  const colSup = String(row.supplier_name || '').trim();
  const puSup = String(pickup.supplier_name || '').trim();
  const fuSup = String(followUp.supplier_name || '').trim();
  const claimSup = String(linkedClaim?.supplier_name || '').trim();

  // Only repair rows that have an authoritative supplier_pickup or linked supplier_claim
  // Prefer supplier_pickup.supplier_name (full official name) over legacy abbreviated claim names
  const authoritativeSup = [puSup, claimSup].find((s) => isValidRealSupplierName(s)) || '';
  if (!authoritativeSup) continue;

  const needsColFix = norm(colSup) !== norm(authoritativeSup);
  const needsPuFix = Boolean(puSup) && norm(puSup) !== norm(authoritativeSup);
  const needsFuFix = Boolean(fuSup) && norm(fuSup) !== norm(authoritativeSup);

  if (needsColFix || needsPuFix || needsFuFix) {
    plan.push({
      id: row.id,
      rma_number: rmaNum,
      status: row.status,
      claim_number: claimNo || null,
      before: { colSup, puSup, fuSup },
      authoritativeSup,
      row
    });
  }
}

console.log(`Mode: ${applyMode ? 'APPLY' : 'DRY-RUN'}`);
console.log(`Matched ${plan.length} live supplier_outbound row(s) requiring repair:`);
for (const item of plan) {
  console.log(
    `  - [${item.id}] ${item.rma_number} (${item.status}${item.claim_number ? `, ${item.claim_number}` : ''}): ` +
    `col="${item.before.colSup}" | pickup="${item.before.puSup}" | follow_up="${item.before.fuSup}" => "${item.authoritativeSup}"`
  );
}

if (!applyMode) {
  console.log('\nDry-run complete. Re-run with --apply to execute targeted single-row PATCHes.');
  process.exit(0);
}

const nowIso = new Date().toISOString();
let updatedCount = 0;
for (const item of plan) {
  const nextMeta = syncSupplierNameAcrossMetadata(item.row.ai_document_metadata, item.authoritativeSup);
  const prevAudit = Array.isArray(item.row.audit_trail) ? item.row.audit_trail : [];
  const nextAudit = [
    ...prevAudit,
    {
      timestamp: nowIso,
      action: 'SUPPLIER_SPLIT_BRAIN_REPAIRED',
      stage: String(item.status || 'REPAIRED').toUpperCase(),
      actor: 'Data Integrity Repair Script',
      note: `Synchronized supplier_name across rma_reports, supplier_pickup, and follow_up to "${item.authoritativeSup}" (was col="${item.before.colSup}", pickup="${item.before.puSup}", follow_up="${item.before.fuSup}").`
    }
  ];

  const patchRes = await fetch(`${url}/rest/v1/rma_reports?id=eq.${item.id}`, {
    method: 'PATCH',
    headers: { ...headers, Prefer: 'return=minimal' },
    body: JSON.stringify({
      supplier_name: item.authoritativeSup,
      ai_document_metadata: nextMeta,
      audit_trail: nextAudit
    })
  });

  if (!patchRes.ok) {
    const errText = await patchRes.text();
    console.error(`  ✗ Failed to patch [${item.id}] ${item.rma_number}:`, patchRes.status, errText);
    process.exit(1);
  }
  updatedCount += 1;
  console.log(`  ✓ Repaired [${item.id}] ${item.rma_number} -> "${item.authoritativeSup}"`);
}

console.log(`\nSuccessfully repaired ${updatedCount} / ${plan.length} row(s).`);
