# Wholesale Return Merchandise Authorization (RMA) Portal v2

Enterprise wholesale return merchandise authorization and warehouse intake platform for **Pingcon Marketing**, **Bonita Tissue**, **Keysys Tech Corp**, and **A2Z2Go**.

---

## 🚀 Key Modules & Architecture

### 1. In-Browser Scanner & Intake (Submit RMA)
- **Camera Barcode & QR Scanner**: Real-time camera viewfinder powered by `html5-qrcode`.
- **GTIN / Box Barcode Auto-Population**: Matches retail packaging barcodes with product catalog (`BON-FT-200`, `PC-JRT-500`, etc.).
- **Uncatalogued Manual Input**: Seamless fallback to type description manually if barcode is unlisted.
- **Re-scan Increment**: Re-scanning the same box automatically increments quantity `+1`.
- **Direct Volume Controls**: Big `[ - ]` and `[ + ]` buttons plus editable numeric box (type large quantities e.g. `20` immediately).
- **One-Click AI Defect Detection**: Generates structured technical defect diagnosis statements based on failure categories.
- **GPS Dock Location Grabber**: Captures verified receiving dock coordinates via `navigator.geolocation`.
- **Non-Blocking Rapid-Fire Photo Capture & Upload**: Live watermarked camera and gallery uploader with client-side optimistic upload queue (`Queued` / `Stamping` / `Uploading` / `Uploaded` / `Retry`) uploading strictly to Google Drive (`/api/upload-photo`), plus Instant Confirm Warehouse Arrival with background photo attachment and retry toast.

### 2. Automated Smart AE Routing & Outbound Dispatch
- **Group 1 (KEYSYS & A2Z2GO)**:
  - **Sender**: `finance2@a2z2go.net`
  - **To**: `azgodev@gmail.com`
  - **CC**: `mgan@pingconmarketing.com`, `AZGan@a2z2go.net`, `marketing@a2z2go.net`, `jaezelle.benito@pingconmarketing.com` + Assigned AE + Supervisor
- **Group 2 (PINGCON & BONITA TISSUE)**:
  - **Sender**: `finance@pingconmarketing.com`
  - **To**: `azgodev@gmail.com`
  - **CC**: `mgan@pingconmarketing.com`, `AZGan@pingconmarketing.com`, `marketing@pingconmarketing.com`, `jaezelle.benito@pingconmarketing.com` + Assigned AE + Supervisor
- **Simulation / Test Mode**: Safety toggle that automatically appends `.test` to all destination emails during testing.

### 3. Tickets Vault (Audit Archive)
- Complete history of all submitted return tickets with Ticket ID format: `RMA-2026-####-[4 alphanumeric chars]`.
- Multi-attribute search and status filtering (*Pending Inspection, Approved, In Transit, Buffer Replacement, Credit Memo Issued, Rejected*).
- Printable return QR code labels formatted for thermal sticker printers.
- Export to CSV for audit and reporting.

### 4. Finance Credit Memo Workstation
- Pull-out verification checkbox for logistics confirmation.
- Direct entry of official Credit Memo number (e.g. `CM-2026-0145`) and Credit Amount (₱).
- General Ledger integration (GL-4010) and finance officer authorization stamps.

### 5. Purchasing & Inventory Buffer Control
- Consolidated defective lot grouping by manufacturer/supplier (Bonita Mills, Pingcon Paper, Keysys Tech, A2Z Innovations).
- 7-Day Vendor Buffer Replacement SLA countdown timer with overdue indicators.
- One-click vendor replacement PO generation (`PO-RET-2026-###`).
- Immediate inventory buffer stock dispatch to customer accounts.

### 6. Print SKU Barcodes
- Printable A4 sheet grid for Pingcon, Bonita, and Keysys SKU barcodes for warehouse repackers labeling unlabelled cartons.

---

## 🛠️ Tech Stack
- **Framework**: React 18 + Vite 6
- **Styling**: Tailwind CSS + PostCSS
- **Icons**: Lucide React (`lucide-react`)
- **Scanner**: `html5-qrcode`
- **QR Code Engine**: `qrcode.react`
- **Backend / Database**: Supabase (`@supabase/supabase-js`) with automatic offline mock redundancy

---

## 🏃 Running Locally

```powershell
# Install dependencies
npm install

# Start development server
npm run dev
```

Open `http://localhost:5173` in your browser.

---

## 🛡️ Free-Tier Architecture & Safety Controls

