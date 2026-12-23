# Playwright End-of-Day Verification Queue

> **Status Summary:**
> - **Items #1–#22 (2026-12-03 – 2026-12-04):** **✅ FINISHED / COMPLETED** — Skip these during future Playwright debugging runs.
> - **Items #23–#31 & Batch 2026-12-05 (2026-12-05):** **✅ FINISHED / COMPLETED** — Verified with Playwright (`tests/13-batch-2026-12-05-verification.spec.js`, 6/6 passed) & unit tests (`tests/unit/rmaFixes20261205.test.mjs`, 2/2 passed), including fix for the public portal white-screen crash (`CheckCircle2` → `CheckCircle` in `src/App.jsx`).
> - **Items #32–#38 (2026-12-07):** **✅ FINISHED / COMPLETED** — Verified with Playwright (`tests/15-batch-2026-12-07-verification.spec.js`, 4/4 passed) & IMAP unit tests (`tests/unit-imap-reply-sync.mjs`, 19/19 passed), including the `appendReportPhotos` fix removing the non-existent `photo_url` column from `rma_reports` PATCH payloads in `src/services/catalogService.js`.
> - **Items #39–#48 (2026-12-09):** **✅ FINISHED / COMPLETED** — Verified with Playwright (`tests/16-batch-2026-12-09-verification.spec.js`, 3/3 passed), unit tests (`tests/unit/rmaFixes20261209.test.mjs`, 7/7 passed), and static undefined-reference check (`npm run lint:undef`, 0/122 errors).
> - **Items #49–#52 (2026-12-09 Batch 2):** **✅ FINISHED / COMPLETED** — Verified with Playwright (`tests/17-batch-2026-12-10-verification.spec.js`, 2/2 passed) & unit tests (`customerHubStageOverhaul.test.mjs`, 4/4 passed). *(Note: Item #51 standalone `CreditMemoModal` was subsequently superseded/removed by Item #65 unified Customer Hub Credit Memo flow.)*
> - **Items #53–#55 (2026-12-09 Batch 3):** **✅ FINISHED / COMPLETED** — Verified with Playwright (`tests/17-batch-2026-12-10-verification.spec.js`, 2/2 passed) & unit tests (`customerHubStageOverhaul.test.mjs`).
> - **Items #56–#59 (2026-12-09 Batch 4):** **✅ FINISHED / COMPLETED** — Verified with Playwright (`tests/17-batch-2026-12-10-verification.spec.js`, 2/2 passed; zero `@pingcon-test.local` leaks in `rma_settings`) & unit tests (`customerSupplierSeparation.test.mjs`, 5/5 passed).
> - **Items #60–#63 (2026-12-10 Batch 1):** **✅ FINISHED / COMPLETED** — Verified with Playwright (`tests/17-batch-2026-12-10-verification.spec.js`, 2/2 passed) & unit tests (`customerDirectoryAndDispatch.test.mjs`, 6/6 passed), including fix for the async Live/Test scope-switch race in `src/components/CustomerDirectoryModal.jsx`.
> - **Items #64–#66 (2026-12-10 Batch 2), Customer Hub Visual UX Audit Batch & Ledger Upgrades Batch (2026-12-10):** **✅ FINISHED / COMPLETED** — Verified with Playwright (`tests/17-batch-2026-12-10-verification.spec.js`, 2/2 passed), unit tests (`unifiedCustomerCreditMemo.test.mjs` & `tests/unit-ledger-upgrades.mjs`, 20/20 total unit assertions passed), and `npm run lint:undef` (0/132 errors), including fix for the React Error #310 hooks-order crash in `src/components/SupplierFollowUpModal.jsx` when opening **Edit Customer & Email** on Customer Hub RMAs.
> - **Items #67–#69 (2026-12-11), Batch 2026-12-10 (Debit Claims Ledger Overhaul), & Batch 2026-12-11 (Customer RMA Lifecycle 6 Items):** **✅ FINISHED / COMPLETED** — Verified with Playwright (`tests/18-batch-2026-12-11-verification.spec.js`, 3/3 passed), unit tests (`tests/unit/dailyFollowUpHandler.test.mjs`, 9/9 passed), and `npm run lint:undef` (0/132 errors), including fixes for `ReferenceError: payload is not defined` in `api/_lib/dailyFollowUpHandler.js` (L571–L572) and the duplicate `linked-customer-rma-badge` rendered in the Actions column of `src/components/SupplierClaimsTab.jsx`.
> - **Item #70 (2026-12-12), Batch 2026-12-11B, Batch 2026-12-12, & Batch 2026-12-12B:** **✅ FINISHED / COMPLETED** — Verified with zero-egress stateful Playwright mocks (`tests/20-batch-2026-12-12-verification.spec.js`, 4/4 passed, 0 MB live Supabase egress, no live Supabase Auth session required) & unit tests (`tests/unit/auditMatrixUpgrade.test.mjs`, 3/3 passed), including fix for stale `_savedProductsCache` invalidation on `'product-created'` and `'products-bulk-deleted'` in `src/services/catalogService.js`.
> - **Item #71 (2026-12-14):** **✅ FINISHED / COMPLETED** — Manual Resend Initial RMA Alert Email verified with zero-egress Playwright (`tests/21-resend-initial-rma-email.spec.js`, 1/1 passed, strict console/network guards clean) & unit tests (`tests/unit/resendInitialRmaEmail.test.mjs`, 3/3 passed), plus `npm run lint:undef` (0/141 errors).
> - **Item #72 (2026-12-15):** **✅ FINISHED / COMPLETED** — Fast, Consistent & Honest Barcode Lookup (Saved Products + Live Catalog API + Retry UX) verified with zero-egress Playwright (`tests/22-barcode-lookup-reliability.spec.js`, 1/1 passed, 0 unexpected console/pageerror logs) & unit tests (`tests/unit/barcodeLookupReliability.test.mjs`, 6/6 passed), plus `npm run lint:undef` (0/141 errors).
> - **Item #73 (2026-12-15):** **✅ FINISHED / COMPLETED** — RMA Submission Reliability (Fast-Lane DB Save, Idempotent Zero-Duplicate Retry, Guaranteed Remote DB Photos & Thumbnails, Working Retry All, & `online` Auto-Resume) verified with zero-egress Playwright (`tests/23-rma-submission-reliability.spec.js`, 1/1 passed) & unit tests (`tests/unit/rmaSubmissionReliability.test.mjs`, 6/6 passed), plus `npm run lint:undef` (0/142 errors).
> - **Item #74 (2026-12-15):** **✅ FINISHED / COMPLETED** — Mobile SKU Assignment Search UX (8px Touch-Scroll vs. Tap, Barcode Search in Coworker API `ean_code`/`code2`, `AbortController` Non-Lagging Spinner) & Admin Catalog Edit Propagation (Linked RMA Description Sync Without Email Spam + Zero Duplicate Identical Versions) verified with zero-egress Playwright (`tests/24-mobile-sku-search-and-catalog-sync.spec.js`, 2/2 passed) & unit tests (`tests/unit/productVersioning.test.mjs` + `tests/unit/barcodeLookupReliability.test.mjs` + `tests/unit/skuSearchAndCatalogSync.test.mjs`, 14/14 passed), plus `npm run lint:undef` (0/143 errors).
> - **Item #75 (2026-12-15):** **✅ FINISHED / COMPLETED** — Weekly Consolidated Supplier RMA Report (Genuine `ExcelJS`-verified `.xlsx`, Non-VAT & 12% VAT Pricing + Debit Claims/Replacements Alignment, All Time / Rolling / Custom Date Range Persistence, 120-Supplier Scalability & Per-Supplier Overrides, and Strict Live vs. Test Isolation) verified with zero-egress Playwright (`tests/25-weekly-supplier-reports.spec.js`, 3/3 passed across Desktop `1440×900` & Mobile `390×844`; full regression pass `tests/20`–`25`, 12/12 passed), full unit test suite (87/87 passed, including real `ExcelJS` workbook parsing + updated `customerSupplierSeparation` & `dailyFollowUpHandler` assertions), and `npm run lint:undef` (0/144 errors).
> - **Item #76 (2026-12-16):** **✅ FINISHED / COMPLETED** — 5 Operational UX & Catalog Reliability Features (Saved Products clear supplier → `"Pending Assignment"`, Admin Barcode SKU AutoSuggest for `super_admin`/`admin`/`inventory_staff`, Test Mode Sandbox Multi-Select Live-to-Test Batch Cloning, Public Portal Unregistered Barcode Prior-Report Description Auto-Populate, and Awaiting SKU Exact-Barcode Batch Assignment with Count Confirmation) verified with zero-egress Playwright (`tests/26-batch-2026-12-16-verification.spec.js`, 2/2 passed), full unit test suite (`tests/unit/*.test.mjs`, 103/103 passed), and `npm run lint:undef` (0/147 errors).
> - **Item #77 (2026-12-16):** **✅ FINISHED / COMPLETED** — System-Wide Non-Blocking Rapid-Fire Photo Capture & Upload Queue + Instant Confirm Warehouse Arrival (Non-Blocking Background Google Drive Upload, Auto-Close, Single-Record Egress-Safe Patching, Complete Deferred Arrival Email, and Global Retry Toast) verified with zero-egress Playwright (`tests/27-rapid-photo-queue-and-instant-arrival.spec.js`, 3/3 passed), `npm run lint:undef` (0/151 errors), and `npm run build`.
> - **Item #78 (2026-12-16):** **✅ FINISHED / COMPLETED** — Multi-RMA / Multi-Customer Dispatch Pickup Team, Customer Directory Address + Separate Customer/Site Contact Email Auto-Populate, Duplicate Email Notice & Deduplication, Stage C Multi-Stop Email Safety, and Excel Export Alignment verified with zero-egress Playwright (`tests/28-multi-rma-dispatch-and-directory.spec.js`, 2/2 passed + `tests/27` 3/3 regression passed), full unit suite (`tests/unit/*.test.mjs`, 107/107 passed), `npm run lint:undef` (0/151 errors), and `npm run build`.
> - **Item #79 (2026-12-16):** **✅ FINISHED / COMPLETED** — Resolution & Accounting Safeguards: (1) Mandatory Unit Price Check Before Releasing Accounting Forms (Customer Hub Credit Memo / Replacement & Supplier RTV Debit Claim / Replacement) with inline VAT-aware quick price entry patching only `price`, `price_with_vat`, and `audit_trail` in-place (zero full-table reloads), defense-in-depth print guard in `SupplierPickupFormModal`, and `Missing Price` badges across `CustomerHubTab` & `SupplierClaimsTab`; (2) Explicit 4-Choice Mode Selector (`ResolutionModeSelectorModal`) for Customer RMAs linked to Supplier RTV + in-wizard active-flow banner & stream switcher — verified with zero-egress Playwright (`tests/29-resolution-price-guard-and-mode-selector.spec.js`, 3/3 passed), full unit suite (`tests/unit/*.test.mjs`, 111/111 passed), `npm run lint:undef` (0/154 errors), and `npm run build`.
> - **Item #80 (2026-12-17):** **✅ FINISHED / COMPLETED** — Supplier RTV Milestone-Based 4-Step Email Workflow (Step 2 sent once at Day 1, silent Days 2–10, Step 3 Pickup + Step 4 Case Closed Thank You, or Day 11 Auto-Dispose), Default-OFF External Supplier Email Toggle for Auto-Dispose (`rma_auto_disposed`), Test Mode Accelerated Sandbox E2E Parity, and Supabase Free-Tier Egress Guardrails (two-phase minimal column scan + idle-cron write suppression) — verified with zero-egress Playwright (`tests/30-milestone-followup-and-auto-dispose-toggle.spec.js`, 1/1 passed), full unit suite (`tests/unit/*.test.mjs` + `tests/unit-test-sla-timer.mjs`, 117/117 passed), `npm run lint:undef` (0/154 errors), and `npm run build`.
> - **Item #81 (2026-12-17):** **✅ FINISHED / COMPLETED** — Removed `Site Contact Email` UI & duplicate-email clutter across Customer Directory, Customer Pickup Dispatch, and Excel alert exports (retaining backward-compatible legacy read fallback), and added optional **Semaphore Standard-Tier SMS** fallback (`POST https://api.semaphore.co/api/v4/messages`, 1 credit per <= 160-char GSM-7 SMS, multiplexed into `api/send-email.js` to stay at 12/12 Vercel functions) with PH mobile normalization (`09XXXXXXXXX` / `+639XXXXXXXXX`), strict **Test Mode Sandbox Phone Number** isolation (0-credit dry-run when blank), and zero extra Supabase tables/polling — verified with zero-egress Playwright (`tests/28-multi-rma-dispatch-and-directory.spec.js`, 3/3 passed + Desktop/Mobile UX visual check), full unit suite (`tests/unit/*.test.mjs`, 119/119 passed), `npm run lint:undef` (0/156 errors), and `npm run build`.
> - **Item #82 (2026-12-17):** **✅ FINISHED / COMPLETED** — Warehouse Receiving System API Integration (`GET /api/receiving?sku=<SKU>` multiplexed into `api/v1/products/[id].js` to stay at 12/12 Vercel functions, server-side only `RECEIVING_API_KEY` + 5-min in-memory LRU cache + 50 req/min rate-limit guard + 4s fail-open timeout, zero Supabase bulk sync): exact `items[].sku` supplier matching & deduplication, 1-supplier auto-assign + multi-supplier random initial pick with editable switcher (`QuickRMAActionModal` & `SupplierClaimsTab`) syncing `delivered_at`, `po_number`, and strictly isolated Live/Test Supplier Directory emails (auto-registering new supplier stubs), late-SKU lookup, and RMA email templates displaying Supplier Name, Delivered Date, and PO Number (retaining `"Pending Assignment"` without delivery date for unmatched / no-SKU RMAs) — verified with zero-egress Playwright (`tests/31-receiving-api-supplier-lookup.spec.js`, 1/1 passed), full unit suite (`tests/unit/*.test.mjs`, 0 failed suites including 4/4 in `receivingApiLookup.test.mjs`), `npm run lint:undef`, and `npm run build`.
> - **Item #83 (2026-12-17):** **✅ FINISHED / COMPLETED** — System-Wide Semaphore Standard-Tier SMS Fallback across ALL 7 Supplier-facing and 6 Customer-facing external notification flows (Email-Primary rule: valid email + mobile → EMAIL ONLY / 0 SMS credits; no email + valid PH mobile → <= 160-char GSM-7 1-credit SMS fallback; unified 3-layer External Delivery Controls enforcement in `externalEmailPolicy.js` & `semaphoreSmsHandler.js`; strict Test Mode sandbox phone isolation with 0-credit dry-run when blank; double-SMS prevention on Supplier RTV pickup; zero new Supabase tables/queries; 12/12 Vercel functions preserved) — verified with zero-egress Playwright (`tests/32-sms-fallback-all-flows.spec.js`, 2/2 passed), full unit suite (`tests/unit/*.test.mjs`, 0 failed suites including 7/7 in `smsHelpersAndHandler.test.mjs`), `npm run lint:undef` (0/161 errors), and `npm run build`.
> - **Item #84 (2026-12-17):** **✅ FINISHED / COMPLETED** — Pure-JS Vector PDF 1.4 Engine & Print/Email Visual Parity across all 4 emailed PDF form types (Supplier Debit Claim, Supplier Replacement, Customer Credit Memo, Customer Replacement) in `src/utils/pickupFormPdf.js` & `src/utils/pickupFormDescriptors.js`: replaces blurry Canvas-to-JPEG rasterization with razor-sharp US Letter (`612×792 pt`) vector typography, inline vector `₱` glyph, ZapfDingbats `✂` dashed cut-line pill, shared `Driver's License (LTO): ___________________` formatting, zero awkward whitespace gap above signature boxes, clean multi-page pagination with `(Continued)` + repeated table headers + `Page X of Y` footers + intact signature blocks, and ~95% smaller payloads (~12 KB single-page dual-copy, ~61 KB 6-page 20-item batch; 0 Supabase egress, 0 new npm dependencies, 12/12 Vercel functions) — visually verified against `docs/from save as pdf in print.pdf`, verified with zero-egress Playwright (`tests/33-vector-pdf-attachment-parity.spec.js`, 1/1 passed), full unit suite (`tests/unit/*.test.mjs`, 125/125 passed including 9/9 in `signatoryAndPdfLayout.test.mjs`), `npm run lint:undef` (0/161 errors), and `npm run build`.
> - **Item #85 (2026-12-18):** **✅ FINISHED / COMPLETED** — Supplier Auto-Assignment (PO-First Priority), Supplier Split-Brain Single Source of Truth + Live Repair (14 rows including `RMA-2026-00165-B87VL`), and Processed-RMA Supplier Protection (Automated Overwrite Guards + UI Soft-Lock & Warning Override) — verified with zero-egress Playwright (`tests/34-supplier-po-priority-and-processed-lock.spec.js` & `tests/31-receiving-api-supplier-lookup.spec.js`, 2/2 passed), full unit suite (`tests/unit/*.test.mjs`, 0 failed suites including `receivingApiLookup.test.mjs` & `supplierIntegrityAndLock.test.mjs`), `npm run lint:undef` (0/163 errors), `npm run build`, and `graphify update .`.
> - **Item #86 (2026-12-18):** **✅ FINISHED / COMPLETED** — Remove All Cards / Grid Cards Views & Enforce Strict RMA-Number Descending Default Sorting (100% client-side, zero Supabase egress impact): removed `Cards` / `Grid Cards` view modes, toggles, unused `localStorage` keys, and card-only bulk bars from `CustomerHubTab` (Live & Test Mode Sandbox), `SavedProductsTab`, and `ProductSearchTab` so Rows List tables render unconditionally across desktop & mobile inside `overflow-x-auto`; switched default sort on initial load & reload from `created_at` / `id` / `credit_issued_at` to `rma_number` descending via hardened `compareRmaNumbers` across `SupplierClaimsTab`, `CustomerHubTab`, `CreditMemosTab`, `DebitClaimsTab`, and `ArchiveAndTrashTab` — verified with zero-egress Playwright (`tests/35-remove-cards-and-rma-number-sort.spec.js` 2/2 Desktop & Mobile + `tests/19-product-versioning-and-suppliers.spec.js` 3/3), unit tests (`tests/unit/rmaNumberSorting.test.mjs` + `tests/unit/dailyFollowUpHandler.test.mjs`, 13/13 passed), `npm run lint:undef` (0/163 errors), `npm run build`, and `graphify update .`.
> - **Item #87 (2026-12-21):** **✅ FINISHED / COMPLETED** — End-to-End Email Workflows Audit (Supplier RTV + Customer Hub) & Supabase Free-Tier Egress Protection: Day 0 (same-day submitted) one-time Step 2 (`RMASTATUS-...`) with zero-egress `catchUpRequestedAt` flag, Phase 0 2-key preflight (`daily_followup_config` + `daily_followup_last_completed_pht_date`) eliminating full directory loads on skipped cron ticks, deferred `email_reply_sync_logs` & strict column projection in `imapReplySyncHandler.js`, resilient `_postSendEmail()` across `notificationService.js`, merged internal recipients + non-silent `wizard-email-warning` in `SimpleSupplierRtvWizardModal`, fixed `sendCaseClosedThankYouEmail()` Live fallback/CCs, hardened Customer Hub Dispatch/Arrival/Reject/Invite delivery + `isLiveRecordInGlobalTest` leak guards — verified with zero-egress Playwright (`tests/36-email-workflows-audit-and-egress.spec.js` 2/2 + `tests/30-milestone-followup-and-auto-dispose-toggle.spec.js` 1/1), full unit test suite (140/140 passed), `npm run lint:undef` (0/163 errors), `npm run build`, and `graphify update .`.
> - **Item #88 (2026-12-21):** **✅ FINISHED / COMPLETED** — Zero-Egress Email & SLA Transparency UX Overhaul across Supplier Claims (`SupplierClaimsTab`, `FollowUpTimelineCard`, `SupplierFollowUpModal`), Customer Hub (`CustomerHubTab`, `CustomerPickupDispatchModal`, `CustomerWarehouseReceiptModal`, `SimpleSupplierRtvWizardModal`), and System Settings (`SettingsTab`): synchronous `emailDeliveryTransparency.js` helper (0 extra Supabase queries), truthful External ON vs. Internal-Only banners/pills/CTAs across all tables & modals, Day-0 Step 2 & Auto-Dispose schedule hints + plain-English `Step 3 – Pickup / Disposal` label, removed dead/contradictory `Default Follow-Up ON for Customer Hub RMAs` checkbox + added cross-link to `Email & Recipients`, tucked `Case Close` behind collapsed `Advanced / Manual Case Close` (removing duplicate `✓`), fixed Consolidated Multi-RMA copy & hidden single-item expiry in 4-Choice wizard, widened `Vendor & Bin` / `Disposition & SLA` columns, and added responsive `< md` mobile cards on `CustomerHubTab` — verified with zero-egress Playwright (`tests/19-email-sla-transparency-ux.spec.js`, 2/2 Desktop & Mobile passed), `npm run build`, and `graphify update .`.
> - **Item #89 (2026-12-21):** **✅ FINISHED / COMPLETED** — Vercel Fluid Active CPU Optimization (70%+ Reduction, Staying at 12/12 Functions, 2/2 Crons & <5% Supabase Egress): refactored `api/send-email.js` to zero static top-level imports with on-demand dynamic `await import(...)` per action, added `api/_lib/cronPreflight.js` for ultra-fast (<50ms) pre-import schedule & IMAP quiet-hours (`07:00–20:00 PHT`) / 10-min cooldown / 0-open-RMA fast-skip gates, lazy-loaded `officecrypto-tool` in `xlsxCrypto.js` and heavy sub-handlers across `dailyFollowUpHandler.js`, `imapReplySyncHandler.js`, `weeklySupplierReportHandler.js` (2-key preflight), `dailyMatrixEmailHandler.js`, `api/upload-photo.js`, `api/docs.js` (with CDN `Cache-Control`), and `api/v1/*`, tuned `src/App.jsx` polling (15m IMAP / 5m visible scheduler), and switched `.github/workflows/rma-scheduler.yml` to manual `workflow_dispatch` backup — verified via `tests/unit/vercelCpuOptimization.test.mjs` (6/6), full unit test suite, `npm run lint:undef`, `npm run build`, and `graphify update .`.
> - **Item #90 (2026-12-21):** **✅ FINISHED / COMPLETED** — Reliable Bulk Empty Trash & Standardized `DeleteConfirmationModal` in Archive & 30-Day Trash Bin (batched chunk-of-50 hard delete in `catalogService.deleteMultipleReports` with `.select('id')`, bulk split-child unlinking, chunk-of-15 Drive asset cleanup, `mutationEpochRef` protection, honest deleted/failed counts, non-dismissible spinner modal replacing `window.confirm` for both Empty Trash and single-item Delete Forever, plus Vercel Hobby 12/12 functions / 2/2 crons / 100GB/10GB transfer & Supabase Free Tier guardrails documentation) — verified via zero-egress Playwright (`tests/37-empty-trash-and-permanent-delete.spec.js`, 1/1 passed), full unit test suite (`tests/unit/*.test.mjs`, 150/150 passed including 4/4 in `emptyTrashBulkPurge.test.mjs`), `npm run build`, and `graphify update .`.
> - **Item #91 (2026-12-21):** **✅ FINISHED / COMPLETED** — Eliminate All Remaining Native Browser Popups (`window.confirm`, `alert`, `prompt`) across active `src/` (45 calls across 16 files: 14 `window.confirm` → shared `ConfirmActionModal` at `z-[160]` with `danger`/`warning` tones, Live/Sandbox `scopeBadge`, Escape/backdrop lock during async `isLoading`, and mobile bottom-sheet / desktop centered modal parity; 31 `alert` → lightweight `emitAppToast` CustomEvent bridge wired to `App.jsx`'s global toast at `z-[180]` + contextual inline error/warning banners; zero extra Supabase egress, 12/12 Vercel functions preserved) — verified via zero-egress Playwright (`tests/38-no-native-browser-popups.spec.js`, 1/1 Desktop & Mobile + `tests/37-empty-trash-and-permanent-delete.spec.js`, 1/1 regression), full unit test suite (`tests/unit/*.test.mjs`, 153/153 passed including 3/3 static guard in `noNativeBrowserPopups.test.mjs`), `npm run build`, and `graphify update .`.
> - **Item #92 (2026-12-23):** **✅ FINISHED / COMPLETED** — Public Portal Invite-Link Header Non-Overlap (Desktop & Mobile) & Stale `.vercel.app` Custom Domain Doc Cleanup (`src/App.jsx` `flex-[1_1_280px]` + `[overflow-wrap:anywhere]` header layout, `docs/MANUAL_QA_TESTING_CHECKLIST.md`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `PROJECT_CONTEXT.txt`, zero Supabase egress) — verified via zero-egress Playwright (`tests/39-public-portal-invite-header-layout.spec.js`, 2/2 Desktop `1280×800` & Mobile `375×812` + visual screenshot inspection), `npm run lint:undef`, `npm run build`, and `graphify update .`.
> - **Item #93 (2026-12-23):** **✅ FINISHED / COMPLETED** — Hide Orphaned Zero-RMA Suppliers in Supplier Reports & Merge / Link Duplicate Supplier & Customer Names (`filterActiveSupplierReportRows` in `src/utils/weeklySupplierReport.js` + `SupplierReportsTab.jsx`, pure merge/alias helpers in `src/utils/entityMergeHelpers.js`, egress-minimal batched `src/services/entityMergeService.js`, alias-aware lookup & backfill in `supplierDirectoryService.js` & `customerDirectoryService.js`, and shared single-scroll `EntityMergeModal.jsx` wired into `SupplierDirectoryModal`, `CustomerDirectoryModal`, `SupplierReportsTab`, and `App.jsx` with strict Live vs. Test Sandbox isolation and 0 new Vercel functions) — verified via zero-egress Playwright (`tests/40-supplier-reports-cleanup-and-entity-merge.spec.js`, 2/2 Desktop `1440×900` & Mobile `390×844`), full unit test suite (`tests/unit/*.test.mjs`, 160/160 passed including 7/7 in `supplierReportsAndEntityMerge.test.mjs`), `npm run lint:undef` (0/170 errors), `npm run build`, and `graphify update .`.

---

## ✅ COMPLETED / FINISHED — 2026-12-23 (Item #93 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/40-supplier-reports-cleanup-and-entity-merge.spec.js`, 2/2 Desktop `1440×900` & Mobile `390×844`), full unit suite (160/160 passed including `tests/unit/supplierReportsAndEntityMerge.test.mjs` 7/7), `npm run lint:undef` (0/170 errors), `npm run build` (`PROJECT_CONTEXT.txt` regenerated), and `graphify update .`

