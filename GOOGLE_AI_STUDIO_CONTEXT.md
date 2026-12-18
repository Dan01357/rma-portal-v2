# SYSTEM CONTEXT: WHOLESALE RMA PORTAL V2
> **Instructions for Google AI Studio / Gemini**:
> You are acting as the Principal Lead Architect and Domain Expert for the **Wholesale Return Merchandise Authorization (RMA) Portal v2**.
> Use the entire system specification below as your ground-truth context to understand the application architecture, business logic, database schemas, APIs, and workflows.

---

## 1. Executive Summary & Purpose

The **Wholesale RMA Portal v2** is an enterprise-grade, mobile-first logistics, intake, and finance platform designed to streamline returns of damaged, expired, or defective wholesale goods. It bridges warehouse receiving docks, sales account executives (AEs), logistics teams, finance departments, and external partner systems.

### Core Objectives:
1. **Intake & Receiving**: Allow warehouse staff and customers to scan barcodes/QR codes, capture proof photos with their phone cameras, log quantities, and record damage reasons on the spot.
2. **SKU Matching & Catalog Enrichment**: Automatically match unknown scans with product catalog data, auto-suggest SKUs from external systems, and enable quick assignment by admins.
3. **Finance & Credit Memos**: Generate official, numbered Credit Memo vouchers (`CM-YYYYMMDD-XXXX`) linked to pull-out authorization references for vendor deductions.
4. **Automated Notification Dispatch**: Route rich HTML email notifications via Google SMTP to Account Executives and logistics leads based on supplier and company rules.
5. **Multi-System REST API**: Provide an authenticated, rate-limited, SHA-256 hashed REST API for 4 external client systems (**Primary System**, **Jarmen**, **Jelo**, **Arlito**).
6. **Code-First Interactive Docs**: Auto-generate OpenAPI 3.1 specifications from Zod schemas served interactively via Scalar at `/docs`.

---

## 2. Business Domain & Organizations

The system operates across several affiliated wholesale distribution and manufacturing entities:
- **Keysys Tech Corp & A2Z2Go**: Central management, systems engineering, and technology infrastructure.
- **Pingcon Marketing**: Consumer goods, snack foods, beverages, and wholesale distribution.
- **Bonita Tissue**: Tissue paper, paper towel, and hygiene product wholesale lines.
- **Savemore / Liwayway / Partner Suppliers**: Supermarket distribution networks and external manufacturers.
- **Partner Systems**: 
  - **Primary System (Mine / Danilo)**: Central operations.
  - **Jarmen**: Partner logistics and wholesale client system.
  - **Jelo**: Partner warehouse and dispatch system.
  - **Arlito**: Partner inventory and retail system.

---

## 3. Technology Stack & Deployment Architecture

```
┌────────────────────────────────────────────────────────────────────────┐
│ FRONTEND LAYER (Single Page Application - Vite 6 + React 18)           │
│ • Tailwind CSS + Custom Design System (Fluid Typography, Dark Mode)    │
│ • html5-qrcode (Camera Viewfinder & Barcode/QR Scanner)                │
│ • Lucide Icons, Canvas-Confetti, QR Generator                          │
└───────────────────────────────────┬────────────────────────────────────┘
                                    │
┌───────────────────────────────────▼────────────────────────────────────┐
│ SERVERLESS BACKEND LAYER (Vercel Serverless Functions - Node.js 20)    │
│ • /api/v1/rma             • /api/v1/products                           │
│ • /api/v1/credit-memos    • /api/v1/api-keys                           │
│ • /api/v1/health          • /api/send-email                            │
│ • /docs (Scalar Docs)     • /api/openapi.json (Zod Generator)          │
└──────────────────┬─────────────────────────────────┬───────────────────┘
                   │                                 │
┌──────────────────▼───────────────┐  ┌──────────────▼───────────────────┐
│ SUPABASE CLOUD (PostgreSQL 15+)  │  │ EXTERNAL INTEGRATIONS            │
│ • PostgreSQL Database Tables     │  │ • Antigravity PO Laravel Cloud   │
│ • Supabase Storage ('rma-photos')│  │ • Google Workspace SMTP          │
│ • Row-Level Security (RLS)       │  │ • 4 External Client Systems      │
└──────────────────────────────────┘  └──────────────────────────────────┘
```

- **Hosting & Edge**: Deployed on **Vercel** (`rma.pingconmarketing.com`).
- **Database & Storage**: **Supabase** (`https://lschluviltzsknptwgrz.supabase.co`).
- **Frontend Framework**: **React 18** with **Vite 6**, pure CSS utilities, and Tailwind CSS.
- **API Runtime**: Node.js 20 ESM Serverless Functions under `/api/...`.
- **API Documentation**: **Scalar API Reference** CDN rendered at `/docs` reading dynamic OpenAPI 3.1 JSON generated via **Zod** and `@asteasolutions/zod-to-openapi`.

---

## 4. Key Modules & Functional Workflows