1. **Vercel Hobby Hard Caps (Zero New Functions / Zero New Crons):**
   - **12/12 Serverless Functions** under `api/` (new backend actions MUST multiplex into existing routes via `?action=...` or `vercel.json` rewrites — never add a 13th file in `api/`).
   - **2/2 Vercel Cron Jobs** in `vercel.json` (additional recurring schedules run through `cron-job.org` hitting multiplexed preflight-gated endpoints).
   - **Bandwidth & Transfer:** Stay within **100 GB Fast Data Transfer** and **10 GB Fast Origin Transfer** per month, plus **Fluid Active CPU** limits (zero static top-level imports in `api/send-email.js`, preflight fast-skip gates in `api/_lib/cronPreflight.js`).
2. **Supabase Free Tier Guardrails:**
   - Protect **500 MB database**, **1 GB storage**, and **5 GB monthly egress** quotas: always use narrow column projections (never N+1 per-row `SELECT *` loops), chunked bulk mutations (e.g., `catalogService.deleteMultipleReports` in batches of 50 with `.select('id')`), and `optimize_free_tier_indexes.sql`.
3. **Aggressive Client WebP Compression:** Photos are downscaled to ≤ 1280px at 0.7 quality in-browser via Canvas API (~80–180KB), eliminating Vercel serverless execution timeouts.
4. **Google Workspace Drive Hybrid Photo Storage:** RMA proof photos upload directly to dedicated company Google Drive (`Wholesale RMA Photos/YYYY-MM/`) via service account OAuth2 JWT, conserving Supabase 1 GB storage and 5 GB egress.
5. **Reliable Archive & 30-Day Trash Bin Bulk Purge:** Emptying the Trash Bin uses chunked bulk deletion (`catalogService.deleteMultipleReports`) with `mutationEpochRef` protection, chunked Google Drive cleanup, and the styled `DeleteConfirmationModal` (with scope badge and blocking spinner until Supabase confirms deletion).

---

## 📜 Architectural Development Rule: "LIVING DOCUMENTATION CONTRACT"