### 93. Hide Orphaned Zero-RMA Suppliers in Supplier Reports & Merge Duplicate Supplier/Customer Names
- **Files Changed:** `src/utils/weeklySupplierReport.js`, `src/components/SupplierReportsTab.jsx`, `src/utils/entityMergeHelpers.js`, `src/services/entityMergeService.js`, `src/services/supplierDirectoryService.js`, `src/services/customerDirectoryService.js`, `src/components/EntityMergeModal.jsx`, `src/components/SupplierDirectoryModal.jsx`, `src/components/CustomerDirectoryModal.jsx`, `src/App.jsx`, `tests/unit/supplierReportsAndEntityMerge.test.mjs`, `tests/40-supplier-reports-cleanup-and-entity-merge.spec.js`, `tests/25-weekly-supplier-reports.spec.js`, `docs/PLAYWRIGHT_VERIFICATION_QUEUE.md`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`, `PROJECT_CONTEXT.txt`
- **What Was Verified:**
  1. **Supplier Reports Zero-RMA Filtering:** Orphaned Supplier Directory entries with `0` active Supplier RTV RMAs in the active mode (e.g., `Gains Group Inc` after all RMAs were renamed to `Gains Group Inc.`) are completely hidden from `Supplier Reports`, while suppliers with `1+` active RMAs remain visible.
  2. **Merge Duplicate Suppliers & Customers (`EntityMergeModal`):** Selecting 2+ duplicate Supplier Names (or Customer Names), picking or entering a canonical name, and confirming updates matching `rma_reports`, `supplier_claims` / `credit_memos`, `rma_invites`, `weekly_supplier_report_config` overrides, and (Live-only opt-in) `products`, consolidates directory emails/phone/address with saved `aliases`, enforces strict Live vs. Test Sandbox isolation, and renders cleanly on Desktop (`1440×900`) & Mobile (`390×844`) with zero native browser popups.

---

## ✅ COMPLETED / FINISHED — 2026-12-23 (Item #92 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/39-public-portal-invite-header-layout.spec.js`, 2/2 Desktop `1280×800` & Mobile `375×812` + visual screenshots), `npm run lint:undef`, `npm run build` (`PROJECT_CONTEXT.txt` regenerated), and `graphify update .`

### 92. Public Portal Invite-Link Header Non-Overlap & Custom Domain Doc Standardization
- **Files Changed:** `src/App.jsx`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `docs/PLAYWRIGHT_VERIFICATION_QUEUE.md`, `PROJECT_CONTEXT.txt`, `tests/39-public-portal-invite-header-layout.spec.js`
- **What to Verify with Playwright:**
  1. **Desktop (`1280×800`) & Mobile (`375×812`):** Open Public Portal with an active invite-link `gateSession` (`authorized_email` / `profileName`: `warehouse.coordinator@pingconmarketing.com`) and 2 submitted session RMAs (`Session QRs (2)` visible). Assert strictly zero bounding-box overlap between `[data-testid="public-portal-identity"]` and `[data-testid="public-portal-actions"]` (including `[data-testid="public-portal-session-qrs-btn"]`), zero horizontal overflow on `[data-testid="public-portal-email-title"]` and `document.documentElement`, and visually inspect Desktop + Mobile screenshots.

---

## ✅ COMPLETED / FINISHED — 2026-12-21 (Item #91 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/38-no-native-browser-popups.spec.js` 1/1 Desktop `1440×900` & Mobile `390×844` + `tests/37-empty-trash-and-permanent-delete.spec.js` 1/1), full unit test suite (153/153 passed including `tests/unit/noNativeBrowserPopups.test.mjs` 3/3), `npm run build` (`PROJECT_CONTEXT.txt` regenerated), and `graphify update .`

### 91. Eliminate All Remaining Native Browser Popups (`ConfirmActionModal` + Global In-App Toast Bridge)
- **Files Changed:** `src/components/ConfirmActionModal.jsx`, `src/utils/appToast.js`, `src/components/DeleteConfirmationModal.jsx`, `src/App.jsx`, `src/utils/exportCsv.js`, `src/components/ApiKeysManagementSection.jsx`, `src/components/CustomerDirectoryModal.jsx`, `src/components/SupplierDirectoryModal.jsx`, `src/components/CustomerRMAInvitesModal.jsx`, `src/components/PendingBarcodesModal.jsx`, `src/components/PinRequestsQueueModal.jsx`, `src/components/PortalAccessKeysModal.jsx`, `src/components/PortalAccessQRModal.jsx`, `src/components/ProductEditModal.jsx`, `src/components/QuickRMAActionModal.jsx`, `src/components/SimpleSupplierRtvWizardModal.jsx`, `src/components/SupplierClaimsTab.jsx`, `src/components/FinanceCreditMemoTab.jsx`, `src/components/SubmitRMATab.jsx`, `tests/unit/noNativeBrowserPopups.test.mjs`, `tests/38-no-native-browser-popups.spec.js`, `docs/PLAYWRIGHT_VERIFICATION_QUEUE.md`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`, `PROJECT_CONTEXT.txt`
- **What to Verify with Playwright:**
  1. **Zero Native Dialogs (`page.on('dialog')` guard):** Across Desktop (`1440×900`) and Mobile (`390×844`), exporting an empty dataset triggers `[data-testid="global-app-toast"]` (`z-[180]`) with zero native `window.alert`.
  2. **Nested Modal Layering & Confirm/Cancel:** Deleting a Supplier Directory entry opens `[data-testid="confirm-action-modal"]` (`z-[160]`) cleanly above the parent `z-[95]` modal with `[data-testid="confirm-action-scope-badge"]`, preserves the record on Cancel, and deletes cleanly on Confirm with 0 native `window.confirm` dialogs.

---

## ✅ COMPLETED / FINISHED — 2026-12-21 (Item #90 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/37-empty-trash-and-permanent-delete.spec.js`, 1/1 passed), full unit test suite (150/150 passed including `tests/unit/emptyTrashBulkPurge.test.mjs` 4/4), `npm run build` (`PROJECT_CONTEXT.txt` regenerated), and `graphify update .`

### 90. Reliable Bulk Empty Trash, Standardized Permanent Delete Modal & Free-Tier Guardrails
- **Files Changed:** `src/services/catalogService.js`, `src/components/DeleteConfirmationModal.jsx`, `src/components/ArchiveAndTrashTab.jsx`, `src/App.jsx`, `tests/unit/emptyTrashBulkPurge.test.mjs`, `tests/37-empty-trash-and-permanent-delete.spec.js`, `README.md`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`, `docs/PLAYWRIGHT_VERIFICATION_QUEUE.md`, `PROJECT_CONTEXT.txt`
- **What to Verify with Playwright:**
  1. **Bulk Empty Trash (32 items):** Opening **Archive & Trash** with 32 trashed items and clicking `[data-testid="archive-empty-trash-btn"]` opens `[data-testid="delete-confirmation-modal"]` (zero native `window.confirm` dialogs) with `[data-testid="delete-confirmation-scope-badge"]` and exact count `32`; confirming keeps the modal open with `Purging 32 Record(s)...` spinner until the batched `DELETE /rest/v1/rma_reports?id=in.(...)&select=id` completes (1 DB delete, not 32 sequential calls; Drive cleanup chunked in batches of 15), and the Trash Bin remains empty after `page.reload()`.
  2. **Single-Item Delete Forever:** Clicking `[data-testid="trash-delete-forever-btn-<rma>"]` opens `DeleteConfirmationModal` (zero `window.confirm`) with scope badge + RMA number, keeps the modal open with `Deleting Forever...` spinner until DB `DELETE` finishes, and removes the record cleanly.

---

## ✅ COMPLETED / FINISHED — 2026-12-21 (Item #89 — SKIP)
- **Status:** ✅ Verified via unit tests (`tests/unit/vercelCpuOptimization.test.mjs`, 6/6 passed + full unit suite), `npm run lint:undef`, `npm run build` (`PROJECT_CONTEXT.txt` regenerated), and `graphify update .`

### 89. Vercel Fluid Active CPU Optimization (70%+ Reduction, 12/12 Functions, 2/2 Crons)
- **Files Changed:** `api/_lib/cronPreflight.js`, `api/send-email.js`, `api/_lib/xlsxCrypto.js`, `api/_lib/dailyFollowUpHandler.js`, `api/_lib/imapReplySyncHandler.js`, `api/_lib/weeklySupplierReportHandler.js`, `api/_lib/dailyMatrixEmailHandler.js`, `api/upload-photo.js`, `api/docs.js`, `api/v1/api-keys/index.js`, `api/v1/products/[id].js`, `api/v1/rma/index.js`, `src/App.jsx`, `.github/workflows/rma-scheduler.yml`, `api/_lib/openapiRegistry.js`, `tests/unit/vercelCpuOptimization.test.mjs`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `docs/PLAYWRIGHT_VERIFICATION_QUEUE.md`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`
- **What Was Verified:**
  1. `api/send-email.js` has zero static top-level imports; `api/upload-photo.js`, `api/docs.js`, `xlsxCrypto.js`, and `imapReplySyncHandler.js` lazy-load heavy dependencies; `api/` stays strictly at `12/12` serverless functions and `vercel.json` stays at `2/2` crons.
  2. `cronPreflight.js` fast-skips (`preflightOnly: true`) `daily-matrix`, `daily-summary`, `daily-audit-matrix`, `daily-followup`, `weekly-supplier-report` (2-key preflight), and `sync-email-replies` (PHT quiet hours `07:00–20:00`, 10-min cooldown, active lock, and 0-open-RMA fast-skip) while preserving `catchUpRequestedAt`, `testAutoCronEnabled`, companion/ledger due checks, and manual Admin `"Sync Now"` / `force=true` overrides.

---

## ✅ COMPLETED / FINISHED — 2026-12-21 (Item #88 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/19-email-sla-transparency-ux.spec.js`, 2/2 Desktop `1440×900` & Mobile `390×844`), `npm run build` (`PROJECT_CONTEXT.txt` regenerated), and `graphify update .`

### 88. Email & SLA Transparency UX Overhaul (Zero-Egress)
- **Files Changed:** `src/utils/emailDeliveryTransparency.js`, `src/utils/followUpWorkflow.js`, `src/components/FollowUpTimelineCard.jsx`, `src/components/SettingsTab.jsx`, `src/components/SupplierClaimsTab.jsx`, `src/components/SupplierFollowUpModal.jsx`, `src/components/CustomerHubTab.jsx`, `src/components/CustomerPickupDispatchModal.jsx`, `src/components/CustomerWarehouseReceiptModal.jsx`, `src/components/SimpleSupplierRtvWizardModal.jsx`, `tests/19-email-sla-transparency-ux.spec.js`, `tests/05-credit-memos-settings.spec.js`, `tests/10-prompt8a-qa.spec.js`, `docs/PLAYWRIGHT_VERIFICATION_QUEUE.md`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`
- **What to Verify with Playwright:**
  1. **Desktop (`1440×900`):** `SupplierClaimsTab` shows `[data-testid="supplier-external-delivery-strip"]` + per-row Step 2 / Auto-Dispose schedule & `Ext ON`/`Int Only` badges; `FollowUpTimelineCard` displays `[data-testid="followup-timeline-routing-banner"]`, `[data-testid="followup-email-milestones-strip"]`, and `Step 3 – Pickup / Disposal` (zero `Health Hazard` jargon); `SupplierFollowUpModal` tucks `Case Close` under collapsed `Advanced / Manual Case Close` with no double `✓`; `SimpleSupplierRtvWizardModal` renders `[data-testid="wizard-external-delivery-strip"]` and plural `"What do you want to do with these N items?"` in Consolidated Multi-RMA mode; `CustomerHubTab` & `CustomerPickupDispatchModal` / `CustomerWarehouseReceiptModal` reflect live External vs. Internal-Only delivery; `SettingsTab` (`Schedules & 10-Day SLA`) has zero `Customer Hub Default Follow-Up Enabled` checkbox and displays `[data-testid="sla-external-delivery-crosslink"]`.
  2. **Mobile (`390×844`):** `CustomerHubTab` renders `[data-testid="customer-hub-mobile-cards"]` (zero horizontal table clipping) with `[data-testid="customer-external-delivery-strip"]`.

---

## ✅ COMPLETED / FINISHED — 2026-12-21 (Item #87 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/36-email-workflows-audit-and-egress.spec.js` 2/2 + `tests/30-milestone-followup-and-auto-dispose-toggle.spec.js` 1/1), full Unit Suite (140/140 passed including `milestoneFollowUpAndEgress.test.mjs` & `emailWorkflowsEndToEnd.test.mjs`), `npm run lint:undef` (0/163 errors), `npm run build`, and `graphify update .`

### 87. End-to-End Email Workflows Audit (Supplier RTV + Customer Hub) & Supabase Free-Tier Egress Protection
- **Files Changed:** `src/utils/followUpWorkflow.js`, `api/_lib/dailyFollowUpHandler.js`, `api/_lib/imapReplySyncHandler.js`, `src/services/notificationService.js`, `src/services/inviteService.js`, `src/components/SimpleSupplierRtvWizardModal.jsx`, `src/components/CustomerPickupDispatchModal.jsx`, `src/components/CustomerWarehouseReceiptModal.jsx`, `src/components/CustomerRejectClaimModal.jsx`, `src/components/SupplierFollowUpModal.jsx`, `src/App.jsx`, `api/_lib/openapiRegistry.js`, `tests/unit/milestoneFollowUpAndEgress.test.mjs`, `tests/unit/dailyFollowUpHandler.test.mjs`, `tests/unit/emailWorkflowsEndToEnd.test.mjs`, `tests/36-email-workflows-audit-and-egress.spec.js`, `docs/PLAYWRIGHT_VERIFICATION_QUEUE.md`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`
- **What to Verify with Playwright:**
  1. **Supplier RTV Driver Pickup + Case Closed + Non-Silent Failure Warning:** Complete Driver Pickup (`Return to supplier for Debit Claim`) in `SimpleSupplierRtvWizardModal` with `/api/send-email` returning HTTP 200 `{ success: false }` → assert both `pickup_debit_claim` (with PDF attachment) and `followup_closed` fire with supplier TO + merged `new_rma`/`supplier_followup`/`pickup_debit_claim` CCs, and `[data-testid="wizard-email-warning"]` displays the SMTP error.
  2. **Customer Hub Dispatch, Warehouse Arrival, Claim Rejected & Portal Invites:** Assert `from`/`fromName`/`text` and Live `ae_email` CC are populated, Test Mode on a Live record never leaks live customer emails (`externalTo: []`), and `inviteService.sendInviteEmail()` throws cleanly on HTTP 200 `{ success: false }`.

---

## ✅ COMPLETED / FINISHED — 2026-12-18 (Item #86 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/35-remove-cards-and-rma-number-sort.spec.js` 2/2 Desktop & Mobile + `tests/19-product-versioning-and-suppliers.spec.js` 3/3), Unit Tests (`tests/unit/rmaNumberSorting.test.mjs` 3/3 + `tests/unit/dailyFollowUpHandler.test.mjs` 10/10), `npm run lint:undef` (0/163 errors), `npm run build`, and `graphify update .`

### 86. Remove All Cards / Grid Cards Views & Fix Strict RMA-Number Descending Default Sorting
- **Files Changed:** `src/utils/rmaHelpers.js`, `src/components/CustomerHubTab.jsx`, `src/components/SavedProductsTab.jsx`, `src/components/ProductSearchTab.jsx`, `src/components/SupplierClaimsTab.jsx`, `src/components/CreditMemosTab.jsx`, `src/components/DebitClaimsTab.jsx`, `src/components/ArchiveAndTrashTab.jsx`, `tests/unit/rmaNumberSorting.test.mjs`, `tests/35-remove-cards-and-rma-number-sort.spec.js`, `tests/19-product-versioning-and-suppliers.spec.js`, `tests/15-batch-2026-12-07-verification.spec.js`, `docs/PLAYWRIGHT_VERIFICATION_QUEUE.md`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`
- **What to Verify with Playwright:**
  1. **Zero Cards / Grid Cards Views (Desktop `1440×900` & Mobile `390×844`):** Assert `CustomerHubTab` (Live & Test Mode Sandbox), `SavedProductsTab`, and `ProductSearchTab` contain zero `Cards`, `Grid Cards`, or `Rows List` toggle buttons and render `<table>` unconditionally inside an `overflow-x-auto` container even when legacy `localStorage` view-mode keys are set to `'grid'`.
  2. **Strict RMA Number Descending Default Sort:** With fixtures where `RMA-2026-00009-...` has a newer `created_at` and higher `id` than `RMA-2026-00268-...`, assert `RMA-2026-00268-...` renders first on initial load and after `page.reload()` across `SupplierClaimsTab`, `CustomerHubTab`, `CreditMemosTab`, and `DebitClaimsTab`, column headers read `RMA #` (never `RMA # & Date`), and clicking `RMA #` toggles strictly by numeric sequence (`desc` ↔ `asc`).

---

## ✅ COMPLETED / FINISHED — 2026-12-18 (Item #85 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/34-supplier-po-priority-and-processed-lock.spec.js` & `tests/31-receiving-api-supplier-lookup.spec.js`, 2/2 passed), full Unit Suite (`tests/unit/*.test.mjs`, 0 failed suites including PO-first tests in `receivingApiLookup.test.mjs` and 5/5 in `supplierIntegrityAndLock.test.mjs`), `npm run lint:undef` (0/163 errors), `npm run build`, `graphify update .`, and targeted live repair (`scripts/repair-supplier-split-brain.mjs`, 14/14 repaired, 0 remaining mismatches)