### A. Public Reporter & Strictly Single-Item Intake (`/` or Default View)
- **Strictly Single-Item Intake (1 RMA = 1 Product Line Item = 1 Unique QR)**:
  - Multi-item Batch RMAs and the `"Add Another Item"` staging manifest have been permanently removed so every returned item gets its own standalone RMA number (`RMA-YYYY-XXXXX-XXXXX`) and unique QR code.
  - Reporter Name, Contact, and Store/Branch remain auto-saved in the browser so reporting multiple damaged items sequentially takes seconds with zero re-typing.
  - For each report: collects Barcode / SKU, Quantity, Packaging Unit (`pc`, `carton`, `box`, `case` with required `pieces_per_case`), Defect Reason dropdown (7 standardized options), and proof photos.
  - Header & Paperwork: Renders strictly ONE bordered Section 3 field (`3. Supplier Name (Optional)` via `<SupplierInput />` on Supplier RTV vs `3. Company / Store Name (Optional)` on Customer Hub), Sales Invoice (SI#), Delivery Receipt (DR#), Purchase Order (PO#), AI-powered paperwork OCR photo capture, and reporter contact details. Internal `<EmailRecipientsEditor />` is **strictly removed from the Public Portal (`/`)** for all users across Live and Test Mode.
- **Instant Barcode/QR Scanner**: Uses device camera via `html5-qrcode` to scan EAN/UPC barcodes and auto-queries product catalog.
- **Auto-Fill & Quantity Counter**:
  - Scanning increments item quantity automatically.
  - Volume controls: `[-]` and `[+]` buttons plus direct numerical input.
- **Unified Live Timestamped Camera & Paperwork AI**: All photo sections expose strictly **`Take Photo`** (opening full-bleed `object-cover` `<CameraCaptureModal />` stamping live PHT time, Street/ZIP GPS & operator tag) and **`Upload from Gallery`** (zero 3-way `Capture Mode` toggles or raw `capture="environment"` triggers). Paperwork Zone 2 validates SI/DR/PO documents via Gemini Flash AI.
- **Pinpoint Dock GPS & Maps Pins**: Captures geolocation (`latitude`, `longitude`, `accuracy <= 150m`), resolves Priority 1 `known_gps_locations` geofence anchors (default Pingcon Warehouse: `64 Mendez Rd, Baesa, Quezon City, Metro Manila 1106`), Priority 2 Google Geocoding, or Priority 3 Nominatim `zoom=18` via `/api/v1/products/lookup?action=reverse-geocode`, and builds `/maps/place/{address}/@{lat},{lng},18z` links via `getGpsMapUrl`.
- **Unified Printable QR Card & Multi-RMA Sheet Studio (`ReturnQRModal.jsx`)**: Uses ONE unified centered B&W QR Card design inside `#rma-qr-batch-sheet-root` and isolated `iframe.srcdoc` printing (`printIsolatedElement`, never `window.print()`) across preview, **`Save QR (PNG)`** download, and **`Resize / Print QR` / `Print Selected QRs`** printing — displaying Item Name, Barcode/SKU, **Quantity & Unit**, Defect Reason, and Reporter (no redundant Supplier clutter), per-QR mm/zoom resizing, **`➕ Add More RMA QRs to Sheet`** + `Add Recent Session QRs` (strictly session/mode isolated), dynamic paper sizing defaulting to **US Letter (`8.5in x 11in`)**, and Multi-RMA **`Auto-Fit All to 1 Page`** or **`Multiple Pages`** modes.

### B. Admin & Streamlined Operational Hubs (`/admin`)
- **Gate Authentication & Admin-Only Test Recipients**: Super Admin Test Mode / Live Mode OTP verification and Google Identity Lock invite gatekeeper (`GatekeeperPinModal.jsx`). Admin-only Test Mode recipients (`rma_settings.test_email_recipients` & `test_email_recipients_by_type`, editable in Settings & Matrix Modal, never exposed on `/`) route Sandbox dispatches with **`[TEST] `** as the first subject word (`RMA-TEST-`, `CM-TEST-`, `RTV-TEST-`, `[TEST_MODE]`, default Sandbox `mgan@pingconmarketing.com`). **`store_branch` is strictly `null`/omitted across all Supplier RTV (`supplier_outbound`) submissions, UI (`SupplierClaimsTab`, `QuickRMAActionModal`, `RmaEmailEditorView`), emails, and `.xlsx` exports.**
- **4-Step Workflow, 10-Calendar-Day SLA & Automatic Single-Item `.xlsx` Sync (`followUpWorkflow.js` + `dailyFollowUpHandler.js` + `imapReplySyncHandler.js`)**: Tracks Step 1 Report Date, Step 2 Waiting for Pickup/Handover (`Day N of 10` Asia/Manila), Step 3 Picked Up/Handover Date, and Step 4 Case Close per standalone single-item RMA across both Supplier RTV and Customer Hub; auto-disposes unclaimed >10-day items (`status: 'resolved'`, `5- Scrap / Dispose`, `Disposal / Scrap Area`) routing internal-only alerts via the dedicated **`rma_auto_disposed`** profile in Settings (`email_recipients_by_type` / `test_email_recipients_by_type`, falling back to `rma_scrapped` → `new_rma` → global/sandbox with all external supplier emails stripped); automatically sends daily follow-ups & matrices at configurable `HH:mm Asia/Manila` schedules (default **`13:00` PHT**; zero manual `Send Follow-Up`, `Upload Edited .xlsx`, or `Check Email .xlsx Replies` UI buttons); provides **`resetReportToPending`** (`🔄 Reset Timeline` / `↩️ Reset to Pending`) preserving Supplier Name & Emails; uses `'Serial No.'` as Column A in the 4-column Field|Value mirror (including `Warehouse Location`, `Account Executive (AE)`, `AE Email`); and polls Gmail every 60s in Admin & via cron (`UID SEARCH SINCE` 2-day window, recursive nested MIME `.xlsx` extractor) updating each standalone `rma_reports` row directly with strict Test (`RMA-TEST-`) vs Live isolation. `RMA Restocked` and `RMA Scrapped` lifecycle emails include all damaged item intake photos (`collectIntakePhotosFromReports`) inline and attached.
- **Streamlined Quick Actions Modal (`QuickRMAActionModal.jsx`)**:
  - Focused strictly on **Stream Switcher** (`Customer Hub` <-> `Supplier RTV`), prominent **4-Choice Outcome & Pickup Banner** (`Open 4-Choice / Pickup Window`), **Split Qty** (`-B`, `-C` tickets), **Edit Details & Documents** (with real-time `ProductAutoSuggest`, `Batch / Lot #`, `Warehouse Location`, `AE Name`, `AE Email`), **Credit Memo Launch**, and **RMA Audit Trail**.
- **Customer Hub 4-Choice, 5x10 Multi-Photo Pickup, Plate OCR & US Letter Copy Controls (`SimpleSupplierRtvWizardModal.jsx` + `SupplierPickupFormModal.jsx`)**:
  - `CustomerHubTab` houses both `Customer Returns` and the relocated **`Credit Memos Ledger`** sub-tabs symmetrically across Live Mode and Test Mode Sandbox (4 top-level Admin tabs, 5 symmetrical KPI cards).
  - Customer-perspective 4-choice triage (`customer_credit`, `customer_exchange`, `scrap`, `restock_good`) generates plain B&W US Letter **Customer Credit Return Form** & **Customer Buffer Replacement Form**, matching Supplier RTV (`debit`, `replacement`, `scrap`, `restock`).
  - Driver Pickup Verification captures up to **10 photos per slot (50 total across 5 slots: `driver_license_front`, `driver_license_back`, `truck_plate`, `driver_handover`, `pickup_items`)**, runs Gemini OCR for PH Government IDs and Truck Plates (`POST /api/upload-photo?action=inspect-plate`), enforces mandatory manual `processed_by`, supports separated-page presets (`1+1`, `2+1`) plus custom `ourCopyCount` + `counterpartyCopyCount` (e.g. `2 + 2 = 4` papers), and sends 4 lifecycle emails with generated **PDF form attachments** (`Debit-Claim-Form-*.pdf` with `Explanation / Defect Notes` and omitting `Store / Branch` & `Warehouse Location`; `Replacement-Form-*.pdf`).
- **Consolidated Multi-RMA Pickup Forms & Edit Claim Safety**:
  - **Supplier RTV Consolidated Pickup Processing**: Select multiple standalone single-item RMAs in `SimpleSupplierRtvWizardModal`, issue ONE shared `RTV-` / `RTV-TEST-` claim number across them, toggle **Auto-Combine Identical Items**, and send one consolidated email + PDF. When **editing** an existing claim, removing any RMA automatically reverts it back to `Pending` via `resetReportToPending` and defaults **`Send / Re-send Pickup Notification Email`** to unchecked so zero duplicate emails are sent.
  - **Overall RMA Matrix (`.xlsx`) & Daily 1:00 PM PHT Auto-Email**: Frozen-pane, auto-filtered Excel workbook with daily returned piece counts (`YYYY-MM-DD`), Good/Bad stock split, workflow statuses, and optional 0-return catalog SKUs; automatically generated and emailed daily at 1:00 PM `Asia/Manila` (`05:00 UTC` via `/api/send-email?action=daily-matrix`) to configured Live `To` + `CC` recipients, or triggered manually via **Send Daily Matrix Now** in Settings.
  - **Multi-Recipient & Never-Expiring Email RMA Editor**: New RMA Alert email links authorize the Primary `To` and ALL `CC` recipients on that notification with permanent validity (`No Expiry • Revocable by Admin`).
- **SKU & Product Name Auto-Population (`ProductAutoSuggest.jsx`)**:
  - Bi-directional case-insensitive lookup across Supabase `products` and coworker's Laravel Cloud SQL (`erply_products`) via `/api/v1/products/lookup`.

### C. Finance & Credit Memo Engine (Single & Multi-RMA Consolidated)
- **Single & Consolidated Issuance (`CreditMemoModal.jsx`)**: Generates official Credit Memo vouchers (`CM-YYYY-XXXX` / `CM-TEST-YYYY-XXXX`) linked to one or multiple Customer Inbound RMAs (`+ Consolidated Credit Memo (N RMAs)`), enforcing Missing-SKU Validation Guard and >₱10,000 Super Admin Governance, with itemized breakdowns persisted safely in `rma_settings.consolidated_cm_items_store` (zero `PGRST204` schema errors).
- **12% VAT Calculations**: Unit price (net / VAT-inclusive) with percentage deduction chips (100%, 90%, 75%, 50%, 25%) and `Pull Out Date (YYYY-MM-DD)` + `Analiza B. Benoza` Finance Head default.
- **US Letter B&W Printable Vouchers (`CreditMemoVoucherModal.jsx`)**: Renders crisp pure black-and-white **US Letter (`8.5in x 11in`)** single and multi-item consolidated PDF/print vouchers (`CONSOLIDATED (N RMAs)`) with separated pages and customizable copy counts (`1+1`, `2+1`, `Our Company Copies` + `Customer Copies` e.g. `2 + 2 = 4`), plus `.xlsx` exports with 12% VAT breakdown (inside `Customer RMA Hub` -> `Credit Memos Ledger`).

### D. Multi-System REST API v1
- **Protected Endpoints**: Full CRUD for RMA reports, catalog products, and credit memos.
- **Key Authentication**: Validates `x-api-key` or `Authorization: Bearer <key>`.
- **SHA-256 Hashed**: Secret keys (`sk_live_rma_...`) are hashed using SHA-256 before storage; raw keys are never saved in the database.
- **Client Identity Injection**: Each request automatically identifies the client system (`Primary System (Mine)`, `Jarmen`, `Jelo`, `Arlito`) for auditing.
- **Key Management UI**: Super Admin can view masked keys (`sk_live_...4a2b`), monitor last used timestamps, rotate keys, and revoke keys.

### E. Code-First Interactive Docs & Automated Project Context (`/docs` & `/api/context`)
- **Dynamic OpenAPI 3.1 Specification**: All route schemas defined in `api/_lib/schemas/*.schema.js` using Zod. `api/_lib/openapiRegistry.js` compiles schemas dynamically into OpenAPI 3.1 JSON at `/api/openapi.json` at runtime on every request with zero drift.
- **Interactive Playground**: Served at `/docs` using Scalar with multi-language code snippets (cURL, JavaScript, Python) and an **Authorize** modal for live testing.
- **Automated Living Project Context (`PROJECT_CONTEXT.txt`)**:
  - Automatically compiled during `npm run build` by `scripts/build_context.js`, embedding directory tree, package dependencies, and 109+ project source files.
  - Deployed directly to `/PROJECT_CONTEXT.txt` (static edge CDN asset) and `/api/context` (via `api/docs.js?format=context`) with standard CORS, cache headers, and timestamp metadata. Never goes out of date.

---

## 5. Complete Database Schema (Supabase PostgreSQL)

### 1. `public.rma_reports` (Return Reports)
| Column | Type | Description |
| :--- | :--- | :--- |
| `id` | `bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY` | Auto-incrementing record ID |
| `rma_number` | `text UNIQUE NOT NULL` | Formatted identifier (e.g. `RMA-20261026-8941`) |
| `barcode` | `text NOT NULL` | Scanned product barcode |
| `code` | `text` | SKU / Item Code (e.g. `P2678P`) |
| `name` | `text NOT NULL` | Product description |
| `quantity` | `integer DEFAULT 1` | Returned item quantity |
| `supplier_name` | `text DEFAULT 'Savemore'` | Vendor / Supplier name |
| `price` | `numeric(12,2) DEFAULT 0.00` | Net unit price |
| `price_with_vat` | `numeric(12,2) DEFAULT 0.00` | Unit price inclusive of 12% VAT |
| `unit_name` | `text DEFAULT 'pc'` | Packaging unit (pc, box, case, pack) |
| `status` | `text DEFAULT 'pending'` | `pending`, `received_at_dock`, `under_inspection`, `picked_up`, `credit_memo_issued`, `resolved`, `closed`, `rejected` |
| `warehouse_location` | `text` | Standardized warehouse area (`Good Stock Area`, `Supplier Return Area (RTV)`, `Disposal / Scrap Area`) |
| `reason` | `text` | Damage / defect reason |
| `explanation` | `text` | Detailed notes |
| `photos` | `jsonb DEFAULT '[]'::jsonb` | Array of uploaded intake & 5 pickup photo URLs |
| `gps_latitude` | `numeric(10,7)` | Dock GPS latitude |
| `gps_longitude` | `numeric(10,7)` | Dock GPS longitude |
| `gps_address` | `text` | Pinpoint geofence (`known_gps_locations`) or reverse-geocoded Street, Barangay, City, Region & ZIP address |
| `reporter_name` | `text` | Customer or warehouse lead name |
| `reporter_contact`| `text` | Verified Google email / contact phone |
| `reported_by` | `text` | Attribution tag (e.g. `Partner System (API)` or `Reporter`) |
| `ae_name` | `text` | Assigned Account Executive |
| `ae_email` | `text` | AE notification email |
| `expiry_date` | `date` | Product expiration date (`YYYY-MM-DD`; required for Supplier RTV & Test Mode) |
| `parent_rma_id` | `bigint REFERENCES rma_reports(id)` | Source ticket ID for Single-Item Partial Quantity Split (`-B`, `-C`); `null` on standard standalone RMAs |
| `is_parent` | `boolean DEFAULT false` | Legacy column (always `false`; multi-item Batch RMAs removed) |
| `items` | `jsonb DEFAULT '[]'::jsonb` | Legacy column (always `[]`; 1 RMA = 1 Product Line Item) |
| `total_items` | `integer DEFAULT 1` | Always `1` |
| `total_quantity` | `integer DEFAULT 1` | Mirrors `quantity` |
| `disposition` | `text` | 4-Choice outcome (`Debit Claim`, `Replacement / Exchange`, `Scrap`, `Restock`) or legacy triage label |
| `is_test` | `boolean DEFAULT false` | Strict Test Mode Sandbox isolation flag (`[TEST_MODE]`, `RMA-TEST-`) |
| `ai_document_metadata` | `jsonb` | OCR paperwork metadata, `supplier_pickup` (5 photos + `claim_number` + emails), & `workflow_resolution` |
| `created_at` | `timestamptz DEFAULT now()` | Timestamp of intake (rendered in `YYYY-MM-DD HH:mm` Asia/Manila) |

### 2. `public.products` (Wholesale Catalog)
| Column | Type | Description |
| :--- | :--- | :--- |
| `id` | `bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY` | Internal ID |
| `barcode` | `text UNIQUE NOT NULL` | Primary lookup barcode |
| `code` | `text` | SKU Code |
| `name` | `text NOT NULL` | Official item title |
| `price` | `numeric(12,2) DEFAULT 0.00` | Net price |
| `price_with_vat` | `numeric(12,2) DEFAULT 0.00` | Price with VAT |
| `supplier_name` | `text DEFAULT 'Savemore'` | Master supplier |
| `brand_name` | `text` | Brand name |
| `unit_name` | `text DEFAULT 'pc'` | Unit |
| `image_url` | `text` | Reference photo URL |
| `is_verified` | `boolean DEFAULT true` | Admin-verified catalog status |
| `created_at` / `updated_at` | `timestamptz` | Audit timestamps |

### 4. `public.credit_memos` (Finance Credit Vouchers)
| Column | Type | Description |
| :--- | :--- | :--- |
| `id` | `bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY` | Record ID |
| `credit_memo_number` | `text UNIQUE NOT NULL` | Voucher code (e.g. `CM-20261026-4412`) |
| `rma_number` | `text NOT NULL` | Associated RMA report number |
| `barcode` | `text NOT NULL` | Product barcode |
| `product_name` | `text NOT NULL` | Product description |
| `sku` | `text` | Item SKU |
| `supplier_name` | `text` | Vendor name |
| `pull_out_ref` | `text NOT NULL` | Physical pull-out voucher / slip reference |
| `pull_out_date` | `date DEFAULT CURRENT_DATE`| Date of warehouse pull-out |
| `quantity` | `numeric DEFAULT 1` | Credited quantity |
| `unit_price` | `numeric(12,2) DEFAULT 0.00` | Unit price used for deduction |
| `amount` | `numeric(12,2) DEFAULT 0.00` | Total calculated amount |
| `credit_amount` | `numeric(12,2) NOT NULL` | Final approved credit amount |
| `credit_issued_by` | `text NOT NULL` | Issuer name or API client tag |
| `status` | `text DEFAULT 'issued'` | Status (`issued`, `applied`, `void`) |
| `created_at` | `timestamptz DEFAULT now()` | Issuance timestamp |

### 5. `public.api_keys` (SHA-256 API Key Vault)
| Column | Type | Description |
| :--- | :--- | :--- |
| `id` | `uuid PRIMARY KEY DEFAULT gen_random_uuid()` | Key UUID |
| `name` | `text NOT NULL` | System name (`Primary System`, `Jarmen`, `Jelo`, `Arlito`) |
| `key_hash` | `text UNIQUE NOT NULL` | SHA-256 hash of secret key (64 hex characters) |
| `masked_key` | `text NOT NULL` | Masked representation (e.g. `sk_live_...e6c6`) |
| `is_active` | `boolean DEFAULT true` | Active flag |
| `rate_limit` | `integer DEFAULT 60` | Max requests per minute |
| `expires_at` | `timestamptz` | Optional expiry timestamp |
| `last_used_at` | `timestamptz` | Auto-updated on valid API calls |
| `created_at` | `timestamptz DEFAULT now()` | Created date |

---

## 6. API Endpoints Map

All endpoints below reside under `https://rma.pingconmarketing.com`:

| Method | Endpoint | Auth Required | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/docs` | Public | Interactive Scalar API documentation |
| `GET` | `/api/openapi.json` | Public | Dynamic OpenAPI 3.1 schema compiled runtime from Zod |
| `GET` | `/api/context` | Public | Auto-compiled consolidated `PROJECT_CONTEXT.txt` |
| `GET` | `/PROJECT_CONTEXT.txt`| Public | Edge CDN static copy of consolidated project context |
| `GET` | `/api/v1/health` | Semi-Public | Server health, latency, caller identity |
| `GET` | `/api/v1/rma` | **Yes** | List & filter RMA reports (supports `disposition`, `condition_grade`, `warehouse_location`, `status`, `barcode`, `search`) |
| `POST` | `/api/v1/rma` | **Yes** | Submit a new strictly single-item RMA return report (`400 BATCH_RMA_REMOVED` if `items.length > 1`) |
| `GET` | `/api/v1/rma/:id` | **Yes** | Get single RMA report by ID or RMA number |
| `PATCH`| `/api/v1/rma/:id` | **Yes** | Update RMA report (permits `disposition`, `status`, `warehouse_location`, `notes`) |
| `DELETE`| `/api/v1/rma/:id` | **Yes** | Delete RMA report (triggers cascading Google Drive photo cleanup) |
| `GET` | `/api/v1/products` | **Yes** | Search product catalog by barcode or name |
| `POST` | `/api/v1/products` | **Yes** | Create or upsert a product record |
| `GET` | `/api/v1/products/:id`| **Yes** | Get product details by barcode or ID |
| `GET` | `/api/v1/credit-memos`| **Yes** | List credit memos |
| `POST` | `/api/v1/credit-memos`| **Yes** | Issue a credit memo voucher (editable Finance Head) |
| `GET` | `/api/v1/credit-memos/:id`| **Yes** | Get single credit memo voucher (historical records render in unified Dual-Copy Letter format in UI) |
| `GET` | `/api/v1/rma-email-edit`| **Google JWT + Invite** | Load scoped RMA record for multi-recipient (`To` + `CC`) never-expiring email editor link (enforces Live/Test isolation) |
| `PATCH`| `/api/v1/rma-email-edit`| **Google JWT + Invite** | Save scoped single-item RMA product/SKU/price/expiry/lot/warehouse/AE/SI/DR/PO updates (routed via `/api/v1/rma?action=email-edit`) |
| `GET`/`POST` | `/api/send-email?action=daily-matrix` | **Cron Secret / Admin JWT** | Daily 1:00 PM PHT (`05:00 UTC` / editable `HH:mm Asia/Manila`) automated & manual Overall RMA Matrix, Daily Summary & 3-Tab Audit Matrix (`.xlsx`) email dispatcher (`API_ROUTE_COUNT === 12`) |
| `POST` | `/api/send-email?action=encrypt-xlsx` | **Portal / Public** | Encrypts client-generated `.xlsx` bytes (`{ fileBase64 }`) with ECMA-376 password protection using `rma_settings.xlsx_protection_config` when enabled (`API_ROUTE_COUNT === 12`) |
| `GET`/`POST` | `/api/send-email?action=daily-followup` | **Cron Secret / Admin JWT** | Automated 10-Calendar-Day follow-up email dispatcher (`13:00` PHT default / editable `HH:mm`, `&syncReplies=1`), pickup case-close stopper, and >10-day unclaimed auto-dispose (`API_ROUTE_COUNT === 12`) |
| `GET`/`POST` | `/api/send-email?action=sync-email-replies` | **Cron Secret / Admin JWT** | Automatic 60s Admin & Cron Gmail IMAP `SINCE` (2-day recursive MIME) `.xlsx` reply poller supporting single-item 4-column Field|Value edits and `[TEST_MODE]` isolation (`API_ROUTE_COUNT === 12`) |
| `POST` | `/api/send-email?action=ingest-xlsx-reply` | **Admin JWT / Cron Secret** | Parses & applies edited single-item RMA Alert mirror `.xlsx` bytes directly to `rma_reports` (`Serial No.` + legacy headers, Test vs Live guarded, `API_ROUTE_COUNT === 12`) |
| `GET` | `/api/v1/products/lookup?action=reverse-geocode` | Public | Resolves `lat`/`lon` via Priority 1 `rma_settings.known_gps_locations` geofence anchors, Priority 2 Google Geocoding, or Priority 3 Nominatim `zoom=18` into Street/Barangay/City/Region/ZIP |
| `POST` | `/api/upload-photo` | **Public / Session** | Photo upload + Gemini Vision OCR endpoints (`?action=inspect-paperwork`, `?action=inspect-driver-id`, `?action=inspect-plate`) |
| `GET` | `/api/v1/api-keys` | Admin | List all registered API keys (masked) |
| `POST` | `/api/v1/api-keys` | Admin | Generate a new API key (shows secret once) |
| `PATCH`| `/api/v1/api-keys/:id`| Admin | Rotate an API key |
| `DELETE`| `/api/v1/api-keys/:id`| Admin | Revoke and delete an API key |

---

## 7. Active Client Keys for Cross-System Testing

| System | Role | Secret API Key (Raw) | Masked Key | Rate Limit |
| :--- | :--- | :--- | :--- | :--- |
| **Primary System (Mine)** | Central Operations | `sk_live_rma_31cbd381bef1941ee7a34471ba3582194d1e538c6b41ebe8` | `sk_live_...ebe8` | 120 req/min |
| **Jarmen** | Wholesale Partner | `sk_live_rma_b68541b70325e2d858fbf11a4adbb6fcc79709c075cee6c6` | `sk_live_...e6c6` | 60 req/min |
| **Jelo** | Operations Partner | `sk_live_rma_574476c1afcf114ccbae34a19a6e4d8c26fce0765a768698` | `sk_live_...8698` | 60 req/min |
| **Arlito** | Inventory Partner | `sk_live_rma_7602959976377c494c5081f98b8556492f725dc0f9be3738` | `sk_live_...3738` | 60 req/min |

---

## 8. Guidelines for AI Studio Assistant Behavior

When answering prompts about this project in Google AI Studio:
1. **Maintain Context Awareness**: All features are already live in production; avoid suggesting boilerplate that ignores existing tables (`rma_reports`, `credit_memos`, `api_keys`).
2. **Preserve Code-First Documentation**: Do not recommend modifying static JSON files for OpenAPI. All documentation is generated using Zod in `api/_lib/schemas/*.schema.js`.
3. **Respect Security Standards**: Never expose plain secret keys in databases. Always use SHA-256 hashes for API key authentication and match client attribution in the audit logs.
4. **Vercel Serverless Best Practices**: Keep serverless functions fast, avoid stateful background daemons, and ensure CORS headers use dynamic origin reflection.

---

## 9. Free-Tier Architecture & Living Documentation Contract

### Free-Tier Operating Constraints:
1. **Vercel Serverless Function Limit (Hobby Cap: 12 Functions)**:
   - The project is strictly architected with **exactly 12 serverless endpoints** in `api/`:
     `api/docs.js`, `api/send-email.js`, `api/upload-photo.js`, `api/v1/health.js`,
     `api/v1/api-keys/index.js`, `api/v1/api-keys/[id].js`, `api/v1/credit-memos/index.js`, `api/v1/credit-memos/[id].js`,
     `api/v1/products/index.js`, `api/v1/products/[id].js`, `api/v1/rma/index.js`, `api/v1/rma/[id].js`.
   - Never add a 13th function file directly in `api/`. Auxiliary routes must use rewrites or existing handlers.
2. **Vercel Serverless Execution Timeout (10-Second Hobby Cap)**:
   - Proof photos are **NEVER** proxied uncompressed through serverless functions.
   - All captures are aggressively compressed directly in the browser via Canvas API to WebP (1280px max dimension, quality 0.7), reducing 4MB–10MB phone uploads to ~80KB–180KB (>95% reduction).
   - `/api/upload-photo` features an active 7.5s abort timeout guard.
3. **Supabase 1 GB Storage Cap & Google Workspace Drive Hybrid Storage**:
   - Primary: Proof photos upload directly to company Google Workspace Shared Drive (`keysysincorporated.com` / `pingconmarketing.com`) using zero-dependency OAuth2 JWT service account integration.
   - Clean Organized Hierarchy:
     * `RMA-Reports-Item/{RMA_NUMBER}/{PHOTO_FILES}`: Proof of damaged/expired merchandise photos.
     * `RMA-Reports-SI/DR/PO/{RMA_NUMBER}/{PAPERWORK_FILES}`: Scanned receipts, delivery slips, and purchase orders.
     * `Products/{SKU} {DESCRIPTION}/{CATALOG_IMAGES}`: Official verified catalog reference images.
   - Cascading Deletion: When an RMA record, customer return, or product is deleted in Admin Hub, all corresponding files in Google Drive and Supabase Storage are systematically purged to reclaim cloud storage space.
   - Fallback: If Google Drive credentials are not configured, seamlessly falls back to Supabase Storage `rma-photos` bucket; tertiary fallback to offline Base64 Data URLs.
4. **Supabase 500 MB Database Quota & Connection Pooler**:
   - All high-frequency query columns (`rma_number`, `barcode`, `supplier_name`, `status`, `created_at`) are indexed via `optimize_free_tier_indexes.sql` to eliminate sequential scans.
   - Serverless functions use `api/_lib/supabase.js` with client caching on `globalThis._supabaseServerlessClient` for warm container connection reuse over HTTPS/REST. Direct DB connections must use Supavisor Transaction Pooler port `6543`.

### Architectural Development Rule: "LIVING DOCUMENTATION CONTRACT"
- **Single Source of Truth**: `docs/MANUAL_QA_TESTING_CHECKLIST.md` is our binding Quality Assurance contract.
- **Mandatory Simultaneous Update**: WHENEVER any developer or AI assistant modifies, adds, or removes any UI button, modal, form input, or API endpoint in this project, they MUST simultaneously update `docs/MANUAL_QA_TESTING_CHECKLIST.md` with the corresponding test cases, location details, actions, expected behaviors, and checkable verification boxes `[ ]`.


---

### 2026-12-04 Upgrades & Critical Security Fixes
- **8 Standardized Defect Reasons**: Added `7- No Label / Damaged Label` and shifted `8- Other Defect` across `DEFECT_REASONS`, API schemas, and docs.
- **Clean Step 2 Email Timelines & Timezone Labels**: Removed relative offset suffixes (`(+0s)`, `(+1m)`) and `Asia/Manila` / `& Manila` text from all email templates; Step 2 header is `STEP 2 DAILY PICKUP TRACKER — DAY 0 TO DAY 10 (FORMAT: MMM DD, YYYY • HH:MM)` with `Day Date (MMM DD, YYYY)` and `Day N: ...` labels.
- **VAT-Aware Price Input & Standardized Excel Price Columns**: Added reusable `VatPriceInput` (`Non-VAT` vs `With 12% VAT` toggle with live `1.12` sync) across all 5 price-editing modals, clarified `Non-VAT` / `w/ 12% VAT` displays, and standardized `Unit Price (Non-VAT, PHP)`, `Unit Price (w/ 12% VAT, PHP)`, `Total Price (Non-VAT, PHP)`, and `Total Price (w/ 12% VAT, PHP)` (with `=SUM(...)` footers) across all Excel workbooks.
- **RBAC & Tab Cleanup**: Restricted `Test Mode Sandbox` (and Sandbox Credit Memos toggle) to `super_admin` only; restricted `Customer & RMA Invites` to `admin` + `super_admin` only; removed the duplicate `Full Audit & Reports` (`rma_reports`) tab.
- **Critical Test Mode Email Isolation Fix**: Hardened `SimpleSupplierRtvWizardModal`, `ProductEditModal`, `notificationService`, and `api/send-email` so Global Test Mode never leaks `[TEST]` emails to Live recipients or Live external suppliers when operating on a Live RMA.
- **Daily Summary Single-Date Picker**: `RMAMatrixExportModal` Daily Summary mode uses a single `Summary Date` picker (`Today` / `Yesterday`), single-day preview stats, and fixed `targetDate` / `dateYmd` handoff.


---

## Project Context Update (2026-12-05)
1. **Missing Barcode Display (`src/utils/rmaHelpers.js`, `QuickRMAActionModal.jsx`, `SupplierClaimsTab.jsx`, `CustomerHubTab.jsx`, `PendingBarcodesModal.jsx`, `api/_lib/rmaEmailEditHandler.js`):**
   - `isMissingBarcodeReport()` ensures any saved non-`NO-LABEL` barcode immediately clears the `"Missing Barcode"` badge, and edit handlers explicitly set `ai_document_metadata.is_unlabeled = false`.
2. **Supplier Emails Directory Single Source of Truth (`AdminSidebar.jsx`, `SupplierDirectoryModal.jsx`, `SettingsTab.jsx`, `SupplierInput.jsx`, `rmaAlertXlsx.js`, `notificationService.js`, `api/_lib/rmaEmailEditHandler.js`):**
   - Strictly visible/editable by `admin` and `super_admin` roles only, isolated between `supplier_directory_store` (Live) and `test_supplier_directory_store` (Test), supporting multiple `To` and `CC` recipients.
   - New RMA `.xlsx` alerts embed a hidden `SupplierDirectory` sheet with non-blocking `<dataValidations>` dropdown + `VLOOKUP` To/CC formulas; email/Excel edits tally matched suppliers and auto-upsert newly typed suppliers.
   - Public Supplier RTV portal (`SupplierInput`) surfaces saved directory names and tallies saved `To`/`CC` recipients onto `ai_document_metadata.follow_up` and `supplier_pickup` on submission.
3. **Instant-QR Reliable DB Sync (`src/App.jsx`):**
   - Core `rma_reports` insert now runs immediately *before* asynchronous Drive photo uploads (preventing dropped inserts and sequence skips like `99 → 101`), while preserving instant QR display and showing live `"Saving to database..."` → `"Confirmed saved to records"` or `"Failed to save to database"` with **Retry Save** and `beforeunload` warning.

---

## Project Context Update (2026-12-09 Batch 2)
1. **Customer Hub Stage-Driven Overhaul (`src/utils/rmaHelpers.js`, `src/components/CustomerHubTab.jsx`, `src/components/TableRowActionsMenu.jsx`, `src/components/CustomerRejectClaimModal.jsx`, `src/components/CustomerWarehouseReceiptModal.jsx`):**
   - `getCustomerRmaStage()` enforces a single source of truth across table rows, card views, stage-aware bulk bar (with `More Actions ▾` dropdown), and QR scanner gating (`pending` → `Dispatch Pickup`, `in_transit_or_incomplete` → `Confirm Arrival` with full batch, `complete_received` → `Process Resolution` / per-row & same-customer bulk `Reject Claim` / `Send to Supplier RTV`, `resolved` → `Edit Resolution` / `Details`).
   - Removed 10-day SLA countdowns from Customer Hub (strictly Supplier RTV only) and unified the independent 3-state Reorder status (`Reorder: No` / `Needs Reorder` / `✓ Reordered`) via `resolveUnifiedReorderState()`.
2. **Non-Blocking Credit Memo Direct Entry (`src/App.jsx`, `src/components/CreditMemoModal.jsx`):**
   - Removed the hard catalog SKU blocker; unassigned-SKU / ₱0.00 RMAs open `CreditMemoModal` with an inline warning and allow direct Product Name, optional SKU, and Unit Price entry (Single & Consolidated modes).
3. **3-Schedule Browser Fallback & Invite Email Chips (`src/App.jsx`, `src/components/CustomerRMAInvitesModal.jsx`):**
   - Admin browser fallback scheduler independently checks `matrixAutoSendTimePht`, `summaryAutoSendTimePht`, and `auditMatrixAutoSendTimePht` (`sendDailyMatrixEmailNow`, `sendDailySummaryEmailNow`, `sendDailyAuditMatrixEmailNow`).
   - `CustomerRMAInvitesModal` uses `EmailChipInput` (`+ Add` + removable chips) across all 3 stream tabs (`customer_inbound`, `supplier_outbound`, `rma_editor`) in both Live and Test modes.


---

## 2026-12-10 Ledger, Template & Reporting Architecture Updates
- **Supplier Debit Claim Template Fix (`forceStream`)**: `DebitClaimsTab` passes `forceStream="supplier"` into `SupplierPickupFormModal` (and `pickupFormPdf.js`), preventing fallback to the Customer Credit Memo template and updating only the top-right reference label to `Credit Memo #: RTV-...` while keeping `SUPPLIER DEBIT CLAIM & PICKUP VALIDATION FORM` and all other Debit Claim labels intact.
- **Customer Credit Memo & Replacement Signature Blanks**: Removed `"N/A"` from unassigned `ACCOUNT EXECUTIVE` and `"(Customer Signature)"` from `RECEIVED & ACKNOWLEDGED`, leaving clean writing lines while preserving editable `FINANCE HEAD` (`Analiza B. Benoza`).
- **3-Status Lifecycle & Multi-Chip Deduction SI #(s)**: Removed `Acknowledged` system-wide; standardized Debit Claims, Credit Memos, Customer Replacements, Supplier Replacements, and `/api/v1/credit-memos` (`GET`/`POST`/`PATCH`) on `generated`, `settled`, and `cancelled` with optional 0/1/multiple `deduction_si_numbers` chips (`LedgerStatusModal.jsx`) plus Admin Delete/Void on Debit Claims.
- **6 Separated Live & Sandbox Logs**: Admin Sidebar separates **Customer Hub** (`Customer Returns`, `Customer Credit Memos`, `Customer Replacements`) and **Supplier RTV** (`Supplier Claims (RTV)`, `Debit Claims Ledger`, `Supplier Replacements`) strictly for Live records (`!isTestRecord`), mirrored 1:1 in **Test Mode Sandbox** (`isTestRecord === true`).
- **4 Dedicated `.xlsx` Ledger Reports & Default-Disabled Auto-Send Scheduling**: `src/utils/exportLedgerXlsx.js` + `api/_lib/ledgerReportEmailHandler.js` (`POST /api/send-email?action=ledger-report`) power Download & Email Now across all 4 ledgers, with email recipient profiles defaulting to `new_rma` and auto-send schedules disabled by default (`enabled: false`) in `SettingsTab.jsx`.

- **Debit Claims Ledger Overhaul (`DebitClaimsTab.jsx`, `supplierClaimService.js`, `App.jsx`, `LedgerStatusModal.jsx`, `SupplierPickupFormModal.jsx`, `exportLedgerXlsx.js`)**: Added multi-select checkboxes + Bulk Action Bar (`Update Status`, `Print Forms`, `Export Selected (.xlsx)`, Admin `Delete Selected`) backed by atomic `updateMultipleClaimsStatus` and `deleteMultipleClaims`; compacted multi-RMA rows to max 2 `whitespace-nowrap` pills + expandable `+N more` tray; switched to exact `YYYY-MM-DD HH:mm PHT` timestamps, `Total Pieces` / `Total Pieces Claimed` labels, `SN` column, Supplier filter, sorting, `TablePagination`, Mobile Card View, live `counts.debitClaims` badge in `AdminSidebar`, `Escape`-to-close in `LedgerStatusModal`, and single-scroll Print Form body to eliminate mobile toolbar clipping.
- **Clone Live Records to Test Mode Sandbox & Zero-Email Leak Defense (2026-12-15B)**: Added `src/utils/cloneToTestMode.js`, `src/services/cloneToTestModeService.js`, and `src/components/CloneFromLiveModal.jsx` enabling `super_admin` operators to clone Live Customer RMAs, Supplier RTVs, Credit Memos, Debit Claims, and Replacements into isolated `-TEST-` Sandbox copies (via Live row `⋯ More` menus or `TestModeSandboxTab → Import from Live`) with duplicate-clone confirmation, `Linked from Live` badges across Desktop & Mobile, deep client-side email scrubbing, and server-side `-TEST-` auto-escalation in `api/send-email.js`, `api/_lib/rmaApiSerializer.js`, and `api/_lib/dailyFollowUpHandler.js`.
- **Multi-RMA Confirm Warehouse Arrival (2026-12-18B)**: Enhanced `src/components/CustomerWarehouseReceiptModal.jsx` (receiving already-loaded `availableReports` from `CustomerHubTab.jsx` and `App.jsx` with zero extra Supabase egress) with an inline **Add RMA** picker for eligible `in_transit_or_incomplete` Customer Hub RMAs, dynamic per-RMA quantity/shortage/reorder/remove controls, shared warehouse arrival photos, and multi-customer contact isolation (`preservePerReportContact` in `catalogService.js` + per-stop phone scoping in `notificationService.js`).