> [!IMPORTANT]
> **Single Source of Truth**: [`docs/MANUAL_QA_TESTING_CHECKLIST.md`](file:///c:/Users/Danilo.Alvaro/Desktop/Finance%20Systems/rma-portal-v2/docs/MANUAL_QA_TESTING_CHECKLIST.md) is our binding Quality Assurance testing contract.
> **Enforcement Rule**: WHENEVER any developer or AI assistant modifies, adds, or removes any UI button, modal, form input, or API endpoint in this project, they **MUST simultaneously update** `docs/MANUAL_QA_TESTING_CHECKLIST.md` with the new test cases and checkboxes `[ ]`.



## Recent Updates (2026-12-05)
- **Missing Barcode Resolution:** Added `isMissingBarcodeReport()` helper and cleared `ai_document_metadata.is_unlabeled` whenever a real barcode is saved.
- **Supplier Emails Directory Single Source of Truth:** Enforced `admin`/`super_admin`-only visibility with Live/Test mode isolation; embedded hidden `SupplierDirectory` sheet + non-blocking Excel Data Validation dropdown + `VLOOKUP` To/CC formulas in New RMA `.xlsx` attachments; added auto-upsert on email/Excel edits and Public Supplier RTV dropdown tallying.
- **Instant-QR Reliable DB Sync:** Persists core `rma_reports` rows immediately before background Drive photo uploads, with live save-confirmation status, `beforeunload` protection, and a **Retry Save** button on failure.
- **Stage-Driven Customer Hub & Non-Blocking Credit Memo (2026-12-09):** Enforces strict 4-stage Customer Hub row/bulk/QR actions (`Dispatch Pickup` → `Confirm Arrival` → `Process Resolution` / `Reject Claim` → `Edit Resolution`), removes the Supplier-only 10-day SLA countdown from Customer Hub, unifies the independent 3-state Reorder pill (`No` / `Needs Reorder` / `Reordered`), allows direct item/price entry on unassigned-SKU Credit Memos, checks all 3 independent daily Excel report schedules in the Admin browser fallback scheduler, and uses `EmailChipInput` across all Invite streams.
- **Unified Customer Hub Letter Dual-Copy Forms & Single Credit Memo Flow (2026-12-10):** Unifies Customer Hub Credit Memo & Replacement printable forms into the exact 8.5" × 11" Letter Dual-Copy Pure B&W Ink-Saver format with Non-VAT breakdown and 3-column signatures (`FINANCE HEAD`, `ACCOUNT EXECUTIVE`, `RECEIVED & ACKNOWLEDGED`), removes the duplicate `CreditMemoModal` / `CreditMemoVoucherModal` flow from Customer Hub while preserving & printing historical `credit_memos` in the unified template, and cleans up all leftover Supplier RTV labels, Supplier Directory bindings, and 10-day countdown widgets inside Customer Hub.

- **Separated Ledgers, Template Fixes, 3-Status Lifecycle & 4 Excel Ledger Reports (2026-12-10):**
  - Added explicit `forceStream` to `SupplierPickupFormModal` / `pickupFormPdf` so Supplier Debit Claims never fall back to the Customer Credit Memo template, and updated only the top-right reference label to `Credit Memo #: RTV-...`.
  - Cleaned up Customer Credit Memo / Replacement signature boxes (removed `"N/A"` and `"(Customer Signature)"` placeholders).
  - Simplified ledger statuses to 3 states (`Generated`, `Settled`, `Cancelled`), implemented `supplierClaimService.updateClaimStatus` & `creditMemoService.updateCreditMemoStatus` with optional multi-chip **Deduction SI #(s)**, and added Admin Delete/Void on Debit Claims.
  - Separated Admin Sidebar into **Customer Hub** (`Customer Returns`, `Customer Credit Memos`, `Customer Replacements`) and **Supplier RTV** (`Supplier Claims (RTV)`, `Debit Claims Ledger`, `Supplier Replacements`) for Live-only records, mirrored 1:1 inside **Test Mode Sandbox**.
  - Added 4 dedicated `.xlsx` ledger report generators (`src/utils/exportLedgerXlsx.js`), **Download Excel (.xlsx)** + **Email Report Now** buttons on all 4 ledgers, `new_rma`-defaulting email recipient profiles, and **disabled-by-default** auto-send schedules (`POST /api/send-email?action=ledger-report`).
- **External Email Delivery Controls & Scheduled Weekly Consolidated Supplier RMA Report (2026-12-12):**
  - Added separate global **Enable External Supplier Emails** and **Enable External Customer Emails** switches in **Settings → Email & Recipients** (strictly Live vs. Test Mode isolated, both defaulting to **OFF**) plus per-contact `email_enabled` toggles in **Supplier Directory** and **Customer Directory**. When disabled, external addresses are excluded from SMTP `To`/`Cc` while internal recipients still receive every email with an **`Intended External Recipients (Not Sent)`** banner inside the email body.
  - Added the **Weekly Consolidated Supplier RMA Report** (`POST /api/send-email?action=weekly-supplier-report`, scheduled via `.github/workflows/rma-scheduler.yml`, default **every Tuesday at 1:00 PM PHT**, past 7 days + open awaiting-pickup RMAs) sending one consolidated lifecycle email + unencrypted `.xlsx` per supplier with dedicated Section C wording for Auto-Scrapped (>10-day) items still physically held at the warehouse, plus Test Mode Dry-Run HTML preview and manual dispatch.
- **Manual Resend Initial RMA Alert Email (2026-12-14):**
  - Added a dedicated **Initial RMA Alert Email** card inside `QuickRMAActionModal` (with status pill, last-sent timestamp, inline recipient & Test/Live mode confirmation preview, double-send lock, and success/error feedback) plus `⋯ More → Resend Initial RMA Email` shortcuts on both **Customer Hub** and **Supplier RTV** tables.
  - Reuses the exact `notificationService.sendRMANotification` initial alert payload (inline/CID proof photos, `.xlsx` mirror workbook, editor link, and strict Live vs. Test Mode routing), guards malformed legacy `photos` fields, aligns Test Mode staff role parity (`super_admin` / `admin` / `inventory_staff`), and logs every auto-send and manual resend (`sent` / `failed`) to `audit_trail` and `ai_document_metadata.initial_rma_email`.
- **Clone Live Records to Test Mode Sandbox & Zero-Email Leak Defense (2026-12-15):**
  - Added `super_admin`-gated **`Clone to Test Mode`** actions inside Live row `⋯ More` menus (`CustomerHubTab`, `SupplierClaimsTab`, `CreditMemosTab`, `DebitClaimsTab`, `ReplacementsLedgerTab`) plus the **`Import from Live`** modal inside `TestModeSandboxTab` (`CloneFromLiveModal.jsx`, `cloneToTestModeService.js`, `cloneToTestMode.js`).
  - Generates isolated `-TEST-` copies (`RMA-TEST-`, `CM-TEST-`, `RTV-TEST-`, `BUF-TEST-`) with amber **`Linked from Live`** badges on Desktop & Mobile, duplicate-clone protection, deep email scrubbing, and server-side `-TEST-` auto-escalation in `api/send-email.js`, `api/_lib/rmaApiSerializer.js`, and `api/_lib/dailyFollowUpHandler.js` so real suppliers and customers are never emailed.