### 85. PO-First Receiving Supplier Auto-Assignment, Split-Brain Single Source of Truth & Processed-RMA Supplier Soft-Lock
- **Files Changed:** `src/utils/receivingLookupHelpers.js`, `api/_lib/receivingLookupHandler.js`, `src/utils/supplierIntegrity.js`, `src/utils/catalogRmaSync.js`, `src/services/catalogService.js`, `src/utils/weeklySupplierReport.js`, `src/utils/exportCsv.js`, `api/_lib/rmaApiSerializer.js`, `api/_lib/imapReplySyncHandler.js`, `api/_lib/dailyMatrixEmailHandler.js`, `api/_lib/ledgerReportEmailHandler.js`, `api/_lib/openapiRegistry.js`, `src/components/SupplierClaimsTab.jsx`, `src/components/QuickRMAActionModal.jsx`, `src/components/RmaEmailEditorView.jsx`, `src/components/SupplierFollowUpModal.jsx`, `scripts/repair-supplier-split-brain.mjs`, `tests/unit/receivingApiLookup.test.mjs`, `tests/unit/supplierIntegrityAndLock.test.mjs`, `tests/34-supplier-po-priority-and-processed-lock.spec.js`, `docs/PLAYWRIGHT_VERIFICATION_QUEUE.md`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`
- **What to Verify with Playwright:**
  1. **Single Canonical Supplier Source of Truth:** On a split-brain processed RMA fixture (`RMA-2026-00165-B87VL`, `supplier_name: "Suy Sing Commercial Corp"` vs `supplier_pickup.supplier_name: "Strong Brands Distributor, Inc."`), assert both `SupplierClaimsTab` and `QuickRMAActionModal` render `"Strong Brands Distributor, Inc."`, with `[data-testid="quick-rma-multi-supplier-pill"]` showing `Latest PO Delivery`.
  2. **Processed-RMA Supplier Soft-Lock & Warning Override:** Assert `[data-testid="quick-rma-header-supplier-lock-pill"]` shows `Debit Claim RTV-2026-0044-UXCR`, inline `quick-rma-matched-supplier-select` is hidden, Edit Details supplier input is disabled with `[data-testid="quick-rma-supplier-lock-badge"]`, clicking `[data-testid="quick-rma-unlock-supplier-btn"]` shows `[data-testid="quick-rma-unlock-supplier-warning"]`, and confirming + saving emits a single `PATCH /rest/v1/rma_reports` synchronizing `supplier_name`, `ai_document_metadata.supplier_pickup.supplier_name`, `ai_document_metadata.follow_up.supplier_name`, and `SUPPLIER_OVERRIDE_ON_PROCESSED_RMA` in `audit_trail`.

---

## ✅ COMPLETED / FINISHED — 2026-12-17 (Item #84 — SKIP)
- **Status:** ✅ Visually verified against `docs/from save as pdf in print.pdf` + verified via zero-egress Playwright (`tests/33-vector-pdf-attachment-parity.spec.js`, 1/1 passed), full Unit Suite (`tests/unit/*.test.mjs`, 125/125 passed including 9/9 in `signatoryAndPdfLayout.test.mjs`), `npm run lint:undef` (0/161 errors), and production build (`npm run build`)

### 84. Pure-JS Vector PDF 1.4 Engine & Print/Email Layout Parity (All 4 Form Streams + Clean Multi-Page Pagination)
- **Files Changed:** `src/utils/pickupFormPdf.js`, `src/utils/pickupFormDescriptors.js`, `src/components/SupplierPickupFormModal.jsx`, `tests/unit/signatoryAndPdfLayout.test.mjs`, `tests/33-vector-pdf-attachment-parity.spec.js`, `docs/PLAYWRIGHT_VERIFICATION_QUEUE.md`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`
- **What to Verify with Playwright:**
  1. **Single-Item Dual-Copy Vector PDF:** Confirm `generatePickupFormPdfAttachments()` emits a valid 1-page `%PDF-1.4` US Letter (`/MediaBox [0 0 612 792]`) vector document (`/Helvetica-Bold`, `/Courier-Bold`, `/ZapfDingbats`, zero `/DCTDecode` raster images), `< 60 KB` base64 payload, `Driver's License (LTO): ___________________` formatting, dashed scissors cut-line (`SEPARATE COMPANY & SUPPLIER COPIES` / `CUSTOMER COPIES`), and zero awkward empty whitespace gap above the 3-column signature block.
  2. **Multi-Item Multi-Page Overflow Pagination:** Confirm an 18–20 item consolidated batch automatically promotes to separated US Letter full pages with `(Continued)` banners, repeated 6-column table headers, `Page X of Y` footers, intact Totals + Signatures block, and stays well within `MAX_PDF_BASE64_CHARS`.

---

## ✅ COMPLETED / FINISHED — 2026-12-17 (Item #83 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/32-sms-fallback-all-flows.spec.js`, 2/2 passed), full Unit Suite (`tests/unit/smsHelpersAndHandler.test.mjs` 7/7 + all `tests/unit/*.test.mjs`, 0 failed suites), `npm run lint:undef` (0/161 errors), and production build (`npm run build`)

### 83. System-Wide Semaphore Standard-Tier SMS Fallback (All 7 Supplier & 6 Customer External Flows)
- **Files Changed:** `src/utils/externalEmailPolicy.js`, `src/utils/smsHelpers.js`, `src/utils/followUpWorkflow.js`, `api/_lib/semaphoreSmsHandler.js`, `api/_lib/dailyFollowUpHandler.js`, `api/_lib/weeklySupplierReportHandler.js`, `src/services/notificationService.js`, `src/services/inviteService.js`, `src/components/ExternalEmailDeliveryCard.jsx`, `src/components/CustomerRejectClaimModal.jsx`, `src/components/SimpleSupplierRtvWizardModal.jsx`, `src/components/SupplierFollowUpModal.jsx`, `src/components/SettingsTab.jsx`, `tests/unit/smsHelpersAndHandler.test.mjs`, `tests/28-multi-rma-dispatch-and-directory.spec.js`, `tests/32-sms-fallback-all-flows.spec.js`, `docs/PLAYWRIGHT_VERIFICATION_QUEUE.md`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`
- **What to Verify with Playwright:**
  1. **Email-Primary Cost Guard:** Reject a Customer Hub RMA whose customer has BOTH an email and valid PH mobile (`09181111111`) → assert `[data-testid="reject-sms-fallback-notice"]` is hidden, email fires (`customer_claim_rejected`), and `POST /api/send-email?action=send-sms` is **NOT** called (0 credits).
  2. **No-Email + Valid PH Mobile + Toggles ON:** Reject a Customer Hub RMA with blank email and valid PH mobile (`09182222222`) → assert `[data-testid="reject-sms-fallback-notice"]` shows `1-Credit SMS Fallback Ready`, and submitting fires `POST /api/send-email?action=send-sms` with `<= 160`-char GSM-7 payload, `partyType: 'customer'`, and `emailType: 'customer_claim_rejected'`.
  3. **External Delivery Control Toggle OFF:** With `customer_claim_rejected` toggled OFF in `ExternalEmailDeliveryCard`, assert `[data-testid="reject-sms-fallback-notice"]` displays `SMS Fallback Blocked` and submitting fires 0 SMS calls (0 credits) while internal email still sends.

---

## ✅ COMPLETED / FINISHED — 2026-12-17 (Item #82 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/31-receiving-api-supplier-lookup.spec.js`, 1/1 passed), Unit Tests (`tests/unit/receivingApiLookup.test.mjs` 4/4 + full `tests/unit/*.test.mjs`, 0 failed suites), `npm run lint:undef`, and production build (`npm run build`)

### 82. Warehouse Receiving System API SKU → Supplier Auto-Assignment, Multi-Supplier Switcher & Email Delivery Metadata
- **Files Changed:** `src/utils/receivingLookupHelpers.js`, `api/_lib/receivingLookupHandler.js`, `api/v1/products/[id].js`, `vercel.json`, `vite.config.js`, `.env.example`, `src/services/receivingLookupService.js`, `src/services/supplierDirectoryService.js`, `src/services/catalogService.js`, `api/v1/rma/index.js`, `src/components/QuickRMAActionModal.jsx`, `src/components/SupplierClaimsTab.jsx`, `src/services/notificationService.js`, `src/utils/followUpWorkflow.js`, `api/_lib/openapiRegistry.js`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`, `docs/PLAYWRIGHT_VERIFICATION_QUEUE.md`, `tests/unit/receivingApiLookup.test.mjs`, `tests/31-receiving-api-supplier-lookup.spec.js`
- **What to Verify with Playwright:**
  1. **Badges & Unmatched Preservation (`SupplierClaimsTab`):** Confirm SKU-matched multi-supplier RMA displays `[data-testid="rma-delivered-date-badge-<rma>"]` (`Delivered: YYYY-MM-DD`) and `[data-testid="rma-multi-supplier-badge-<rma>"]` (`1 of N suppliers`), while unmatched / no-SKU `"Pending Assignment"` RMAs render zero Delivered Date badges.
  2. **Multi-Supplier Inline Switcher & Directory Auto-Population (`QuickRMAActionModal`):** Open the matched RMA, verify `[data-testid="quick-rma-delivered-date"]` and `[data-testid="quick-rma-matched-supplier-select"]`, switch suppliers, and assert a single minimal `PATCH /rest/v1/rma_reports` updates `supplier_name`, `po_number`, `ai_document_metadata.receiving_lookup.delivered_at`, and auto-populates `follow_up.supplier_email_to`/`cc` from the active mode's Supplier Directory with zero Live/Test cross-contamination.

---

## ✅ COMPLETED / FINISHED — 2026-12-17 (Item #81 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/28-multi-rma-dispatch-and-directory.spec.js`, 3/3 passed + Desktop/Mobile UX visual coherence check), Unit Tests (`tests/unit/smsHelpersAndHandler.test.mjs` + full `tests/unit/*.test.mjs`, 119/119 passed), `npm run lint:undef` (0/156 errors), and production build (`npm run build`)

### 81. Remove `Site Contact Email` & Add Semaphore Standard-Tier SMS Fallback with Strict Test Mode Sandbox Phone Isolation
- **Files Changed:** `src/utils/smsHelpers.js`, `api/_lib/semaphoreSmsHandler.js`, `api/send-email.js`, `src/services/customerDirectoryService.js`, `src/services/supplierDirectoryService.js`, `src/services/notificationService.js`, `src/services/catalogService.js`, `src/utils/rmaAlertXlsx.js`, `src/components/CustomerDirectoryModal.jsx`, `src/components/CustomerPickupDispatchModal.jsx`, `src/components/CustomerWarehouseReceiptModal.jsx`, `src/components/SupplierDirectoryModal.jsx`, `src/components/SupplierFollowUpModal.jsx`, `src/components/SettingsTab.jsx`, `tests/unit/smsHelpersAndHandler.test.mjs`, `tests/unit/customerDirectoryAndDispatch.test.mjs`, `tests/28-multi-rma-dispatch-and-directory.spec.js`
- **What to Verify with Playwright:**
  1. **Customer Directory (`CustomerDirectoryModal`):** Confirm `Site Contact Email` input (`customer-dir-contact-email-input`) is removed, `Mobile # for SMS (Optional)` (`customer-dir-contact-phone-input`) validates & normalizes `+63 917-123-4567` → `09171234567`, and displays `SMS: 0917-123-4567`.
  2. **Multi-RMA Dispatch & SMS Fallback (`CustomerPickupDispatchModal`):** Confirm `dispatch-destination-email-input` is removed, `dispatch-destination-phone-input` auto-fills from Customer Directory, `dispatch-sms-fallback-notice` appears when a stop has no email + valid PH mobile #, and submitting fires `POST /api/send-email?action=send-sms` strictly for the no-email stop (<= 160 chars) alongside strictly scoped per-customer emails.
  3. **Settings Test Mode Sandbox Phone (`SettingsTab`):** Confirm `settings-test-sandbox-phone-input` and `settings-sms-status-badge` render in the Test Mode card, **Test Dry-Run** runs as a 0-credit dry-run when blank, and saving `+639179998888` normalizes to `09179998888`.

---

## ✅ COMPLETED / FINISHED — 2026-12-17 (Item #80 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/30-milestone-followup-and-auto-dispose-toggle.spec.js`, 1/1 passed), Unit Tests (`tests/unit/milestoneFollowUpAndEgress.test.mjs` + full suite, 117/117 passed), `npm run lint:undef` (0/154 errors), and production build (`npm run build`)

### 80. Supplier RTV Milestone-Based 4-Step Email Workflow, Default-OFF Auto-Dispose Supplier Toggle & Supabase Free-Tier Egress Guardrails
- **Files Changed:** `src/utils/followUpWorkflow.js`, `src/utils/externalEmailPolicy.js`, `src/components/ExternalEmailDeliveryCard.jsx`, `api/send-email.js`, `api/_lib/dailyFollowUpHandler.js`, `src/components/SimpleSupplierRtvWizardModal.jsx`, `src/services/catalogService.js`, `src/services/notificationService.js`, `src/components/FollowUpTimelineCard.jsx`, `src/components/SupplierFollowUpModal.jsx`, `src/components/SettingsTab.jsx`, `src/components/TestModeSandboxTab.jsx`, `src/components/RMATimelineAudit.jsx`, `api/_lib/openapiRegistry.js`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`, `tests/unit-test-sla-timer.mjs`, `tests/unit/dailyFollowUpHandler.test.mjs`, `tests/30-milestone-followup-and-auto-dispose-toggle.spec.js`
- **What to Verify with Playwright:**
  1. **External Supplier Email Toggle for Auto-Dispose (Default OFF):** In **Settings → External Email Delivery Controls**, confirm `[data-testid="toggle-supplier-email-type-rma_auto_disposed"]` defaults to **OFF** (`aria-checked="false"`, badge `Internal Only`) in both Live and Test scopes even when the saved config omits the key; toggle it ON in Test Mode and confirm persistence + strict Live/Test scope isolation.
  2. **Milestone-Aligned Labels & Timeline:** Confirm `SettingsTab`, `FollowUpTimelineCard`, and `SupplierFollowUpModal` reflect the one-time Step 2 milestone cadence (`Step 2 Notice: Pending (Day 1)` / `Sent`, no `"daily follow-up"` claims).
  3. **Test Mode Accelerated Sandbox Countdown:** Confirm `TestModeSandboxTab` triggers a single Step 2 auto-tick at Simulated Day 1 (not repeating on Days 2–10) and triggers Auto-Dispose after Day 10.

---

## ✅ COMPLETED / FINISHED — 2026-12-16 (Item #79 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/29-resolution-price-guard-and-mode-selector.spec.js`, 3/3 passed), Unit Tests (`tests/unit/resolutionSafeguards.test.mjs` + full `tests/unit/*.test.mjs`, 111/111 passed), `npm run lint:undef` (0/154 errors), and production build (`npm run build`)

### 79. Resolution & Accounting Safeguards (Mandatory Unit Price Check + Explicit Linked 4-Choice Mode Selector)
- **Files Changed:** `src/utils/resolutionPriceGuard.js`, `src/services/catalogService.js`, `src/components/MissingUnitPriceGuardCard.jsx`, `src/components/ResolutionModeSelectorModal.jsx`, `src/components/SimpleSupplierRtvWizardModal.jsx`, `src/components/SupplierPickupFormModal.jsx`, `src/components/CreditMemoModal.jsx`, `src/components/CustomerHubTab.jsx`, `src/components/SupplierClaimsTab.jsx`, `src/App.jsx`, `tests/unit/resolutionSafeguards.test.mjs`, `tests/29-resolution-price-guard-and-mode-selector.spec.js`
- **What to Verify with Playwright:**
  1. **Customer Hub Mandatory Unit Price Check & Minimal Egress-Safe Inline Patch**: On a Customer Hub RMA with `₱0.00` unit price, confirm `[data-testid="missing-price-badge-<rma>"]` renders; open 4-Choice Resolution and select **Customer Credit Memo** → assert `[data-testid="wizard-missing-price-card"]` lists the offending item and Step 2's `[data-testid="wizard-confirm-release-form-btn"]` stays disabled; enter a valid VAT-inclusive price inline and click Save → assert a single minimal `PATCH /rest/v1/rma_reports` containing strictly `price`, `price_with_vat`, and `audit_trail` with zero full-table `GET` reloads, unlocking form release with accurate peso totals.
  2. **Supplier RTV Accounting Form Block vs. Scrap/Restock Exemption**: On a Supplier RTV RMA with `₱0.00` unit price, selecting **Throw Away / Dispose (Scrap)** does **not** block; selecting **Return to supplier for Debit Claim** displays the missing price blocker until a valid price is entered inline.
  3. **Explicit Linked 4-Choice Mode Selector & In-Wizard Stream Switcher**: Clicking **Process Resolution** on a Customer Hub RMA linked to an active Supplier RTV opens `[data-testid="resolution-mode-selector-modal"]` with distinct **Customer Hub Resolution (Customer Accounting Flow)** and **Supplier RTV Resolution (Supplier Accounting Flow)** cards; selecting Supplier RTV opens the Supplier RTV wizard with `[data-testid="wizard-linked-stream-banner"]`, and clicking `[data-testid="wizard-switch-stream-btn"]` switches cleanly to Customer Hub Resolution with zero cross-contamination.

---

## ✅ COMPLETED / FINISHED — 2026-12-16 (Item #78 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/28-multi-rma-dispatch-and-directory.spec.js`, 2/2 passed; `tests/27-rapid-photo-queue-and-instant-arrival.spec.js`, 3/3 passed), Unit Tests (`tests/unit/customerDirectoryAndDispatch.test.mjs` + full `tests/unit/*.test.mjs`, 107/107 passed), `npm run lint:undef` (0/151 errors), and production build (`npm run build`)

### 78. Multi-RMA / Multi-Customer Dispatch Pickup Team, Customer Directory Address & Separate Emails, and Duplicate Email Notice
- **Files Changed:** `src/utils/customerDirectoryHelpers.js`, `src/services/customerDirectoryService.js`, `src/components/CustomerDirectoryModal.jsx`, `src/components/CustomerPickupDispatchModal.jsx`, `src/components/CustomerHubTab.jsx`, `src/App.jsx`, `src/services/catalogService.js`, `src/services/notificationService.js`, `src/components/CustomerWarehouseReceiptModal.jsx`, `api/send-email.js`, `src/utils/exportMatrixXlsx.js`, `src/utils/exportAuditMatrixXlsx.js`, `src/utils/rmaAlertXlsx.js`, `src/utils/exportLedgerXlsx.js`, `tests/unit/customerDirectoryAndDispatch.test.mjs`, `tests/28-multi-rma-dispatch-and-directory.spec.js`
- **What to Verify with Playwright:**
  1. **Customer Directory (`CustomerDirectoryModal`)**: Add a customer with distinct `Customer Pickup Address`, `Site Contact Person`, `Site Contact Email`, and `Customer Email — Main (TO)` → verify `[data-testid="customer-dir-duplicate-email-notice"]` appears on case-insensitive match and disappears when distinct; save and verify `Site: <contact_email>` and Customer Email persist distinctly.
  2. **Multi-RMA & Multi-Customer Dispatch (`CustomerPickupDispatchModal`)**: Open Dispatch Pickup on a pending Customer Hub RMA → click `[data-testid="dispatch-add-rma-btn"]` (`Add RMA Customer Report`) → add a 2nd RMA for the same customer (merges into Stop 1) and a 3rd RMA for a different customer (creates Stop 2 with `[data-testid="dispatch-multi-stop-badge"]` = `2 Customer Stops`). Verify typing or selecting a saved customer auto-populates all 5 fields with zero stale email carryover across stops.
  3. **Duplicate Email Notice & Strictly Scoped Per-Customer Emails**: Set Stop 1 Site Contact Email equal to Customer Email TO (case-insensitive) → verify `[data-testid="dispatch-duplicate-email-notice"]` renders non-blocking → submit and assert all 3 RMAs are updated with per-stop `destination_contact_email`, `pickup_batch_id`, and `pickup_stop_id`, and exactly 2 `/api/send-email` calls fire — each containing strictly its own customer's RMAs and deduplicated recipients (with distinct Site Contact Email auto-included in TO) and zero cross-customer leakage.
  4. **Stage C & Server Isolation**: Multi-customer batches arriving in `CustomerWarehouseReceiptModal` route via `sendCustomerWarehouseArrivalEmailsByStop`, and `api/send-email.js` adds Live Customer Directory `contact_email` to the Test Mode isolation blocklist.

---

## ✅ COMPLETED / FINISHED — 2026-12-16 (Item #77 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/27-rapid-photo-queue-and-instant-arrival.spec.js`, 3/3 passed), `npm run lint:undef` (0/151 errors), and production build (`npm run build`)

### 77. Rapid-Fire Non-Blocking Photo Capture Queue & Instant Confirm Warehouse Arrival
- **Files Changed:** `src/hooks/usePhotoUploadQueue.js`, `src/components/PhotoQueueThumbnails.jsx`, `src/services/backgroundPhotoUploadService.js`, `src/components/BackgroundUploadToast.jsx`, `src/components/CameraCaptureModal.jsx`, `src/utils/cameraWatermark.js`, `src/services/catalogService.js`, `src/components/CustomerWarehouseReceiptModal.jsx`, `src/components/CustomerHubTab.jsx`, `src/components/CustomerPickupDispatchModal.jsx`, `src/components/CustomerRejectClaimModal.jsx`, `src/components/SimpleSupplierRtvWizardModal.jsx`, `src/components/QuickRMAActionModal.jsx`, `src/components/PendingBarcodesModal.jsx`, `src/components/ProductEditModal.jsx`, `src/App.jsx`, `tests/27-rapid-photo-queue-and-instant-arrival.spec.js`
- **What to Verify with Playwright:**
  1. **Instant Confirm Warehouse Arrival (`CustomerWarehouseReceiptModal`)**: With `/api/upload-photo` delayed 1.8s, attach 2 arrival photos → instant local previews appear with `Uploading` badges, Confirm button stays enabled, clicking Confirm closes the modal in `< 1.3s` while uploads finish in the background, `BackgroundUploadToast` transitions to Completed, only the single record's `ai_document_metadata` is patched with both Drive URLs (zero full-list GET refetches), and `/api/send-email` receives ALL 2 photos and ALL modal details.
  2. **Background Upload Failure & Retry Recovery**: When `/api/upload-photo` fails after modal close, `BackgroundUploadToast` displays `Retry Upload` and holds the email; clicking Retry after recovery completes the Drive upload, patches the single record, and sends the complete arrival email.
  3. **Non-Blocking Multi-Slot Queue & Per-Photo Retry (`CustomerPickupDispatchModal` & `CameraCaptureModal`)**: Uploading into one slot never disables that slot or other slots; failed thumbnails expose 1-click per-photo `Retry`; `CameraCaptureModal` removes the `"Stamping..."` lockout and stays open in multi-photo mode (`multiple={true}`) with a live captured strip until **Done**.
  4. **Supabase Free-Tier Egress Guardrail**: `catalogService.uploadPhotoWithDetails` uploads strictly via Google Drive (`/api/upload-photo`) with zero Supabase Storage fallback.

---

## ✅ COMPLETED / FINISHED — 2026-12-16 (Item #76 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/26-batch-2026-12-16-verification.spec.js`, 2/2 passed), Unit Tests (`tests/unit/batch20261216Features.test.mjs` + full `tests/unit/*.test.mjs`, 103/103 passed), `npm run lint:undef` (0/147 errors), and production build (`npm run build`)

### 76. Operational UX & Catalog Reliability Batch (5 Features)
- **Files Changed:** `src/components/ProductEditModal.jsx`, `src/components/SavedProductsTab.jsx`, `src/components/ProductSearchTab.jsx`, `src/utils/catalogRmaSync.js`, `src/components/ProductAutoSuggest.jsx`, `src/components/QuickRMAActionModal.jsx`, `src/services/cloneToTestModeService.js`, `src/components/CloneFromLiveModal.jsx`, `src/components/TestModeSandboxTab.jsx`, `api/_lib/lookupHandler.js`, `src/services/catalogService.js`, `src/components/PendingBarcodesModal.jsx`, `src/App.jsx`, `api/_lib/openapiRegistry.js`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `tests/unit/batch20261216Features.test.mjs`, `tests/26-batch-2026-12-16-verification.spec.js`
- **Unit Verification:** Full suite `tests/unit/*.test.mjs` (103/103 passed, including 5 dedicated assertions in `tests/unit/batch20261216Features.test.mjs`).
- **What to Verify with Playwright:**
  1. **Saved Products — Clear Supplier → `"Pending Assignment"`**: Edit a saved product in `ProductEditModal`, clear Supplier Name, save → assert `SavedProductsTab` immediately displays amber `"Pending Assignment"` badge (never retaining old supplier or `'Savemore'`).
  2. **Admin SKU Matching by Barcode**: Type a partial/full barcode in `ProductEditModal` (`[data-testid="product-edit-barcode-input"]`) or `QuickRMAActionModal` (`[data-testid="quick-rma-barcode-input"]`, enabled for `super_admin`, `admin`, and `inventory_staff`) → assert `[data-testid="product-autosuggest-dropdown"]` renders matching catalog items and auto-populates SKU, description, price, and barcode on selection.
  3. **Test Mode Sandbox — Multi-Select Live-to-Test Batch Cloning**: Open **Import from Live** (`[data-testid="sandbox-import-from-live-btn"]`) → check 2+ Live RMAs → assert `[data-testid="clone-batch-action-bar"]` appears with `Clone Selected (N) to Test Mode` → click and assert `[data-testid="clone-batch-result-banner"]` reports `Cloned N of N Live records to Test Mode` with unique `-TEST-` IDs and a single data refresh.
  4. **Public Portal — Auto-Populate Description for Unregistered Barcodes**: Enter an unregistered barcode (`4800888777666`) that was previously reported in Live `rma_reports` → assert `[data-testid="barcode-unregistered-banner"]` displays `Previously reported description auto-filled` and `[data-testid="intake-item-name-input"]` auto-fills the description while ignoring Test Mode/deleted/placeholder rows.
  5. **Awaiting SKU Queue — Exact-Barcode Batch SKU Assignment**: Open **Awaiting SKU** (`PendingBarcodesModal`) with 3 pending RMAs sharing an exact barcode → assert `[data-testid="pending-shared-barcode-badge"]` (`3 RMAs share this barcode`), `[data-testid="pending-batch-sku-banner"]`, and `[data-testid="pending-batch-confirm-box"]` showing exact RMA count before confirming, then verify all 3 RMAs receive the assigned SKU while Customer Hub `supplier_name` stays strictly `null`.

---

## ✅ COMPLETED / FINISHED — 2026-12-15 (Item #75 — SKIP)
- **Status:** ✅ Verified via zero-egress Playwright (`tests/25-weekly-supplier-reports.spec.js`, 3/3 passed on Desktop `1440×900` & Mobile `390×844`; full regression batch `tests/20`–`25`, 12/12 passed), Unit Tests (`tests/unit/weeklySupplierReport.test.mjs` + full `tests/unit/*.test.mjs`, 87/87 passed with real `ExcelJS` `.xlsx` parsing), and `npm run lint:undef` (0/144 errors)

### 75. Weekly Consolidated Supplier RMA Report — Valid `.xlsx`, Accurate Pricing & Claims/Replacements Alignment, and Redesigned Supplier Reports Workspace
- **Files Changed:** `src/utils/weeklySupplierReport.js`, `api/_lib/weeklySupplierReportHandler.js`, `src/components/SupplierReportsTab.jsx`, `src/components/WeeklySupplierReportCard.jsx`, `src/components/AdminSidebar.jsx`, `src/components/SettingsTab.jsx`, `src/App.jsx`, `src/services/notificationService.js`, `api/_lib/openapiRegistry.js`, `docs/EXCEL_REPORTS_COLUMN_GUIDE.md`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `tests/unit/weeklySupplierReport.test.mjs`, `tests/25-weekly-supplier-reports.spec.js`, `tests/20-batch-2026-12-12-verification.spec.js`
- **Unit Verification:** Full suite `tests/unit/*.test.mjs` (87/87 passed, including real `ExcelJS` workbook parsing of downloaded & SMTP-attached `.xlsx` buffers, Non-VAT & 12% VAT pricing, Debit Claims & Replacements alignment, and custom-range cron idempotency).
- **What to Verify with Playwright (Desktop `1440×900` & Mobile `390×844`):**
  1. **Workspace Navigation & Settings Summary Card**: Open **Settings → Schedules** → assert compact `[data-testid="weekly-supplier-report-card"]` renders with `[data-testid="open-supplier-reports-btn"]`; click it and assert navigation directly to **Supplier RTV → Supplier Reports** (`[data-testid="supplier-reports-tab"]`).
  2. **Content Date Range — All Time (Start to Finish), Rolling & Custom**: Switch `[data-testid="weekly-supplier-report-range-mode"]` to `All Time (Start to Finish)` → assert `[data-testid="all-time-range-hint"]` renders and `Always include open / awaiting-pickup RMAs` checkbox disables cleanly as auto-included; test Custom Date Range validation (`startDate > endDate` blocks save with honest inline error).
  3. **Scalable Supplier Table, Search, Filter Pills & Bulk Controls**: Seed 30+ suppliers (mixing open RMAs, excluded suppliers, missing emails, paused emails) → verify search by name/email, filter pills (`Has Open RMAs`, `Auto-Send On`, `Excluded`, `Missing Email`, `Email Paused` matching `external_email_delivery_config.supplierExternalEmailsEnabled`), pagination (`25 / 50 / 100`), bulk selection (`Include in Weekly` / `Exclude from Weekly`), and per-supplier Settings modal (`[data-testid="supplier-override-modal"]`) with All Time override.
  4. **Valid `.xlsx` Download & Accurate Pricing / Claims Preview**: Click **Preview** on a supplier with priced RMAs, a linked `RTV-` Debit Claim, and a Supplier Replacement → assert `[data-testid="supplier-report-preview-modal"]` displays non-zero peso totals (no `₱0.00`), real `RTV-` reference numbers, and single-scroll modal layout (no nested scrollbars); click **`.xlsx`** download and assert the downloaded file has valid ZIP `PK\x03\x04` header, non-zero size, and valid `xl/worksheets/sheet1.xml` containing Non-VAT & 12% VAT values and `TOTAL` row.
  5. **Live vs. Test Mode Isolation & Dispatch Confirmation**: Switch to **Test Mode Sandbox** → assert `[data-testid="supplier-reports-sandbox-banner"]` renders, run history fetches `?isTestMode=true`, and single/batch send routes exclusively to Test sandbox email without Live confirmation friction; switch back to **Live Production** → assert confirmation modal opens before live dispatch and `[data-testid="supplier-reports-external-paused-banner"]` appears when `supplierExternalEmailsEnabled === false`.

---

## ✅ COMPLETED / FINISHED — 2026-12-15 (Item #74 — SKIP)
- **Status:** ✅ Verified via Playwright (`tests/24-mobile-sku-search-and-catalog-sync.spec.js`, 2/2 passed) & Unit Tests (`tests/unit/productVersioning.test.mjs`, `tests/unit/barcodeLookupReliability.test.mjs`, `tests/unit/skuSearchAndCatalogSync.test.mjs`, 14/14 passed)

### 74. Mobile SKU Assignment Search UX & Admin Catalog Edit Propagation
- **Files Changed:** `src/components/ProductAutoSuggest.jsx`, `api/_lib/lookupHandler.js`, `src/services/purchaseOrdersApi.js`, `src/services/catalogService.js`, `src/utils/catalogRmaSync.js`, `src/utils/productVersioning.js`, `src/components/ProductEditModal.jsx`, `src/App.jsx`, `api/_lib/openapiRegistry.js`, `tests/unit/productVersioning.test.mjs`, `tests/unit/skuSearchAndCatalogSync.test.mjs`, `tests/24-mobile-sku-search-and-catalog-sync.spec.js`
- **Unit Verification:** `node --test tests/unit/productVersioning.test.mjs tests/unit/barcodeLookupReliability.test.mjs tests/unit/skuSearchAndCatalogSync.test.mjs` (14/14 passed).
- **What to Verify with Playwright:**
  1. **Mobile Touch-Scroll vs. Tap & Barcode Search (`390×844`, `hasTouch: true`)**: Open `ProductAutoSuggest`, type a numeric barcode (`4800194114516`) → assert matches from BOTH Saved Products (`Master Catalog`) and Coworker's API (`Erply Catalog`) appear; simulate a vertical touch-scroll drag (> 8px) and assert the dropdown stays open and nothing is selected; simulate a stationary tap and assert the selected product auto-populates cleanly.
  2. **Zero Duplicate Versions on Unchanged Re-Save**: Open an existing product with `brand_name` + `pieces_per_case` in `ProductEditModal` and click **Save Changes** twice without editing → assert `sku_versions.length` remains `1` (zero duplicate `Version 2`..`Version 4`) and `brand_name` is preserved.
  3. **Catalog Description Propagation to Linked RMAs Without Email Spam**: Edit the product's name (`Today's Mixed Fruits 432g` → `0956P Today's Fruit Cocktail 432g x1`) and save → assert linked matching-SKU Customer Hub RMA updates description while preserving `status: 'approved'` and keeping `supplier_name: null`, linked blank-SKU Supplier RTV RMA updates description & SKU while preserving `status`, different-SKU historical RMA on the same barcode is strictly untouched, and zero `/api/send-email` calls are sent for already-inspected RMAs.

---

## ✅ COMPLETED / FINISHED — 2026-12-15 (Item #73 — SKIP)
- **Status:** ✅ Verified via Playwright (`tests/23-rma-submission-reliability.spec.js`, 1/1 passed) & Unit Tests (`tests/unit/rmaSubmissionReliability.test.mjs`, 6/6 passed)

### 73. RMA Submission Reliability (Two-Lane Fast DB Save, Zero Duplicates, Guaranteed DB Photos & Retry All)
- **Files Changed:** `src/utils/networkRetry.js`, `src/services/catalogService.js`, `src/services/notificationService.js`, `src/App.jsx`, `src/components/BackgroundSyncQueuePill.jsx`, `api/upload-photo.js`, `migrate_unique_rma_number.sql`, `tests/unit/rmaSubmissionReliability.test.mjs`, `tests/23-rma-submission-reliability.spec.js`
- **Unit Verification:** `node --test tests/unit/rmaSubmissionReliability.test.mjs` (6/6 passed).
- **What to Verify with Playwright:**
  1. **Instant Fast-Lane DB Save While Prior Photos/Emails Run**: Delay RMA #1's `/api/upload-photo` by 3s → submit RMA #2 immediately → assert RMA #2's `POST /rest/v1/rma_reports` completes before RMA #1's delayed Drive upload finishes.
  2. **Idempotent `rma_number` Retry (Zero Duplicates)**: Simulate DB commit + HTTP `503` drop on attempt 1 → assert automatic retry looks up existing `rma_number` and total DB rows for both submitted RMAs is strictly `2` (zero duplicate rows).
  3. **Drive Upload Failure → Supabase Storage Fallback & DB Photos/Thumbnails**: Return `503` for `/api/upload-photo` → mock Supabase Storage `rma-photos` upload success → assert `rma_reports.photos` stores the remote `/rma-photos/` URL and `POST /api/send-email` contains zero `data:image/` base64 strings.
  4. **Total Upload Failure → Honest Failure State & Working Retry All**: Fail both Drive & Storage on 2 RMAs → assert both DB rows save immediately, neither is falsely marked `photosSynced` or emailed without DB photos, and clicking `[data-testid="bg-sync-retry-all-btn"]` (`Retry All (2)`) after restoring uploads completes both jobs cleanly.
  5. **Automatic Backoff & `online` Auto-Resume**: Fail upload on a submitted RMA → restore uploads and dispatch `window.dispatchEvent(new Event('online'))` → assert the failed job automatically resumes, uploads & syncs DB photos, and dispatches the alert email without manual Retry.

---

## ✅ COMPLETED / FINISHED — 2026-12-15 (Item #72 — SKIP)
- **Status:** ✅ Verified via Playwright (`tests/22-barcode-lookup-reliability.spec.js`, 1/1 passed) & Unit Tests (`tests/unit/barcodeLookupReliability.test.mjs`, 6/6 passed)

### 72. Fast, Consistent & Honest Barcode Lookup (Saved Products + Live Catalog API + Retry UX)
- **Files Changed:** `api/_lib/lookupHandler.js`, `src/services/purchaseOrdersApi.js`, `src/services/catalogService.js`, `src/App.jsx`, `api/_lib/openapiRegistry.js`, `tests/unit/barcodeLookupReliability.test.mjs`, `tests/22-barcode-lookup-reliability.spec.js`
- **Unit Verification:** `node --test tests/unit/barcodeLookupReliability.test.mjs` (6/6 passed).
- **What to Verify with Playwright:**
  1. **Saved Products (`database`) Match**: Scan/enter a Saved Products barcode (`4800194114516`) → assert `[data-testid="barcode-recognized-banner"]` displays immediately with catalog description, SKU (`OIS-060`), pack size (`24 pcs/case`), `[data-testid="barcode-recognized-source"]` = `Saved Products`, and `[data-testid="intake-item-name-input"]` auto-populates.
  2. **Coworker Live Catalog API (`erply_api`) Match**: Scan/enter a Live Catalog barcode (`4806502720015`) → assert `[data-testid="barcode-recognized-banner"]` displays catalog description, SKU (`ERP-9910`), `[data-testid="barcode-recognized-source"]` = `Live Catalog`, and item name auto-populates.
  3. **Transient Failure (`503 LOOKUP_UNAVAILABLE`) → Honest Error Banner + Retry Lookup**: Return `503` on initial + auto-retry attempts → assert `[data-testid="barcode-lookup-error-banner"]` renders with plain warehouse wording and `[data-testid="barcode-unregistered-banner"]` is **NOT** shown; click **Retry Lookup** (`[data-testid="barcode-lookup-retry-btn"]`) without editing the barcode → assert lookup succeeds immediately and populates catalog description & SKU.
  4. **Confirmed Unregistered Barcode**: Return `200 { success: true, found: false, confirmedUnregistered: true }` → assert amber `[data-testid="barcode-unregistered-banner"]` renders and `[data-testid="barcode-lookup-error-banner"]` is not shown.

---

## ✅ COMPLETED / FINISHED — 2026-12-14 (Item #71 — SKIP)
- **Status:** ✅ Verified via Playwright (`tests/21-resend-initial-rma-email.spec.js`, 1/1 passed) & Unit Tests (`tests/unit/resendInitialRmaEmail.test.mjs`, 3/3 passed)

### 71. Manual Resend Initial RMA Alert Email (Live vs. Test Mode Isolation & Audit Trail)
- **Files Changed:** `src/services/notificationService.js`, `src/services/catalogService.js`, `src/components/QuickRMAActionModal.jsx`, `src/components/RMATimelineAudit.jsx`, `src/components/SupplierClaimsTab.jsx`, `src/components/CustomerHubTab.jsx`, `src/App.jsx`, `tests/unit/resendInitialRmaEmail.test.mjs`, `tests/21-resend-initial-rma-email.spec.js`
- **Unit Verification:** `node --test tests/unit/resendInitialRmaEmail.test.mjs` (3/3 passed).
- **What to Verify with Playwright:**
  1. **Test Mode Customer Hub & Supplier RTV**: Click row `⋯ More` → **Resend Initial RMA Email** → verify `QuickRMAActionModal` opens straight to `[data-testid="resend-initial-rma-confirm-panel"]` showing `🧪 Test Mode Sandbox` badge and strictly sandbox recipients (zero live AE/supplier/customer emails).
  2. Click **Confirm & Send Email** → intercept `POST /api/send-email` and assert `emailType: 'new_rma'`, `isTestMode: true`, `.xlsx` mirror workbook + proof photo attachment(s), status pill updates to `Resent ...`, success banner renders, and `INITIAL_RMA_EMAIL_RESENT` is logged in `audit_trail` & `ai_document_metadata.initial_rma_email`.
  3. **Failure Handling**: Mock `{ success: false, error: 'SMTP 535 Authentication Failed' }` → assert rose error banner displays the exact error, status pill updates to `Last Send Failed`, and `INITIAL_RMA_EMAIL_RESEND_FAILED` is recorded in `audit_trail`.
  4. **Live Mode Routing**: Open a Live RMA → verify `Live Production` badge, Live `new_rma` profile To/CC + Customer AE CC preview, and intercepted `POST /api/send-email` with `isTestMode: false`.

---

## ✅ COMPLETED / FINISHED — 2026-12-12 (Item #70 — SKIP)
- **Status:** ✅ Verified via Playwright (`tests/20-batch-2026-12-12-verification.spec.js`, test 1/4 passed) & Unit Tests (`tests/unit/auditMatrixUpgrade.test.mjs`, 3/3 passed)

### 70. 3-Tab Audit Matrix Upgrade & Auto-Scrap vs. Manual Scrap Accounting Fix
- **Files Changed:** `src/utils/rmaHelpers.js`, `src/utils/exportXlsx.js`, `src/utils/exportAuditMatrixXlsx.js`, `src/utils/exportMatrixXlsx.js`, `src/utils/exportSummaryXlsx.js`, `api/_lib/dailyMatrixEmailHandler.js`, `tests/unit/auditMatrixUpgrade.test.mjs`
- **Unit Verification:** `node --test tests/unit/auditMatrixUpgrade.test.mjs` (3/3 passed).
- **What to Verify with Playwright / Excel:**
  1. Download `RMA-AUDITMATRIX` in Test Mode and Live Mode from `RMAMatrixExportModal` (and verify scheduled/manual email attachment parity).
  2. Confirm **Row 3** displays the wrapped Formula & Positive/Negative Sign Guide (`H = I + J + K + L`, `(+) Self > 2nd Party | (0) Matched | (-) 2nd Party > Self`) directly above **Row 4** headers (`A–T`), with **Row 5+** data rows, zero merged cells, and zero frozen panes.
  3. Confirm items with only auto-labeled raw `disposition: 'Scrap'` count in **`Pcs Not Returned` (`J`)** (never `0 / 0`), while explicitly admin-scrapped items count in **`Manually Scrapped (Pcs)` (`K`)** and restocked items count in **`Restocked (Pcs)` (`L`)**.
  4. Confirm driver pickup columns (`M–P`: `Picked Up by Driver?`, `Driver Pickup Date & Time`, `Driver Name, ID & Truck Plate #`, `Pickup Ref / Claim # & Notes`) populate cleanly and align identically across `Result`, `Self`, and `Second Party`.

---

## ✅ COMPLETED / FINISHED — 2026-12-11 (Items #67–#69 — SKIP)

### 67. System-Wide Test Mode vs. Live Mode Isolation
- **Files Changed:** `src/services/catalogService.js`, `src/components/SupplierInput.jsx`, `src/components/QuickRMAActionModal.jsx`, `src/components/RmaEmailEditorView.jsx`, `src/services/pinRequestService.js`, `src/components/PinRequestsQueueModal.jsx`, `src/components/CustomerRMAInvitesModal.jsx`, `src/components/ArchiveAndTrashTab.jsx`, `src/App.jsx`
- **What to Verify with Playwright:**
  1. In Test Mode (`?mode=test` or Sandbox), open Public Portal Supplier RTV, `QuickRMAActionModal`, and `RmaEmailEditorView` → assert supplier autocompletes NEVER suggest live `defaultSuppliers` (e.g. `Savemore`, `Mondelez`) or live `public.products.supplier_name` values, and each `SupplierInput` renders a unique mode-scoped `<datalist id="...-test-...-datalist">`.
  2. Open **Customer & RMA Invites** in Live Admin vs. Test Mode → assert `envFilter` defaults to active mode (`Live` vs. `Test`), stream counts reflect only the active mode, and Live/Test invites never mix.
  3. Open **Archive & 30-Day Trash Bin** in Live Admin vs. Test Mode → assert `envFilter` defaults to `Live Production` in Live Admin and `Test Mode Sandbox` in Test Mode, and `Trash Bin (N)`, `Archive Vault (N)`, and `Empty Live/Test Trash (N)` counts & purge actions stay strictly isolated to the active scope.
  4. Verify `PinRequestsQueueModal` filters requests & counts strictly by Live vs. Test mode.

### 68. Uniform Count Badge on "Sandbox Debit Claims" Tab
- **Files Changed:** `src/components/TestModeSandboxTab.jsx`, `src/App.jsx`
- **What to Verify with Playwright:**
  1. Open Admin → **Test Mode Sandbox** (`[data-testid="sandbox-6-tabs-nav"]`).
  2. Assert all 6 tabs uniformly display `(N)`: `Customer Returns (N)`, `Customer Credit Memos (N)`, `Customer Replacements (N)`, `Supplier RTV (N)`, `Sandbox Debit Claims (N)`, and `Sandbox Supplier Replacements (N)`.
  3. Assert the `Sandbox Debit Claims (N)` count matches the number of non-voided test-mode debit claims rendered inside `DebitClaimsTab`.

### 69. Editable Date Ranges & Today/Yesterday Option for Auto-Send Daily Excel Emails
- **Files Changed:** `src/components/SettingsTab.jsx`, `src/services/notificationService.js`, `api/_lib/dailyMatrixEmailHandler.js`
- **What to Verify with Playwright:**
  1. Open Admin → **System Settings → Schedules** → locate the Auto Daily Excel Reports card (`[data-testid="matrix-date-window-mode"]` and `[data-testid="summary-target-day-selector"]`).
  2. Switch **Date Window — Overall Matrix & 3-Tab Audit Matrix** across **All Time (Start to Finish)**, **Rolling Days** (`7 / 14 / 30 / 60 / 90` + custom input), and **Custom Date Range** (`Start Date` / `End Date`), save to cloud, reload, and assert persistence.
  3. In **2. Daily RMA Summary**, verify **Summary Target Day** defaults to **Yesterday** and switches cleanly across **Yesterday**, **Today**, and **Custom** (`[data-testid="summary-custom-date-input"]`), persists across reload, and sends the expected date window in Test Mode dry-run / manual dispatch for `RMA-MATRIX`, `RMA-SUMMARY`, and `RMA-AUDITMATRIX`.

---

## ✅ COMPLETED / FINISHED — 2026-12-10 Batch 2 (Items #64–#66 — SKIP)

### 64. Unified Customer Hub Letter Dual-Copy B&W Credit Memo & Replacement Forms
- **Files Changed:** `src/components/SupplierPickupFormModal.jsx`, `src/utils/pickupFormPdf.js`
- **What to Verify with Playwright:**
  1. In Test Mode Customer Hub, open a resolved Credit Memo or Replacement RMA and click **Credit Memo Form** / **Replacement Form**.
  2. Assert the toolbar matches Supplier RTV Letter forms: `Our Company` selector + full company address, `Separated Full Pages (Dedicated Paper per Copy)` vs `Combined 1-Page (Cut at 50%)`, `Our Company Copies` & `Customer Copies` steppers, `1 + 1 (2 Papers)` & `2 Ours + 1 Theirs (3 Papers)` presets, `Total Output` counter, and `Auto-Combine Identical Items` toggle (on consolidated batches).
  3. Assert pure Customer Hub text (zero `Supplier RTV`, `Debit Claim`, or `AP Deduction`):
     - Copy badges: `COPY 1 OF 2 — OUR COMPANY COPY (PINGCON RETAIN)` and `COPY 2 OF 2 — CUSTOMER COPY` (+ `[TEST MODE RECORD]` in Test Mode).
     - Titles: `CUSTOMER CREDIT MEMO & RETURN VALIDATION FORM` / `CUSTOMER REPLACEMENT & HANDOVER VALIDATION FORM`.
     - Party & Logistics Box: `Customer / Store / Organization Name`, `Customer Address / Branch`, `Representative / Driver Name`, `Vehicle Plate # & Valid ID (When Applicable)`, `Handover Date & Time (YYYY-MM-DD HH:mm)`, `Contact #`.
     - Itemized table footer includes `Non-VAT Base`, `12% VAT`, and `Grand Total (w/ 12% VAT)`.
     - 3-column signature block (`[data-testid="customer-form-signatures"]`): `FINANCE HEAD` (defaulting to `Analiza B. Benoza` + `Prepared Date & Time (YYYY-MM-DD HH:mm)`), `ACCOUNT EXECUTIVE` (`Customer Coordination`), and `RECEIVED & ACKNOWLEDGED` (`(Customer Signature)` / `Customer Authorized Rep`).

### 65. Removal of Duplicate Credit Memo Flow & Historical Record Compatibility
- **Files Changed:** `src/App.jsx`, `src/components/CustomerHubTab.jsx`, `src/components/CreditMemosTab.jsx`, `src/components/QuickRMAActionModal.jsx`, `src/components/TestModeSandboxTab.jsx`, `src/components/SimpleSupplierRtvWizardModal.jsx`
- **What to Verify with Playwright:**
  1. In Customer Hub bulk bar, row `...` menu, `QuickRMAActionModal`, and `CreditMemosTab`, assert zero `Consolidated CM`, `+ Credit Memo`, `Issue Credit Memo`, or `Edit CM` duplicate buttons exist.
  2. Complete a Customer Hub `Process Resolution` → `Customer Credit Memo / Return Handover` (without requiring Truck Plate / Driver Name) → assert a `CM-` ref is generated and the record appears in **Credit Memos Ledger** alongside historical `credit_memos` rows.
  3. Click any historical Credit Memo row or Print icon in **Credit Memos Ledger** → assert it opens cleanly inside the unified Dual-Copy Letter modal (`SupplierPickupFormModal`).

### 66. Zero Leftover Supplier RTV Naming, Supplier Directory & 10-Day Timeline in Customer Hub
- **Files Changed:** `src/components/QuickRMAActionModal.jsx`, `src/components/SupplierFollowUpModal.jsx`, `src/components/SimpleSupplierRtvWizardModal.jsx`, `src/components/CreditMemosTab.jsx`, `src/services/catalogService.js`
- **What to Verify with Playwright:**
  1. Open `QuickRMAActionModal` on any Customer Hub (`customer_inbound`) RMA → assert:
     - `Credit Memo Form` / `Replacement Form` (never `Debit Claim Form`), `Process Resolution / Handover` (never `Open 4-Choice / Pickup Window`), `Edit Customer & Email` / `+ Set Customer & Email` (never `Edit Supplier & Email`), and `Customer / Branch:` (never `Supplier:`).
     - `[data-testid="customer-hub-lifecycle-strip"]` (`Customer Return Lifecycle Progress`) renders instead of `4-Step & 10-Day Pickup Timeline` (zero 10-day supplier countdown).
     - Clicking `Edit Customer & Email` opens the Customer Directory-backed editor (`[data-testid="followup-customer-name-input"]`, `Customer Email (To)`, `Save Customer & Email`) with zero Supplier Directory or 10-day SLA toggle.
     - Collapsed `Advanced / Danger Zone` reads `Reset Customer Return Workflow to Pending` (zero `10-Day Countdown` or `supplier name`).

---

## ✅ COMPLETED / FINISHED — 2026-12-10 Batch 1 (Items #60–#63 — SKIP)

### 60. Customer Directory (Live vs. Test Mode Isolation + Sidebar Page)
- **Files Changed:** `src/utils/customerDirectoryHelpers.js`, `src/services/customerDirectoryService.js`, `src/components/CustomerDirectoryModal.jsx`, `src/components/AdminSidebar.jsx`, `src/App.jsx`
- **What to Verify with Playwright:**
  1. Open Admin Sidebar → under **Directory & Locations**, verify **Customer Directory** (`[data-sidebar-item="customer_directory"]`) appears alongside **Supplier Directory** with live count badge.
  2. Switch scope to **Test Mode** (`[data-testid="customer-dir-scope-test"]`), click **Add Customer Location**, save a customer with Company/Store Name, Pickup Address, Contact Person/Phone, and Main (To) / CC Emails.
  3. Switch scope back to **Live Mode** (`[data-testid="customer-dir-scope-live"]`) → assert the test customer is **not** visible (strict `customer_directory_store` vs. `test_customer_directory_store` isolation).
  4. Attempt to save an `@example.com` or `PW Test` customer in Live Mode → assert it is blocked.

### 61. Dispatch Pickup Team: Pickup Destination Selector, Auto-Fill & Clean Structured Items Table
- **Files Changed:** `src/components/CustomerPickupDispatchModal.jsx`, `src/services/catalogService.js`
- **What to Verify with Playwright:**
  1. In Test Mode Customer Hub, select 1+ Customer RMAs and click **Dispatch Pickup Team**.
  2. Verify `[data-testid="dispatch-items-table"]` (Desktop) / `[data-testid="dispatch-items-mobile-cards"]` (Mobile) renders RMA #, Product Name & SKU, Qty & Unit, Return Reason, and Store/Branch with zero premature text truncation and zero nested vertical scrollbars.
  3. Click into `[data-testid="dispatch-destination-name-input"]` → select a saved customer from `[data-testid="dispatch-destination-dropdown"]` → assert Pickup Address (`[data-testid="dispatch-destination-address-input"]`), Site Contact, and Customer To/CC Email fields auto-fill.
  4. Verify manual destination entry + checked `"Save / update this customer destination & emails in Customer Directory"` persists both on the dispatch record (`ai_document_metadata.customer_pickup.destination_name` / `destination_address`) and in the Customer Directory.

### 62. Customer Hub Photo Upload Bug Fix (`base64 fileData`) & Timestamp Camera
- **Files Changed:** `src/components/CustomerPickupDispatchModal.jsx`, `src/components/CustomerWarehouseReceiptModal.jsx`, `src/components/CustomerRejectClaimModal.jsx`
- **What to Verify with Playwright:**
  1. In `CustomerPickupDispatchModal`, upload an image to any dispatch photo slot (`[data-testid="dispatch-upload-input-driver_license_front"]`) → intercept `POST /api/upload-photo` and assert JSON body contains `fileData` (`data:image/...`) and zero `Base64 fileData is required` error.
  2. Assert thumbnail renders immediately with lightbox preview and remove (`Trash2`) control.
  3. Click **Timestamp Camera** (`[data-testid="dispatch-camera-btn-driver_handover"]`) → assert `[data-testid="camera-capture-modal"]` and `[data-testid="camera-watermark-hud"]` open cleanly.

### 63. Upgraded Enterprise `[Pickup Team Dispatched]` Email Template
- **Files Changed:** `src/services/notificationService.js`, `tests/unit/customerDirectoryAndDispatch.test.mjs`
- **What to Verify with Playwright:**
  1. Submit **Dispatch Pickup Team & Send Email** → intercept `POST /api/send-email` (`emailType: 'customer_pickup_dispatch'`).
  2. Assert HTML contains navy header (`#1e3a8a`), `Status: Being Picked Up`, `Pickup Destination (Company / Store):`, `Pickup Address / Location:`, `Dispatched Driver & Vehicle Details`, `Itemized Return Breakdown`, `Timestamped Dispatch Verification Photos`, and `Initial Reported Customer Damage Photos`.
  3. Assert HTML contains **zero** `10-Calendar-Day` countdown/tracker, **zero** `Debit Claim` / Supplier RTV wording, and **zero** PDF attachment.

---

## ✅ COMPLETED / FINISHED — 2026-12-09 Batch 4 (Items #56–#59 — SKIP)

### 56. Customer Hub Zero Supplier Linkage (Intake, Catalog Sync, Edit Modals & Forward to Supplier RTV)
- **Files Changed:** `src/App.jsx`, `src/services/catalogService.js`, `src/components/QuickRMAActionModal.jsx`, `src/components/RmaEmailEditorView.jsx`, `src/components/CreditMemoModal.jsx`, `api/v1/rma/index.js`
- **What to Verify with Playwright:**
  1. Submit a new Customer Hub (`customer_inbound`) Test RMA for a catalogued product (e.g., Suy Sing product) → assert `supplier_name` is `null` (never `"Suy Sing Commercial Corp"` or `"Pending Assignment"`).
  2. Open `QuickRMAActionModal` on that Customer Hub RMA → assert the `Supplier:` summary field and `Supplier Name` edit input are **hidden**.
  3. Edit the product in Saved Products Catalog → assert the Customer Hub RMA's `supplier_name` remains `null` (not overwritten by catalog sync).
  4. Click **Forward to Supplier RTV** → assert the newly created `supplier_outbound` RMA resolves the catalog supplier name while the original Customer Hub RMA remains `customer_inbound` with `supplier_name: null`.

### 57. Customer Hub Resolution Emails: Zero Supplier RTV Templates, Zero Supplier Directory Auto-Fill & Zero 10-Day Countdown
- **Files Changed:** `src/utils/followUpWorkflow.js`, `src/components/SimpleSupplierRtvWizardModal.jsx`, `src/services/notificationService.js`, `src/services/supplierDirectoryService.js`
- **What to Verify with Playwright:**
  1. Open `SimpleSupplierRtvWizardModal` on a Customer Hub Test RMA → assert `<FollowUpTimelineCard>` (10-Day Countdown) is **not** rendered and Supplier Directory emails are **never** auto-filled.
  2. Complete Customer Credit Memo / Handover or Replacement → intercept `POST /api/send-email` and assert subject starts with `[TEST] [Customer Return - Credit Memo / Handover]` or `[TEST] [Customer Return - Replacement]`, counterparty is the Customer / Store Branch, and HTML contains zero `10-Calendar-Day Pickup Timeline` or `[Driver Picked Up - Debit Claim]`.

### 58. Server-Side Test Mode Live-Directory & Synthetic-Domain SMTP Guards (`api/send-email.js`, `api/_lib/dailyFollowUpHandler.js`)
- **Files Changed:** `api/send-email.js`, `api/_lib/dailyFollowUpHandler.js`, `src/utils/supplierDirectoryHelpers.js`
- **What to Verify:**
  1. Unit tests (`tests/unit/customerSupplierSeparation.test.mjs`) pass 5/5.
  2. In Test Mode, any Live Supplier/Customer Directory address (e.g., `s9_sales@suysing.com`) or synthetic unroutable domain (`.local`, `.test`, `.invalid`, `.example`, `@pingcon-test.local`) is stripped from actual Gmail SMTP `to`/`cc` headers (falling back to sandbox email if needed) while still displayed transparently in the Test Isolation Audit banner.

### 59. Customer Dispatch Pickup Team, Warehouse Arrival & Claim Rejected Test Mode To/CC Routing + Leak Prevention
- **Files Changed:** `src/services/notificationService.js`, `tests/07-email-and-xlsx-qa.spec.js`, `tests/helpers/testUtils.js`
- **What to Verify with Playwright:**
  1. In Test Mode Customer Hub, open **Dispatch Pickup Team** (`CustomerPickupDispatchModal`), enter Customer To and CC emails (including a test/fake email), and submit → intercept `POST /api/send-email` and assert `isTestModeExplicitRecipients: true`, `hasCustomTestRecipients: true`, `testToList` / `testCcList`, and `liveRecipientsPreview.customerToList` / `customerCcList` include the entered addresses.
  2. Assert `rma_settings` in Supabase contains **zero** `@pingcon-test.local` leaks after Playwright runs.

---

## ✅ COMPLETED / FINISHED — 2026-12-03 & 2026-12-04 Batches (Items #1–#22 — SKIP)

---

## 1. Auto-Dispose Email Dates & Unambiguous Date Format (`MMM DD, YYYY`)
- **Files Changed:** `src/utils/followUpWorkflow.js`, `api/_lib/dailyFollowUpHandler.js`
- **What to Verify with Playwright:**
  1. Trigger a dry-run or Test Sandbox Auto-Dispose (`POST /api/send-email?action=daily-followup` with `isTestMode: true`, `testStepIntervalSeconds: 60` on a >10-minute-old Test RMA) or inspect rendered `FollowUpTimelineCard` in Test Mode Sandbox.
  2. Assert the Step 2 Daily Pickup Tracker table header displays `Day & Manila Date (MMM DD, YYYY)`.
  3. Assert **every** row (`Day 0` through `Day 10`) includes a named-month calendar date (e.g., `Dec 03, 2026 09:23:35 (+0s)` in accelerated Test Mode or `Dec 03, 2026` in Normal mode) — never bare time-only values or ambiguous numeric `MM/DD` vs `DD/MM`.

## 2. Auto-Dispose & Scrapped `Step 4 – RMA Closed` Status
- **Files Changed:** `api/_lib/dailyFollowUpHandler.js`, `src/utils/followUpWorkflow.js`
- **What to Verify with Playwright:**
  1. Trigger Auto-Dispose on a Test Sandbox RMA (or manually mark a Test RMA as **Scrap / Dispose** with or without Re-Order).
  2. Assert `Step 4 – RMA Closed` in both the emailed HTML and the portal `FollowUpTimelineCard` displays **`Case Closed (MMM DD, YYYY HH:mm)`** with reason **`Auto-Scrapped (>10 Days)`** or **`Scrapped / Disposed`** — **never** `Open`.

## 3. Driver Pickup Recipients, Pickup Date Display, & Day 0 vs. Day 5 Timeline Accuracy
- **Files Changed:** `src/utils/followUpWorkflow.js`, `src/services/notificationService.js`, `src/components/SimpleSupplierRtvWizardModal.jsx`
- **What to Verify with Playwright:**
  1. In Test Mode Sandbox with `Test Speed = 1 min / day`, create a Test Supplier RTV RMA with a Test Supplier Email saved in Follow-Up / Supplier Directory.
  2. Advance past Day 1–Day 5 (5 minutes elapsed) so follow-ups are dispatched, then open **Complete Pickup** (`SimpleSupplierRtvWizardModal`).
  3. Assert `Supplier Email TO` & `Supplier Email CC` are automatically prefilled from the follow-up recipients.
  4. Intercept `POST /api/send-email` when completing Driver Pickup (`pickup_debit_claim` and `pickup_replacement`):
     - Assert `testToList` / `to` includes the Test Supplier Email (and internal recipients in `cc`), matching the 10-day follow-up recipients.
     - Assert the rendered HTML green status banner shows the exact recorded pickup timestamp (`Picked Up on MMM DD, YYYY HH:mm PHT (Format: MMM DD, YYYY) — Case Closed`).
     - Assert the Step 2 Daily Pickup Tracker highlights **Day 5** as `Yes — Picked up on ... (Day 5)` (NOT `Day 0`), Days 1–4 retain `No — Simulated follow-up dispatched` / `No — Not picked up yet`, and Days 6–10 show `Halted — Picked up on ... (Day 5)`.
  5. Repeat a quick check on **Restock** (`rma_restocked`) and **Scrap** (`rma_scrapped`):
     - Assert Scrap still excludes external suppliers (`External Suppliers (Live): Excluded (Strictly Internal Only)`).
     - Assert pre-closure days retain follow-up history and the exact closure day shows `Closed — Restocked` / `Closed — Scrapped / Disposed`.

## 4. Live Production Recipient Preview in ALL Test Mode Emails
- **Files Changed:** `api/send-email.js`, `src/services/notificationService.js`, `src/services/inviteService.js`, `api/_lib/dailyFollowUpHandler.js`, `api/_lib/dailyMatrixEmailHandler.js`, `src/utils/followUpWorkflow.js`
- **What to Verify with Playwright:**
  1. Trigger Test Mode emails (intercepting `/api/send-email`, `?action=daily-followup`, `?action=daily-matrix`, `?action=daily-summary`, `?action=daily-audit-matrix`) across:
     - New RMA Alert
     - Driver Pickup (Debit Claim & Replacement)
     - Restock & Scrap
     - 10-Day Follow-Up & Auto-Dispose
     - Daily Matrix / Daily Summary / 3-Tab Audit Matrix
     - Test Portal Invite
  2. Assert the yellow `TEST MODE ACTIVE` banner **never** prints `Bypassed (Using Test Mode Profile)`.
  3. Assert it displays both **Actual Test Mode TO / CC** AND **Would Send in LIVE Production — TO / CC** (plus Live Supplier Email(s) when applicable), while actual SMTP delivery remains 100% isolated to Test Mode recipients.

## 5. Delivery Receipt (DR) Overwrite & Clear Persistence Bug Fix
- **Files Changed:** `src/utils/rmaHelpers.js`, `src/components/QuickRMAActionModal.jsx`, `src/components/RmaEmailEditorView.jsx`, `api/_lib/rmaEmailEditHandler.js`, `api/_lib/imapReplySyncHandler.js`, `src/services/catalogService.js`, `src/utils/rmaAlertXlsx.js`, `src/App.jsx`
- **What to Verify with Playwright:**
  1. Create a Test RMA with **only** `Purchase Order (PO) # = PO-30832` (leave SI and DR blank).
  2. Open **Quick Actions → Edit Details** (`QuickRMAActionModal`):
     - Assert `Purchase Order (PO) #` shows `PO-30832`.
     - Assert `Delivery Receipt (DR) #` is **blank** (NOT `PO-30832`).
  3. Enter a DR number, Save, reopen, **delete/clear** the DR number, Save, and reload the page / reopen the modal:
     - Assert `Delivery Receipt (DR) #` stays **blank** and `PO-30832` remains intact.
  4. Verify the same in `RmaEmailEditorView` (Edit RMA Details link) and in generated RMA Alert `.xlsx` worksheets.

## 6. Public Portal: `Pieces per Case` Input & Count Reminder When Unit = `case`
- **Files Changed:** `src/App.jsx`, `src/services/catalogService.js`
- **What to Verify with Playwright:**
  1. Open the Public Intake Portal (both Desktop `1440×900` and Mobile `390×844` viewports).
  2. With `Unit = pc (piece)`, assert `[data-testid="public-case-pack-section"]` is **hidden**.
  3. Switch `Unit` dropdown to `case`:
     - Assert `[data-testid="public-case-pack-section"]` and `[data-testid="public-pieces-per-case-input"]` appear cleanly without text clipping or horizontal overflow.
     - Assert the **Count Check Required** physical counting reminder is clearly visible.
  4. Attempt to add/submit without entering `Pieces per Case` → assert validation toast blocks submission.
  5. Enter `Qty = 2` and `Pieces per Case = 24` → assert live badge displays `Total: 2 cases × 24 pcs = 48 pcs`.
  6. Submit the single-item report → assert `pieces_per_case: 24` persists on the submitted RMA payload and QR card.

## 7. Updated Return / Defect Reasons List
- **Files Changed:** `src/utils/rmaHelpers.js`, `src/services/catalogService.js`, `src/services/supplierClaimService.js`, `api/_lib/rmaApiSerializer.js`, `api/_lib/openapiRegistry.js`
- **What to Verify with Playwright:**
  1. Open Public Intake Portal → inspect the `Defect / Return Reason *` `<select>` options.
  2. Assert exact 7 options in order (and zero occurrence of `"Crushed Packaging"`):
     1. `1- Damaged Box / Damaged Packaging`
     2. `2- Crushed / Dented Can`
     3. `3- Expired / Near Expiry Date`
     4. `4- Spoiled / Broken Seal / Leaking`
     5. `5- Wrong Item / Incorrect Shipment`
     6. `6- Customer Pull-out / Unsold`
     7. `7- Other Defect`
  3. Open Admin Customer Hub filter dropdown and verify the same 7 options filter cleanly.

## 8. Individual Auto-Email Toggles for All 3 Daily Excel Reports
- **Files Changed:** `src/components/SettingsTab.jsx`, `src/services/notificationService.js`, `api/_lib/dailyMatrixEmailHandler.js`
- **What to Verify with Playwright:**
  1. Navigate to **Settings → Schedules** (`[data-testid="daily-excel-reports-toggles"]`).
  2. Assert 3 distinct checkboxes render cleanly on Desktop and Mobile:
     - `[data-testid="toggle-auto-matrix"]` (`1. Overall RMA Matrix`)
     - `[data-testid="toggle-auto-summary"]` (`2. Daily RMA Summary`)
     - `[data-testid="toggle-auto-audit-matrix"]` (`3. 3-Tab Audit Matrix`)
  3. Uncheck `1. Overall RMA Matrix`, keep `2` & `3` checked, verify badge updates to `2/3 Scheduled`, click **Save Matrix Config**, reload page, and confirm persistence.
  4. Test dry-run/scheduled API behavior (`respectSchedule=true`) confirming disabled reports return `reason: 'REPORT_AUTO_DISABLED'` while enabled companion reports still execute.

## 9. Separated Health & Logs Panels: Inbound IMAP Excel Sync vs. Outbound 10-Day Follow-Ups
- **Files Changed:** `src/components/SettingsTab.jsx`, `api/_lib/dailyFollowUpHandler.js`, `api/send-email.js`, `src/services/notificationService.js`
- **What to Verify with Playwright:**
  1. Navigate to **Settings → Schedules**.
  2. Assert **two distinct panels** are visible with clear operational headings and badges:
     - `[data-testid="reply-sync-diagnostics-panel"]`: **Inbound Edited Excel Reply Sync (IMAP) — Health & Logs** (`INBOUND EXCEL EDITS`) displaying human-readable trigger names (`External Cron`, `Admin Auto-Poll`, `Manual Sync`, `Cron Follow-Up Sweep`).
     - `[data-testid="followup-scheduler-logs-panel"]`: **Outbound 10-Day Daily Follow-Up & Auto-Dispose — Health & Logs** (`OUTBOUND 10-DAY SLA`) fetching from `GET /api/send-email?action=followup-logs`.
  3. Click **Refresh Follow-Up Logs** and verify 200 OK response and clean table/mobile card rendering without nested double scrollbars.

---

## 10. ~~Multi-Item Per-Item `Warehouse Location`, `Account Executive (AE)`, & `AE Email`~~ *(SUPERSEDED / REMOVED — See #14)*
- **Status:** **Superseded on 2026-12-04** — Multi-item Batch RMAs (`is_parent`, `MANIFEST LINE ITEMS`) have been permanently removed across the entire system. Verify single-item `Warehouse Location`, `Account Executive (AE)`, and `AE Email` in Item #14 below instead.

---

## 11. Dedicated `10-Day SLA Auto-Disposed (>10 Days)` Email Routing in Settings
- **Files Changed:** `src/services/notificationService.js`, `src/components/SettingsTab.jsx`, `api/_lib/dailyFollowUpHandler.js`, `api/send-email.js`
- **What to Verify with Playwright:**
  1. Navigate to **System Settings → Email Notifications → Per-Email Recipient Manager** and confirm the badge shows **`11 Email Profiles`** with **`10-Day SLA Auto-Disposed (>10 Days)`** (`rma_auto_disposed`) selectable in both **🟢 Live Mode** and **🧪 Test Mode**.
  2. Verify **`10-Day Auto-Dispose Recipients (Internal Only)`** (`[data-email-recipients-editor="rma_auto_disposed"]`) also renders inside **System Settings → Schedules → 10-Calendar-Day Pickup Follow-Up Schedule**.
  3. Switch to **🧪 Test Mode**, add a custom Test recipient (e.g., `qa-autodispose@pingconmarketing.com`) and CC to `rma_auto_disposed`, click **Save Test Recipients**, reload the page, and assert persistence.
  4. Trigger Auto-Dispose (`POST /api/send-email?action=daily-followup` with `isTestMode: true` on an expired >10-day Test RMA) and assert the email routes to `qa-autodispose@pingconmarketing.com` (NOT falling back solely to `mgan@pingconmarketing.com`), displays the Live Production preview in the banner, and still strips any external supplier emails.

---

## 12. `RMA Restocked` Email Includes Damaged Item Photos
- **Files Changed:** `src/utils/rmaHelpers.js`, `src/services/notificationService.js`, `src/utils/followUpWorkflow.js`
- **What to Verify with Playwright:**
  1. Prepare or submit a Test RMA (single item and/or multi-item batch) containing uploaded damaged item intake photo(s).
  2. Mark the RMA as **Restocked to Good Stock** (via Coworker Queue `✓ Confirm Restocked in WMS` or the 4-Choice Wizard `Put Back on Good Shelf`), intercepting `POST /api/send-email`.
  3. Assert the intercepted payload (`emailType: "rma_restocked"`):
     - `html` contains **`Damaged / Returned Item Photos (N)`** and renders `<img src="...">` tags for every real intake photo (excluding fake Unsplash placeholders).
     - `attachments` includes `rma_intake_photo_1.jpg` (up to 15) so the server CID-inlines and attaches the damaged item photos.
     - `text` includes `Damaged / Intake Photos: N photo(s) included`.
  4. Repeat a quick check for **Scrapped / Disposed** (`emailType: "rma_scrapped"`) to confirm intake photos are likewise included while external supplier emails remain excluded.

---

## 13. ~~Per-Item Batch Selection for Debit Claim / Replacement Forms & Independent Item Status~~ *(SUPERSEDED / REMOVED — See #14)*
- **Status:** **Superseded on 2026-12-04** — Multi-item Batch RMAs and `[data-testid="batch-per-item-selector"]` have been permanently removed. Consolidated multi-RMA pickup forms (`RTV-...` / `BUF-...`) now bundle standalone single-item RMAs cleanly (see #14 below).

---

## 14. Full Removal of Multi-Item Batch RMAs (1 RMA = 1 Item = 1 Unique QR) & Edit Claim Removal Safety (2026-12-04)
- **Files Changed:** `migrate_flatten_legacy_batch_rmas.sql`, `src/utils/rmaHelpers.js`, `src/utils/followUpWorkflow.js`, `src/App.jsx`, `src/components/ReturnQRModal.jsx`, `src/utils/customStickerCanvas.js`, `src/utils/qrDownload.js`, `src/components/SimpleSupplierRtvWizardModal.jsx`, `src/services/catalogService.js`, `src/services/supplierClaimService.js`, `src/components/SupplierClaimsTab.jsx`, `src/components/CustomerHubTab.jsx`, `src/components/QuickRMAActionModal.jsx`, `src/components/RmaEmailEditorView.jsx`, `src/components/SupplierFollowUpModal.jsx`, `src/components/FollowUpTimelineCard.jsx`, `src/utils/rmaAlertXlsx.js`, `src/utils/exportMatrixXlsx.js`, `src/utils/exportSummaryXlsx.js`, `src/utils/exportAuditMatrixXlsx.js`, `src/utils/exportCsv.js`, `src/services/notificationService.js`, `api/_lib/dailyMatrixEmailHandler.js`, `api/_lib/dailyFollowUpHandler.js`, `api/_lib/rmaEmailEditHandler.js`, `api/_lib/imapReplySyncHandler.js`, `api/_lib/rmaApiSerializer.js`, `api/v1/rma/index.js`, `api/v1/rma/[id].js`, `api/_lib/schemas/rma.schema.js`, `api/_lib/openapiRegistry.js`, `api/docs.js`
- **What to Verify with Playwright:**
  1. **Public Portal Strictly Single-Item Intake (Desktop `1440×900` & Mobile `390×844`)**:
     - Open `/` (Public Intake). Assert `"Add Another Item"` button and `"Queued Return Manifest"` card do **not** exist.
     - Submit Item #1 in Test Mode → assert 1 standalone RMA # (`RMA-TEST-...`) and 1 QR card open in `ReturnQRModal` with **no** `Consolidated vs Per-Item QRs` toggle.
     - Dismiss modal and confirm Reporter Name, Contact, and Store/Branch remain auto-saved for immediate second item submission.
     - Submit Item #2, then verify **`➕ Add More RMA QRs to Sheet`** / **`Add Recent Session QRs`** still packs multiple separate single-item RMA QRs cleanly inside `#rma-qr-batch-sheet-root`.
  2. **Edit Claim Removal Auto-Reset & Zero Duplicate Emails (`SimpleSupplierRtvWizardModal`)**:
     - In Test Mode Sandbox, create a consolidated `RTV-TEST-...` claim containing 2 standalone single-item Test RMAs (RMA A and RMA B).
     - Re-open the existing claim in **Edit Claim** mode (`SimpleSupplierRtvWizardModal`):
       - Assert `[data-testid="wizard-send-pickup-email-checkbox"]` is **unchecked by default** on edit.
       - Click remove (`×`) on **RMA B** → assert `[data-testid="removed-claim-rmas-notice"]` appears listing RMA B as reverting to `Pending`.
       - Save the edited claim while intercepting `POST /api/send-email`:
         - Assert **zero** duplicate pickup notification email was sent.
         - Reload the page and assert **RMA A** remains `Picked Up` under the edited `RTV-TEST-...` claim while **RMA B** is cleanly reverted to **`Pending`** with no stale `RTV-TEST-...` claim badge.
  3. **Migrated Legacy `RMA-2026-0137-UGS9-1..4` Records & Legacy QR Fallback**:
     - In Live Mode Supplier Hub (read-only check!), confirm `RMA-2026-0137-UGS9-1` (`P2257P Cowbell Condensed Milk 374g x1`, Qty 3) shows `Picked Up` inside `RTV-2026-0038-94DD`, while `RMA-2026-0137-UGS9-2`, `-3`, and `-4` show **`Pending`**.
     - Verify scanning / querying legacy printed QR `RMA-2026-0137-UGS9` resolves cleanly via the legacy prefix fallback without crashing.
  4. **Zero Batch/Manifest UI Remnants & Single-Item Fields Preserved**:
     - Inspect **Customer Hub**, **Supplier Claims Hub**, **Quick Actions Modal**, **Email Editor (`RmaEmailEditorView`)**, and **Follow-Up Modal**:
       - Assert zero `MANIFEST-BATCH` badges, zero expandable batch manifest drawers, zero `Per-Supplier Split Follow-Up Lanes`, and zero `[data-testid="batch-per-item-selector"]`.
       - Confirm **Single-Item `Split Qty` (`-B`/`-C`)** inside `QuickRMAActionModal` still works cleanly.
       - Confirm `QuickRMAActionModal` and `RmaEmailEditorView` display and persist single-item **`Batch / Lot #`**, **`Warehouse Location`**, **`Account Executive (AE)`**, and **`AE Email`** cleanly.
  5. **Single-Item Mirror `.xlsx` & REST API `400 BATCH_RMA_REMOVED`**:
     - Confirm generated RMA Alert `.xlsx` renders the clean 4-column Field|Value mirror (including `Warehouse Location`, `Account Executive (AE)`, `AE Email`) with zero `MANIFEST LINE ITEMS` section.
     - Send `POST /api/v1/rma` with `items: [{...}, {...}]` (2 items) and assert HTTP `400` with `{ error: "BATCH_RMA_REMOVED" }`.

---

## 2026-12-04 Batch (Items #15–#22)

### 15. Public Portal: 8 Standardized Defect Reasons (`7- No Label / Damaged Label` & `8- Other Defect`)
- Verify the Public Intake Portal defect reason dropdown contains all 8 exact options in order, including `7- No Label / Damaged Label` and `8- Other Defect`.

### 16. Clean Step 2 Email Timeline Format (No `(+0s)`/`(+1m)` Suffixes & Colon Format)
- Verify Step 2 timeline HTML & plain-text builders and `FollowUpTimelineCard` render `Day 0 (Report Date): ...` and `Day 1: ...` (no parentheses around Day N dates, no `(+0s)`/`(+1m)` relative offset suffixes).

### 17. Removal of `Asia/Manila` & `& Manila` + `HH:MM` Step 2 Header
- Verify Step 2 email header reads `STEP 2 DAILY PICKUP TRACKER — DAY 0 TO DAY 10 (FORMAT: MMM DD, YYYY • HH:MM)` and column header reads `Day Date (MMM DD, YYYY)`, with zero `Asia/Manila` or `& Manila` strings in any outbound email HTML/text.

### 18. VAT-Aware Price Input (`VatPriceInput`) & Standardized 4-Column Excel Price Block
- Verify `QuickRMAActionModal`, `ProductEditModal`, `PendingBarcodesModal`, `RmaEmailEditorView`, and `CreditMemoModal` toggle cleanly between `Non-VAT` and `With 12% VAT` and auto-sync `× 1.12` / `÷ 1.12`.
- Verify `exportMatrixXlsx`, `exportSummaryXlsx`, `exportAuditMatrixXlsx`, `rmaAlertXlsx`, and `exportCsv` emit `Unit Price (Non-VAT, PHP)`, `Unit Price (w/ 12% VAT, PHP)`, `Total Price (Non-VAT, PHP)`, and `Total Price (w/ 12% VAT, PHP)` with `=SUM(...)` footers.

### 19. RBAC Enforcement: Sandbox (`super_admin` only) & Invites (`admin` + `super_admin` only)
- Verify `inventory_staff` cannot see or navigate to `sandbox` or `rma_invites`, `admin` can access `rma_invites` but NOT `sandbox`, and `super_admin` can access both.

### 20. Complete Removal of `Full Audit & Reports` (`rma_reports`) Duplicate Tab
- Verify `Full Audit & Reports` is absent from `AdminSidebar`, `"Full Audit Log"` button is absent from `CustomerHubTab`, and any legacy `rma_reports` state redirects cleanly to `customer_reports`.

### 21. CRITICAL: Test Mode Debit Claim / Lifecycle Email Isolation on Live RMAs
- With Global Test Mode ON, trigger a Debit Claim / lifecycle email on a Live RMA (`!isTestRecord`) and verify the intercepted `/api/send-email` payload routes strictly to Test Mode recipients (0 Live recipients / 0 Live external suppliers).

### 22. Daily Summary Single-Date Picker (`RMAMatrixExportModal`) & `targetDate`/`dateYmd` Fix *(✅ FINISHED)*
- Verify selecting `Daily Summary` hides multi-day range presets & Start/End Date inputs, displays the single `Summary Date` picker (`Today` / `Yesterday`), updates preview stats to that single day, and passes the chosen past date accurately to `buildRmaDailySummaryDataset` and `sendDailySummaryEmailNow`.

---

## ✅ COMPLETED / FINISHED — 2026-12-05 Batch (Items #23–#31 — SKIP)

### 23. Unencrypted `.xlsx` Attachments on ALL Supplier-Facing Emails
- **Files Changed:** `api/send-email.js`, `api/_lib/dailyFollowUpHandler.js`, `api/_lib/dailyMatrixEmailHandler.js`
- **What to Verify with Playwright:**
  1. Enable `.xlsx` password protection in Admin Settings.
  2. Trigger a Supplier Follow-Up (`RMASTATUS`), Supplier Pickup (`pickup_debit_claim` / `pickup_replacement`), and Supplier-scoped Matrix/Summary/AuditMatrix email.
  3. Assert the `.xlsx` attachment bytes start with standard ZIP header `PK\x03\x04` (unencrypted, directly openable by suppliers), while internal-only `.xlsx` emails remain encrypted.

### 24. `RMASTATUS` Excel Columns: `Date & Time (YYYY-MM-DD HHMM)` at Col B & `Expiration Date` Right of `Product Description`
- **Files Changed:** `src/utils/rmaAlertXlsx.js`
- **What to Verify with Playwright:**
  1. Generate/intercept an `RMASTATUS` `.xlsx` workbook via `buildFollowUpScopedXlsxBytes`.
  2. Assert Column B header is `Date & Time (YYYY-MM-DD HHMM)` with values formatted like `2026-12-05 0930` (no colon).
  3. Assert `Expiration Date` appears immediately to the right of `Product Description` (Column E).

### 25. ALL Email-Attached `.xlsx` Filenames Match Email Subject (No Trailing Date/Time)
- **Files Changed:** `src/utils/rmaAlertXlsx.js`, `api/_lib/dailyFollowUpHandler.js`, `api/_lib/dailyMatrixEmailHandler.js`
- **What to Verify with Playwright:**
  1. Intercept outbound emails with `.xlsx` attachments (New RMA Alert, `RMASTATUS` Follow-Up, Daily Matrix, Daily Summary, 3-Tab Audit Matrix).
  2. Assert every attached `.xlsx` filename equals `<sanitized email subject>.xlsx` with **zero** appended date/time suffix (e.g., `RMA-2026-00183-KUYUE.xlsx`, not `RMA-2026-00183-KUYUE Dec 05, 2026 0913.xlsx`).

### 26. Step 1–4 SLA & Required Pickup Timeline Inside `RMASTATUS` Excel
- **Files Changed:** `src/utils/rmaAlertXlsx.js`, `api/_lib/dailyFollowUpHandler.js`
- **What to Verify with Playwright:**
  1. Parse the generated `RMASTATUS` `.xlsx` worksheet XML.
  2. Assert `PICKUP SLA & AUTO-SCRAP ALERT (STEPS 1–4)`, `Required Pickup Timeline`, `Days Remaining Before Auto-Scrap`, and Steps 1–4 rows are present and accurate.

### 27. Editable "Our Company" Dropdown & Top-Left Letterhead Address on ALL Printable Forms
- **Files Changed:** `src/utils/companyProfiles.js`, `src/utils/pickupFormPdf.js`, `src/components/SupplierPickupFormModal.jsx`, `src/components/CreditMemoVoucherModal.jsx`
- **What to Verify with Playwright:**
  1. Open Supplier Debit Claim, Supplier Replacement, Customer Buffer Replacement (`SupplierPickupFormModal`), and Finance Credit Memo Voucher (`CreditMemoVoucherModal`).
  2. Assert `[data-testid="pickup-form-company-select"]` / `[data-testid="voucher-company-select"]` lists all 4 companies (`Pingcon Marketing Corporation`, `Keysys, Inc.`, `A2Z2GO Marketing Corp.`, `Bonita Tissue Clean Corp.`).
  3. Switch between all 4 companies and assert the selected **Company Name** renders at the very top-left with its exact corresponding **Address** directly underneath, and Copy 1 badge updates dynamically.

### 28. `"Credit Memo #: RTV-..."` Label on Printable Forms & PDFs
- **Files Changed:** `src/utils/pickupFormPdf.js`, `src/components/SupplierPickupFormModal.jsx`
- **What to Verify with Playwright:**
  1. Open a Supplier Debit Claim printable form (`RTV-...`) and assert the top-right reference label reads **`Credit Memo #: RTV-...`** (never `Claim #: RTV-...`).

### 29. Email & Timeline Date/Time Format Labels (`MMM DD, YYYY • HHMM` / `MMM DD, YYYY HHMM`) & Zero `(+0s)`/`(+1m)`
- **Files Changed:** `src/utils/followUpWorkflow.js`, `src/services/notificationService.js`, `src/components/FollowUpTimelineCard.jsx`
- **What to Verify with Playwright:**
  1. Assert zero `(+0s)`, `(+1m)`, `Asia/Manila`, or `& Manila` strings in any outbound email HTML/text.
  2. Assert Step 2 header reads `Step 2 Daily Pickup Tracker — Day 0 to Day 10 (Format: MMM DD, YYYY • HHMM)`, column header reads `Day Date (MMM DD, YYYY • HHMM)`, and Pickup/Action Date & Time labels include `HHMM`.

### 30. Coworker API `GET /api/v1/rma?queue=reorder`, `queue=restock`, & `PATCH /api/v1/rma/{id}`
- **Files Changed:** `api/v1/rma/index.js`
- **What to Verify with Playwright:**
  1. Call `GET /api/v1/rma?queue=reorder` with a valid `x-api-key` and assert newly reported `Pending` / `Pending Triage` RMAs appear immediately (matching Admin UI `Reorder: Pending`, non-zero count).
  2. Call `PATCH /api/v1/rma/{id}` with `{"status": "reordered"}` and assert the item disappears from `queue=reorder` while keeping its 10-day SLA open.
  3. Verify `GET /api/v1/rma?queue=restock` and `PATCH /api/v1/rma/{id}` with `{"status": "restocked"}`.

### 31. New RMAs Always Default to `Pending Assignment` for Supplier Name (No Catalog Fallback Override)
- **Files Changed:** `src/App.jsx`, `src/services/catalogService.js`, `src/components/SupplierClaimsTab.jsx`, `src/components/CustomerHubTab.jsx`, `src/components/SupplierPickupFormModal.jsx`, `src/utils/pickupFormPdf.js`, `api/v1/rma/index.js`, `api/_lib/rmaApiSerializer.js`
- **What to Verify with Playwright:**
  1. Submit a new RMA for a catalog product that has a saved supplier in the `products` table.
  2. Assert the RMA is saved as `Pending Assignment` and displays **`Pending Assignment`** consistently across the New RMA Email, Admin Supplier Claims Hub, Customer Hub, and `GET /api/v1/rma` API response until an Admin explicitly assigns a supplier.


---

## ✅ COMPLETED / FINISHED — Batch 2026-12-05 (Missing Barcode Clearing, Supplier Directory Single Source of Truth & Instant-QR Reliable DB Sync)
- **Unit Test:** `node --test tests/unit/rmaFixes20261205.test.mjs`
- **Playwright Spec:** `npx playwright test tests/13-batch-2026-12-05-verification.spec.js`
- **Coverage:**
  1. Editing a missing-barcode RMA to save a real barcode clears `ai_document_metadata.is_unlabeled` and immediately hides `"🏷️ Missing Barcode"`.
  2. Supplier Emails Directory is restricted to `admin` and `super_admin` roles with strict Live vs. Test isolation; New RMA `.xlsx` attachments embed a hidden `SupplierDirectory` sheet, non-blocking Supplier Name dropdown, and `VLOOKUP` To/CC formulas; email/Excel edits auto-upsert new manual suppliers.
  3. Public Supplier RTV portal displays saved Supplier Directory names in the dropdown and tallies saved `To`/`CC` emails on submit.
  4. Instant QR card persists the core `rma_reports` row first (before photo uploads) and shows live `"Saving to database..."` → `"Confirmed saved to records"` or `"Failed to save to database"` with **Retry Save**.

---

## ✅ COMPLETED / FINISHED — Batch 2026-12-07 (Items #32–#38 — SKIP)

### 32. Removal of "WMS / ERP Sync — Coworker Inventory & Procurement Queues" Strip
- **Files Changed:** `src/App.jsx`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`
- **What to Verify with Playwright:**
  1. Navigate across **Customer Hub**, **Supplier RTV**, and **Test Mode Sandbox** (both sub-tabs).
  2. Assert `"WMS / ERP Sync"` and `"Coworker Inventory & Procurement Queues"` are completely absent from the DOM on every tab.

### 33. Unique Reference Numbers on All System-Generated Excel Reports & 8:00 AM PHT Default
- **Files Changed:** `src/utils/rmaHelpers.js`, `src/utils/exportMatrixXlsx.js`, `src/utils/exportSummaryXlsx.js`, `src/utils/exportAuditMatrixXlsx.js`, `api/_lib/dailyMatrixEmailHandler.js`, `src/components/SettingsTab.jsx`
- **What to Verify with Playwright:**
  1. Trigger manual Excel downloads and dry-run/Test Mode API calls (`daily-matrix`, `daily-summary`, `daily-audit-matrix`).
  2. Assert every generated workbook and email includes a unique reference number matching `RMA-(MATRIX|SUMMARY|AUDITMATRIX)(-TEST)?-\d{4}-\d{5}-[A-Z0-9]{5}` (or `RMASTATUS-...` for supplier-scoped reports) in:
     - Workbook Row 1 title & Row 2 metadata strip (`Report Ref #: ...`)
     - Downloaded/attached `.xlsx` filename
     - Email subject, HTML metadata card, text body, and JSON response (`reportRefNumber`)
  3. Assert Settings default schedule time displays `08:00 AM PHT` (no stale `1:00 PM PHT` fallbacks).

### 34. Post-Submission Image Upload for Existing Recorded RMAs (Public Portal Still Required)
- **Files Changed:** `src/components/QuickRMAActionModal.jsx`, `src/services/catalogService.js`
- **What to Verify with Playwright:**
  1. Open an existing recorded RMA in **Quick Actions** (`QuickRMAActionModal`) across Customer Hub, Supplier RTV, and Sandbox.
  2. Assert the **Add Photo** button is visible for non-viewer roles (even when 0 photos exist), uploads additional image(s), appends them to `photos` in Supabase, and renders thumbnails immediately with lightbox support.
  3. Open the **Public Intake Portal** and attempt to submit without uploading a photo — assert photo upload remains strictly required and blocks submission.

### 35. IMAP Sync `XLSX_DECRYPT_FAILED` Quarantine & Previous Password Fallback
- **Files Changed:** `api/_lib/xlsxCrypto.js`, `api/_lib/imapReplySyncHandler.js`, `src/services/notificationService.js`
- **What to Verify with Playwright / Unit Test:**
  1. Save a new `.xlsx` password in **System Settings** and assert `previousPasswords` retains prior password(s) so in-flight replies encrypted with the old password still decrypt cleanly.
  2. Simulate an inbound email with an encrypted `.xlsx` that fails decryption against all configured passwords — assert the error is logged **once** and the `Message-ID` is quarantined in `processedSet` so subsequent IMAP polls do NOT loop `×70` / `×26` times.

### 36. Test Mode Controls & Plain-Language Hints for Auto Daily (8:00 AM PHT) Excel Reports
- **Files Changed:** `src/components/SettingsTab.jsx`, `src/services/notificationService.js`, `api/_lib/dailyMatrixEmailHandler.js`
- **What to Verify with Playwright:**
  1. Open **System Settings → Schedules** while in **Test Mode**.
  2. Assert the `Auto Daily (8:00 AM PHT) Excel Reports & Manual Matrix Settings` card displays the `Test Mode Active` badge and **Send Test Daily Reports Now** button.
  3. Assert clear helper hints render under both `Include 0-return catalog SKUs` and `Enable Automated Supplier Status Reports (RMASTATUS-*)`.
  4. Click **Send Test Daily Reports Now** (intercepting `/api/send-email?action=daily-matrix`) and assert `isTestMode: true`, `includeCompanionReports: true`, and `sendSupplierStatusReports` are sent, routing all internal and supplier status reports strictly to Test Mode recipients.

### 37. Customer Hub vs. Supplier RTV Parity Redesign & Modal Cleanup (UX Audit)
- **Files Changed:** `src/components/CustomerHubTab.jsx`, `src/components/SupplierClaimsTab.jsx`, `src/components/FollowUpTimelineCard.jsx`, `src/components/SimpleSupplierRtvWizardModal.jsx`
- **What to Verify with Playwright:**
  1. Open **Customer Returns** (Live & Test Mode Sandbox) on Desktop (`1440×900`) and Mobile (`390×844`):
     - Assert the header banner uses the Customer Return blue palette (`Customer Returns & Credit Memo Hub`), proper singular/plural (`1 Return Active` vs `2 Returns Active`), and single primary `Credit Memos Ledger` CTA.
     - Assert the compact 1-row filter bar (`Branch`, `Status: All 4-Choice Statuses`, `Reorder`, `More Filters`, `Search`) and outlined export strip match Supplier RTV, with no duplicate `Sandbox Overall Matrix (.xlsx)` button inside Sandbox Customer Hub.
     - Assert `Rows List` columns match Supplier RTV (`SN`, Photo, `RMA # & Date`, `Branch & Bin`, `Product & SKU`, `Disposition & SLA`, `Defect & Notes`, `Qty`, `Total Credit`, `Actions`), with **zero** `+ Set Supplier & Email` links and **zero** duplicate status/reorder pills (`7- SCRAPPED / WRITTEN OFF` + `Re-Order: YES` removed).
     - Assert `Cards` view displays `Qty` once (no duplicate) and uses the unified `primaryAction` + `...` overflow menu instead of 9 inline buttons.
  2. Open a Customer Hub RMA in the 4-Choice modal (`SimpleSupplierRtvWizardModal`):
     - Assert `FollowUpTimelineCard` displays `Routing (Customer Return ...): Internal Finance & Warehouse Team` (never `Supplier Email Pending`).
     - Press `Escape` and assert the modal closes cleanly.
  3. Open **Supplier Claims (RTV)** in Sandbox and assert long `RMA-TEST-...` identifiers do not overlap with the adjacent `Vendor & Bin` column.

### 38. System Settings — Live vs. Test Mode Color Separation & Email Recipient Dropdown Clarity (UX Audit)
- **Files Changed:** `src/components/SettingsTab.jsx`, `src/components/EmailRecipientsEditor.jsx`
- **What to Verify with Playwright:**
  1. Open **System Settings → Schedules & 10-Day SLA** in **Live Mode** (`1440×900` & `390×844`):
     - Assert `10-Calendar-Day Pickup Follow-Up Schedule`, `Enable Automated Supplier Status Reports`, and `Outbound 10-Day Daily Follow-Up & Auto-Dispose — Health & Logs` use neutral/blue/emerald Live production styling (no amber/yellow borders or fills) and show the `Live Production` badge.
     - Assert `Test Mode SLA Speed / Step Interval (Sandbox Only)` is un-nested as its own separate amber-bordered Sandbox-only card, and its cron checkbox dynamically references the configured `8:00 AM PHT` schedule gate (never stale `1:00 PM PHT`).
     - Assert the `Schedules & 10-Day SLA` tab does **not** show an amber `Test 1m` pill while in Live Mode.
  2. Inspect all 3 recipient accordions (`Auto Daily ... Matrix Recipients`, `10-Day Pickup Follow-Up — Extra Internal CCs`, `10-Day Auto-Dispose Alerts (Internal Only)`) in both **Live Mode** and **Test Mode**:
     - Assert every accordion header displays an explicit mode pill (`● Live Recipients` in Live vs. `🧪 Test Mode (Sandbox)` in Test), a plain-language trigger + Primary TO vs. CC subtitle, and an accurate count pill (`Supplier TO (auto) • ...` on Follow-Up, `Internal TO: ...` on Auto-Dispose).
     - Expand each accordion and assert the expanded body shows the matching Live Production (emerald) or Test Mode Sandbox (amber) banner.

---

## ✅ COMPLETED / FINISHED — Batch: 2026-12-09 — 11-Item Upgrade & Critical Bug Fixes (#39–#48 — SKIP)

### 39. Admin Photo Preview GPS Badge & Gallery Watermark Fallback
- **Files Changed:** `src/components/ImageLightboxModal.jsx`, `src/utils/rmaHelpers.js`, `src/App.jsx`, `src/components/CustomerHubTab.jsx`, `src/components/SupplierClaimsTab.jsx`, `src/components/QuickRMAActionModal.jsx`, `src/services/catalogService.js`
- **What to Verify with Playwright:**
  1. Open any RMA photo in Admin (Customer Hub Table & Grid views, Supplier Claims, Quick Action Modal) and assert `[data-testid="lightbox-gps-badge"]` renders the clickable GPS address/coordinates link matching the email.
  2. Assert Customer Hub Grid/Card view renders the clickable GPS location link on cards.

### 40. Supplier Directory Strict Live vs. Test Mode Separation, Auto-Save, Auto-Populate & Backfill
- **Files Changed:** `src/services/supplierDirectoryService.js`, `src/components/SupplierDirectoryModal.jsx`, `src/components/SupplierInput.jsx`, `src/services/catalogService.js`, `src/components/QuickRMAActionModal.jsx`, `src/components/SupplierFollowUpModal.jsx`, `src/components/SimpleSupplierRtvWizardModal.jsx`
- **What to Verify with Playwright:**
  1. Open Supplier Directory sidebar page, toggle between `[data-testid="supplier-dir-scope-live"]` and `[data-testid="supplier-dir-scope-test"]`, save a supplier in Test Mode, switch to Live Mode, and assert zero cross-mode leakage.
  2. Save a supplier name + email on an RMA record and assert it auto-inserts into that mode's Supplier Directory and auto-populates TO/CC when selecting the supplier again in Quick Actions, Follow-Up, or 4-Choice Wizard.

### 41. Dedicated Debit Claims Ledger Tab & Customer Hub KPI Cleanup
- **Files Changed:** `src/components/DebitClaimsTab.jsx`, `src/components/AdminSidebar.jsx`, `src/App.jsx`
- **What to Verify with Playwright:**
  1. Assert **Debit Claims Ledger** appears in the Admin Sidebar alongside **Credit Memos Ledger** and renders `[data-testid="debit-claims-ledger-tab"]` with Live/Sandbox switcher, KPI strip, search, status filter, and Print Form button.
  2. Assert the **Customer Inbound** KPI header card no longer displays the `CM (0) →` pill.

### 42. Customer Hub End-to-End Flow (Pickup Dispatch → Warehouse Arrival & Completeness Gate → Reject Claim / Supplier RTV Link / Reorder Flag)
- **Files Changed:** `src/components/CustomerPickupDispatchModal.jsx`, `src/components/CustomerWarehouseReceiptModal.jsx`, `src/components/CustomerRejectClaimModal.jsx`, `src/components/CustomerHubTab.jsx`, `src/services/catalogService.js`, `src/services/notificationService.js`, `src/App.jsx`
- **What to Verify with Playwright:**
  1. Select one or more Customer Hub RMAs → click `[data-testid="bulk-dispatch-pickup-btn"]` → submit Dispatch Pickup Team (verify all 4 photo slots are optional, max 10 each) → assert RMA badge updates to `🚚 Being Picked Up`.
  2. Click `[data-testid="bulk-warehouse-arrival-btn"]` (or scan 1 QR from the batch) → enter a short received quantity → submit → assert `⚠️ Incomplete` badge renders and Credit Memo / Resolution / Reject Claim actions are blocked with a clear error banner.
  3. Confirm full received quantity → assert `✅ Complete Received` unlocks Resolution & Reject Claim (`[data-testid="bulk-reject-claim-btn"]`).
  4. Click `[data-testid="bulk-forward-supplier-rtv-btn"]` → assert Customer Hub RMA stays intact and displays `In Supplier RTV: RMA-...` badge.
  5. Toggle independent Reorder flag (default `Reorder: No` → `Reorder: YES`) and assert it never alters pickup/receipt/resolution status.

### 43. Defect Reason #5 `"5- Deflated / Bloated"` (9 Total) & Removal of `Condition Grade`
- **Files Changed:** `src/utils/rmaHelpers.js`, `src/utils/exportCsv.js`, `src/components/CustomerHubTab.jsx`, `src/components/QuickRMAActionModal.jsx`, `src/App.jsx`, `src/services/catalogService.js`, `api/v1/rma/index.js`, `api/v1/rma/[id].js`
- **What to Verify with Playwright:**
  1. Open Public Portal `/` and assert the Defect Reason dropdown has 9 options with `5- Deflated / Bloated` at index 4 and `9- Other Defect` at index 8.
  2. Assert `Condition Grade` does not appear in Customer Hub, Quick RMA Action Modal, or CSV export headers.

### 44. Excel Report Reference Numbers Increment Only on Email Send + 3 Independent Daily Report Schedules
- **Files Changed:** `src/utils/rmaHelpers.js`, `src/utils/exportMatrixXlsx.js`, `src/services/notificationService.js`, `api/_lib/dailyMatrixEmailHandler.js`, `src/components/SettingsTab.jsx`
- **What to Verify with Playwright:**
  1. Download RMA Matrix / Summary / Audit Matrix twice and assert no counter is incremented (`-DL-` download reference).
  2. Open Settings → Schedules and assert `[data-testid="schedule-auto-matrix"]`, `[data-testid="schedule-auto-summary"]`, and `[data-testid="schedule-auto-audit-matrix"]` each save and persist independent PHT times.

### 45. Clear "+ Add" Button Email Chip UI (Live & Test Modes) & Editable Company Addresses
- **Files Changed:** `src/components/EmailChipInput.jsx`, `src/components/SettingsTab.jsx`, `src/components/SupplierFollowUpModal.jsx`, `src/components/QuickRMAActionModal.jsx`, `src/components/SimpleSupplierRtvWizardModal.jsx`, `src/components/SupplierDirectoryModal.jsx`, `src/components/RmaEmailEditorView.jsx`, `src/components/CustomerRMAInvitesModal.jsx`, `src/utils/companyProfiles.js`, `src/utils/pickupFormPdf.js`
- **What to Verify with Playwright:**
  1. Assert Main TO & CC email inputs across Settings (Live & Test), Supplier Directory, Quick Action, Follow-Up, and RTV Wizard use explicit `+ Add` buttons with removable email chips instead of comma-separated text boxes.
  2. Open Settings → `[data-testid="company-profiles-settings-card"]`, edit addresses for Pingcon, Keysys, A2Z2GO, and Bonita, click `[data-testid="save-company-addresses-btn"]`, reload, and verify updated addresses persist and render on printable forms.

### 46. Strict `"Pending Assignment"` 3-Case Rule & Zero Catalog Supplier Fallback
- **Files Changed:** `src/utils/followUpWorkflow.js`, `api/_lib/dailyFollowUpHandler.js`, `api/_lib/dailyMatrixEmailHandler.js`, `src/App.jsx`, `src/services/catalogService.js`, `api/v1/rma/index.js`, `src/components/QuickRMAActionModal.jsx`, `src/components/SimpleSupplierRtvWizardModal.jsx`, `src/utils/exportCsv.js`, `src/utils/exportMatrixXlsx.js`, `src/utils/exportSummaryXlsx.js`, `src/utils/exportAuditMatrixXlsx.js`
- **Verified (`rmaFixes20261209.test.mjs` & `16-batch-2026-12-09-verification.spec.js`):**
  1. Blank supplier on intake strictly saves as `Pending Assignment` (never falls back to `products.supplier_name` or emails external suppliers).
  2. Explicit Supplier RTV name WITH a saved Supplier Directory record saves that supplier and attaches its directory TO/CC emails.
  3. Explicit Supplier RTV name NOT yet in the Supplier Directory saves under that supplier name while keeping follow-up routing strictly internal-only until an email is added.

### 47. Proof-of-Damage Photos in `RMASTATUS-...` Follow-Up Emails (Race Guard & CID Fallback)
- **Files Changed:** `src/App.jsx`, `src/services/catalogService.js`, `api/upload-photo.js`, `api/_lib/dailyFollowUpHandler.js`, `api/_lib/emailCidImages.js`
- **Verified (`rmaFixes20261209.test.mjs`):**
  1. `media_upload_pending: true` + Day 0 3-minute grace window prevents `daily-followup` from dispatching 0-photo emails while Step B uploads are still in flight.
  2. `buildFollowUpEmailContent` receives `allReports` and `inlineCidEmailImages` rejects HTML interstitials, retries Google Drive thumbnail URLs, and degrades cleanly to a clickable `View Proof Photo` link if a remote fetch fails.

### 48. Runtime Crash Fixes (`ReferenceError: isTestMode is not defined` + 3 Static Audit Fixes)
- **Files Changed:** `src/components/QuickRMAActionModal.jsx`, `src/App.jsx`, `src/components/CustomerHubTab.jsx`, `src/services/catalogService.js`
- **Verified (`npm run lint:undef` & `16-batch-2026-12-09-verification.spec.js`):**
  1. Added `isTestMode = false` prop to `QuickRMAActionModal` and passed `isTestMode={isTestMode}` from `App.jsx`.
  2. Removed 3 leftover `reportsConditionGradeFilter` / `setReportsConditionGradeFilter` references in `CustomerHubTab.jsx`, fixed `DebitClaimsTab` `onOpenReport` in `App.jsx`, and imported `getRealPhotos` + fixed `generateRMANumber(null, recordIsTest)` in `catalogService.js`.
  3. `npm run lint:undef` exits 0 with **0 parse errors, 0 undefined references** across all 122 files, and `/admin` hard-refresh + full sidebar crawl passes with zero `pageerror`s.

---

## ✅ COMPLETED / FINISHED — 2026-12-09 Batch 2 (Items #49–#52 — SKIP)

### 49. Customer Hub Stage-Driven Workflow & UI Overhaul (Live & Test Mode)
- **Files Changed:** `src/utils/rmaHelpers.js`, `src/components/TableRowActionsMenu.jsx`, `src/components/CustomerHubTab.jsx`, `src/components/CustomerRejectClaimModal.jsx`, `src/components/CustomerWarehouseReceiptModal.jsx`, `src/services/catalogService.js`
- **What to Verify with Playwright:**
  1. **Zero 10-Day Countdown in Customer Hub:** Assert Customer Hub table rows, card views, headers (`Stage & Disposition`), and menus contain zero 10-day SLA countdown badges, zero `Sent: N` counters, and zero `"10-Day SLA"` tooltips (while Supplier RTV keeps its 10-day countdown intact).
  2. **Stage-Driven Row Actions:**
     - Stage 1 (`pending`): primary button is `Dispatch Pickup` (opens `CustomerPickupDispatchModal` for that single RMA); `Process Resolution`, `+ Credit Memo`, and `Reject Claim` are hidden.
     - Stage 2 (`pickup_dispatched` / `partial_received`): primary button is `Confirm Arrival` (opens `CustomerWarehouseReceiptModal` with the full pickup batch); Resolution / Credit Memo / Reject Claim remain hidden.
     - Stage 3 (`complete_received`): primary button is `Process Resolution`; `...` menu includes `+ Credit Memo`, per-row `Reject Claim`, and `Send to Supplier RTV`.
     - Stage 4 (`resolved` / `rejected`): primary button is `Edit Resolution` (or `Details` for rejected).
  3. **Decluttered Stage-Aware Bulk Bar:** Select RMAs and assert `[data-testid="customer-hub-bulk-bar"]` renders only valid stage action(s) + `Print QRs (N)` + `[data-testid="bulk-more-actions-btn"]` (`More Actions ▾` containing `Send to Supplier RTV`, `Archive Selected`, `Move to Trash`) + `Deselect`.
  4. **Same-Customer Reject Claim Validation:** Select 2 `complete_received` RMAs from different store branches and click `[data-testid="bulk-reject-claim-btn"]` → assert error banner blocks cross-customer batch rejection.
  5. **Unified Reorder Pill:** Assert each row/card displays exactly ONE Reorder pill (`Reorder: No` → `Needs Reorder` → `✓ Reordered`), zero legacy `Reorder: Pending` pill, and matching 3-state selector (`No` / `Needs Reorder` / `Reordered`) in `CustomerWarehouseReceiptModal`.

### 50. QR Scanner Stage Gating for Customer Hub (`App.jsx`)
- **Files Changed:** `src/App.jsx`, `src/utils/rmaHelpers.js`
- **What to Verify with Playwright:**
  1. Scan a `pending` Customer Hub RMA QR → assert `CustomerPickupDispatchModal` opens (NOT the 4-Choice wizard).
  2. Scan a `pickup_dispatched` or `partial_received` Customer Hub RMA QR → assert `CustomerWarehouseReceiptModal` opens pre-loaded with all sibling RMAs in that pickup batch.
  3. Scan a `complete_received` Customer Hub RMA QR → assert the Resolution wizard opens cleanly.

### 51. Non-Blocking Credit Memo SKU/Price Flow (`App.jsx` & `CreditMemoModal.jsx`)
- **Files Changed:** `src/App.jsx`, `src/components/CreditMemoModal.jsx`
- **What to Verify with Playwright:**
  1. Open `+ Credit Memo` on a Customer Hub RMA with an unassigned SKU / ₱0.00 price → assert `CreditMemoModal` opens directly (no hard SKU blocker modal).
  2. Assert `[data-testid="credit-memo-single-price-notice"]` appears with editable `[data-testid="credit-memo-product-name-input"]`, `[data-testid="credit-memo-sku-input"]`, and `VatPriceInput`.
  3. Enter a valid Unit Price > ₱0.00 and issue → assert Credit Memo saves cleanly without requiring catalog SKU assignment.
  4. In Consolidated mode, verify per-row inline `[data-testid="cm-consolidated-price-<RMA>"]` inputs allow entering unit prices directly for unassigned-SKU / ₱0.00 items.

### 52. Remaining Audit Items #8 (3-Schedule Browser Fallback) & #9 (`EmailChipInput` in Customer Invites)
- **Files Changed:** `src/App.jsx`, `src/components/CustomerRMAInvitesModal.jsx`
- **What to Verify with Playwright:**
  1. Verify Admin browser fallback scheduler in `src/App.jsx` checks `matrixAutoSendTimePht`, `summaryAutoSendTimePht`, and `auditMatrixAutoSendTimePht` independently (`rma_bg_matrix_sent_ymd`, `rma_bg_summary_sent_ymd`, `rma_bg_audit_matrix_sent_ymd`) and calls `sendDailyMatrixEmailNow`, `sendDailySummaryEmailNow`, and `sendDailyAuditMatrixEmailNow`.
  2. Open **Customer & RMA Invites** across all 3 stream tabs (`Customer Return Invite`, `Supplier RTV Invite`, `RMA Details Editor`) in both Live and Test modes → assert `[data-testid="invite-customer-emails"]`, `[data-testid="invite-supplier-emails"]`, and `[data-testid="invite-rma-editor-emails"]` all render `EmailChipInput` with explicit `+ Add` button and removable chips.

---

## ✅ COMPLETED / FINISHED — 2026-12-09 Batch 3 (Items #53–#55 — SKIP)

### 53. QR Scan Stage Gating & `Reset to Pending` Full Metadata Cleanup
- **Files Changed:** `src/services/catalogService.js`, `src/utils/rmaHelpers.js`, `src/App.jsx`, `tests/unit/customerHubStageOverhaul.test.mjs`
- **What to Verify with Playwright:**
  1. Take a `Complete Received` or `Rejected` Customer Return RMA and click **`Reset to Pending`**.
  2. Assert `ai_document_metadata.customer_pickup`, `resolution_outcome`, `disposition`, and `rejected_at` are cleared so the row immediately displays **`Pending Pickup`** with primary button **`Dispatch Pickup`**.
  3. Scan its QR code via the in-app scanner → assert **`CustomerPickupDispatchModal`** opens (NEVER the 4-Choice window).
  4. Dispatch a multi-RMA pickup batch (2+ RMAs sharing one `pickup_batch_id`), then scan **1** RMA QR from that batch → assert **`CustomerWarehouseReceiptModal`** opens pre-loaded with **all sibling RMAs** in that `pickup_batch_id`.

### 54. Customer Hub Single Active Stage Badge, Sticky Bulk Bar & Filter/Layout Polish
- **Files Changed:** `src/utils/rmaHelpers.js`, `src/components/CustomerHubTab.jsx`
- **What to Verify with Playwright:**
  1. Inspect Customer Hub Rows List & Cards (Desktop `1440×900` & Mobile `390×844`):
     - Assert each row/card renders **one** active stage badge in `Stage & Disposition` (`Pending Pickup`, `🚚 Being Picked Up`, `⚠️ Incomplete Arrival (x/y)`, `✅ Complete Received`, Resolution outcome, or `❌ Rejected`) — never `Pending` alongside `Complete Received` / `Being Picked Up`.
  2. Select 1+ RMAs and scroll a long list (Desktop & Mobile) → assert `[data-testid="customer-hub-bulk-bar"]` stays pinned (`sticky bottom-0 z-40`) and Complete Received selections fit cleanly on one desktop row.
  3. Inspect the Filter Bar: assert dropdown reads **`All Stages & Statuses`** and filters all 6 Customer Hub stages cleanly, search placeholder is not truncated, `Branch & Bin` is wider, and mobile card QR icon stays inline with the RMA #.

### 55. Customer Hub & Invite Modals UX Polish
- **Files Changed:** `src/components/CustomerWarehouseReceiptModal.jsx`, `src/components/CreditMemoModal.jsx`, `src/components/CustomerRMAInvitesModal.jsx`, `src/components/EmailChipInput.jsx`, `src/components/CustomerPickupDispatchModal.jsx`, `src/components/CustomerRejectClaimModal.jsx`
- **What to Verify with Playwright:**
  1. **`CustomerWarehouseReceiptModal`:**
     - Enter a short received qty → assert submit button turns amber **`Save Incomplete Arrival & Send Email`**; assert **`Advanced / Admin Override`** (`[data-testid="receipt-admin-override-toggle"]`) is collapsed by default and visible only for `admin` / `super_admin`.
     - On Mobile (`390×844`), assert `[data-testid="receipt-mobile-cards"]` renders stacked cards so `Reorder Status` never clips.
  2. **`CreditMemoModal`:**
     - Open on a Customer Return → assert `[data-testid="credit-memo-counterparty-label"]` shows **`Customer / Branch: ...`** (never `Supplier: Savemore`).
     - On Mobile (`390×844`), assert the amber zero-price warning banner stacks vertically (`flex-col sm:flex-row`) and `Unit Price (PHP)` spans full width.
  3. **`CustomerRMAInvitesModal`:**
     - On Mobile (`390×844`), assert the 3 invite mode tabs stack cleanly (`grid-cols-1 sm:grid-cols-3`) without collision/overflow; on Desktop (`1440×900`), assert the 3-column form inputs align horizontally.
  4. **Minor Polish:** Assert blank product names do not render a dangling `—` in RMA chips (`CustomerPickupDispatchModal`, `CustomerRejectClaimModal`) and mobile modal headers wrap instead of truncating.

---

## ✅ COMPLETED / FINISHED — 2026-12-10 Customer Hub Visual UX Audit Batch (Items #56–#60 — SKIP)

### 56. Customer Resolution Modal (`SimpleSupplierRtvWizardModal`) — Zero Supplier RTV Pickup Jargon, Auto-Fill Staff, & Mobile Product Name
- **Files Changed:** `src/components/SimpleSupplierRtvWizardModal.jsx`
- **What to Verify with Playwright:**
  1. Open **Process Resolution** on a `Complete Received` Customer Hub RMA (Desktop `1440×900` & Mobile `390×844`):
     - Assert top bundling card reads **`Add / Bundle Another RMA to This Resolution`** (NOT `"to This Pickup"`).
     - Assert `Processed By (Staff Full Name)` is auto-filled from the signed-in admin's name.
     - Select **Customer Credit Memo / Return Handover** → assert bottom buttons read **`Save Resolution Draft`** and **`Finalize & Print Customer Form →`** (zero `"Waiting for Driver"` or `"Driver Is Here"` copy).
     - Clear `Customer / Store Branch Name` → assert inline amber validation hint appears inside the action strip.
     - On Mobile (`390×844`), assert the product name wraps cleanly without truncating next to `Split Qty / Details`.

### 57. Credit Memos Ledger & Unified Printable Customer Hub Forms (`CreditMemosTab`, `SupplierPickupFormModal`, `pickupFormPdf`)
- **Files Changed:** `src/components/CreditMemosTab.jsx`, `src/components/SupplierPickupFormModal.jsx`, `src/utils/pickupFormPdf.js`
- **What to Verify with Playwright:**
  1. Open **Credit Memos Ledger** (Desktop & Mobile):
     - Assert `RMA & CUSTOMER` displays `store_branch` / `customer_name` (NEVER `supplier_name` or `'Savemore'` fallback).
     - Assert Product Name & SKU columns wrap cleanly without clipping mid-SKU.
  2. Open printable **Unified Letter Dual-Copy Form** for both a **Credit Memo (`CM-...`)** and a **Replacement (`REP-...`)**:
     - Assert `CUSTOMER / STORE / ORGANIZATION NAME` prints the Customer / Store Branch (never the Supplier) and `CUSTOMER ADDRESS / BRANCH` is populated.
     - Assert `REP-...` / `resolution_type: 'replacement'` prints **`CUSTOMER REPLACEMENT & HANDOVER VALIDATION FORM`** and **`1-to-1 Replacement / Good Stock Exchange with Customer`**.
     - Assert Finance Head signature block renders `Prepared: YYYY-MM-DD HH:mm` on a single clean line.
     - Toggle **Combined 1-Page (Cut at 50%)** vs **Separated Full Pages** → assert header & preset labels dynamically reflect `1 Sheet (2 Copies Cut 50%)` vs `2 Papers`.
     - On Mobile (`390×844`), assert the print toolbar stays compact (`max-h-[34vh] overflow-y-auto`) and the Letter preview scrolls horizontally at readable width without 1-word-per-line squishing.

### 58. Public Intake Auth Gate, Stream-Aware Banner, & Mobile Header (`App.jsx`)
- **Files Changed:** `src/App.jsx`
- **What to Verify with Playwright:**
  1. Visit `/` unauthenticated (Desktop & Mobile) → assert the interactive intake form is NOT rendered below the fold beneath `GatekeeperPinModal`.
  2. Visit `/` as Super Admin → switch between `Customer RMA Hub` and `Supplier RTV Hub` and assert the Live Delivery banner copy updates to Customer Returns Hub vs. Supplier Claims (RTV).
  3. Assert `Missing Barcode / Unlabeled Item?` button shows a single `<Tag>` icon (no duplicate `🏷️` emoji), and on Mobile (`390×844`) the top header QR button remains inline.

### 59. `QuickRMAActionModal` & `RMATimelineAudit` — Customer Hub Isolation & Danger Zone
- **Files Changed:** `src/components/QuickRMAActionModal.jsx`, `src/components/RMATimelineAudit.jsx`
- **What to Verify with Playwright:**
  1. Open `QuickRMAActionModal` on a **Pending Pickup** Customer Hub RMA:
     - Assert `Stream Switcher` is NOT exposed inline at the top; it is tucked inside the collapsed **`Advanced / Danger Zone`** accordion (`Stream Switcher & Workflow Reset`).
     - Assert `Process Resolution` and `✓ Case Close` are gated off until `Complete Received`, replaced by a clear warehouse-arrival guidance banner.
     - Assert `+ Set Customer & Email` uses a `Building2` icon (not a clock icon), `Reorder Notes` placeholder has no `"Supplier replacement PO"` text, and `STAGE 2: CATALOG` hides `Supplier:` for Customer Hub RMAs.

### 60. Customer Hub Table Fit, Resolved Badge, Warehouse Arrival & Dispatch Modals Polish
- **Files Changed:** `src/components/CustomerHubTab.jsx`, `src/utils/rmaHelpers.js`, `src/components/CustomerWarehouseReceiptModal.jsx`, `src/components/CustomerRejectClaimModal.jsx`, `src/components/CustomerPickupDispatchModal.jsx`, `src/App.jsx`
- **What to Verify with Playwright:**
  1. Customer Hub Table (Desktop `1440×900`): assert rightmost `Actions` column and `...` menu fit cleanly without clipping, SKUs stay `whitespace-nowrap`, `Reorder: No` pill is hidden when not flagged, `Reset to Pending` is separated with danger tone in the `...` menu, and rows with an issued `credit_memo_number` render `✅ Credit Memo Issued` instead of `Pending`.
  2. Mobile Admin (`390×844`): assert the 5 top KPI cards scroll horizontally in 1 compact row so Customer Hub is immediately visible.
  3. `CustomerWarehouseReceiptModal`: open on 2+ RMAs → assert header subtitle says `Consolidated Batch (2 RMAs)` (not `Single RMA`), **`✓ Mark All Expected`** button (`[data-testid="receipt-mark-all-expected-btn"]`) fills all expected quantities in 1 click, and **`Timestamp Camera`** button is present alongside file upload (and in `CustomerRejectClaimModal`).
  4. `CustomerPickupDispatchModal`: assert `Valid ID Type` is a native `<select>` dropdown and `Transport Vehicle Plate Number` placeholder renders lowercase `e.g. NBC-1234`.

### 61. Flexible Many-to-Many SKU ↔ Barcode Mapping & Admin Default Matching *(Superseded by Batch 2026-12-11B below — simplified to Unique Barcode = 1 Row, 1 SKU = Many Barcodes)*
- **Files Changed:** `migrate_flexible_sku_barcode_defaults.sql`, `api/_lib/lookupHandler.js`, `api/v1/products/index.js`, `api/v1/products/[id].js`, `src/services/catalogService.js`, `src/services/purchaseOrdersApi.js`, `src/components/SavedProductsTab.jsx`, `src/components/ProductEditModal.jsx`, `src/App.jsx`
- **What to Verify with Playwright:**
  1. **1 Barcode → Many SKUs (Non-Destructive Save & Shared Badges):**
     - In **Admin → Verified Products Catalog**, click **Add Product** and save SKU `SKU-SHARED-A` under Barcode `4809990001111` (checked as Default Match).
     - Click **Add Product** again and save SKU `SKU-SHARED-B` under the **same** Barcode `4809990001111` (unchecked as Default Match).
     - Assert **both** rows appear in `SavedProductsTab` (Rows List & Grid Cards), both display `Shared (2 SKUs)` / `Shared Barcode (2 SKUs)`, `SKU-SHARED-A` displays `Default Match`, and `SKU-SHARED-B` displays the one-click **`Set as Default Match`** button.
  2. **Admin Default Matching on Scan & Alternate SKU Switcher:**
     - Open the Public Intake Portal and scan/enter `4809990001111` → assert `GET /api/v1/products/lookup?barcode=4809990001111` resolves to `SKU-SHARED-A` with `alternateMatchesCount: 1` and renders the `Default Match` + `+1 Alternate Mapping` badge with the optional SKU switch dropdown.
     - Return to `SavedProductsTab`, click **`Set as Default Match`** on `SKU-SHARED-B` (or toggle `Set as Default Match when this Barcode is scanned` inside `ProductEditModal`), then re-scan `4809990001111` → assert the scanner now resolves immediately to `SKU-SHARED-B`.
  3. **1 SKU → Many Barcodes & Sibling-Safe Delete:**
     - Save a second Barcode `4809990002222` under existing SKU `SKU-SHARED-A` → assert both rows show `Shared (2 Barcodes)` / `Shared SKU (2 Barcodes)` and `Default SKU` controls.
     - Delete `SKU-SHARED-B` from `SavedProductsTab` → assert `SKU-SHARED-A` remains intact in the catalog (no sibling wipe).


---

## ✅ COMPLETED / FINISHED — Batch 2026-12-10: Ledger Upgrades, Template Fixes, 3-Status Lifecycle, Separated Logs & 4 Excel Ledger Reports (SKIP)

### 1. Supplier Debit Claim Template Guard (`forceStream`) & Exact Reference Label
- **Files Changed:** `src/components/DebitClaimsTab.jsx`, `src/components/SupplierPickupFormModal.jsx`, `src/utils/pickupFormPdf.js`
- **What to Verify with Playwright:**
  1. Open **Supplier RTV → Debit Claims Ledger** and click **Print Form** on any row (including rows whose fallback `claim.items` omit `rma_type`).
  2. Assert the modal renders the **Supplier Debit Claim** template (`SUPPLIER DEBIT CLAIM & PICKUP VALIDATION FORM`, `Purpose: Return to Supplier for Debit Claim / AP Deduction`) and NEVER falls back to the Customer Credit Memo template.
  3. Assert the top-right reference label reads **`Credit Memo #: RTV-...`** (and does NOT rename `SUPPLIER DEBIT CLAIM & PICKUP VALIDATION FORM` or `Debit Claims Ledger`).

### 2. Customer Credit Memo & Replacement Form Signature Blanks
- **Files Changed:** `src/components/SupplierPickupFormModal.jsx`, `src/utils/pickupFormPdf.js`
- **What to Verify with Playwright:**
  1. Open **Customer Credit Memos** or **Customer Replacements** and click **Print Form** on a record with no assigned Account Executive.
  2. Assert `ACCOUNT EXECUTIVE` has a clean blank writing space above the underline (zero `"N/A"` text).
  3. Assert `RECEIVED & ACKNOWLEDGED` has a clean blank writing space above the underline (zero `"(Customer Signature)"` text), with `Signature Over Printed Name & Date` and `Customer Authorized Rep` below the line.
  4. Assert `FINANCE HEAD` remains editable (default `Analiza B. Benoza`) with `Prepared: YYYY-MM-DD HH:mm` below.

### 3. Simplified 3-Status Lifecycle (`Generated` / `Settled` / `Cancelled`) + Optional Multi-Chip Deduction SI #(s)
- **Files Changed:** `src/utils/ledgerHelpers.js`, `src/components/LedgerStatusModal.jsx`, `src/services/supplierClaimService.js`, `src/services/creditMemoService.js`, `src/components/DebitClaimsTab.jsx`, `src/components/CreditMemosTab.jsx`
- **What to Verify with Playwright:**
  1. Confirm `Acknowledged` does NOT appear in any status filter dropdown, badge, or modal across Debit Claims, Credit Memos, or Replacements.
  2. Click the status pill or **Update Status** on any Debit Claim or Credit Memo row (including `rma_reports`-sourced rows).
  3. Select **Settled**, add multiple Deduction SI #(s) (e.g. `SI-2026-0412`, `SI-2026-0415`) via Enter/Add or comma separation, save, and reload.
  4. Assert status persists as `Settled`, SI chips render in the table, searching by `SI-2026-0412` filters the row, and Admin/Super Admin **Delete / Void** removes phantom rows cleanly after confirmation.

### 4. Dedicated Separated Logs (6 Live + 6 Sandbox) & Strict Live vs. Test Mode Isolation
- **Files Changed:** `src/components/AdminSidebar.jsx`, `src/App.jsx`, `src/components/ReplacementsLedgerTab.jsx`, `src/components/TestModeSandboxTab.jsx`, `src/services/replacementLedgerService.js`
- **What to Verify with Playwright:**
  1. Verify Admin Sidebar groups **Customer Hub** (`Customer Returns`, `Customer Credit Memos`, `Customer Replacements`) and **Supplier RTV** (`Supplier Claims (RTV)`, `Debit Claims Ledger`, `Supplier Replacements`).
  2. Confirm NO inline `Live / Sandbox` toggle appears on Live Operations ledger pages; Live pages strictly show `!isTestRecord(r)` records only.
  3. Open **Test Mode Sandbox** and confirm all 6 separated views render (`Customer Returns`, `Customer Credit Memos`, `Customer Replacements`, `Supplier RTV`, `Sandbox Debit Claims`, `Sandbox Supplier Replacements`), strictly filtered to `isTestRecord(r) === true`.

### 5. 4 Dedicated Excel (.xlsx) Ledger Reports, Manual Emailing & Default-Disabled Auto-Send Scheduling
- **Files Changed:** `src/utils/exportLedgerXlsx.js`, `src/services/notificationService.js`, `api/_lib/ledgerReportEmailHandler.js`, `api/send-email.js`, `api/_lib/dailyMatrixEmailHandler.js`, `src/components/SettingsTab.jsx`
- **What to Verify with Playwright:**
  1. Verify all 4 ledger tabs expose both **Download Excel (.xlsx)** and **Email Report Now** buttons.
  2. Open **System Settings → Email Recipients** and verify all 4 ledger profiles appear and default to the exact same recipients as `new_rma` (strictly isolated Live vs. Test Mode).
  3. Open **System Settings → Schedules** (`[data-testid="ledger-reports-schedule-card"]`) and verify all 4 ledger auto-send schedules are **disabled by default** (`enabled: false`), with frequency, optional date, Manila time picker, and **Send Now / Send Test** buttons.


---

## ✅ COMPLETED / FINISHED — Batch 2026-12-10 (Debit Claims Ledger Overhaul — UX Audit & Supplier RTV Parity — SKIP)
- **Status:** ✅ Verified with Playwright (`tests/18-batch-2026-12-11-verification.spec.js`)
- **Files Changed:** `src/components/DebitClaimsTab.jsx`, `src/services/supplierClaimService.js`, `src/App.jsx`, `src/components/LedgerStatusModal.jsx`, `src/components/SupplierPickupFormModal.jsx`, `src/utils/exportLedgerXlsx.js`
- **What to Verify with Playwright:**
  1. **Live Sidebar Count Badge:** Open `/admin` and verify **Debit Claims Ledger** in the left sidebar (Desktop & Mobile drawer) displays its live count badge matching the `Total Debit Claims` KPI card.
  2. **Multi-Select & Bulk Action Bar:** Select 2+ Debit Claims via row checkboxes (or header Select All); assert `[data-testid="debit-claims-bulk-bar"]` appears with `Update Status (N)`, `Print Forms (N)`, `Export Selected (.xlsx)`, `Delete Selected (N)` (Admin/Super Admin), and `Clear`.
  3. **Bulk Status Update & Escape Close:** Open `Update Status (N)`, verify placeholder text is not truncated and `Escape` closes the modal cleanly; bulk-update status in Sandbox or verify single/bulk persistence.
  4. **Compact Expandable Multi-RMA Rows:** On a consolidated claim with 3+ RMAs, assert inline display shows at most 2 `whitespace-nowrap` RMA pills + `+N more` button (no mid-ID line breaks or tall row bloat); click `+N more` and verify the inline tray expands showing all included RMAs.
  5. **Exact PHT Date & Time + `Total Pieces` Column:** Assert each row shows `YYYY-MM-DD HH:mm PHT`, column header reads `Total Pieces` (with `pcs` + `N RMAs` subtitle), KPI reads `Total Pieces Claimed`, `SN` (`#1`, `#2`, ...) column renders, column sorting works, and `TablePagination` paginates rows.
  6. **Mobile Card View & Unclipped Print Form Toolbar (`390×844`):** Verify Debit Claims Ledger renders vertical cards on Mobile with zero horizontal table clipping, and the Print Form modal scrolls cleanly in a single region without clipping `2 Ours + 1 Theirs (3 Papers)`.

---

## ✅ COMPLETED / FINISHED — Batch 2026-12-11 (Customer RMA Lifecycle Fixes & Workflow Upgrades — 6 Items — SKIP)
- **Status:** ✅ Verified with Playwright (`tests/18-batch-2026-12-11-verification.spec.js`)
- **Files Changed:** `src/components/CameraCaptureModal.jsx`, `src/components/CustomerWarehouseReceiptModal.jsx`, `src/components/CustomerRejectClaimModal.jsx`, `src/components/EmailChipInput.jsx`, `src/components/CustomerPickupDispatchModal.jsx`, `src/components/CustomerDirectoryModal.jsx`, `src/services/customerDirectoryService.js`, `src/services/notificationService.js`, `api/send-email.js`, `src/components/SimpleSupplierRtvWizardModal.jsx`, `src/components/SupplierPickupFormModal.jsx`, `src/utils/pickupFormPdf.js`, `src/services/catalogService.js`, `src/services/creditMemoService.js`, `src/services/supplierClaimService.js`, `src/App.jsx`, `src/components/SupplierClaimsTab.jsx`, `src/components/CustomerHubTab.jsx`, `api/_lib/dailyFollowUpHandler.js`, `api/_lib/imapReplySyncHandler.js`, `api/_lib/rmaEmailEditHandler.js`, `api/upload-photo.js`
- **What to Verify with Playwright:**
  1. **Timestamp Camera Portal Isolation (`CustomerWarehouseReceiptModal` & `CustomerRejectClaimModal`):** Open *Confirm Warehouse Arrival* and *Reject Claim*, click **Timestamp Camera**, click inside `[data-testid="camera-capture-modal"]` and capture/select an image → assert the parent modal stays open, photo uploads cleanly (no double-array error), and `tagName` renders in the HUD.
  2. **Customer Email Auto-Commit, Test Mode Preview, Warehouse Arrival Auto-Population & Phone → Email:**
     - Type a valid email into any `EmailChipInput` and immediately click Submit without pressing Enter → assert `onBlur` commits the chip cleanly.
     - In Test Mode, verify Dispatch Pickup & Warehouse Arrival emails show Customer TO/CC inside the `"Would Send in LIVE Production"` banner.
     - Open *Confirm Warehouse Arrival* → assert editable **Customer / Store Name** (`[data-testid="receipt-customer-name-input"]`) and **Customer Email To / CC** pre-fill from `customer_pickup` and edits persist downstream.
     - Verify *Dispatch Pickup* (`[data-testid="dispatch-destination-email-input"]`) and *Customer Directory* (`[data-testid="customer-dir-contact-email-input"]`) collect **Site Contact Email (Optional)** (`type="email"`) instead of Phone.
  3. **Simplified Customer Credit Memo & Replacement Modals + Printable 3-Column Forms:**
     - Resolve a Customer RMA as Credit Memo and as Replacement → assert Step 2 pre-fills Customer Name & Emails, hides all photo upload slots and Driver/ID/Plate inputs, and retains `Processed By (Staff Full Name) *`.
     - Open the printable Letter form & PDF → assert Driver/Plate/ID/Contact rows are omitted and the 3-column signature block renders **FINANCE HEAD**, **WAREHOUSE HEAD** (pre-filled with `Processed By` — `Head of Warehouse / Processed By`), and **CUSTOMER / STORE REPRESENTATIVE** (`Received & Acknowledged` / `Signature Over Printed Name & Date`).
  4. **Same RMA Ref When Linking to Supplier RTV + Stream Collision Guards:**
     - Link a Customer RMA to Supplier RTV → assert the created `supplier_outbound` row reuses the exact same `rma_number` and displays `[data-testid="linked-customer-rma-badge"]` (`Linked from Customer RMA: {rma_number}`) in `SupplierClaimsTab` (Desktop & Mobile).
     - Scan the shared RMA QR from Customer Hub vs. Supplier RTV → assert stream-aware routing opens the matching stream row; editing/deleting one stream row does not overwrite or delete the sibling stream row.
  5. **Post-Resolution QR Re-Scan "Link / Forward to Supplier RTV":**
     - On an unresolved Customer RMA (`!currentOutcome.hasDecision`), assert **Link / Forward to Supplier RTV** is hidden.
     - After resolving (Credit Memo, Replacement, Scrap, or Restock), assert `[data-testid="wizard-done-link-supplier-rtv-btn"]` appears on `step === 'done'`, and re-scanning the QR displays `[data-testid="wizard-link-supplier-rtv-btn"]` inside the Current Outcome banner (flipping to `[data-testid="wizard-already-linked-rtv-badge"]` once linked).
  6. **Reset to Pending Removes Supplier RTV Link:**
     - On a linked Customer RMA, assert `Reset to Pending` is enabled in `CustomerHubTab` (`canResetPending` includes `isLinkedToRtv`).
     - Trigger **Reset to Pending** → assert the linked `supplier_outbound` row is deleted/unlinked, `linked_supplier_rtv` & `customer_pickup` metadata are cleared, and the Customer RMA returns cleanly to `Pending`.

---

## ✅ VERIFIED — Batch 2026-12-11B (Catalog Unique Barcode / Multi-Barcode SKU Fix & Display-Only Multiple Suppliers)
- **Status:** ✅ Verified via Playwright (`tests/20-batch-2026-12-12-verification.spec.js`, test 2/4 passed — zero-egress stateful mocks; fixed `_savedProductsCache` invalidation on `'product-created'` and `'products-bulk-deleted'` in `src/services/catalogService.js`)
- **Files Changed:** `src/services/catalogService.js`, `src/utils/rmaHelpers.js`, `src/components/ProductEditModal.jsx`, `src/components/SavedProductsTab.jsx`, `src/components/HowItWorksModal.jsx`, `src/App.jsx`, `api/_lib/lookupHandler.js`, `api/v1/products/index.js`, `api/v1/products/[id].js`, `api/_lib/schemas/products.schema.js`, `api/_lib/openapiRegistry.js`
- **What to Verify with Playwright:**
  1. **Zero `400` / `409` Errors & Unique Barcode (1 Barcode = 1 Row):**
     - Open **Admin → Verified Products Catalog**, click **Add Product**, and enter an existing barcode with a different SKU and Product Name.
     - Assert **Scanner Default Match** checkboxes are removed, and the amber notice states saving will **update that existing row** instead of creating a duplicate.
     - Click **Save Product** → assert zero `400 Bad Request` or `409 Conflict` network errors, and the existing row updates in place without creating a second row for that barcode.
  2. **1 SKU → Multiple Barcodes (Separate Rows):**
     - Click **Add Product**, enter a **new** barcode with an **existing** SKU → assert the indigo `Shared SKU` notice renders.
     - Save and assert a separate row is created for the new barcode, both rows show `Shared (2 Barcodes)` / `Shared SKU (2 Barcodes)` badges (no `Default Match` / `Set as Default Match` controls), and filtering by `Shared SKUs` shows both rows.
     - Delete one barcode row and confirm the sibling barcode row remains intact.
  3. **Display-Only Multiple Suppliers per Item (From Existing Records):**
     - For an item whose barcode or SKU appears under 2+ distinct real suppliers across existing catalog/RMA records (excluding `Pending Assignment` / placeholders), assert all real suppliers render as badges in `SavedProductsTab` (Table View & Grid Cards), are searchable/filterable in the Supplier dropdown, and appear under `All Suppliers Seen in Existing Records` in `ProductEditModal`.
     - Confirm emailing and `Pending Assignment` rules remain completely unchanged.

---

## ✅ VERIFIED — Batch 2026-12-12 (Settings-Managed Signatories, Role Separation & Attached PDF Layout/Overflow)
- **Status:** ✅ Verified via Playwright (`tests/20-batch-2026-12-12-verification.spec.js`, test 3/4 passed — zero-egress stateful mocks & visual JPEG inspection of generated single/multi-page PDFs)
- **Files Changed:** `src/utils/signatorySettings.js`, `src/components/SettingsTab.jsx`, `src/App.jsx`, `src/utils/pickupFormDescriptors.js`, `src/utils/pickupFormPdf.js`, `src/components/SupplierPickupFormModal.jsx`, `src/components/SimpleSupplierRtvWizardModal.jsx`, `src/components/CreditMemosTab.jsx`, `src/components/CreditMemoModal.jsx`, `src/components/CreditMemoVoucherModal.jsx`, `src/components/FinanceCreditMemoTab.jsx`, `src/services/creditMemoService.js`, `src/services/notificationService.js`, `src/utils/exportLedgerXlsx.js`, `api/_lib/ledgerReportEmailHandler.js`, `api/_lib/schemas/rma.schema.js`, `api/_lib/openapiRegistry.js`
- **What to Verify with Playwright:**
  1. **Settings-Managed `Finance Head` & `Warehouse Head` (Strict Live vs. Test Isolation):**
     - Open **Admin → Settings → Email & Recipients** and locate `[data-testid="form-signatories-settings-card"]`.
     - Verify `Finance Head` defaults to `Analiza B. Benoza` and `Warehouse Head` defaults to blank (`""`).
     - In **Test Mode**, edit `Finance Head` and `Warehouse Head` (`[data-testid="settings-finance-head-input"]`, `[data-testid="settings-warehouse-head-input"]`), click **Save Signatories** (`[data-testid="save-signatories-btn"]`), reload, and assert both persist in Test Mode while **Live Mode** signatories remain completely untouched.
  2. **Read-Only Signatories in Operational Modals & Printables:**
     - Open a Customer Credit Memo / Replacement resolution in `SimpleSupplierRtvWizardModal` (Step 2) → assert `[data-testid="wizard-signatories-readonly"]` displays read-only `Finance Head` & `Warehouse Head` with `"Managed in Settings"` badge, completely separate from the editable `Processed By (Staff Full Name) *` field.
     - Open `SupplierPickupFormModal` for a Customer Credit Memo → assert `[data-testid="form-finance-head-readonly"]` and `[data-testid="form-warehouse-head-readonly"]` are read-only `<div>`s (no `<input>` editing for Finance Head / Warehouse Head), `[data-testid="pickup-form-signatories-banner"]` shows `"Signatories managed in Settings"`, and the `WAREHOUSE HEAD` footer reads `Warehouse Head Approval` (zero `"Head of Warehouse / Processed By"` text).
  3. **Clear 3-Role Separation (`Processed By (Staff)` vs. `Warehouse Head` vs. `Finance Head`):**
     - Confirm `Processed By` in the Customer form meta box displays the staff name who processed the RMA, while `WAREHOUSE HEAD` displays the Settings-managed Warehouse Head (or clean blank if unset) and `FINANCE HEAD` displays the Settings-managed Finance Head.
     - Confirm generated Customer lifecycle emails show distinct rows for `Processed By (Staff):`, `Warehouse Head:`, and `Finance Head:`.
  4. **Attached PDF Layout & Automatic Multi-Page / Multi-PDF Overflow:**
     - Generate a Customer Credit Memo PDF in Test Mode (`[TEST MODE RECORD]` badge active) and visually inspect the rendered canvas/PDF → assert **zero overlap** between `COPY 1 OF 2` / `[TEST MODE RECORD]` badges and `CUSTOMER CREDIT MEMO & RETURN VALIDATION FORM`.
     - Generate a consolidated batch PDF with 8+ line items (or long multi-line product names) → assert automatic promotion out of compact dual-copy mode into full-page Letter pagination with `Page X of Y` footers and zero clipped rows/signatures.


---

## ✅ VERIFIED — Batch 2026-12-12B (External Email Delivery Controls & Scheduled Weekly Consolidated Supplier RMA Report)
- **Status:** ✅ Verified via Playwright (`tests/20-batch-2026-12-12-verification.spec.js`, test 4/4 passed — zero-egress stateful mocks)
- **Files Changed:** `src/utils/externalEmailPolicy.js`, `src/utils/weeklySupplierReport.js`, `src/components/ExternalEmailDeliveryCard.jsx`, `src/components/WeeklySupplierReportCard.jsx`, `src/components/SettingsTab.jsx`, `src/services/supplierDirectoryService.js`, `src/services/customerDirectoryService.js`, `src/components/SupplierDirectoryModal.jsx`, `src/components/CustomerDirectoryModal.jsx`, `src/services/notificationService.js`, `src/services/inviteService.js`, `api/send-email.js`, `api/_lib/dailyFollowUpHandler.js`, `api/_lib/weeklySupplierReportHandler.js`, `.github/workflows/rma-scheduler.yml`, `api/_lib/schemas/rma.schema.js`, `api/_lib/openapiRegistry.js`
- **What to Verify with Playwright:**
  1. **Global External Supplier & Customer Email Toggles (Live vs. Test Isolation):**
     - Open **Admin → Settings → Email & Recipients** and locate `[data-testid="external-email-controls-card"]`.
     - Verify both **Enable External Supplier Emails** (`[data-testid="toggle-external-supplier-emails"]`) and **Enable External Customer Emails** (`[data-testid="toggle-external-customer-emails"]`) default to **OFF (`Suppressed — Internal Only`)**.
     - Switch scope to **Test Mode** (`[data-testid="ext-email-scope-test"]`), toggle **Enable External Supplier Emails** ON, reload, and assert it persists in Test Mode while **Live Mode** (`[data-testid="ext-email-scope-live"]`) remains OFF.
  2. **Per-Supplier & Per-Customer Directory Toggles:**
     - Open **Supplier Directory** (`SupplierDirectoryModal`) and **Customer Directory** (`CustomerDirectoryModal`) in Test Mode.
     - Assert `[data-testid="supplier-dir-global-off-banner"]` / `[data-testid="customer-dir-global-off-banner"]` renders whenever the corresponding global switch is OFF.
     - Add/edit a contact with `[data-testid="supplier-dir-email-enabled-toggle"]` / `[data-testid="customer-dir-email-enabled-toggle"]` and verify one-click inline toggle (`[data-testid="supplier-row-email-toggle-..."]`, `[data-testid="customer-row-email-toggle-..."]`) switches between `Enabled` and `Suppressed` and persists across reload.
  3. **Suppressed-Recipient Enforcement & Email Body Banner:**
     - With External Supplier or External Customer Emails disabled (globally or per contact), trigger a Test Mode email (e.g., Customer Dispatch Pickup or Weekly Consolidated Supplier Report Dry-Run/Send).
     - Assert actual SMTP `deliveredTo` / `deliveredCc` strictly excludes the suppressed external address while internal/sandbox recipients still receive delivery, and the email HTML body renders **`Intended External Recipients (Not Sent — External Supplier/Customer Emails Disabled)`** listing the suppressed addresses.
  4. **Weekly Consolidated Supplier RMA Report (Schedule Persistence, Dry-Run Preview & Test Mode Send):**
     - Open **Admin → Settings → Schedules** and locate `[data-testid="weekly-supplier-report-card"]`.
     - Verify defaults: **Tuesday** (`[data-testid="weekly-supplier-report-day-select"]`), **13:00 (1:00 PM PHT)** (`[data-testid="weekly-supplier-report-time-input"]`), **Rolling Days — Past 7 Days** (`[data-testid="weekly-supplier-report-range-mode"]`).
     - Edit day/time/range, click **Save Schedule** (`[data-testid="save-weekly-supplier-report-btn"]`), reload, and assert persistence.
     - In **Test Mode**, click **Preview (Dry Run)** (`[data-testid="preview-weekly-supplier-report-btn"]`) and verify `[data-testid="weekly-supplier-report-preview-panel"]` renders grouped suppliers, Section A/B/C counts (Auto-Scrapped items shown in Section C as still physically held at the warehouse; Manually Scrapped items shown in Section B as no longer available for pickup), suppression banner when OFF, and HTML preview iframe.
     - Click **Send Test Consolidated Report Now** (`[data-testid="send-test-weekly-supplier-report-btn"]`) and assert safe Test Mode dispatch with `.xlsx` attachment and zero emails sent to live suppliers.

---

## ✅ VERIFIED — Batch 2026-12-12C (Multi-Supplier Display Polish & Barcode/SKU Versioning + Old/New Barcode Linking)
- **Status:** ✅ Verified via Playwright (`tests/19-product-versioning-and-suppliers.spec.js` — 3/3 passed) & Unit Tests (`tests/unit/productVersioning.test.mjs` — 5/5 passed)
- **Files Changed:** `migrate_product_versioning_and_barcode_linking.sql`, `src/utils/productVersioning.js`, `api/_lib/productVersioning.js`, `src/services/catalogService.js`, `api/_lib/lookupHandler.js`, `api/v1/products/index.js`, `api/v1/products/[id].js`, `api/_lib/schemas/products.schema.js`, `src/components/SavedProductsTab.jsx`, `src/components/ProductEditModal.jsx`, `src/components/HowItWorksModal.jsx`, `src/App.jsx`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`
- **What to Verify with Playwright:**
  1. **Multi-Supplier Display Only (Zero Logic Changes):**
     - Open **Admin → Verified Products Catalog** in both **Rows List (Table)** and **Grid Cards** views.
     - Assert single-supplier products render `[data-testid="product-suppliers-single"]` with a clean neutral single-vendor chip, while multi-supplier products render `[data-testid="product-suppliers-multi"]` showing an explicit `N Suppliers` badge, highlighted Primary supplier (`[data-testid="product-supplier-primary"]`), and additional supplier pill(s) (`[data-testid="product-supplier-additional"]`) with `+N more` expand/collapse when > 2 additional suppliers exist.
     - Confirm supplier filtering, search, emailing, and `Pending Assignment` rules remain unchanged.
  2. **Case A — Same Barcode, Changed SKU / Price / Description (Same-Row History & Default Selection):**
     - Edit an existing saved product's SKU, Product Name, and Price with **"Save as new version & set as Default"** selected (`[data-testid="product-versioning-section"]`) and an optional change note (`[data-testid="product-version-label-input"]`).
     - Assert the barcode stays on **one single row** (no duplicate row) and displays `[data-testid="product-versions-badge"]` (`Default • 2 Versions`).
     - Click `[data-testid="product-versions-badge"]` to open `[data-testid="barcode-versions-modal"]`, assert both old and new versions are listed, and click **`Set as Default`** (`[data-testid="version-set-default-btn"]`) on the older version.
     - Verify the row's displayed SKU/Name/Price immediately switches to the newly selected Default version, and verify scanning/looking up that barcode on the intake form (`GET /api/v1/products/lookup?barcode=...`) automatically prefills using the currently selected Default version.
  3. **Case B — Changed Barcode, Same SKU / Info (Separate Rows + Old/New Barcode Linking):**
     - Click **Add Product**, enter a **new barcode** with an **existing SKU**, verify the **Shared SKU (Barcode Transition)** panel pre-selects `New / Current Barcode` (`[data-testid="product-barcode-role-select"]`) replacing the existing sibling barcode (`[data-testid="product-replaces-barcode-select"]`), and save.
     - Assert a separate row is created for the new barcode, the new row displays `[data-testid="barcode-role-new"]` (`New Barcode` + `← Old: <oldBarcode>`), and the old row displays `[data-testid="barcode-role-old"]` (`Old Barcode` + `→ New: <newBarcode>`).
     - Scan the old barcode on the intake form and assert it still auto-fills cleanly while displaying the non-blocking `[data-testid="scanner-old-barcode-notice"]` pill.


---

## ✅ VERIFIED — Batch 2026-12-15 (Consolidated Supplier Reports: 2-Group Classification Fix, 2-Tab `.xlsx` with `SN` & Expiry/Driver/Pickup Columns, Missing Price Warnings & UX Audit)
- **Status:** ✅ Verified via Playwright (`tests/21-supplier-reports-two-group-verification.spec.js` — 2/2 passed Desktop & Mobile + live ExcelJS `.xlsx` check) & Unit Tests (`tests/unit/weeklySupplierReport.test.mjs` — 9/9 passed); `npm run build` passed
- **Files Changed:** `src/utils/rmaHelpers.js`, `src/utils/exportXlsx.js`, `src/utils/weeklySupplierReport.js`, `src/components/SupplierReportsTab.jsx`, `api/_lib/weeklySupplierReportHandler.js`, `tests/unit/weeklySupplierReport.test.mjs`, `docs/EXCEL_REPORTS_COLUMN_GUIDE.md`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`
- **What to Verify with Playwright:**
  1. **Accurate 2-Group Classification (Not Picked Up vs. Already Picked Up):**
     - Open **Admin → Supplier RTV → Supplier Reports** and inspect a supplier with picked-up Debit Claims / Replacements (e.g., *Suy Sing Commercial Corp*).
     - Assert picked-up `Debit Claim` items are counted under **`picked up`** (and rendered in **Group 2: `2. ALREADY PICKED UP — Resolved & Claimed`** inside Report Preview), NEVER under `Not Picked Up` (`Completed/Resolved: 0` bug fixed).
     - Assert raw intake `disposition` scrap text does NOT misclassify active unpicked items as manually scrapped.
  2. **Missing Price (`₱0.00`) Warnings Across Admin Table, Preview Modal & Email HTML:**
     - Assert `[data-testid="supplier-filter-missing_price"]` (`Missing Prices`) filter pill appears with live count and filters to suppliers with unpriced items.
     - Assert supplier rows with `₱0.00` items show `[data-testid="supplier-row-unpriced-badge"]` (`N unpriced`) on both Desktop and Mobile.
     - Open **Report Preview** on a supplier with unpriced items and assert `[data-testid="preview-unpriced-warning-badge"]` renders in the modal header strip, the email HTML displays the **`Price Notice:`** warning banner, and unpriced rows show **`Price Pending (₱0.00)`**.
  3. **Visual UX Fixes (Desktop `1440×900` & Mobile `390×844`):**
     - Assert `Weekly Schedule & Default Report Scope` is collapsed by default so the Supplier Reports table is visible immediately.
     - Open **Report Preview** on Desktop and Mobile → assert the `<iframe sandbox="allow-same-origin">` auto-sizes to full email height (no nested 520px double scrollbar), the `.xlsx` attachment filename wraps cleanly (`break-all`, zero horizontal overflow on 390px Mobile), and the 2-card KPI strip stacks cleanly without clipping.
  4. **2-Tab `.xlsx` Workbook Download (`Not Picked Up` & `Already Picked Up`):**
     - Click `.xlsx` download on a supplier row and verify the downloaded workbook contains 2 worksheets (`Not Picked Up` and `Already Picked Up`), both starting with Column A = `SN` (`1, 2, 3...`), `Expiration Date`, `Price Status`, and Tab 2 containing dedicated `Driver Name` and `Pickup Date & Time` columns.

---

## ✅ VERIFIED — Batch 2026-12-15B (Clone Live Records to Test Mode Sandbox, Zero-Email Leak Defense & UX Audit Fixes)
- **Status:** ✅ Verified via Playwright (`tests/26-clone-live-to-test-mode.spec.js` — 3/3 passed Desktop `1440×900` & Mobile `390×844` + role gating) & Unit Tests (`tests/unit/cloneToTestMode.test.mjs` — 7/7 passed); `npm run build` passed
- **Files Changed:** `src/utils/cloneToTestMode.js`, `src/services/cloneToTestModeService.js`, `src/components/CloneFromLiveModal.jsx`, `src/App.jsx`, `src/components/CustomerHubTab.jsx`, `src/components/SupplierClaimsTab.jsx`, `src/components/CreditMemosTab.jsx`, `src/components/DebitClaimsTab.jsx`, `src/components/ReplacementsLedgerTab.jsx`, `src/components/TestModeSandboxTab.jsx`, `src/services/creditMemoService.js`, `src/services/supplierClaimService.js`, `src/services/replacementLedgerService.js`, `src/utils/rmaHelpers.js`, `api/send-email.js`, `api/_lib/rmaApiSerializer.js`, `api/_lib/dailyFollowUpHandler.js`
- **What to Verify with Playwright:**
  1. **Live Mode Row `⋯ More` Menu & Role Gating:**
     - As `super_admin`, verify `Clone to Test Mode` appears inside the `⋯` (`More actions`) dropdown menu across `CustomerHubTab`, `SupplierClaimsTab`, `CreditMemosTab`, `DebitClaimsTab`, and `ReplacementsLedgerTab` without crowding Live action buttons.
     - As `inventory_staff`, assert `Clone to Test Mode` is hidden (`0` matches) in Live row menus.
  2. **Non-Mutating Deep Clone, Zero-Email Scrubbing & Server-Side `-TEST-` Auto-Escalation:**
     - Clone a Live Customer RMA (`RMA-2026-0101-LIVE`) → assert Live row remains `is_test: falsy` and untouched, cloned row receives `RMA-TEST-...`, `is_test: true`, and zero live customer/supplier/AE email addresses leak into the cloned payload or nested metadata.
     - Verify `api/send-email.js` auto-escalates any `-TEST-` / `[TEST_MODE]` reference to Sandbox isolation and `api/_lib/dailyFollowUpHandler.js` excludes both Live Supplier and Live Customer Directory emails during Test Mode runs.
  3. **Duplicate-Clone Guard & `Import from Live` Modal (Desktop `1440×900` & Mobile `390×844`):**
     - Re-clicking `Clone to Test Mode` on an already-cloned Live row opens `[data-testid="clone-duplicate-confirm-modal"]` with plain email-safety assurance (*"Test Mode only — real suppliers and customers will not be emailed"*), `Open Existing Test Copy`, `Clone Another Copy`, `Cancel`, and `Escape` close.
     - Inside `TestModeSandboxTab`, click `[data-testid="sandbox-import-from-live-btn"]` (`Import from Live`), switch across all 5 categories, clone a record, and confirm on Mobile (`390×844`) zero horizontal overflow and that the `Done` button is immediately clickable (never blocked by the floating toast).
  4. **Sandbox Immediate Display & `Linked from Live` Badge Parity (Desktop & Mobile):**
     - Assert the cloned record renders immediately in `TestModeSandboxTab` with `[data-testid="linked-from-live-badge"]` (`Linked from Live: <sourceRef>`) on both Desktop table rows and Mobile card views without mid-ID line breaks.

---

## ✅ VERIFIED — Batch 2026-12-17D (Public Portal Email-Only Contact, Latest-Delivery Supplier Auto-Assignment & Egress-Safe Scoped Report Loading)
- **Status:** ✅ Verified via Playwright (`tests/31-receiving-api-supplier-lookup.spec.js` & `tests/32-email-contact-latest-supplier-and-scoped-counts.spec.js` — 3/3 passed, zero live Supabase egress), Unit Tests (`tests/unit/receivingApiLookup.test.mjs` — 4/4 passed; `tests/unit/scopedReportsAndEmailContact.test.mjs` — 4/4 passed), `npm run lint:undef` (0 errors), and `npm run build`
- **Files Changed:** `src/App.jsx`, `src/services/catalogService.js`, `src/utils/reportScopeHelpers.js`, `src/utils/receivingLookupHelpers.js`, `src/services/receivingLookupService.js`, `src/components/QuickRMAActionModal.jsx`, `api/_lib/openapiRegistry.js`, `tests/unit/receivingApiLookup.test.mjs`, `tests/unit/scopedReportsAndEmailContact.test.mjs`, `tests/31-receiving-api-supplier-lookup.spec.js`, `tests/32-email-contact-latest-supplier-and-scoped-counts.spec.js`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`
- **What Was Verified with Playwright:**
  1. **Public Portal Email-Only Contact & `Mail` Icon:**
     - Stale phone numbers cached in `localStorage.rma_reporter_contact` are automatically cleared on load.
     - `[data-testid="public-reporter-email-input"]` renders with `type="email"`, `"Email Address *"` placeholder, and `lucide-mail` icon (zero `lucide-phone` icon).
     - Entering a phone number shows `[data-testid="public-reporter-email-error"]` and does not persist to `localStorage`; entering a valid email clears the error and persists.
  2. **Deterministic Latest-Delivery Supplier Auto-Assignment (`latest_multi`):**
     - Multi-supplier receiving lookups deterministically select the supplier with the most recent `delivered_at` (with alphabetical tie-break) and render `Latest Delivery (1 of N receiving suppliers)` in `QuickRMAActionModal` while keeping the multi-supplier switcher dropdown editable.
  3. **Egress-Safe Scoped Report Queries & Stable `Supplier RTVs` Count:**
     - Seeded 287 reports (167 Live Supplier RTVs + 20 Live Customer Inbound + 60 Test Mode + 40 Archive/Trash > 200 window): routine Live Admin load fetches ONLY `scope='live_active'` rows plus zero-byte `HEAD` counts (`archive_trash: 40`, `test_active: 60`), keeping `[data-testid="kpi-supplier-rtvs-count"]` at exact `167` with zero `GET` requests for Test Mode or Archive/Trash until those tabs are clicked.

---

## ⏳ PENDING — Batch 2026-12-18 (Atomic Cross-Device RMA Numbering, Flexible Reporter Contact & Custom Domain Fallbacks)
- **Status:** Unit tests (`tests/unit/atomicRmaSequenceAndContact.test.mjs` — 6/6 passed + regression suites 20/20 passed), `npm run lint:undef` (0 errors), and `npm run build` passed; pending Playwright E2E pass
- **Files Changed:** `migrate_atomic_rma_sequence.sql`, `src/utils/rmaSequenceHelpers.js`, `src/services/catalogService.js`, `src/services/cloneToTestModeService.js`, `src/components/QuickRMAActionModal.jsx`, `src/App.jsx`, `api/v1/rma/index.js`, `src/components/CustomerRMAInvitesModal.jsx`, `src/components/TestModeSandboxTab.jsx`, `src/services/inviteService.js`, `src/services/notificationService.js`, `src/services/pinRequestService.js`, `src/utils/qrDownload.js`, `src/components/PortalAccessKeysModal.jsx`, `src/components/PortalAccessQRModal.jsx`, `api/_lib/schemas/rma.schema.js`, `api/_lib/openapiRegistry.js`, `tests/unit/atomicRmaSequenceAndContact.test.mjs`, `tests/unit/resendInitialRmaEmail.test.mjs`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `GOOGLE_AI_STUDIO_CONTEXT.md`
- **What to Verify with Playwright:**
  1. **Atomic Cross-Device RMA Numbering (`get_next_rma_sequence` RPC + Offline Fallback):**
     - Intercept `POST /rest/v1/rpc/get_next_rma_sequence` returning `269` for `{ p_year: 2026, p_is_test: false }` on a fresh incognito viewport (empty `localStorage`) and submit a Live Mode RMA → assert the generated QR card & insert payload use `RMA-2026-00269-XXXXX` (never restarting at `00001`).
     - Verify Test Mode calls `{ p_year: 2026, p_is_test: true }` and formats `RMA-TEST-2026-NNNNN-XXXXX` with complete Live/Test isolation.
     - Simulate offline/500 RPC response → assert submission degrades gracefully to local counter fallback without blocking the operator.
  2. **Flexible Reporter Contact Info (Unrestricted Input + Safe Email Dispatch):**
     - On Public Intake, assert `[data-testid="public-reporter-email-input"]` uses `type="text"` with placeholder `"Email Address *"`.
     - Enter a phone number (`09171234567`) or free text (`Warehouse Guard Desk`) → assert **zero** red invalid border, **zero** `[data-testid="public-reporter-email-error"]`, value persists to `localStorage.rma_reporter_contact`, and submission succeeds without errors.
     - Intercept `/api/send-email` → assert non-email `reporter_contact` never leaks into `to` or `cc` email arrays.
  3. **Custom Domain Fallback URLs (`https://rma.pingconmarketing.com`):**
     - Open **Admin → Test Mode Sandbox** and **API Docs (`/docs`)** → assert all `curl` examples reference `https://rma.pingconmarketing.com` (zero `rma-portal-pingconmarketing.vercel.app` or `rma-portal-v2.vercel.app` references).

---

## ⏳ PENDING — Batch 2026-12-18B (Multi-RMA Support in Confirm Warehouse Arrival — Zero-Egress Picker & Multi-Customer Safety)
- **Status:** Visually verified via targeted `ux-audit` (Desktop `1440×900` & Mobile `390×844` — 0 extra `rma_reports` GET requests, 0 horizontal overflow, 0 nested vertical scrollbars) and `npm run build` passed; pending Playwright E2E regression pass
- **Files Changed:** `src/components/CustomerWarehouseReceiptModal.jsx`, `src/components/CustomerHubTab.jsx`, `src/App.jsx`, `src/services/catalogService.js`, `src/services/notificationService.js`, `docs/PLAYWRIGHT_VERIFICATION_QUEUE.md`, `docs/MANUAL_QA_TESTING_CHECKLIST.md`, `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, `GOOGLE_AI_STUDIO_CONTEXT.md`
- **What to Verify with Playwright:**
  1. **Zero-Egress Inline `Add RMA` Picker (`[data-testid="receipt-add-rma-btn"]`):**
     - Open **Confirm Warehouse Arrival** on a single `pickup_dispatched` / `partial_received` Customer Hub RMA in Live or Test Mode.
     - Click `[data-testid="receipt-add-rma-btn"]` (`Add RMA`), verify `[data-testid="receipt-add-rma-picker"]` opens with **0 additional Supabase `GET /rest/v1/rma_reports` requests** (strictly reuses already-loaded `availableReports` from `CustomerHubTab` / `App`).
     - Verify only same-mode (`isTestMode`) non-trashed Customer Hub RMAs in `in_transit_or_incomplete` stage appear, and search (`[data-testid="receipt-add-rma-search"]`) filters by RMA #, customer/store branch, product name, SKU, barcode, or batch.
  2. **Dynamic Per-RMA State, Shortage Handling & Remove Control:**
     - Add 1+ eligible RMAs (`[data-testid="receipt-add-rma-item-<id>"]`) → assert per-RMA `Actual Received` (`[data-testid="received-qty-<rma>"]`), `Completeness` badge, `✓ Mark All Expected`, and `Reorder Status` (`[data-testid="receipt-reorder-<rma>"]`) update cleanly without resetting already-edited rows.
     - Assert `[data-testid="receipt-remove-rma-<rma>"]` renders ONLY when `> 1` RMA is selected and disappears when removed back to 1 RMA.
  3. **Multi-Customer Notification Isolation & Shared Photos:**
     - Adding an RMA from a **different** customer displays `[data-testid="receipt-multi-customer-badge"]` (`N Customers`) in the header, hides the single-customer editable inputs, and renders `[data-testid="receipt-multi-customer-summary"]` listing each customer's own saved recipients.
     - Submitting confirms all selected RMAs with shared warehouse photos (`warehouse_received_photos`), preserves per-report customer contact metadata (`preservePerReportContact: true`), and dispatches strictly scoped per-customer arrival emails/SMS via `sendCustomerWarehouseArrivalEmailsByStop` with zero cross-customer phone/email leakage.
  4. **Desktop (`1440×900`) & Mobile (`390×844`) UX Containment:**
     - Assert single scrollable modal body (zero nested vertical scrollbars inside `[data-testid="customer-warehouse-receipt-modal"]`), zero horizontal overflow, and full non-truncated product names, SKUs, and store branches on both Desktop table and Mobile stacked cards (`[data-testid="receipt-mobile-cards"]`).
