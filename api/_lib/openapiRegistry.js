import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { registerHealthRoutes } from './schemas/health.schema.js';
import { registerRMARoutes } from './schemas/rma.schema.js';
import { registerProductRoutes } from './schemas/products.schema.js';
import { registerCreditMemoRoutes } from './schemas/creditMemos.schema.js';
import { registerApiKeyRoutes } from './schemas/apiKeys.schema.js';

/**
 * Builds the Code-First OpenAPI 3.1 Specification dynamically.
 * Whenever routes or Zod schemas are edited/added/removed in code,
 * this registry regenerates the full OpenAPI document automatically.
 */
export function generateCodeFirstOpenApiSpec() {
  const registry = new OpenAPIRegistry();

  // 1. Register Global Security Schemes
  registry.registerComponent('securitySchemes', 'ApiKeyHeader', {
    type: 'apiKey',
    in: 'header',
    name: 'x-api-key',
    description: 'Pass secret key via x-api-key header'
  });

  registry.registerComponent('securitySchemes', 'BearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'API-Key',
    description: 'Pass secret key via Authorization: Bearer <key>'
  });

  // 2. Register all Route Schemas (Code-First)
  registerHealthRoutes(registry);
  registerRMARoutes(registry);
  registerProductRoutes(registry);
  registerCreditMemoRoutes(registry);
  registerApiKeyRoutes(registry);

  // 3. Generate OpenAPI 3.1 Document
  const generator = new OpenApiGeneratorV31(registry.definitions);

  return generator.generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'Wholesale RMA Multi-System REST API',
      version: '1.0.0',
      description: `
**Code-First & Schema-Driven REST API** for Wholesale RMA Portal v2.
Built with Zod & \`@asteasolutions/zod-to-openapi\`.

### 4 Authenticated Client Systems:
- **Primary System (Mine)**
- **Jarmen**
- **Jelo**
- **Arlito**

### Authentication:
Pass your secret API key in all requests:
- \`x-api-key: sk_live_rma_...\`
- Or \`Authorization: Bearer sk_live_rma_...\`

### 🧪 Coworker Simulation & Test Mode vs Live Mode:
- **🟢 Live Production Mode**:
  Requests made with live keys (\`sk_live_...\`) or without test flags operate directly on production books. Live returns appear in **Customer RMA Hub** or **Supplier Hub**.
- **🧪 Test Mode Sandbox (Safe Isolation)**:
  Coworkers can simulate inventory restocks, supplier re-orders, driver pickups, and consolidated credit memos safely without touching live financial ledgers or triggering live customer/boss emails or SMS. Test Mode emails honor customizable Admin-only per-email recipient profiles (\`rma_settings.test_email_recipients\` & \`rma_settings.test_email_recipients_by_type\`, defaulting to Sandbox \`mgan@pingconmarketing.com\`, **never exposed on public \`/\`**) with \`[TEST] \` as the very first subject word, Test Mode Semaphore SMS (\`POST /api/send-email?action=send-sms\`, Standard 1-credit tier <= 160 chars) strictly dry-runs at 0 credits when \`rma_settings.test_sandbox_phone\` is blank or routes exclusively to the configured sandbox phone with \`[TEST] \` prefix, and Test Mode \`.xlsx\` reply ingestion enforces \`RMA-TEST-...\` strict Test-to-Test isolation:
  1. **Query Param**: Add \`?test_mode=true\` (e.g. \`GET /api/v1/rma?test_mode=true\`)
  2. **HTTP Header**: Pass \`x-test-mode: true\`
  3. **POST Payload**: Include \`"is_test": true\`
  4. **API Keys**: Test keys prefixed with \`sk_test_...\` automatically route to the Test Sandbox.
- **📅 Unambiguous ISO Date Standard**:
  All portal views, emails, US Letter B&W printables, and \`.xlsx\` Matrix exports use unambiguous \`YYYY-MM-DD\` and \`YYYY-MM-DD HH:mm\` (Asia/Manila) formatting.
- **🚀 Simulating Connections via Scalar Documentation (/docs)**:
  1. Click **"Authorize"** in the top right and paste your API key (\`sk_test_...\` or \`sk_live_...\`).
  2. Select an endpoint (e.g. \`GET /api/v1/rma\` or \`POST /api/v1/rma\`).
  3. Set \`test_mode\` to \`true\` in query parameters.
  4. Click **"Send Request"** to execute real HTTP queries directly against the Vercel backend.

### 📄 Standard Commercial Documents (SI, DR, PO):
All endpoints support and return standardized commercial logistics references:
- \`si_number\`: Sales Invoice Number
- \`dr_number\`: Delivery Receipt Number
- \`po_number\`: Purchase Order Number

### 📦 4-Pillar Operations & Coworker Inventory Integration Guide:

#### 1. 🟢 Ready to Restock Queue (?queue=restock):
If you are syncing returned goods back into your warehouse inventory:
1. **Query Pending Restock Items**:
   Send \`GET /api/v1/rma?queue=restock\`
   Retrieves all items that warehouse inspection approved for restocking with quantities and bin locations.
2. **Update Inventory & Acknowledge**:
   Once added to your ERP stock, send \`PATCH /api/v1/rma/{id}\` with body:
   \`\`\`json
   {
     "status": "resolved",
     "workflow_resolution": "restocked",
     "disposition": "2- Restock to Inventory",
     "warehouse_location": "RACK-03-BIN-A",
     "notes": "Added to inventory counts in ERP"
   }
   \`\`\`
   *(Passing \`"status": "restocked"\` is also supported and automatically resolved safely without Supabase constraint errors).*
   This marks the ticket as **6- Restocked** so it won't be double-counted.

#### 2. 🔄 Supplier Re-Order Queue (?queue=reorder & Independent Reorder Status):
If you need to track or update supplier replacement Purchase Orders independently of an RMA's 4-Choice Outcome and 10-day pickup SLA:
1. **Query Pending Re-Order Items**:
   Send \`GET /api/v1/rma?queue=reorder\` (or filter with \`?reorder_status=pending\`).
   Retrieves items awaiting replacement PO with \`reorder_status: "pending"\` and \`needs_reorder: true\`.
2. **Mark Replacement PO Placed (Without Scrapping or Closing the RMA)**:
   Send \`PATCH /api/v1/rma/{id}\` with:
   \`\`\`json
   {
     "reorder_status": "reordered",
     "po_number": "PO-2026-9901",
     "reorder_notes": "Replacement supplier PO #PO-2026-9901 placed."
   }
   \`\`\`
   *(Passing \`"status": "reordered"\` is also accepted for backwards compatibility and strictly sets \`reorder_status: "reordered"\` without marking the RMA as **Scrapped** or closing its 10-day SLA).*

#### 3. 🚫 No Re-Order / Write-Off Queue (?queue=scrap_no_reorder):
If you need to audit items marked for disposal without placing a replacement supplier purchase order:
1. **Query Write-Off Items**:
   Send \`GET /api/v1/rma?queue=scrap_no_reorder\`
   Retrieves all items where \`needs_reorder: false\`.
2. **Confirm Scrap & Acknowledge**:
   Send \`PATCH /api/v1/rma/{id}\` with \`workflow_resolution: "scrapped_no_reorder"\`.
   This marks the ticket as **7- Scrapped / Written Off**.

#### 3. 🟣 Vendor Recovery / Outbound RTV Queue (?queue=rtv_debit):
Send \`GET /api/v1/rma?queue=rtv_debit\` to retrieve merchandise queued for return to vendor recovery claims (including single & multi-RMA consolidated \`RTV-\` / \`RTV-TEST-\` claims and \`picked_up\` driver handovers).

#### 4. 🟡 Legacy Hold / Quarantine Query Filter (?queue=quarantine):
Retained for backwards-compatible REST API clients only; the streamlined portal UI routes returns directly through the **4-Choice Outcome & 5-Photo Driver Pickup Wizard** (Debit Claim, Replacement / Exchange, Scrap, or Good Stock Restock).

#### 5. Dual Logistics Streams, Strictly Single-Item RMAs & Multi-RMA Consolidation:
- **1 RMA = 1 Product Line Item = 1 Unique QR**: Multi-item Batch RMAs (\`is_parent\`, \`items[]\` manifests, \`rma_items\`) have been permanently removed across the Public Portal, Admin Hubs, Excel exports, Emailing, IMAP Sync, and REST API. Every returned product receives its own standalone RMA number and QR sticker. Single-item partial quantity splits (\`-B\`, \`-C\`) and **Consolidated Multi-RMA Supplier Pickup Forms (\`RTV-...\` / \`BUF-...\`)** remain fully supported.
- **\`rma_type: "customer_inbound"\`**: Customer / branch store returns awaiting 4-Choice disposition, restock, or single/consolidated Credit Memo issuance (collects \`store_branch\`).
- **\`rma_type: "supplier_outbound"\`**: Defective merchandise routed for outbound Return to Vendor (RTV) recovery, 5-photo driver pickup verification with US Letter B&W PDF forms, and shared multi-RMA consolidated \`RTV-\` claims (**\`store_branch\` is completely omitted and saved as \`null\`** across submission UI, Quick Actions, \`RmaEmailEditorView\`, New RMA/lifecycle emails, and Supplier Claims \`.xlsx\`).
- **Clean Single-Item Views (\`?view=flat\` vs \`?view=po_items\`)**:
  - \`GET /api/v1/rma\` defaults to **\`view=flat\`** (1 flat record per standalone RMA with \`po_number\`, \`si_number\`, \`dr_number\`, \`sku\`, \`barcode\`, \`quantity\`, \`price\`, \`price_with_vat\`, \`is_split_child\`).
  - \`POST /api/v1/rma\` creates 1 standalone RMA per call; passing \`items.length > 1\` returns \`400 BATCH_RMA_REMOVED\`.
  - **⚡ Lightweight PO-Deduction View (\`GET /api/v1/rma?view=po_items\` or \`?view=compact\`)**:
    Designed for external PO / Inventory deduction systems. Returns a flat, minimal list of live returned items (**excludes Test Sandbox \`RMA-TEST-...\` and trashed/archived records by default**, zero bloat—no \`audit_trail\`, \`ai_document_metadata\`, photo URLs, or \`follow_up\` schedules).
    \`\`\`json
    {
      "success": true,
      "client": "Jarmen",
      "view": "po_items",
      "queue": null,
      "total": 1,
      "limit": 50,
      "offset": 0,
      "data": [
        {
          "rma_number": "RMA-2026-0042",
          "item_id": 1024,
          "line_ref": 1,
          "item_key": "RMA-2026-0042::4800016644833::0",
          "reported_at": "2026-12-01T06:30:00.000Z",
          "hub": "supplier_outbound",
          "status": "picked_up",
          "disposition": "Return to Vendor (RTV)",
          "sku": "OISHI-PC-90G",
          "barcode": "4800016644833",
          "product_name": "Oishi Prawn Crackers 90g",
          "quantity": 5,
          "unit_name": "case",
          "pieces_per_case": 24,
          "total_pieces": 120,
          "unit_price": 420.5,
          "po_number": "PO-2026-99120",
          "si_number": "SI-2026-8819",
          "dr_number": "DR-44120",
          "supplier_name": "Liwayway Marketing Corp",
          "batch_lot_number": "LOT-26B",
          "expiry_date": "2027-03-15",
          "reason": "1- Damaged Box / Damaged Packaging",
          "is_picked_up": true,
          "is_restocked": false,
          "is_scrapped": false,
          "reorder_status": "pending",
          "reorder_po_number": null
        }
      ]
    }
    \`\`\`
- **Dual-Stream 4-Choice Outcome & Multi-Photo Pickup Forms**:
  - **Customer Hub (\`customer_inbound\`)**: \`customer_credit\` (*Customer Credit Memo / Return Handover*), \`customer_exchange\` (*Customer Buffer Replacement / Good Stock Exchange*), \`scrap\` (*Throw Away / Dispose*), \`restock_good\` (*Put Back on Good Shelf*). Renders plain black-and-white US Letter (\`8.5in x 11in\`) \`CUSTOMER CREDIT MEMO / RETURN HANDOVER FORM\` and \`CUSTOMER BUFFER REPLACEMENT & HANDOVER FORM\`.
  - **Supplier RTV (\`supplier_outbound\`)**: \`supplier_credit\` (*Debit Claim*), \`supplier_exchange\` (*Replacement / Exchange*), \`scrap\`, \`restock_good\`. Renders \`SUPPLIER DEBIT CLAIM & PICKUP VALIDATION FORM\` and \`SUPPLIER REPLACEMENT / EXCHANGE & PICKUP FORM\`.
  - **Custom Multi-Copy B&W Printables**: Both \`SupplierPickupFormModal\` and \`CreditMemoVoucherModal\` support separated full pages vs combined dual-copy cut sheets and customizable \`ourCopyCount\` + \`counterpartyCopyCount\` (e.g., \`2 Ours + 2 Customer = 4 copies\`).
  - **Driver Pickup Multi-Photos & OCR**: Supports \`string[]\` arrays up to **10 photos per slot (50 max across 5 categories)** (\`driver_license_front\`, \`driver_license_back\`, \`truck_plate\`, \`driver_handover\`, \`pickup_items\`), accepts any valid **Philippine Gov't / Legal ID**, runs Truck Plate OCR via \`POST /api/upload-photo?action=inspect-plate\`, requires manual \`processed_by\` entry, and sends \`pickup_debit_claim\` emails with item \`explanation\` included and \`Store / Branch\` + \`Warehouse Location\` omitted.
- **Unified Printable QR Card & Multi-RMA Sheet Studio (\`ReturnQRModal.jsx\`)**: Single centered source of truth rendered inside \`#rma-qr-batch-sheet-root\` and printed strictly via isolated \`iframe.srcdoc\` (\`printIsolatedElement\`, never main-window \`window.print()\`) for \`Save QR (PNG)\` and \`Print QR\` showing **Quantity & Unit** cleanly with **no Supplier Name**, plus US Letter default 1-page / multi-page consolidated multi-RMA packing, independent per-QR mm/scale sizing, and Public Portal / QR Studio **\`Add More RMA QRs\`** (\`➕ Add More RMA QRs to Sheet\` + \`Add Recent Session QRs\`) so multiple separate single-item RMAs can still be printed together on one paper sheet.
- **Relocated Customer RMA Hub Architecture**: \`Credit Memos Ledger\` operates directly as an integrated sub-tab inside \`Customer RMA Hub\` (in both Live Mode and Test Mode Sandbox).
- **Email-Bound RMA Editor (\`/api/v1/rma-email-edit\`)**: Scoped Google Identity Lock endpoint allowing all authorized **To + CC recipients** (\`No Expiry • Revocable by Admin\`, routed cleanly without extra Vercel functions) to update supplier, product/SKU, pricing, expiry (\`YYYY-MM-DD\`), and SI/DR/PO documents.
- **Per-Email Recipient Profiles, 4-Step 10-Day Pickup Follow-Up & Editable Schedules (\`/api/send-email?action=daily-matrix\`, \`?action=daily-followup\`)**:
  - Supports Admin-only customizable per-type **To** and **CC** lists under \`rma_settings.email_recipients_by_type\` (Live) & \`rma_settings.test_email_recipients_by_type\` (Test Sandbox — **never exposed on public \`/\`**), editable \`rma_settings.daily_matrix_config\` (Rolling or Custom \`YYYY-MM-DD\`, scope, \`includeZeroCatalogSkus\`), and adjustable \`autoSendTimePht\` (\`HH:mm Asia/Manila\`, defaulting to **\`13:00\` (1:00 PM PHT)** for both Daily Matrix and Daily Follow-Up while honoring \`respectSchedule=true\`). Manual \`Send Follow-Up\` UI buttons are removed; follow-ups dispatch automatically via scheduler/cron.
  - **Strict 4-Choice Statuses, Day 0..10 Timeline & Full Outcome Reset**: Returns default strictly to \`Pending\` (\`pending\`) upon intake (never false \`Scrapped\`), render \`Status (YYYY-MM-DD HH:mm)\` badges alongside explicit **Day 0..10 Step 1–4 Workflow Timelines**, support bundling additional RMAs directly inside the 4-Choice Wizard, allow optional 5 pickup photos with persistent \`rma_settings.supplier_directory_store\` auto-fill, record mandatory \`Prepared Date & Time\` below \`Prepared By\`, append \`formatSaveFileTimestamp\` (\`MMM DD, YYYY HHmm Asia/Manila\`) onto downloaded XLSX/PDF/PNG artifacts, and support **Full Timeline & Outcome Reset** (\`resetReportToPending\` via \`🔄 Reset Timeline\` / \`↩️ Reset to Pending\`, clearing 4-Choice outcome, pickup/scrap/restock/closed state & restarting the 10-day clock back to \`Pending\` while preserving Supplier Name & Emails).
  - Tracks **4-Step Milestone SLA Lifecycle**: \`Step 1 – RMA Filed\` (Email 1 on intake) -> \`Step 2 – Approval / 10-Day Pickup Window\` (Email 2 sent **once** on **Day 0 / same day submitted** after media sync, NOT repeated daily on Days 1–10; includes zero-egress same-day \`catchUpRequestedAt\` flag so RMAs submitted/unblocked after the scheduled PHT cron window still send Step 2 on the next 15-min tick) -> \`Step 3 – Health Hazard, Finished Picked Up\` (Email 3 on driver pickup) -> \`Step 4 – RMA Closed\` (Email 4 **Thank You & Case Closed** sent on first-time Supplier RTV pickup or \`✓ Case Close\`, or **Auto-Dispose / Case Closed** after Day 10 to \`Disposal / Scrap Area\` w/ \`workflow_resolution: "scrapped_no_reorder"\`). Auto-Dispose external supplier delivery is controlled by \`rma_auto_disposed\` in **External Email Delivery Controls** (**default OFF / internal-only** unless explicitly enabled by Admin). \`dailyFollowUpHandler.js\` enforces a **Phase 0 2-key preflight** (\`daily_followup_config\` + \`daily_followup_last_completed_pht_date\`, ~300 bytes) before loading directories or \`rma_reports\`, a two-phase minimal-column scan, and idle-cron write suppression to keep Supabase Free-Tier egress minimal. \`imapReplySyncHandler.js\` defers \`email_reply_sync_logs\` reads to non-idle ticks and uses strict column projection (no \`SELECT *\`). \`rma_restocked\` and \`rma_scrapped\` lifecycle emails also include all damaged item intake photos (\`collectIntakePhotosFromReports\`) inline & attached.
  - **Incident Email Theme, \`RMA\` / \`RMASTATUS\` Subjects & System-Wide Encrypted \`.xlsx\` Protection**: Initial RMA alerts (\`RMA-YYYY-...\`), one-time Step 2 10-day window notices (\`RMASTATUS-YYYY-...\`), and Case Closed emails render with the unified Incident white-card + left-blue-bordered callout layout (\`Status: MMM DD, YYYY - Step 2: 10-Day Pickup Window Started\`, \`"Each succeeding step may begin earlier..."\` 4-step list, and itemized return rows). Step 2 notices attach a minimal, unfrozen, unmerged \`.xlsx\` scoped strictly to the RMA reference and return items. When \`rma_settings.xlsx_protection_config\` is enabled, **all** generated \`.xlsx\` workbooks across the entire RMA system — including all outbound email attachments (\`/api/send-email\`, \`daily-followup\`, \`daily-matrix\`, \`daily-summary\`, \`daily-audit-matrix\`, supplier \`RMASTATUS-\` reports, and \`includeAttachmentBase64\` payloads) as well as all browser portal Excel downloads (\`POST /api/send-email?action=encrypt-xlsx\` via \`downloadXlsxBytes\`) — are ECMA-376 password-protected using the Admin-configured password via \`xlsxCrypto.js\`.
  - **Natural Numeric RMA Sorting**: Admin tables (\`SupplierClaimsTab\`, \`CustomerHubTab\`, \`CreditMemosTab\`, \`RMAReportsModal\`) use \`compareRmaNumbers\` so mixed 4-digit (\`0149\`) and 5-digit (\`00150\`+) sequence numbers sort in true numeric order.
  - **2026-12-03 Operational Enhancements**:
    - **Unambiguous Date Format & Auto-Dispose Closure**: Step 2 Day 0–Day 10 pickup trackers always show full named-month Manila dates (\`MMM DD, YYYY\`, including exact timestamps in accelerated Test Mode) with explicit \`(MMM DD, YYYY)\` headers. Auto-Disposed (>10 Days) and manually Scrapped RMAs always recompute and report \`Step 4 – RMA Closed\` as \`Case Closed (MMM DD, YYYY HH:mm)\` (never \`Open\`).
    - **Unified Driver Pickup Recipients & Accurate Closure Timeline**: Driver Pickup (\`pickup_debit_claim\`, \`pickup_replacement\`) inherits the exact same recipients as the 10-day follow-up emails (Supplier TO/CC + internal recipients, including Test Supplier emails in Test Mode), displays the recorded \`picked_up_at\` timestamp prominently, and passes \`testStepIntervalSeconds\` so Day N pickups/restocks/scraps preserve pre-closure follow-up history on Days 1..N-1, mark Day N accurately, and halt Days N+1..10.
    - **Read-Only Live Production Preview in All Test Emails**: Every Test Mode email (\`/api/send-email\`, \`daily-followup\`, \`daily-matrix\`, \`daily-summary\`, \`daily-audit-matrix\`, and invites) displays both **Actual Test Mode TO / CC** and **Would Send in LIVE Production — TO / CC** (plus Live Supplier emails, or *Excluded — Internal Only* for Scrap) without ever emailing Live recipients.
    - **Strict DR vs. PO / SI Separation**: \`resolveStrictDrNumber\` prevents \`PO\` / \`SI\` values from bleeding into \`Delivery Receipt (DR) #\` via legacy \`invoice_dr_number\`, and clearing DR persists cleanly across \`QuickRMAActionModal\`, \`RmaEmailEditorView\`, \`rmaEmailEditHandler\`, \`imapReplySyncHandler\`, and \`catalogService\`.
    - **Public Intake Case Pack Count & Standardized 9 Defect Reasons (Condition Grade Removed)**: Selecting \`case\` on the Public Intake Portal requires entering verified \`pieces_per_case\` with live total-piece calculation and a physical count verification notice. Standardized 9-item \`DEFECT_REASONS\` includes \`5- Deflated / Bloated\`, \`8- No Label / Damaged Label\`, and \`9- Other Defect\`. Unused \`Condition Grade\` has been removed from UI, exports, and API payloads.
    - **2026-12-12 Signatories, Role Separation & PDF Overflow Engine**: Settings-managed \`Finance Head\` & \`Warehouse Head\` signatories (\`form_signatories_store\` / \`test_form_signatories_store\`, strictly Live/Test isolated) displayed read-only across operational modals, forms, PDFs, and emails; strict separation of \`Processed By (Staff)\`, \`Warehouse Head\`, and \`Finance Head\` across UI, printables, emails, exports, and APIs; and canvas PDF header/badge overlap fixes with measured compact-vs-full-page overflow detection, \`Page X of Y\` footers, and automatic size-safe multi-PDF splitting.
    - **2026-12-12B External Email Delivery Controls & Weekly Consolidated Supplier RMA Report (\`/api/send-email?action=weekly-supplier-report\`, \`?action=weekly-supplier-report-logs\`)**:
      - Separate global Live/Test-isolated switches (\`external_email_delivery_config\` / \`test_external_email_delivery_config\`, both defaulting to **OFF**) for External Supplier Emails and External Customer Emails, paired with per-contact \`email_enabled\` toggles in Supplier & Customer Directories. Enforced server-side across \`api/send-email.js\`, \`dailyFollowUpHandler.js\`, and \`weeklySupplierReportHandler.js\` via \`externalEmailPolicy.js\` — when suppressed, external addresses are excluded from SMTP \`To\`/\`Cc\` while internal recipients still receive the email with an **\`Intended External Recipients (Not Sent)\`** audit banner in the email body.
      - Scheduled **Weekly Consolidated Supplier RMA Report** (managed in **Admin → Supplier RTV → Supplier Reports**, with a compact schedule summary card in **Settings → Schedules**; default **every Tuesday at 1:00 PM Asia/Manila**, supporting **Rolling Days**, **All Time (Start to Finish)**, and **Custom Date Range**, plus per-supplier opt-in/out, per-supplier date range overrides, searchable/paginated 1,000+ supplier table, and bulk/single send) sending **one consolidated lifecycle email + genuine unencrypted \`.xlsx\` (\`buildTableXlsxBytes\`, 25 columns with Non-VAT & 12% VAT unit/total prices + \`TOTAL\` row) per supplier** aligned 100% with the live Debit Claims Ledger (\`supplier_claims\` + \`supplier_claims_store\` minus \`voided_supplier_claims_store\`) and Supplier Replacements Ledger (\`replacement_ledger_meta_store\`), covering Section A (Waiting Pickup), Section B (Completed / Resolved, including manually scrapped items as no longer available), and Section C (Auto-Scrapped >10-day items still physically held at the warehouse and available for pickup), with strict Live vs. Test Mode isolation, Dry-Run HTML preview, direct browser \`.xlsx\` download, and today-PHT cron idempotency.
    - **2026-12-11 Customer RMA Lifecycle Upgrades**: CameraCaptureModal portal click-propagation isolation; EmailChipInput onBlur auto-commit & Test Mode Live-recipient Customer TO/CC preview; editable Customer/Store Name auto-population in Warehouse Arrival; Phone-to-Email migration in Customer Dispatch & Directory; simplified Customer Credit Memo/Replacement modals & 3-column Finance Head/Warehouse Head/Customer Rep printable forms; same-RMA-ref Customer-to-Supplier RTV linking with \`id\`/\`rma_type\` collision guards across frontend, services, and backend APIs (\`daily-followup\`, \`upload-photo\`, \`rma-email-edit\`, \`imapReplySyncHandler\`); post-resolution QR re-scan Link to Supplier RTV action; and Reset to Pending removing linked \`supplier_outbound\` rows.
    - **2026-12-09 Operational Upgrades**: Admin photo lightbox GPS badges, strict Test vs. Live Supplier Directory isolation with auto-save/auto-populate/backfill, dedicated \`Debit Claims Ledger\` tab, full Customer Hub lifecycle (Pickup Team Dispatch -> Warehouse Arrival Completeness Gate -> 5-Way Resolution including Reject Claim -> Non-Destructive Supplier RTV Link -> Independent Reorder Flag), email-only Excel report reference incrementing, 3 independent daily auto-send PHT schedules, universal \`+ Add\` email chip UI, and editable company addresses (Pingcon, Keysys, A2Z2GO, Bonita).
    - **2026-12-10 Ledger, Template & Reporting Upgrades**:
      - **Supplier Debit Claim Template Guard & Label**: Explicit \`forceStream\` (\`'supplier' | 'customer'\`) guarantees Supplier Debit Claims always render the Supplier Debit Claim template (never Customer Credit Memo), with top-right reference label \`Credit Memo #: RTV-...\` while preserving all \`SUPPLIER DEBIT CLAIM & PICKUP VALIDATION FORM\` headings and labels.
      - **Clean Customer Signature Blanks**: Removed \`N/A\` from unassigned \`ACCOUNT EXECUTIVE\` and \`(Customer Signature)\` from \`RECEIVED & ACKNOWLEDGED\` on Customer Credit Memo / Replacement forms.
      - **Simplified 3-Status Lifecycle + Multi-Chip Deduction SI #(s)**: Standardized all ledgers & \`/api/v1/credit-memos\` (\`GET\`, \`POST\`, \`PATCH\`) on \`generated\`, \`settled\`, and \`cancelled\` (removed \`acknowledged\`) with optional 0, 1, or multiple \`deduction_si_numbers\` chips + Admin Delete/Void on Debit Claims.
      - **6 Separated Live & Sandbox Logs**: Admin Sidebar separates **Customer Hub** (\`Customer Returns\`, \`Customer Credit Memos\`, \`Customer Replacements\`) and **Supplier RTV** (\`Supplier Claims (RTV)\`, \`Debit Claims Ledger\`, \`Supplier Replacements\`) for Live Operations strictly (\`!isTestRecord\`), mirrored 1:1 inside **Test Mode Sandbox** (\`isTestRecord === true\`).
      - **4 Dedicated Ledger \`.xlsx\` Reports & Auto-Email Scheduling (\`POST /api/send-email?action=ledger-report\`)**: Supports \`ledgerType\` = \`supplier_debit_claims\`, \`supplier_replacements\`, \`customer_credit_memos\`, \`customer_replacements\` for manual download/email and **disabled-by-default** auto-send schedules (\`rma_settings.ledger_reports_schedule_config\`), with recipients defaulting to \`new_rma\` and strict Live vs. Test Mode isolation.
    - **2026-12-16 Operational UX & Catalog Reliability Batch**:
      - **Unregistered Barcode Prior-Report Description Reuse (\`GET /api/v1/products/lookup?barcode=...\`)**: When a barcode is confirmed unregistered in both Saved Products and Coworker Live Catalog API (\`found: false, confirmedUnregistered: true\`), the handler executes a single column-scoped \`LIMIT 10\` lookup on Live non-deleted \`rma_reports\` (excluding Test Mode, trashed, and placeholder entries) and returns \`previousPendingReport: { name, unit_name } | null\` so Public Portal reporters auto-fill the item description without retyping.
      - **Saved Products Supplier Clearing, Admin Barcode SKU Matching, Multi-Select Live-to-Test Cloning & Exact-Barcode Batch SKU Assignment**: Clearing Supplier Name persists and immediately displays \`Pending Assignment\`; \`ProductAutoSuggest\` supports \`mode="barcode"\` in both \`ProductEditModal\` and \`QuickRMAActionModal\` (enabled for \`super_admin\`, \`admin\`, and \`inventory_staff\`); \`CloneFromLiveModal\` supports multi-select batch cloning via \`cloneToTestModeService.cloneBatchToTestMode\`; and \`PendingBarcodesModal\` batch-updates all pending RMAs sharing an exact unknown barcode after explicit count confirmation.
    - **2026-12-15 Fast, Consistent & Honest Barcode Lookup (\`GET /api/v1/products/lookup?barcode=...\` & \`?search=...\`)**:
      - **Zero False "Not Registered" on Outages**: Mode 1 single barcode lookup retries transient Supabase \`products\` errors once (2.5s timeout/attempt) and probes Coworker's Live Catalog API (\`erply_products\`) in parallel across \`ean_code\` > \`code2\` > \`code\` under a bounded 3.5s total timeout budget. Returns **\`HTTP 503\`** (\`error: 'LOOKUP_UNAVAILABLE'\`, \`retryable: true\`, \`degradedSources\`) whenever either backing catalog is unreachable and no healthy match was found; returns \`HTTP 200 { success: true, found: false, confirmedUnregistered: true }\` only when both Saved Products and Live Catalog responded cleanly with zero matches.
      - **Mode 2 Multi-Field Barcode, SKU & Description Search (\`?search=\`)**: Runs Supabase \`products\` search and Coworker ERPLY API probes in parallel under a bounded timeout, probing \`ean_code\`, \`code2\`, \`code\`, and \`search\` (with 4 deduplicated probes for numeric barcodes) so barcode searches in SKU Assignment return matches from both Saved Products and Coworker's API fast.
      - **Mobile Scroll-Safe Auto-Suggest, Catalog-to-RMA Description Sync & Zero Duplicate Versions**: \`ProductAutoSuggest\` uses an 8px touch-scroll threshold (never selecting on scroll lift), \`AbortController\` request cancellation, and zero redundant client fanout; Admin catalog saves propagate canonical descriptions to linked matching-SKU/blank-SKU RMAs without resetting status, spamming emails, or touching different-SKU RMAs; and \`mergeProductVersionOnSave\` + \`catalogService.updateProduct\` prevent duplicate identical versions on unchanged saves.
      - **Client Resilience & Canonical Description**: \`catalogService.lookupProduct\` / \`findProduct\` support \`AbortSignal\`, bounded timeouts, 1x short-backoff retry, parallel client fallback, and zero negative/error caching. \`submitReport\` prefers the canonical catalog description when auto-resolving a previously unknown product (unless explicitly overridden). Intake UI renders an honest error banner with a 1-click **Retry Lookup** button instead of falsely claiming a barcode is unregistered.
    - **2026-12-11 Unique Barcode / Multi-Barcode SKU Mapping & Display-Only Multi-Supplier View**:
      - \`public.products\` maintains strict single-row-per-barcode uniqueness (**1 Barcode = 1 Row**; saving an updated SKU for an existing barcode updates that barcode's row with zero 400/409 errors) while allowing **1 SKU → Multiple Barcodes** (a new barcode with an existing SKU creates a separate catalog row).
      - \`GET /api/v1/products/lookup?barcode=...\` and \`catalogService.findProduct\` resolve barcodes unambiguously and return \`matchedBy\`, \`alternateMatchesCount\`, and \`alternateMatches\` when looking up an SKU shared across multiple barcodes.
      - \`SavedProductsTab\` and \`ProductEditModal\` badge \`Shared SKU (N Barcodes)\`, remove confusing Default Match checkboxes, and display all known real supplier names seen for each item across existing catalog & RMA records (strictly display-only—emailing and \`Pending Assignment\` rules remain unchanged).
    - **2026-12-18 Atomic Cross-Device RMA Numbering, Flexible Reporter Contact & Custom Domain Fallbacks**:
      - **Atomic Postgres Sequence RPC (\`public.get_next_rma_sequence(p_year, p_is_test)\`)**: Backed by tiny \`public.rma_number_sequences\` counter table (at most 2 rows/year: Live & Test), seeded non-destructively from \`MAX\` existing numeric sequences in \`rma_reports\` without modifying historical RMAs. Both frontend (\`catalogService.generateAtomicRMANumber\`) and \`POST /api/v1/rma\` allocate atomic cross-device IDs (\`RMA-YYYY-NNNNN-XXXXX\` / \`RMA-TEST-YYYY-NNNNN-XXXXX\`, ~10 bytes scalar RPC egress, zero table scans) with graceful offline fallback.
      - **Flexible Public Reporter Contact**: Removed email-only blocking on the public intake contact field while keeping the \`"Email Address *"\` placeholder nudge; phone numbers and free-text contacts persist and submit cleanly while downstream email dispatch safely skips non-email \`reporter_contact\` values.
      - **Custom Domain Standardization**: Updated all hardcoded fallback URLs and OpenAPI/Sandbox \`curl\` examples to \`https://rma.pingconmarketing.com\` (preserving dynamic \`window.location.origin\` in browser sessions).
    - **2026-12-11 Isolation, Sandbox Parity & Auto Daily Excel Date Controls**:
      - **System-Wide Test vs. Live Isolation**: \`catalogService.getUniqueSuppliers\`, \`SupplierInput\` (unique mode-scoped \`<datalist>\` IDs), \`QuickRMAActionModal\`, \`RmaEmailEditorView\`, \`PinRequestsQueueModal\`, \`CustomerRMAInvitesModal\`, and \`ArchiveAndTrashTab\` (including scoped \`Empty Live/Test Trash\`) strictly isolate Live and Test Mode data.
      - **Uniform Sandbox Tab Counts**: All 6 tabs in \`TestModeSandboxTab\` display \`(N)\`, including \`Sandbox Debit Claims (N)\`.
      - **Auto Daily Excel Date Windows & Summary Target Day**: \`daily_matrix_config\` and \`dailyMatrixEmailHandler.js\` support **All Time / Rolling Days / Custom Date Range** for both \`RMA-MATRIX\` and \`RMA-AUDITMATRIX\` (honoring \`matrixConfig.rollingDays\` on cron runs) and \`summaryDateMode\` (\`'yesterday'\` default, \`'today'\`, or \`'custom'\` + \`summaryCustomDate\`) for \`RMA-SUMMARY\`.
    - **2026-12-04 Operational & Security Upgrades**:
      - **Clean Step 2 Email Timelines**: Removed relative offset suffixes (\`(+0s)\`, \`(+1m)\`) and \`Asia/Manila\` / \`& Manila\` text from all email headers, tables, and footers; Step 2 header now reads \`STEP 2 DAILY PICKUP TRACKER — DAY 0 TO DAY 10 (FORMAT: MMM DD, YYYY • HH:MM)\` with \`Day Date (MMM DD, YYYY)\` and \`Day N: MMM DD, YYYY ...\` labels.
      - **VAT-Aware Price Input & Standardized Excel Price Columns**: All 5 price-editing modals use \`VatPriceInput\` (\`Non-VAT\` vs \`With 12% VAT\` toggle with real-time \`1.12\` sync), and all Excel reports (\`RMA-MATRIX\`, \`RMA-SUMMARY\`, \`RMA-AUDITMATRIX\`, \`RMA Alert .xlsx\`, and table exports) include \`Unit Price (Non-VAT, PHP)\`, \`Unit Price (w/ 12% VAT, PHP)\`, \`Total Price (Non-VAT, PHP)\`, and \`Total Price (w/ 12% VAT, PHP)\` with \`=SUM(...)\` footers.
      - **RBAC & Tab Cleanup**: \`Test Mode Sandbox\` (and Sandbox Credit Memos toggle) restricted strictly to \`super_admin\`; \`Customer & RMA Invites\` restricted strictly to \`admin\` and \`super_admin\`; duplicate \`Full Audit & Reports\` (\`rma_reports\`) tab removed.
      - **Critical Test Mode Email Isolation Fix**: \`SimpleSupplierRtvWizardModal\`, \`ProductEditModal\`, \`notificationService\`, and \`api/send-email\` enforce strict Test Mode recipient isolation so Live recipients and Live external suppliers can never receive \`[TEST]\` emails when Global Test Mode is active on a Live RMA.
      - **Daily Summary Single-Date Picker**: \`RMAMatrixExportModal\` shows a single \`Summary Date\` picker (\`Today\` / \`Yesterday\`) in Daily Summary mode, updates preview KPIs to that exact day, and aligns \`targetDate\` / \`dateYmd\` across manual downloads, manual sends, and automated daily cron emails.
    - **3 Granular Daily Excel Toggles & Separated Scheduler Logs**: \`daily_matrix_config\` exposes independent \`autoMatrixEnabled\`, \`autoSummaryEnabled\`, and \`autoAuditMatrixEnabled\` switches. Settings clearly separates **Inbound Edited Excel Reply Sync (IMAP)** (\`GET /api/send-email?action=reply-sync-logs\`) from **Outbound 10-Day Daily Follow-Up & Auto-Dispose** (\`GET /api/send-email?action=followup-logs\`).
    - **Dedicated \`rma_auto_disposed\` Email Profile & \`RMA Restocked\` Damaged Item Photos**: Added **\`10-Day SLA Auto-Disposed (>10 Days)\`** (\`rma_auto_disposed\`) to Settings (**Per-Email Recipient Manager** + Follow-Up SLA card, Live & Test isolated, supplier-blocked) and fixed \`sendRmaLifecycleNotification\` so **RMA Restocked** (and **RMA Scrapped**) emails include all damaged item intake photos inline & attached.
    - **Strictly Single-Item RMAs & Edit Claim Removal Safety**: Removed multi-item Batch RMAs system-wide (\`1 RMA = 1 Product Line Item = 1 Unique QR\`; \`POST /api/v1/rma\` rejects \`items.length > 1\` with \`400 BATCH_RMA_REMOVED\`). Editing a consolidated \`RTV-...\` / \`BUF-...\` claim in \`SimpleSupplierRtvWizardModal\` automatically reverts any removed standalone RMA back to \`Pending\` via \`resetReportToPending\` and defaults \`Send / Re-send Pickup Notification Email\` to **unchecked** on edits to prevent duplicate emails.
    - **Strict \`"Pending Assignment"\` 3-Case Rule & Proof-Photo Follow-Up Guard (2026-12-09)**: \`POST /api/v1/rma\`, Public Portal intake, follow-up routing (\`resolveReportPartyAndEmails\`), modals, and Excel/CSV exports never fall back to \`products.supplier_name\`. Blank/placeholder suppliers remain strictly \`Pending Assignment\` (internal-only, zero external supplier emails); explicit Supplier RTV names route externally only when saved in the active mode's Supplier Directory; and \`daily-followup\` skips in-flight \`media_upload_pending\` / fresh Day 0 empty-photo RMAs so \`RMASTATUS-...\` emails always include proof-of-damage photos.
- **Standardized \`Serial No.\` Exports, 2-Way Single-Item Mirror \`.xlsx\` & Email Reply Sync (\`/api/send-email?action=sync-email-replies\`, \`?action=ingest-xlsx-reply\`)**:
  - All non-Matrix Excel tables (\`Customer Inbound\`, \`Supplier Claims\`, \`Credit Memos\`, \`Tickets Vault\`) and every New RMA Alert mirror \`.xlsx\` workbook (\`Serial No. | Field | Value | Format / Notes\`, including \`Warehouse Location\`, \`Account Executive (AE)\`, and \`AE Email\`) enforce **\`'Serial No.'\`** as **Column A** (1-indexed integer sequence) and set \`replyTo\`.
  - **Fully Automatic \`.xlsx\` Reply Ingestion & Diagnostics (\`?action=sync-email-replies\`, \`?action=reply-sync-logs\`)**: Replies are ingested automatically via \`cron-job.org\` (recommended every 30 min during 08:00–19:00 PHT) and 15-minute Admin background polling using TLS SNI (\`servername\`), a 10-minute server cooldown + active concurrency lock (\`email_reply_sync_lock\`), PHT quiet-hours guard (\`07:00–20:00 PHT\`, bypassable via \`force=true\` / \`ignoreQuietHours=true\` or manual Admin trigger), zero-open-RMA fast-skip (\`NO_ACTIVE_RMAS_AWAITING_REPLY\`), \`UID SEARCH SINCE\` (5-day window, recursive nested MIME \`.xlsx\` extractor), and non-burning deduplication (\`processed_reply_message_ids\` only records cleanly processed messages—never failed or \`UNAUTHORIZED_SENDER\` replies). All sync outcomes and errors persist to \`rma_settings.email_reply_sync_logs\` and \`email_reply_sync_status\`. \`api/send-email.js\` uses zero-static-import lazy loading + pre-import \`cronPreflight.js\` early-exit (\`preflightOnly: true\`) to keep Vercel Hobby Fluid Active CPU well under 25%/month while preserving 12/12 serverless functions and 2/2 crons. \`imapReplySyncHandler.js\` updates each standalone single-item RMA directly from Column C of the 4-column Field|Value mirror, honors \`customer_rma_invites_store\` per-RMA \`allowed_emails\`, enforces strict Live vs Test (\`RMA-TEST-...\` / \`[TEST_MODE]\`) isolation, and appends \`EMAIL_XLSX_REPLY_UPDATE\` to \`audit_trail\`.
- **Pinpoint Reverse-Geocode GPS, Unified Timestamp Camera & Single Section 3 Input (\`/api/v1/products/lookup?action=reverse-geocode\`)**:
  - Resolves coordinates using Priority 1 **Known Warehouse / Dock Geofence Anchors** (\`rma_settings.known_gps_locations\`, seeded \`Pingcon Warehouse\`: \`64 Mendez Rd, Baesa, Quezon City, Metro Manila 1106\` within \`250m\`), Priority 2 **Google Maps Geocoding API**, and Priority 3 **Nominatim (\`zoom=18\`)** prioritizing Street+ZIP resolution, anchoring Google Maps pins via \`/maps/place/{address}/@{lat},{lon},18z\`.
  - Unified live timestamped camera capture everywhere (\`Take Photo\` -> full-bleed \`object-cover\` \`CameraCaptureModal\` + \`Upload from Gallery\`, removing old 3-way \`Capture Mode\` switchers and un-watermarked \`capture="environment"\` triggers) and single bordered stream-aware Section 3 input (\`3. Supplier Name (Optional)\` via \`<SupplierInput />\` on Supplier RTV vs \`3. Company / Store Name (Optional)\` on Customer Hub).
  - Scheduled via GitHub Actions (\`.github/workflows/rma-scheduler.yml\`) + Vercel Cron + Admin browser scheduler under Vercel's \`API_ROUTE_COUNT === 12\` limit; Test Mode enforces \`[TEST] \` as the very first subject word and routes to customizable Admin Test Mode recipients (defaulting to Sandbox \`mgan@pingconmarketing.com\`).
- **Warehouse Receiving System API Proxy & SKU-to-Supplier Auto-Assignment (\`GET /api/receiving?sku=<SKU>\`, \`?reference=<REF>\`)**:
  - Multiplexed via \`api/_lib/receivingLookupHandler.js\` inside \`api/v1/products/[id].js\` (\`vercel.json\` rewrite \`/api/receiving\` -> \`/api/v1/products/[id]?id=receiving\`) so total Vercel serverless functions remain strictly at **12/12**.
  - Server-side only credentials (\`RECEIVING_API_BASE_URL\`, \`RECEIVING_API_KEY\` — never \`VITE_\`); enforces exact case-insensitive trimmed \`items[].sku\` matching, excludes voided/freebie entries, deduplicates deliveries by supplier (retaining latest \`received_at\` + \`po_number\`), caches results in-memory for 5 minutes (LRU 250 SKUs + in-flight dedupe), and enforces a 50 req/min sliding-window guard (safely below the 60 req/min upstream cap) with 4s fail-open timeout.
  - Zero Supabase bulk sync or new tables: saves only compact \`ai_document_metadata.receiving_lookup\` metadata onto \`supplier_outbound\` RMAs. Per-supplier deduplication preserves each supplier's latest PO-bearing delivery even if a newer non-PO delivery exists. Initial assignment uses **PO-First Priority**: Priority 1 selects the most recent non-voided, non-freebie transaction with a non-empty \`po_number\` (\`selection_mode: 'latest_po_multi'\` or \`'single'\`); Priority 2 falls back to the most recent non-PO delivery (\`selection_mode: 'latest_multi'\`) only when zero matched suppliers have a PO. All matched suppliers remain selectable via the inline switcher on unprocessed RMAs; unmatched / no-SKU RMAs retain \`"Pending Assignment"\` with no Delivered Date.
- **Canonical Supplier Resolution & Processed-RMA Supplier Protection (2026-12-18)**:
  - \`src/utils/supplierIntegrity.js\` establishes one canonical supplier source of truth (\`resolveCanonicalSupplierName\`) across \`SupplierClaimsTab\`, \`QuickRMAActionModal\`, Weekly Supplier Reports, Ledger/Matrix exports, and \`GET /api/v1/rma\`, and synchronizes \`rma_reports.supplier_name\`, \`ai_document_metadata.supplier_pickup.supplier_name\`, and \`follow_up.supplier_name\` on every write.
  - Automated backfill/sync routines (\`catalogRmaSync\`, late SKU backfill, \`imapReplySyncHandler\`) never overwrite \`supplier_name\` on RMAs that already have a processed document (Debit Claim, Supplier Replacement, Credit Memo, or verified pickup), and UI editors soft-lock the Supplier field behind an explicit warning confirmation override that logs \`SUPPLIER_OVERRIDE_ON_PROCESSED_RMA\` to \`audit_trail\`.

Click **Authorize** on the top right to test live endpoints directly from this interactive documentation.
      `,
      contact: {
        name: 'Finance & Systems Engineering',
        email: 'finance2@keysysincorporated.com'
      }
    },
    servers: [
      {
        url: '/',
        description: 'Current Environment (Vercel Serverless)'
      }
    ],
    security: [
      { ApiKeyHeader: [] },
      { BearerAuth: [] }
    ]
  });
}
