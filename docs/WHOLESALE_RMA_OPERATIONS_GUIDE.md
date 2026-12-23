# Wholesale RMA Portal v2 — Comprehensive Operations Manual

**Document Version:** 2.1.0  
**Target Systems:** Public Intake Portal, Warehouse Operations, Finance & Credit Accounting, Supplier RTV, Headless REST API  
**Environment:** Production (`https://rma.pingconmarketing.com`)  
**Database Backend:** Supabase PostgreSQL (`lschluviltzsknptwgrz.supabase.co`)  
**ERP Integration:** Laravel Cloud Enterprise Catalog (`purchase-order-db-production-ff1oho.laravel.cloud`)  

---

## Executive Summary & Workflow Lifecycle

The Wholesale RMA Portal v2 is an enterprise reverse logistics and return merchandise authorization platform engineered for high-volume wholesale distribution (covering Pingcon Marketing, Bonita Mills, Keysys Incorporated, A2Z2GO Logistics Supply, and Savemore/Liwayway supplier lines).

```mermaid
flowchart TD
    A["1. Dock Arrival & Public Scan\n(/ on Mobile/Desktop)"] --> B{"Barcode in Catalog?"}
    B -- Yes --> C["Auto-Populate Product Specs\nCapture Dock Proof & GPS\nGenerate RMA # & B&W Box Sticker"]
    B -- No --> D["Flag as 'Awaiting SKU'\nCapture Unidentified Item\nStaff Alert Dispatched"]
    C --> E["2. Physical Intake & Box Labeling\nPrint Resizeable B&W QR Sticker\n(US Letter 8.5x11in) Attach to Box"]
    D --> F["Admin SKU Assignment\nCase-Insensitive Multi-Catalog Auto-Suggest\n(Supabase + ERPLY ERP erply_products)"]
    F --> C
    E --> G["3. Streamlined 4-Choice Outcome & 5-Photo Pickup\nDebit Claim / Replacement / Scrap / Restock\nSplit Qty (-B, -C) & Stream Switcher"]
    G --> H{"Customer Credit Memo\n> ₱10,000?"}
    H -- Yes --> I["Super Admin Authorization Required"]
    H -- No --> J["Standard Admin / Finance Approval"]
    I --> K["4. Finance Credit Memo (Single & Consolidated)\n12% VAT Breakdown, US Letter B&W Voucher\nIssue CM-YYYY-XXXX / CM-TEST-YYYY-XXXX"]
    J --> K
    K --> L["5. Supplier Chargeback (Single & Batch RTV)\nUnified US Letter B&W Debit/Replacement Form\n5-Photo Pickup + PDF Lifecycle Emails"]
    L --> M["6. Headless REST API Sync & Overall Matrix (.xlsx)\nPartner Systems via SHA-256 API Key Vault\n& Frozen-Pane Excel Workbooks"]
```

### Consolidated Enterprise Operational Architecture

The Admin Workspace provides 4 crystal-clear, segregated operational hubs:
1. **Saved Products Catalog** (`adminActiveTab === 'products'`): Verified master SKU catalog with multi-vendor auto-suggest, ERP sync, **Same-Row Barcode/SKU Versioning (Case A)**, **Cross-Barcode Old/New Transition Linking (Case B)**, and **Display-Only Multi-Supplier Visibility**.
   - **Case A (Same Barcode, Changed SKU / Price / Name / Info):** Kept on **one single row** per barcode. Both old and new versions are preserved in `sku_versions` with a selectable **Default** (`default_version_id`) mirrored to top-level columns so future barcode scans automatically prefill and save using the active Default version. Re-saving an unchanged product never creates duplicate identical versions (`Version 2`..`Version 4`), and editing a product's canonical description automatically updates linked RMAs sharing that barcode and matching/blank SKU (preserving existing status, Customer Hub vs. Supplier RTV isolation, and never touching different-SKU historical RMAs or spamming duplicate RMA emails).
   - **Mobile-Safe Barcode & SKU Auto-Suggest (`ProductAutoSuggest`):** Supports searching by **Barcode** (`mode="barcode"` in both `ProductEditModal` and `QuickRMAActionModal` for `super_admin`, `admin`, and `inventory_staff`), **SKU** (`code`), or **Description** (`name`) across both Saved Products and Coworker's Live Catalog API in parallel, with an 8px touch-scroll-vs-tap threshold so scrolling mobile search results never accidentally selects an item, plus `AbortController` request cancellation for a responsive spinner.
   - **Honest Supplier Clearing & `"Pending Assignment"` Display:** Deleting/clearing a Saved Product's Supplier Name in `ProductEditModal` explicitly persists `"Pending Assignment"` (never reverting to `'Savemore'` or historical RMA suppliers) and immediately displays an amber `"Pending Assignment"` badge in both Table and Grid views.
   - **Awaiting SKU Exact-Barcode Batch Assignment (`PendingBarcodesModal`):** When multiple pending RMAs share the exact same unknown barcode, the queue highlights the shared RMA count (`N RMAs share this barcode`), lists affected RMA numbers inside the details form, and requires explicit count confirmation before batch-updating all matching pending RMAs together (strictly preserving Customer Hub vs. Supplier RTV `supplier_name` isolation).
   - **Public Portal Unregistered-Barcode Description Reuse (`api/_lib/lookupHandler.js`):** When a scanned barcode is confirmed unregistered in both Saved Products and Live Catalog API, a single column-scoped `LIMIT 10` Live `rma_reports` lookup auto-populates the most recently reported real item description (ignoring deleted, Test Mode, and placeholder entries) so dock staff do not retype the same item name repeatedly.
   - **Test Mode Sandbox Multi-Select Live-to-Test Cloning (`CloneFromLiveModal` + `cloneToTestModeService.cloneBatchToTestMode`):** Super Admins can multi-select Live records (or Select All Visible) and batch-clone them into Test Mode Sandbox with unique `-TEST-` reference numbers, live progress feedback, and a single post-batch data refresh.
   - **Case B (Changed Barcode, Same SKU / Info):** Saved as separate rows per barcode (`1 SKU → Many Barcodes`) with explicit **Old Barcode ↔ New Barcode** transition badges (`barcode_role`, `replaces_barcode`, `replaced_by_barcode`, plus chronological fallback for legacy shared-SKU rows) and clickable jump-to-barcode links on both rows.
   - **Display-Only Multi-Supplier Clarity:** Visually distinguishes single-supplier items from multi-supplier items (`N Suppliers` indicator + Primary catalog supplier + additional suppliers seen in existing records, with `+N more` overflow toggle) strictly for operator visibility without altering supplier resolution, emailing, or `Pending Assignment` rules.
2. **Customer RMA Hub (Inbound Logistics & Credit Memos Ledger)** (`adminActiveTab === 'customer_reports'`): Unified inbound returns (`rma_type: 'customer_inbound'`), billing document matching (`SI#`/`DR#`/`PO#`), Pickup Team Dispatch (backed by **Customer Directory** pickup destinations, exact addresses, Timestamp Camera proof photos, and enterprise `[Pickup Team Dispatched]` email notifications) → Warehouse Receipt → Resolution workflow, and an integrated **`Credit Memos Ledger`** sub-tab (in both Live Mode and Test Mode Sandbox) with 12% VAT math and multi-copy US Letter vouchers. **Strict Stream Isolation:** Customer Hub RMAs carry **zero** `supplier_name` or Supplier Directory linkage and never trigger the Supplier RTV 10-Calendar-Day Pickup Countdown; supplier assignment occurs **only** when explicitly forwarded to Supplier RTV.
3. **Supplier Hub (RTV Claims)** (`adminActiveTab === 'supplier_claims'`): Unified vendor reverse logistics for warehouse floor defects (`rma_type: 'supplier_outbound'`), 10-Calendar-Day Pickup Follow-Up SLA tracking, and 4-Choice RTV dispositions (`SupplierClaimsTab.jsx`), supporting single and batch vendor debit notes with sequential RTV IDs (`RTV-` / `RTV-TEST-`).
4. **Directory & Locations** (`customer_directory`, `supplier_directory`, `warehouse_locations`): Persistent **Customer Directory** (`customer_directory_store` / `test_customer_directory_store`) storing customer/store names, exact pickup addresses, site contacts, and To/CC emails alongside **Supplier Directory** (`supplier_directory_store` / `test_supplier_directory_store`) and **Warehouse Locations & GPS** — all with strict Live vs. Test Mode storage isolation.
5. **Settings & SMTP** (`adminActiveTab === 'settings'`, Super Admin Only): API key vault, Per-Email Recipient Profiles (`email_recipients_by_type`), strict Live vs. Test Directory isolation, server-side Test Mode SMTP protection (blocks real Live Supplier/Customer Directory emails and unroutable `.local`/`.test`/`.invalid`/`.example` domains from Gmail SMTP delivery while displaying them in the Test Isolation Audit banner), editable `HH:mm Asia/Manila` schedules, Google SMTP notification configuration, and system diagnostics.
6. **Manual Resend Initial RMA Alert Email** (`QuickRMAActionModal` + `⋯ More` row shortcuts on both Customer Hub & Supplier RTV): Enables authorized admins to re-trigger the exact initial RMA alert email (`new_rma` profile + `.xlsx` mirror workbook + inline/CID proof photos + Google Identity-locked editor link) for any RMA whose initial auto-send failed or was missed, with an inline recipient/mode confirmation preview, double-send lock, clear delivery status pill (`Sent` / `Resent` / `Last Send Failed` / `Not Recorded`), and full `audit_trail` + `ai_document_metadata.initial_rma_email` logging.
7. **Resilient Two-Lane RMA Submission & Guaranteed Photo Persistence** (`src/App.jsx`, `src/components/BackgroundSyncQueuePill.jsx`, `src/services/catalogService.js`, `src/services/notificationService.js`, `src/utils/networkRetry.js`, `api/upload-photo.js`):
   - **Fast Lane (Immediate Idempotent DB Save):** Every submitted RMA saves its core row to `public.rma_reports` right away without waiting behind earlier RMAs' photo uploads or alert emails. Retries are idempotent by `rma_number` (lookup-before-retry + `23505` handling, with optional DB unique index migration in `migrate_unique_rma_number.sql`), preventing duplicate rows on network drops.
   - **Slow Lane (Bounded Timeouts, Backoff & `online` Auto-Resume):** Photo uploads (strictly Google Drive via `/api/upload-photo` with 3× exponential-backoff retry — zero Supabase Storage binary fallback for Free-Tier egress protection), DB media sync, and alert email dispatch run with strict `AbortController` timeouts, synchronous `bgSyncJobsRef` updates for reliable **Retry All**, and automatic resume when connectivity returns (`window` `online`) or the mobile browser returns to the foreground.
   - **Strict Remote-URL Photo Integrity (Zero Base64 Fallback):** Raw `data:image/...` base64 strings are never saved to Postgres or sent in `/api/send-email` JSON payloads. `photosSynced: true` is set only after `syncReportMedia` confirms remote `https://` URLs are persisted on the `rma_reports` row so Admin table thumbnails and Gmail alerts stay 100% consistent.
8. **Weekly Consolidated Supplier RMA Reports Workspace** (`adminActiveTab === 'supplier_reports'` under **Supplier RTV → Supplier Reports**, with a compact schedule summary card in **Settings → Schedules**):
   - **Scalable 1,000+ Supplier Operations:** Searchable, filterable (`All Suppliers`, `Not Picked Up`, `Missing Prices`, `Auto-Send On`, `Excluded`, `Missing Email`, `Email Paused`), and paginated (`25 / 50 / 100` per page) table with bulk selection (`Include in Weekly`, `Exclude from Weekly`, `Send Now to Selected`) and individual per-supplier controls (`Preview`, instant `.xlsx` download, `Send`, `Auto-Send` toggle, and per-supplier date range override modal). The schedule panel is collapsed by default so the Supplier Reports table is immediately visible.
   - **Clear Two-Group Separation & Missing Price Warnings:** Both the HTML email/preview and the 2-tab `.xlsx` workbook separate **1. Not Picked Up Yet** (within 10-day window + past 10-day window still physically held at warehouse) from **2. Already Picked Up** (`Debit Claim`, `Replacement`, `Credit Memo`, `Restocked`, `Manually Disposed`, with dedicated `Driver Name` and `Pickup Date & Time`). Items with `₱0.00` price trigger a **`⚠ N unpriced`** badge in the Admin table, a pre-send confirmation warning, a **`Price Notice`** banner + row badge in the email/preview, and a **`Price Status`** column + subtitle warning in Excel.
   - **Verified 2-Tab `.xlsx` & Live Ledger Alignment:** Generates genuine unencrypted 2-tab OOXML `.xlsx` workbooks (`Not Picked Up` A–R & `Already Picked Up` A–V, both starting with Column A = `SN`, plus `Expiration Date`, `Driver Name`, `Pickup Date & Time`, Non-VAT & 12% VAT unit/total prices, row highlighting, and bold `TOTAL` rows) aligned 100% with the live Debit Claims Ledger and Supplier Replacements Ledger, strictly isolated between **Live Production** and **Test Mode Sandbox**.
9. **System-Wide Non-Blocking Rapid-Fire Photo Capture Queue & Instant Confirm Warehouse Arrival** (`src/hooks/usePhotoUploadQueue.js`, `src/components/PhotoQueueThumbnails.jsx`, `src/components/CameraCaptureModal.jsx`, `src/services/backgroundPhotoUploadService.js`, `src/components/BackgroundUploadToast.jsx`, `src/components/CustomerWarehouseReceiptModal.jsx`):
   - **Zero `"Stamping..."` Lockout:** `CameraCaptureModal` grabs video frames synchronously and encodes/stamps asynchronously with a brief shutter flash, keeping multi-photo viewfinders (`multiple={true}`) open with a live captured thumbnail strip until **Done**.
   - **Client-Side Optimistic Upload Queue:** Across Supplier RTV Pickup Wizard, Customer Hub (Warehouse Arrival, Dispatch Pickup, Reject Claim), Quick RMA Action, Catalog Modals, and Public Portal, every captured/selected photo renders an instant local preview with per-photo status badges (**Queued** / **Stamping** / **Uploading** / **Uploaded** / **Failed + 1-Click Retry**), controlled concurrency (3), and shared Drive folder-ID priming.
   - **Instant Confirm Warehouse Arrival:** Operators can click **Confirm Received at Warehouse** immediately even while arrival photos are still uploading. The modal commits the arrival and closes right away, while `backgroundPhotoUploadService` completes all remaining Google Drive uploads, patches only the single affected record's `ai_document_metadata.customer_pickup.warehouse_received_photos` (zero full-list refetch or polling), dispatches the complete arrival email with every photo and modal detail, and surfaces a floating status/retry toast (`BackgroundUploadToast`).

---

## Chapter 1: Unified Role-Based QR Code & 6-Digit PIN Gatekeeper Engine

To prevent unauthorized public submissions while maintaining rapid frictionless intake for physical warehouse staff and verified customer returns, the portal employs the **Unified Role-Based QR Code & 6-Digit PIN Gatekeeper Engine**.

```mermaid
flowchart TD
    Scan["Physical Arrival:\nScan Wall Poster or Box Sticker\n(/intake/:slug)"] --> Lookup{"Profile Exists\n& is_active?"}
    Lookup -- Inactive / Missing --> Block["Block Screen:\n'QR Code Inactive / Contact Supervisor'"]
    Lookup -- Active --> CheckSession{"Valid Device Session\nCookie/Token Exists?"}
    CheckSession -- Yes --> Form["Direct Unlock:\nLoad RMA Intake Scanner\nShow Station Banner"]
    CheckSession -- No --> Pin["Mobile-First 6-Box PIN Prompt\nAuto-Advance & Auto-Verify"]
    Pin -- 5 Incorrect Attempts --> Cooldown["30-Second Lockout Cooldown\nRate-Limit Brute Force Shield"]
    Pin -- Correct PIN --> CreateSession{"Station Type?"}
    CreateSession -- "internal_warehouse\n(Dock Station)" --> PermSession["Permanent Device Session\n(duration = 0, No Expiry)"]
    CreateSession -- "external_customer\n(Carton Repack)" --> TempSession["Expiring Device Session\n(duration = 2 to 24 Hours)"]
    PermSession --> Form
    TempSession --> Form
    Root["Direct URL Access (/)\nWithout Active Session"] --> Gate["Branded Gatekeeper Screen:\n'Please scan official QR code at dock or carton'\n(Admin Login Link)"]
```

### 1.1 Database Architecture (`public.portal_access_keys`)
The security layer is backed by PostgreSQL table `public.portal_access_keys` in Supabase:
- `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`: Globally unique identifier.
- `name text NOT NULL`: Station identifier (e.g., "Main Warehouse Floor", "Customer Delivery Boxes").
- `type text NOT NULL CHECK (type IN ('internal_warehouse', 'external_customer'))`: Role profile classification.
- `access_slug text UNIQUE NOT NULL`: Routing slug for printable QR URLs (`https://rma.pingconmarketing.com/intake/:slug`).
- `pin_code varchar(6) NOT NULL`: Secure 6-digit numeric PIN for station unlocking.
- `session_duration_hours integer DEFAULT 0`: Session lifetime (`0` = Permanent / No Expiry for internal warehouse devices; `>0` e.g. 2, 4, 24 hours for customer devices).
- `is_active boolean DEFAULT true`: Instant remote kill switch to deactivate lost posters or decommissioned boxes.
- `created_by text`, `created_at timestamptz`, `updated_at timestamptz`: Audit timestamps and creator metadata.

**Seed Profiles:**
1. **Main Warehouse Floor**: `internal_warehouse`, Slug `/intake/dock`, PIN `123456`, Duration `0` (Permanent).
2. **Customer Delivery Boxes**: `external_customer`, Slug `/intake/returns`, PIN `654321`, Duration `2` (2 Hours per device).

### 1.2 Device Session Lifespan & Expiration Model
- **Warehouse Floor Devices (`internal_warehouse`)**: Designed for shared company zebra handhelds, tablets, and dock workstations. Once the supervisor enters the 6-digit PIN (`123456`), the encrypted session token persists indefinitely in `localStorage`. Warehouse personnel can report hundreds of returns daily without repeated PIN interruptions.
- **Customer Carton Scanners (`external_customer`)**: Designed for retail store repackers scanning QR stickers taped onto delivery boxes. When scanned, the customer enters the box PIN (`654321`) and receives a strict 2-hour session. Once 2 hours elapse, the session token automatically self-terminates, preventing unauthorized subsequent submissions from outside the store.

### 1.3 Anti-Brute-Force Rate Limiting
- The PIN input utilizes a 6-box auto-advancing, mobile-optimized component.
- If an incorrect PIN is entered, the modal performs an error shake animation, clears the inputs, and decrements remaining attempts.
- If 5 consecutive failures occur within 2 minutes, the engine locks the device for **30 seconds** with a visible countdown timer, neutralizing automated brute-force attacks.

### 1.4 Admin QR Access Keys & PIN Manager UI
Restricted strictly to authenticated `SUPER_ADMIN` and `ADMIN` personnel:
- Accessible via **"QR Keys & PINs"** in the top navigation and tab bar.
- **Dynamic Profile Creation**: "+ New QR Access Code" generates custom slugs and random 6-digit PINs.
- **Instant PIN & Expiry Modification**: Administrators can change PINs or adjust expiry hours without reprinting posters.
- **High-Resolution Poster Printing**: Renders print-ready US Letter (`8.5" x 11"`, `letter portrait`) sheets with the generated station QR code and instructions.
- **1-Click Revocation**: Toggling status to `Inactive` immediately blocks all inbound scans from that profile.

### 1.5 Unbypassable Cooldown Lockout System & Anti-Fraud Architecture

To prevent duplicate returns, spam submissions, and inventory tampering by external customer reporters, the portal incorporates a server-side **Unbypassable Cooldown Lockout Engine**.

#### 1. The Multi-Vector Bypass Vulnerability Solved
Previously, client-side session expiration stored strictly in browser `localStorage` or cookies could be bypassed if a user:
1. Cleared their browser cache and history.
2. Opened an Incognito / Private browsing window.
3. Switched browsers on the same phone (e.g. Chrome to Safari, Brave, Edge, or Firefox).

#### 2. Deterministic Physical Hardware Fingerprinting
The client calculates an immutable hardware signature via `src/utils/deviceFingerprint.js`:
- Queries the physical GPU vendor & renderer string via WebGL (`UNMASKED_RENDERER_WEBGL`).
- Queries Web Audio API oscillator frequency response and sample rate.
- Analyzes hardware concurrency (CPU cores), device pixel ratio, and physical display dimensions.
- Produces a high-entropy SHA-256 hardware hash that remains **identical across Incognito tabs and different browsers on the same physical phone**.

#### 3. Database Schema (`public.device_intake_sessions`)
Backed by a high-performance Supabase tracking table:
- `id`: `uuid PRIMARY KEY DEFAULT gen_random_uuid()`
- `profile_id`: `uuid REFERENCES public.portal_access_keys(id) ON DELETE CASCADE`
- `access_slug`: `text NOT NULL` (e.g., `returns`)
- `device_fingerprint`: `text NOT NULL` (deterministic hardware hash)
- `ip_address`: `text NOT NULL` (client network IP extracted from headers)
- `session_started_at`: `timestamptz DEFAULT now()`
- `session_expires_at`: `timestamptz NOT NULL` (e.g. `NOW() + 2 hours`)
- `cooldown_until`: `timestamptz NOT NULL` (e.g. `session_expires_at + 6 hours`)
- `status`: `text CHECK (status IN ('active', 'in_cooldown', 'expired'))`

#### 4. Server-Side Verification Endpoint (`/api/v1/auth/verify-pin`)
1. Receives `{ slug, pin, deviceFingerprint }` and client IP.
2. Checks if an active cooldown exists in `public.device_intake_sessions` where `NOW() < cooldown_until`.
3. If active, rejects authentication with HTTP `429 Too Many Requests`:
   ```json
   {
     "error": "COOLDOWN_ACTIVE",
     "message": "Return Window Currently Locked",
     "cooldownRemainingMinutes": 145,
     "unlocksAt": "2026-10-29T23:30:00Z"
   }
   ```
4. Renders the **Cooldown Lockout Screen** with a live ticking countdown timer (`HH:MM:SS`), support contact button, and Supervisor Override option.

#### 5. Admin Emergency Reset / Clear Cooldowns
If an authorized customer or technician urgently needs to submit returns before the cooldown period expires, an Admin can click **"Clear Cooldowns"** on the profile in the QR Keys & PINs Manager. This calls `/api/v1/auth/clear-cooldown`, instantly releasing all device lockouts.

---

## Chapter 2: Physical Dock Arrival & Initial Intake

### 1.1 Mobile & Desktop Scanning Workflow
When a delivery truck, return pallet, or customer shipment arrives at the warehouse unloading bay, the receiving clerk or customer uses the responsive Public Intake Portal at `https://rma.pingconmarketing.com/`:

1. **Barcode / QR Code Capture**:
   * **Mobile Camera Scanning**: Tapping **"Scan with Phone Camera"** launches the integrated `html5-qrcode` camera overlay with automatic environment/back-camera selection (`facingMode: 'environment'`). The scanner continuously samples video frames at 10 FPS with a responsive QR viewfinder.
   * **Hardware Barcode Scanners & Keyboard Entry**: Dock stations equipped with USB or Bluetooth HID handheld laser scanners (e.g., Keysys 2D Desktop Scanner) can scan directly into the barcode input field. Pressing `Enter` (or completing a camera scan) triggers an **immediate (`0ms`)** lookup, while manual typing uses a crisp `200ms` debounce with `AbortController` cancellation so stale requests never overwrite newer scans.
   * **Quantity Multiplier**: Clerk increments or decrements quantity using the `+` / `-` stepper buttons (minimum 1, default 1).

2. **Server-Side Catalog Resolution & Honest Error Handling**:
   * The trimmed barcode is sent to the serverless proxy endpoint `GET /api/v1/products/lookup?barcode=[code]` (with automatic short-backoff retry and bounded timeouts).
   * **Priority 1 (Saved Products)**: Supabase `public.products` table (`barcode = code` or `code ILIKE code`) with 1 automatic retry on transient DB errors.
   * **Priority 2 (Coworker's Live Catalog API)**: ERPLY POS/ERP live cloud catalog (`/data/erply_products`) probed **in parallel** across `ean_code` > `code2` > `code` within a bounded `3.5s` total timeout budget so serverless functions never time out.
   * **Priority 3**: Verified Wholesale Catalog fallback (`BON-FT-200`, `KEY-POS-T1`, `A2Z-BOX-M`, etc.).
   * If recognized, the canonical catalog product description, SKU, net/VAT unit price, unit of measure (`pc`, `case`), and pack size (`pcs/case`) auto-populate immediately alongside a source badge (`Saved Products` or `Live Catalog`).
   * **Transient Outage vs. Confirmed Unregistered**: If Supabase or Coworker's Live Catalog API is temporarily unreachable, the endpoint returns `HTTP 503 LOOKUP_UNAVAILABLE` (never a false "not registered"), and the intake UI displays an honest error banner with a 1-click **Retry Lookup** button so operators never have to delete and re-type characters. Only when **both** Saved Products and Live Catalog confirm zero matches (`confirmedUnregistered: true`) does the portal show the amber `"Barcode not yet registered"` banner.

3. **Tap-First Dual-Zone Photo Capture & Google Drive Subfolder Architecture**:
   * **Zone 1: Damaged Product Photo (Required)**: Max 3 photos of damaged carton, crushed packaging, or broken product seals. Files are compressed via client-side WebP canvas to $< 180\text{KB}$.
   * **Zone 2: Official Paperwork Photo (Optional / Recommended - Zero Typing UX)**: Warehouse clerks snap the paper Delivery Receipt (DR), Sales Invoice (SI), or Purchase Order (PO). The caption instructs: *"Don't type numbers! Snap your paper delivery receipt, DR, invoice, or PO."*
   * **Deferred Upload Guarantee (Zero Orphan Uploads)**: When users snap or upload photos in the intake form, images are held strictly in local browser memory via object URLs (`URL.createObjectURL`). **No network calls are made to Google Drive until the user officially clicks "Submit Return Report".** Abandoned, retaken, or unsubmitted photo sessions generate zero orphaned files on Google Drive.
   * **Automated Hierarchical Google Drive Storage**: Rather than dumping files into a single flat directory, images are sorted into structured 6-tier nested folders:
     ```
     Root: "Wholesale RMA Reports"
       └── [Customer Folder (e.g. Savemore Taguig) OR Supplier Folder (e.g. Liwayway Marketing)]
           └── [YYYY-MM] (e.g. 2026-11)
               └── [RMA_NUMBER] (e.g. RMA-20261103-9841)
                   ├── Proof of Damage/ (stores photos of defective merchandise)
                   └── Invoice/ (stores verified DR, SI, and PO photos)
     ```
   * Public preview URLs (`https://lh3.googleusercontent.com/d/{fileId}`) are saved directly to `rma_reports.photos` and `rma_reports.paperwork_photos`.
   * **Full Lifecycle Google Drive Asset Deletion**: When an administrator permanently deletes an RMA report (single or bulk), the system calls the Google Drive API (`DELETE` / `trashed: true`) to purge the entire dedicated RMA folder (`google_drive_folder_id`) and all nested photos, leaving zero orphaned files.

4. **Gemini Flash AI Paperwork Inspector & Unbiased Store / Branch Auto-Fill**:
   * **Instant Serverless OCR (`/api/v1/ai/inspect-paperwork`)**: Invokes Google Gemini Flash (`gemini-2.5-flash`) to validate document authenticity and extract `invoice_dr_number`, `store_branch`, `vendor_name`, and `detected_date`.
   * **Anti-Fraud Rejection Gate**: If a user uploads non-paperwork (food, floor, face, or unrelated item), the card shakes (`animate-shake`), the input clears, and a warning alert instructs the user to provide an official logistics receipt.
   * **Unbiased Store / Branch Location**: Manual input field with zero supplier bias (no hardcoded favoritism or preset dropdowns). If Gemini Flash detects the store/branch from the attached paperwork, it automatically populates the field with an *"Auto-filled from Paperwork"* indicator, while allowing the user to freely type or modify.
   * **Persistent Local Email Contact Info**: Reporter name and validated email address are cached in `localStorage` (`rma_reporter_name`, `rma_reporter_contact`), saving repeat drivers and warehouse clerks from ever having to re-type contact info. The Public Portal reporter contact field strictly enforces valid email addresses (`type="email"`, `Mail` icon, `"Email Address *"` placeholder) and automatically clears any stale non-email/phone values stored on the device.

5. **Accurate Dock GPS Geofencing Threshold Check**:
   * The portal invokes `navigator.geolocation.getCurrentPosition()` with `{ enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }`.
   * **Anti-False Coordinate Filter**: Desktop computers and office Wi-Fi routers frequently return cellular/IP-approximated coordinates with inaccuracies exceeding 500–5,000 meters. The portal strictly enforces an accuracy threshold:
     ```javascript
     const isAccurateGps = pos.coords.accuracy <= 150; // Must be within ±150 meters
     ```
   * If accuracy is within 150m (physical mobile hardware GPS at the dock), `gps_latitude` and `gps_longitude` are recorded.
   * If accuracy exceeds 150m, false coordinates are rejected and stored as `null` to maintain 100% audit integrity.

6. **RMA Authorization Generation**:
   * Upon submission, the database generates an enterprise RMA number formatted as:
     `RMA-YYYY-MMDD-XXXX` (e.g., `RMA-2026-1028-9B2F`).
   * The record is committed to `public.rma_reports` with initial status `received_at_dock` (or `pending_admin_details` if uncatalogued).
   * An initial audit trail event is appended to `audit_trail`:
     ```json
     {
       "timestamp": "2026-10-28T08:15:00.000Z",
       "stage": "INTAKE",
       "actor": "Danilo Alvaro Jr.",
       "note": "RMA intake recorded at warehouse dock"
     }
     ```

7. **Unified Printable QR Card (`Save QR (PNG)` & `Resize / Print QR`)**:
   * The success screen provides an immediate **`Save QR (PNG)`** download button and **`Resize / Print QR`** studio trigger (one single centered B&W QR Card design across preview, PNG export, and print).
   * Renders a high-contrast PNG / US Letter printout containing:
     * High-contrast QR code pointing to `https://rma.pingconmarketing.com/?rma=RMA-...`
     * Auto-scaled RMA number (26px–54px dynamic sizing to strictly prevent QR frame overlap)
     * Wrapped item description (up to 960px width), **Quantity & Packaging Unit** badge, defect reason, and reporter (no redundant supplier clutter on the card)
     * Dashed cut frame for affixing directly onto outer cartons.

---

## Chapter 2: Admin SKU Enrichment & Catalog Synchronization

When an uncatalogued item arrives, warehouse staff are never blocked from receiving physical stock. The system handles enrichment through a unified workflow.

### 2.1 Detection & Identification
1. Unidentified returns receive the amber badge `Pending Unknown` in the Admin **Return Reports** table.
2. The KPI counter **"Pending Unknown Barcodes"** on the dashboard highlights items awaiting catalog assignment.
3. Clicking **"Pending Unknown Barcodes"** opens the dedicated batch triage modal with instant search, pagination, and photo lightbox verification.

### 2.2 Server-Side Auto-Suggest & Enrichment
When an admin clicks **"Assign SKU"** from either:
- The Return Reports table row,
- The Mobile grid card,
- The Quick RMA Processing modal, or
- The Pending Barcodes modal:

The unified **`ProductEditModal`** opens with pre-filled barcode details:
1. **Live Multi-Catalog Auto-Suggest (`ProductAutoSuggest`)**:
   * Typing into either the **Product Name** or **SKU / Item Code** fields initiates a 300ms debounced server query.
   * Calls `/api/v1/products/lookup?search=[query]&limit=30` using the server's private ERP credentials.
   * Searches live ERPLY catalog (5,793+ wholesale SKUs) and local catalog simultaneously.
   * Selecting a suggested item instantly auto-populates:
     * Official SKU / Code (e.g., `BON-KT-2R`, `MH117P`)
     * Clean Catalog Name
     * Supplier Name (e.g., `Bonita Mills Inc.`, `Savemore`, `Liwayway Marketing`)
     * Net Unit Price & 12% VAT Price (`priceWithVat = price * 1.12`)
     * Unit of measure (`pc`, `box`, `pack`, `roll`)
2. **Customer Account Executive (AE) Assignment**:
   * System enforces mandatory assignment of an Account Executive from the employee directory:
     * Jaezelle Benito (`jaezelle.benito@pingconmarketing.com`)
     * Mary Jane Gan (`mgan@pingconmarketing.com`)
     * Arlito Gan (`azgan@pingconmarketing.com`)
3. **Database Cascading Update**:
   * Saving the product writes to `public.products` (upsert on `barcode`).
   * Automatically executes a cascading update across `public.rma_reports`:
     ```sql
     UPDATE public.rma_reports
     SET name = $name, code = $sku, price = $price, price_with_vat = $vat,
         supplier_name = $supplier, unit_name = $unit, ae_name = $ae_name,
         ae_email = $ae_email, status = 'logged'
     WHERE barcode = $barcode AND status = 'pending_admin_details';
     ```
   * Dispatches automated email notification to the assigned AE and management CCs containing product photo, return quantity, defect reason, and customer details.

---

## Chapter 3: Physical Inspection, 4-Choice Triage & Unified US Letter Printing

Once merchandise is physically sorted at the inspection benches, warehouse inspectors record physical condition and storage routing.

### 3.1 Direct Access from Return Reports Table
Inspectors do not need to switch tabs or scan codes again:
- **Clicking anywhere on a report row** in the Return Reports table opens the **Quick RMA Processing Modal** (`RMA Details & Quick Actions`).
- **Clicking the RMA number link** (`RMA-2026-...`) opens the modal.
- **Clicking the "Details" / "Split Qty" button** opens the modal.

### 3.2 Streamlined QuickRMAActionModal Controls
Deprecated triage panels (Condition Grade dropdown, Automated Lifecycle Stage box, Hold / Quarantine controls, Buffer Slips, Driver QR Widget, 4x6" Thermal labels, and 5/6 Triage Card grids) have been removed in favor of:
1. **Workflow Stream Indicator & Advanced / Danger Zone**: Displays the active stream badge (`Customer Hub` vs `Supplier RTV`) at the top while isolating risky **Stream Switcher** reclassification and **Workflow Reset** inside the collapsed **Advanced / Danger Zone** accordion.
2. **Stage-Gated Resolution & Handover Controls**: Displays the live outcome & timestamp (`YYYY-MM-DD HH:mm`); for Customer Hub RMAs, `Process Resolution` and `✓ Case Close` unlock only after `Complete Received` at Warehouse.
3. **Split Quantity**: Split partial units into independent `-B` / `-C` child tickets (e.g., partial Restock & partial Debit Claim).
4. **Edit Details & Documents**: Case-insensitive `ProductAutoSuggest` (`erply_products` + Supabase catalog) for Item Name/SKU, Commercial Doc #s (`SI #`, `DR #`, `PO #`), `Expiry Date (YYYY-MM-DD)` with explicit `ISO (YYYY-MM-DD)` confirmation readout, and Super Admin Restitution (>₱10,000 governance).
5. **Customer Credit Memo Launch** & **RMA Audit Trail Timeline**.

### 3.3 Unified 4-Choice Outcomes, Multi-Photo Pickup & Plate/ID OCR
When opening the **4-Choice Outcome & Pickup Window** (`SimpleSupplierRtvWizardModal.jsx`), staff pick one clear operational decision tailored to the stream:

#### A. Customer RMA Hub (`customer_inbound`):
1. **💳 Customer Credit Memo / Return Handover (`customer_credit`)**: Auto-fills `Processed By` from the signed-in admin, supports **`Save Resolution Draft`** or **`Finalize & Print Customer Form →`**, and generates a plain B&W US Letter **Customer Credit Memo & Return Validation Form** strictly bound to Customer / Store Branch (never Supplier) with 3-column Finance Head / Account Executive / Customer Authorized Rep signatures.
2. **🔄 Customer Buffer Replacement / Good Stock Exchange (`customer_exchange`)**: Generates a plain B&W US Letter **Customer Replacement & Handover Validation Form** (supporting both Combined 1-Page cut at 50% and Separated Full Pages).
3. **🗑️ Throw Away / Dispose (Scrap)**: Moves to `Disposal / Scrap Area` with **Re-Order Stock? (`YES` / `NO`)** selector & sends `[RMA Scrapped]` notification.
4. **🟢 Put Back on Good Shelf (Restock)**: Moves to `Good Stock Area` (`needs_reorder: false`) & sends `[RMA Restocked]` notification.
*(Note: Warehouse Arrival Receipt and Claim Rejection modals both provide **Timestamp Camera** alongside file upload, and Warehouse Arrival includes a 1-click **`✓ Mark All Expected`** shortcut for multi-RMA batches.)*

#### B. Supplier RTV Hub (`supplier_outbound`):
1. **💵 Return to supplier for Debit Claim (`debit`)**: Assigns or reuses `RTV-` / `RTV-TEST-` claim #, captures up to **10 photos per slot (50 total across 5 slots: License Front/Back, Truck Plate, Driver Handover, Pickup Items)**, auto-scans PH Government IDs & blank **Truck Plate #** via `POST /api/upload-photo?action=inspect-plate`, requires manual `Processed By`, opens US Letter B&W **SUPPLIER DEBIT CLAIM & PICKUP VALIDATION FORM** (with `1+1`, `2+1`, or custom `Our Company Copies` + `Supplier/Customer Copies` e.g. `2 + 2 = 4`), and emails supplier (`explanation` shown, `Store / Branch` & `Warehouse Location` omitted) + attached PDF.
2. **🔄 Return to supplier for Replacement / Exchange (`replacement`)**: Captures multi-photo pickup slots + Plate/ID OCR + `Processed By`, opens US Letter B&W **SUPPLIER REPLACEMENT / EXCHANGE & PICKUP FORM**, and emails supplier + attached PDF.
3. **🗑️ Throw Away / Dispose (Scrap)**: Moves to `Disposal / Scrap Area` with Re-Order switch & dispatches `[RMA Scrapped]` email.
4. **🟢 Put Back on Good Shelf (Restock)**: Moves to `Good Stock Area` & dispatches `[RMA Restocked]` email.

### 3.4 Unified Printable QR Card & Multi-QR Studio (`ReturnQRModal.jsx`)
Clicking `Resize / Print QR` or `Print Selected QRs` opens ONE unified plain black-and-white **QR Print Studio**:
* Presets: `Standard Square (80 x 80 mm)`, `Large Square (100 x 100 mm)`, `Extra Large (Half Letter) (140 x 195 mm)`, or custom mm width/height & zoom scale per QR with `Reset` button.
* Plain black-and-white ink defaulting to **US Letter (`8.5in x 11in`)** (supports Letter, A4, Legal, Custom paper sizes) with **Quantity & Unit**, explicit `Date & Time (YYYY-MM-DD HH:mm)`, `Expiry Date (YYYY-MM-DD)`, and Reporter Signature line (zero supplier clutter), supporting both **`Auto-Fit All to 1 Page`** packing and **`Multiple Pages`**.

---

## Chapter 4: Finance Credit Memo Issuance (Single & Consolidated) & Threshold Governance

### 4.1 Single & Multi-RMA Consolidated Credit Memos
Finance officers can issue either a single-ticket Credit Memo or bundle multiple Customer Inbound RMAs into ONE **Consolidated Credit Memo**:
1. **Multi-Select Consolidated Issuance**: Check 2+ rows in Customer RMA Hub and click **`+ Consolidated Credit Memo (N RMAs)`** (or **`⚡ Process Consolidated 4-Choice (N RMAs)`**).
2. **Missing-SKU Validation Guard**: Inside Consolidated mode, any selected RMA missing an assigned SKU or ₱>0 price triggers an inline **Financial Validation Guard** with `Assign SKU` shortcuts or the ability to uncheck incomplete rows.
3. **Deduction & 12% VAT Math**:
   $$\text{Gross Amount} = \text{Quantity} \times \text{Price with VAT}$$
   $$\text{Net Amount} = \frac{\text{Gross Amount}}{1.12}, \qquad \text{VAT Amount} = \text{Gross Amount} - \text{Net Amount}$$
   Includes **100% Full**, **90% (-10%)**, **75%**, **50%**, **25%** quick chips, **`Pull Out Date (YYYY-MM-DD)`**, **`POR-YYYY-XXXX-XXXX`**, and editable Finance Head (**Analiza B. Benoza** default).
4. **Database Schema Persistence**: Line-item arrays for Consolidated Credit Memos persist cleanly in `rma_settings.consolidated_cm_items_store` (plus clean `[CM_META:...]` recovery metadata stripped from UI/XLSX exports), ensuring `public.credit_memos` never suffers `PGRST204` missing-column errors.

### 4.2 Multi-Tier Financial Governance (₱10,000 Rule)
To prevent unauthorized credit issuance on large wholesale claims:
* **Claims $\le$ ₱10,000**: Standard Admins, Inventory Staff, and Finance Officers can approve and issue the credit memo immediately.
* **Claims $>$ ₱10,000 (High-Value Claims)**: Locked behind Super Admin authorization (`super_admin` role required).

### 4.3 Official US Letter Plain B&W Credit Memo Voucher & `.xlsx` Export
Issued credit memos render a pure black-and-white **US Letter (`8.5in x 11in`, `letter portrait`)** official accounting voucher (`CM-YYYY-XXXX` / `CM-TEST-YYYY-XXXX`):
* Supports both Single-Ticket Vouchers and **`CONSOLIDATED (N RMAs)`** multi-row vouchers with repeating headers across printed pages.
* **Print Letter Voucher / PDF** & **Export Excel (`.xlsx`)** (including 12% VAT columns, clean notes without internal `[CM_META:]` tokens, and `YYYY-MM-DD` date headers).

---

## Chapter 5: Supplier Chargebacks & Return to Vendor (RTV)

When goods are triaged with disposition **"Return to Vendor (RTV)"**, the financial loss is charged back to the originating manufacturer or distributor.

### 5.1 Supported Supplier Accounts
* **Savemore / SM Markets**: High-volume retail returns (packaged foods, beverages, household supplies).
* **Liwayway Marketing Corporation**: Oishi snack and confectionery products.
* **Bonita Mills Inc.**: Facial tissue, kitchen towels, bathroom tissue, and hygiene lines.
* **Keysys Incorporated**: POS hardware, thermal receipt printers, and barcode scanners.
* **A2Z2GO Logistics Supply**: Packaging straps, cartons, and warehouse consumables.

### 5.2 Multi-RMA Batch Consolidation & Unified US Letter Form
In **Supplier Hub (RTV Claims)**:
1. Filter by supplier (e.g. *Suy Sing Commercial Corp*) and click 1-click **`Select All Unclaimed for <Supplier>`**, or check individual rows.
2. Click **`⚡ Process Consolidated Batch (N RMAs)`** to open the 4-Choice Outcome & Pickup Window for the whole batch.
3. **Single-Supplier Guard**: If selected RMAs originate from different suppliers, Debit Claim / Replacement requires unifying the supplier name (`Unify supplier across all bundled RMAs`) before proceeding.
4. Completing 5-Photo Driver Pickup issues **ONE shared `RTV-YYYY-XXXX` (or `RTV-TEST-...`) claim number** across all bundled RMAs, opens the pure B&W US Letter **Unified Debit Claim / Replacement Form** (featuring **`Auto-Combine Identical Items: ON/OFF`** toggle and **Auto half-sheet cut for 1–4 items vs Full Page per Copy repeating headers for 5+ items**), and sends **ONE consolidated email** with generated PDF attachment. Re-editing any batch member preserves the shared `RTV-` ID cleanly.

### 5.3 Row-Level Operations, Overall Matrix (`.xlsx`) & Auto-Suggest
Every line item in Supplier Hub offers full operational parity:
1. **4-Choice / Pickup & Details**: Open `SimpleSupplierRtvWizardModal` (`⚡ 4-Choice / Pickup`), `SupplierPickupFormModal` (`📄 Debit Claim Form` / `📄 Replacement Form`), or `QuickRMAActionModal` (`📋 Details`).
2. **Overall RMA Matrix (`.xlsx`)**: Export combined or stream-filtered multi-day Excel matrices with frozen rows 1–5 & cols A–E, daily `(YYYY-MM-DD)` returned-piece breakdowns, Good vs Bad stock splits, Re-Ordered/Restocked/Scrapped/Replaced/Picked-Up flags, and optional 0-return catalog SKUs.
3. **In-Table "Assign SKU" Action**: Case-insensitive multi-catalog auto-suggest queries Supabase `products` + coworker Laravel Cloud `erply_products` (`[trimmed, capitalized, uppercase, lowercase]` + SKU code query), locking existing barcodes while populating Name, SKU, Supplier, Prices (Net & VAT), Unit, and Pieces/Case.

### 5.4 Financial Validation & Safety Guard
To eliminate erroneous ₱0.00 accounting claims or unassigned supplier deductions:
1. **Zero-Value Voucher Prohibition**: The system actively guards both single-item and batch RTV claim generation. If any item has a unit price of `₱0.00` or supplier status `Pending Assignment`, the debit voucher cannot be issued.
2. **Flagged Action Buttons**: The `+ Debit Claim` button is visually flagged as `+ Debit Claim (₱0.00)` with an alert badge whenever unpriced items are present.
3. **Interactive Safety Guard Modal**: Attempting to generate a debit voucher triggers a friendly modal:
   *"Cannot issue RTV Debit Claim for ₱0.00 or unassigned vendor. Please click 'Assign SKU' first to set the official item price and master supplier."*
   The modal provides a direct **"Assign SKU Now"** shortcut that routes immediately to product registration.

---

## Chapter 6: Headless REST API Architecture (Enterprise System Integration)

The RMA Portal provides a secure, headless OpenAPI 3.1 REST API allowing external ERPs, warehouse management systems, and partner software to integrate seamlessly.

### 6.1 Integrated Partner Systems & Key Vault
API access is governed by the SHA-256 Key Vault in `public.api_keys`. Secret keys are generated using cryptographically secure random bytes:
`rma_live_[32 characters]` (e.g., `rma_live_demo_hash_vault_key_2026`).

Only the SHA-256 hash is stored in the database. The plain key is displayed **once** upon generation.

| Partner System ID | Name | Role | Permitted Endpoints |
| :--- | :--- | :--- | :--- |
| `primary` | Primary System (Mine) | Internal Central System | Full Read/Write (`/api/v1/*`) |
| `jarmen` | Jarmen | Partner Wholesale System | Products, RMA Submission, Status |
| `jelo` | Jelo | Partner Operations System | RMA Intake, Triage, Physical Disposition |
| `arlito` | Arlito | Partner Inventory System | Catalog Query, Credit Memos Read |

### 6.2 Authentication Header
All REST requests must include the API key in the `X-API-Key` HTTP header:
```http
GET /api/v1/rma HTTP/1.1
Host: rma.pingconmarketing.com
X-API-Key: rma_live_demo_hash_vault_key_2026
Accept: application/json
```

### 6.3 Endpoints Reference Map
All API routes are served under `https://rma.pingconmarketing.com`:

| Method | Endpoint | Auth | Purpose |
| :--- | :--- | :---: | :--- |
| `GET` | `/docs` | Public | Interactive Scalar OpenAPI 3.1 Reference & Swagger UI |
| `GET` | `/api/openapi.json` | Public | Machine-readable OpenAPI 3.1 JSON Specification |
| `GET` | `/api/v1/health` | Public | Real-time database & SMTP health check |
| `GET` | `/api/v1/products/lookup` | Public/Proxy | Barcode & SKU lookup across Supabase & ERPLY |
| `GET` | `/api/v1/products` | `X-API-Key` | Search & list wholesale product master catalog |
| `POST` | `/api/v1/products` | `X-API-Key` | Create or update product item specs |
| `GET` | `/api/v1/products/:id` | `X-API-Key` | Get single product by numeric ID or barcode |
| `PATCH` | `/api/v1/products/:id` | `X-API-Key` | Update product price, AE, or details |
| `DELETE`| `/api/v1/products/:id` | `X-API-Key` | Delete product from catalog |
| `GET` | `/api/v1/rma` | `X-API-Key` | List return reports with pagination & filters |
| `POST` | `/api/v1/rma` | `X-API-Key` | Submit programmatic RMA return ticket |
| `GET` | `/api/v1/rma/:id` | `X-API-Key` | Retrieve single RMA report & triage specs |
| `PATCH` | `/api/v1/rma/:id` | `X-API-Key` | Update triage grade, disposition, or rack/bin |
| `DELETE`| `/api/v1/rma/:id` | `X-API-Key` | Super admin delete RMA report |
| `GET` | `/api/v1/credit-memos` | `X-API-Key` | List finance credit memos |
| `POST` | `/api/v1/credit-memos` | `X-API-Key` | Issue official credit memo (enforces ₱10K rule) |
| `GET` | `/api/v1/credit-memos/:id` | `X-API-Key` | Retrieve credit memo voucher details |
| `POST` | `/api/v1/api-keys` | Super Admin | Generate & issue new SHA-256 partner key |
| `PATCH` | `/api/v1/api-keys/:id` | Super Admin | Toggle key status, update rate limit |
| `DELETE`| `/api/v1/api-keys/:id` | Super Admin | Revoke partner API key |

### 6.4 ERP Integration Queues: Restock & Supplier Re-Order (Zero Double-Counting)

The REST API provides two dedicated operational queues for coworker ERP systems:

#### 1. Inventory Restock Queue (`queue=restock`)
Returns all merchandise triaged by warehouse staff with disposition **"Restock to Inventory"** that is awaiting ERP inventory entry.
- **Request**:
```http
GET /api/v1/rma?queue=restock HTTP/1.1
Host: rma.pingconmarketing.com
X-API-Key: rma_live_demo_hash_vault_key_2026
```
*(Or query `GET /api/v1/rma?disposition=Restock%20to%20Inventory&status=pending`)*.
- **Active Pre-Restock Statuses Included**: `pending`, `received_at_dock`, `logged`, `credit_memo_issued`, `under_inspection`, `pending_finance_approval`.
- **Finalized Statuses Excluded**: `restocked`, `scrapped`, `closed`, `resolved`, `deleted`, `rejected`.
- **Zero Double-Counting**: Every RMA is strictly a standalone single-item record (`1 RMA = 1 Product Line Item = 1 Unique QR`). Coworkers receive clean flat records with actual SKUs, product names, quantities, and bin locations (`warehouse_location`).
- **Confirmation Action**: Once the items are recorded back into stock in the ERP, the client sends:
```http
PATCH /api/v1/rma/{id} HTTP/1.1
Host: rma.pingconmarketing.com
X-API-Key: rma_live_demo_hash_vault_key_2026
Content-Type: application/json

{
  "status": "restocked",
  "warehouse_location": "RACK-03-BIN-A"
}
```
- Automatically updates the standalone RMA record in `rma_reports` and appends an audit log: `"ERP Restock confirmed via API by [client.name]"`.

#### 2. Scrapped / Supplier Re-Order Queue (`queue=scrap`)
Returns all merchandise triaged with disposition **"Scrap / Dispose"** that is total loss, allowing purchasing systems to re-order fresh replacement stock from suppliers.
- **Request**:
```http
GET /api/v1/rma?queue=scrap HTTP/1.1
Host: rma.pingconmarketing.com
X-API-Key: rma_live_demo_hash_vault_key_2026
```
*(Or query `GET /api/v1/rma?disposition=Scrap%20%2F%20Dispose&status=pending`)*.
- **Confirmation Action**: Once replacement orders are placed with the supplier, the client sends:
```http
PATCH /api/v1/rma/{id} HTTP/1.1
Host: rma.pingconmarketing.com
X-API-Key: rma_live_demo_hash_vault_key_2026
Content-Type: application/json

{
  "status": "scrapped"
}
```
- Appends an audit log: `"ERP Scrap confirmed via API by [client.name]"`.

### 6.5 Strictly Single-Item RMA Data Model & Logistics Streams
1. **Logistics Stream Segregation (`rma_type`)**:
   - `customer_inbound`: Customer or store branch returns entering warehouse receiving for inspection and credit memo processing.
   - `supplier_outbound`: Defective merchandise routed for outbound Return to Vendor (RTV) recovery and consolidated multi-RMA pickup claims (`RTV-...` / `BUF-...`).
2. **Strictly Single-Item RMAs (1 RMA = 1 Product Line Item = 1 Unique QR)**:
   - Multi-item Batch RMAs (`is_parent`, `items[]` manifests, `rma_items`) have been permanently removed across the Public Portal, Admin Hubs, Excel exports, Emailing, IMAP Sync, and REST API.
   - Each returned product reported on the Public Portal generates its own standalone RMA number and unique QR sticker (reporter name/contact/branch stay auto-saved for rapid consecutive submissions).
   - `POST /api/v1/rma` rejects multi-item `items[]` arrays (`items.length > 1`) with `400 BATCH_RMA_REMOVED`.
   - **Single-Item Partial Quantity Split (`Split Qty`, `-B`, `-C`)** remains supported: splitting quantity creates an independent standalone ticket linked via `parent_rma_id`.
   - **Consolidated Multi-RMA Supplier Pickup Forms (`RTV-...` / `BUF-...`)** remain supported: multiple standalone single-item RMAs can be bundled onto one shared Debit Claim / Replacement Form, and removing an RMA while editing an existing claim automatically reverts it back to `pending` without sending duplicate emails.
3. **Catalog Pack Size Storage**:
   - Pack size / pieces per case is encoded into `products.brand_name` as `[Pcs/Cs:X]` (e.g., `Savemore [Pcs/Cs:24]`) to strictly prevent schema cache errors on databases where `products.pieces_per_case` is omitted. The API and client automatically normalize and decode this back into `pieces_per_case` numeric values.

### 6.6 Rate Limiting & Security Governance
* Default rate limit is **60 requests per minute** per key (configurable up to 300 req/min).
* Rate limits are tracked in-memory with automatic `429 Too Many Requests` status codes and `Retry-After: 60` headers.
* Key usage timestamps (`last_used_at`) update automatically on valid invocations.

---

## Chapter 7: Sandbox Test Mode vs. Live Operations

To ensure dock staff and administrators can train without corrupting production accounting:
1. **Strict Super Admin Gating**: Test Mode is strictly accessible only when authenticated as `super_admin` (isolated `RMA-TEST-`, `CM-TEST-`, `RTV-TEST-`, `[TEST_MODE]`, `is_test: true`).
2. **Visual Awareness Banner**: When active, a prominent amber bar warns:
   > `🧪 Super Admin Sandbox Active — Test emails routed safely to mgan@pingconmarketing.com • Reports saved to database.`
3. **Safe Test Email Interception**: During Test Mode, all intake, daily matrix, 10-day pickup follow-ups, and 4-lifecycle emails (Scrapped, Restocked, Debit Pickup PDF, Replacement Pickup PDF) route exclusively to the configured Sandbox email (default **`mgan@pingconmarketing.com`**, editable in Settings) with **`[TEST] ` as the very first word of the subject line** (`[TEST_MODE]` metadata; live `to`/`cc` of customers/bosses/vendors are sanitized out).
4. **Mandatory Expiration Validation & Unambiguous Dates**: Test Mode enforces mandatory `Expiry Date (YYYY-MM-DD)` alongside Supplier RTV, and all UI/email/print/Excel surfaces format dates strictly as `YYYY-MM-DD` / `YYYY-MM-DD HH:mm` (Asia/Manila).
5. **Dock Worker Protection**: Unauthenticated mobile phone scans and invited customers are **100% locked to Live Mode**, ensuring real incoming customer returns are never misfiled as simulations.

---

## Chapter 8: Role-Based QR Gatekeeper & 6-Digit PIN Authorization Workflow

To prevent unauthorized public access while simplifying return submission for approved customer supermarket branches and warehouse intake docks, the portal utilizes a role-based QR gatekeeper engine paired with an automated request and approval workflow.

### 8.1 Station Architecture & Profile Types
1. **Internal Warehouse Dock (`internal_warehouse`)**:
   - Deployed on dock wall posters (e.g. `/intake/dock`).
   - Default PIN: `123456`.
   - Session duration: `0` (Permanent / No Expiry) so warehouse dock scanners remain permanently unlocked once authenticated.
2. **External Customer Carton Stickers (`external_customer`)**:
   - Printed dynamically on adhesive carton labels or packing slips (e.g. `/intake/returns`).
   - Default PIN: `654321`.
   - Session duration: Configurable (e.g. 2 hours, 4 hours, or custom minutes/hours) to ensure customer devices expire after return processing.

### 8.2 Automated PIN Request & Approval Workflow
When an external store reporter or driver scans a QR code without knowing the authorization PIN:
1. **Scanner Prompt**: The user scans the QR code via Google Lens and lands on `/intake/:slug`.
2. **Request Access Option**: Directly beneath the 6-digit PIN boxes, the user clicks *"Don't have the 6-digit PIN? Request Access Here"*.
3. **Information Submission**: The reporter enters their work email, full name, supermarket/store location (e.g. *Savemore Market Branch 5*), and optional delivery notes.
4. **Admin Queue Notification**: The request is instantly logged in `public.pin_requests`. Admin dashboards display a live notification badge: `PIN Requests (X pending)`.
5. **One-Click Approval & SMTP Dispatch**:
   - Admin opens the Pending PIN Requests Queue and clicks `[ Approve & Dispatch PIN ]` (or batches multiple requests via "Approve Selected").
   - System fetches the active 6-digit PIN for that profile and sends a branded HTML email via Google SMTP (`api/send-email.js`).
   - The email contains a prominent 6-digit PIN box, instructions, and a direct portal link.
6. **PIN Reuse Protocol**:
   - The store user enters the 6-digit PIN to unlock the intake form.
   - For all future damaged returns under that QR profile, they **do not need to request access again**—the approved PIN remains valid.

### 8.3 Sandbox Test Mode Bypass
For rapid developer and QA testing:
- When **Test Mode: ON** is active, submitting a PIN request immediately reveals the station's active 6-digit PIN on-screen in an amber sandbox banner with an *Auto-Fill PIN & Unlock Now* shortcut.
- Dispatched emails in Test Mode are safely rerouted exclusively to `finance2@keysysincorporated.com`.

---

## Chapter 9: Gemini Flash Paperwork Inspection & Hierarchical Google Drive Storage

To eliminate manual data entry for warehouse handlers and prevent fraudulent or invalid return claims, the portal integrates **Google Gemini Flash** multimodal AI with structured Google Workspace Drive storage.

### 9.1 Gemini Flash Paperwork Validator & OCR Engine
- **Endpoint**: `/api/v1/ai/inspect-paperwork` (powered by `@google/genai` and `gemini-2.5-flash`).
- **Input**: Base64 or URL of captured paperwork image.
- **Strict Verification Rules**:
  1. **Valid Document Criteria**: The uploaded image must be an authentic logistics document:
     - Delivery Receipt (DR)
     - Sales Invoice (SI)
     - Purchase Order (PO)
     - Official Pull-Out / Credit Slip
  2. **Automated Rejection**: If the user uploads a selfie, face, floor, furniture, food produce only, or blank box without paperwork, Gemini returns `is_valid_document: false` with a clear explanation:
     > *"Photo does not appear to be an official invoice, DR, or PO."*
  3. **Frontend Rejection Behavior**: The uploader card performs a CSS shake animation (`.animate-shake`), highlights in red, and displays:
     > *"Invalid document photo: Please take a clear picture of the paper delivery receipt or invoice."*
  4. **Zero-Typing UX**: For valid documents, Gemini extracts the `invoice_dr_number`, `store_branch`, `detected_date`, and `vendor_name`, displaying a verified green badge:
     > `✓ Verified Delivery Receipt (DR-2026-8812) • 95% AI Confidence`
     The DR number and store branch are auto-filled into the return ticket behind the scenes.

### 9.2 Structured Google Drive Storage Hierarchy
Rather than saving proof photos in a flat unorganized folder, the upload service (`/api/upload-photo`) organizes all incoming media in a structured 6-tier directory tree:

```
Root Folder: "Wholesale RMA Reports"
  └── [Customer Folder (e.g. Savemore Taguig) OR Supplier Folder (e.g. Liwayway Marketing)]
      └── [YYYY-MM] (e.g. 2026-11)
          └── [RMA_NUMBER] (e.g. RMA-20261103-9841)
              ├── Proof of Damage/ (stores photos of defective goods)
              └── Invoice/ (stores verified DR, SI, and PO photos)
```

- **Deferred Upload Rule**: Photos captured or selected in the intake form are retained purely in client-side memory (`URL.createObjectURL`) and are NEVER transmitted to Google Drive until the user officially clicks "Submit Return Report".
- **Database Preservation**:
  - `rma_reports.photos`: Array of URLs for damaged item photos.
  - `rma_reports.paperwork_photos`: Array of URLs for verified paperwork documents.
  - `rma_reports.google_drive_folder_url`: Direct link to the RMA folder in Google Drive.
- **Admin Portal Access**: In `QuickRMAActionModal`, warehouse supervisors and finance managers can click **"Open RMA Drive Folder"** to inspect the organized media and view the AI-extracted metadata.
- **Manual Override**: If Gemini misread a handwritten digit on a carbon copy receipt, Admins can click **"Edit DR# / Branch"** to manually update the record with instant database synchronization.

---

## Chapter 10: Operational Separation — Inbound Customer Logistics vs Outbound Supplier Reverse Logistics

To satisfy enterprise supply chain compliance (aligned with SAP ERP, Oracle SCM, and FMCG distributor standards), the portal provides clean operational segregation between **Inbound Customer Logistics** and **Outbound Supplier Reverse Logistics (RTV)**.

### 10.1 Key Operational Differences

| Operational Domain | Inbound Customer Returns (`customer_inbound`) | Outbound Supplier Claims (`supplier_outbound` / RTV) |
| :--- | :--- | :--- |
| **Origin Station** | Customer Stores / Branches (Savemore, Puregold, Robinson's) | Internal Warehouse Floor & Dock Bays |
| **Primary Goal** | Validate customer defect claims & issue accurate Credit Memos | Recover financial loss via vendor chargebacks & debit notes |
| **Intake Mechanism** | Customer Delivery Carton QR Sticker (`/intake/returns`) | Internal Warehouse Floor Dock Poster (`/intake/dock`) |
| **Key Commercial Docs** | Customer Sales Invoice (SI), Delivery Receipt (DR), Customer PO | Supplier PO, Vendor Delivery Note, Batch/Lot Number |
| **Financial Instrument** | **Customer Credit Memo Voucher** (Deduction from accounts receivable) | **Supplier Debit Claim Note** (Chargeback against vendor accounts payable) |
| **Admin Hub Tab** | `Customer RMA Hub (Inbound)` (`adminActiveTab: 'customer_reports'`) | `Supplier RMA Hub (Outbound / RTV)` (`adminActiveTab: 'supplier_claims'`) |
| **Excel (.xlsx) Export Report** | `Pingcon_Customer_Inbound_RMAs [Date].xlsx` (Branch, DR#, AE Name, Credit Memo #) | `Pingcon_Supplier_Outbound_Claims [Date].xlsx` (Supplier, Bin, Batch/Lot#, Purchase Price) |

### 10.2 Zero-Typing Automatic Attribution Engine
- **Gatekeeper Profile Detection**: When a user scans a station QR code or inputs an authorized 6-digit PIN, the portal creates a gatekeeper session (`gateSession.type`).
  - Profile `external_customer` $\rightarrow$ automatically logs `rma_type: 'customer_inbound'`.
  - Profile `internal_warehouse` $\rightarrow$ automatically logs `rma_type: 'supplier_outbound'`.
- Drivers and store personnel do zero configuration or categorizing; the station QR guarantees accurate logistics attribution.

### 10.3 Quick Processing Reclassification & Triage Governance
- If an authorized warehouse supervisor inspects an item and discovers it was filed under the wrong logistics category, they can open `QuickRMAActionModal`.
- At the top of the modal, the **Logistics Classification Switcher** allows 1-click reclassification:
  `[ 📥 Customer Return (Inbound) ]` $\longleftrightarrow$ `[ 📤 Supplier Claim (Outbound / RTV) ]`
- Toggling this switcher executes an optimistic UI update, changes `rma_type` in Supabase via `catalogService.updateRMAType`, and appends an entry to `rma_reports.audit_trail`. The record shifts seamlessly into the appropriate hub table without page reload.

---

## Chapter 11: Customer RMA Invites & Anti-Forwarding Google Identity Lock

To prevent unauthorized public access, link sharing across unauthorized parties, and bot spam, the 6-digit static PIN system has been decommissioned in favor of cryptographic single-store return tokens locked with Google Identity.

### 11.1 Staff-Generated Customer & Supplier RMA Invites
Warehouse staff and customer account executives generate personalized return invitations directly from the Admin Hub via the **"🎫 Generate RMA Invites"** module:
1. **Logistics Stream Type**: 
   - `Customer Inbound (Store Returns)`: Issued to retail store branches or wholesale customers.
   - `Supplier Outbound (Vendor RTV)`: Issued to vendor logistics teams handling reverse pickup.
2. **Authorized Google Email**: (e.g. `daniloalvaro031717@gmail.com`) — strictly required.
3. **Store / Branch / Supplier Partner**: (e.g. `Savemore Market Taguig`) — automatically locked into the return form.
4. **Flexible Expiry Duration**: Configurable with custom integer input and selectable units (`minutes`, `hours`, `days`), defaulting to 24 hours. Typing sanitizes cleanly without jumping.
5. **Token Generation**: Generates a high-entropy cryptographic token (`inv_[timestamp]_[random16]`) stored in `public.rma_invites` with `authorized_email`, `stream_type`, `entity_name`, `expires_at`, and `status: 'active'`.
6. **Distribution**: Staff can 1-click **"Copy Link"** or **"Send Link via Email"** (delivering a branded authorization notice via `/api/send-email`).
7. **Pagination & Unrestricted Deletion**: Invites table is paginated to 10 records per page. Any invite record can be revoked or deleted directly with a safety confirmation dialog.

### 11.2 Google Identity Lock & Anti-Forwarding Protection
When the customer opens their private link (`/?token=inv_...`):
- The portal displays a security lock screen showing the exact authorized recipient and a live remaining-time countdown.
- Clicking **"[ 🔵 Continue with Google ]"** authenticates the user via Google OAuth (`supabase.auth.signInWithOAuth`).
- **Cryptographic Account Verification**:
  - If the signed-in Google account matches `invite.authorized_email` (case-insensitive), access is granted immediately.
  - The return intake form auto-populates `Store / Branch` and locks `Reporter Information` with a verified Google Identity badge (`readOnly`).
  - If the link is forwarded to an unauthorized third party, or if the user signs in with an alternate Google account, the portal permanently blocks access with a 403 Forbidden screen: *"Access Denied — Identity Mismatch. Forwarding is prohibited."*
- **Zero Admin Buttons on Public Screens**: Public and invited users are never shown any internal admin login buttons or sandbox setup instructions.

### 11.3 Unbypassable Real-Time Revocation & Deletion Watchdog
To prevent revoked or deleted links from continuing to submit reports:
1. **Single Source of Truth (`public.rma_invites`)**:
   When querying `validateInviteToken`, if `rma_invites` returns 0 rows (`data === null`), the token is immediately confirmed deleted and returns `404 NOT_FOUND`. It never falls back to `localStorage` to resurrect deleted tokens.
2. **Instant Local Storage Purge**:
   When an admin clicks **Revoke** or **Delete** in the Invites modal, any matching gate session (`rma_portal_gate_session`) is instantly wiped from `localStorage`.
3. **Live Active Watchdog in `App.jsx`**:
   - **Immediate Mount Check**: Validates the active session token against Supabase on startup.
   - **4-Second Polling**: Actively polls `inviteService.validateInviteToken` in the background. If revoked or deleted by an admin on another screen, the portal locks within 4 seconds.
   - **Focus & Visibility Watcher**: Re-verifies immediately whenever the user switches back to the portal tab.
   - **Supabase Realtime Channel**: Subscribes to `postgres_changes` on `public.rma_invites` for instant lockout upon admin `DELETE` or `UPDATE (status: 'revoked')`.
   - **Pre-Flight Form Submit Gate**: Before saving any report in `handleSubmitReport`, a pre-flight token validation is executed. Submissions on revoked or deleted links are hard-blocked.

### 11.4 Live Public Portal Countdown Timer & Instant Expiry Lock
Public intake users are kept fully aware of their session duration:
1. **Top Navigation Bar**: Renders a live ticking pill (`⏱️ Link expires in: 1h 45m 22s`), with color transitions:
   - 🟢 **Emerald**: Over 30 minutes remaining.
   - 🟡 **Amber**: Under 30 minutes remaining.
   - 🔴 **Pulsing Rose**: Under 5 minutes remaining.
2. **Intake Form Header**: Renders an authorized return session banner showing the authorized store/vendor name, verified Google identity, and the live ticking clock.
3. **Instant Expiry Lock**: When the countdown reaches `0s`, the session is purged from memory and `localStorage`, and the device is immediately locked with an amber *"Authorization Expired"* screen.

---

## Chapter 12: Streamlined 4-Choice Architecture, Workstation Queues & Multi-RMA Consolidation

To eliminate ambiguous triage decisions and print clutter, Pingcon Wholesale RMA Portal v2 standardizes operations into **4 clean choices per stream** and **3 scoped coworker queues**.

### 12.1 Strictly Two Supplier RTV Printables & Unified 4-Choice Flow
Legacy 5/6 triage cards, Condition Grade dropdowns, Automated Lifecycle Stage cards, Quarantine UI holds, Buffer Exchange Slips, Driver QR Widget, Thermal 4x6" Labels, and Vendor/Rejected Gate Passes have been retired:
1. **Customer Hub & Credit Memos Ledger**: Both Customer Returns and `Credit Memos Ledger` operate side-by-side inside `CustomerHubTab` (in both Live Mode and Test Mode Sandbox).
2. **Streamlined QuickRMAActionModal**: Keeps strictly Stream Switcher, Current 4-Choice Outcome Banner (`Open 4-Choice / Pickup Window`), `Split Qty` (`-B`/`-C`), `Edit Details & Documents` (`ProductAutoSuggest`), `+ Issue Credit Memo`, and `RMA Audit Trail`.
3. **Strictly Two Unified Printables**:
   - **Unified RMA QR Print Studio (`ReturnQRModal.jsx`)**: Single centered Printable QR Card source of truth rendered inside `#rma-qr-batch-sheet-root` and printed via isolated `iframe.srcdoc` (`printIsolatedElement`, never main-window `window.print()`) for on-screen preview, `Save QR (PNG)`, and US Letter `Resize / Print QR` (displaying Quantity & Unit cleanly, supporting individual per-QR mm/scale sizing, **`➕ Add More RMA QRs to Sheet`** + `Add Recent Session QRs`, multi-QR packed or per-page printing, and a **`📦 Consolidated (1 QR per RMA)` *(default)* vs `🏷️ Single / Per-Item QRs (1 QR per Item)`** toggle for multi-item RMAs). Note: `store_branch` is strictly `null`/hidden across all Supplier RTV (`supplier_outbound`) screens, modals (`QuickRMAActionModal`, `RmaEmailEditorView`), emails, and exports.
   - **Unified Debit Claim / Replacement & Pickup Form (`SupplierPickupFormModal.jsx`) & Credit Memo Voucher (`CreditMemoVoucherModal.jsx`)**: US Letter `8.5" x 11"` plain B&W, separated pages by default with presets (`1 + 1`, `2 + 1`) and customizable `Our Company Copies` + `Supplier / Customer Copies` counters (e.g. `2 + 2 = 4`), supporting single & multi-RMA consolidated batches.

### 12.2 The 4 Lifecycle Email Triggers, Per-Email Recipients & Matrix Dispatch Studio
- `[RMA Scrapped]` (`scrapped`): Dispatched on Scrap confirmation (`Re-Order: YES/NO`).
- `[RMA Restocked]` (`restocked`): Dispatched when returned goods enter `Good Stock Area`.
- `[Driver Picked Up - Debit Claim]` (`pickup_debit_claim`): Sent to configured + supplier `To`/`CC` with **Explanation / Defect Notes** per line (`Store / Branch` and `Warehouse Location` omitted), up to 10 photos/slot across all 5 pickup slots (accepting **ANY valid Philippine Government / Legal ID** + Truck Plate OCR via `/api/upload-photo?action=inspect-plate` + manual `Processed By`), and **`Debit-Claim-Form-*.pdf`** attached.
- `[Driver Picked Up - Replacement]` (`pickup_replacement`): Sent to configured + supplier `To`/`CC` with all pickup photos and **`Replacement-Form-*.pdf`** attached.
- **Admin-Only Per-Email Recipient Profiles (`email_recipients_by_type` & `test_email_recipients_by_type`)**: Settings -> **Per-Email Recipient Manager** and collapsible `<EmailRecipientsEditor />` controls let Admin/Super Admin customize multi-**To** and **CC** lists per notification type across both Live Mode (`email_recipients_by_type`) and Test Mode (`test_email_recipients` / `test_email_recipients_by_type`) with reset-to-defaults. For security, `<EmailRecipientsEditor />` (`new_rma`) is **strictly removed from the Public Portal (`/`)** in both Live and Test Mode and gated behind `isAdmin` in Wizard views. Test Mode enforces `[TEST] ` as the first subject word and isolates all dispatches from Live recipients.
- **New RMA Alert Email Editor Button**: Every New RMA Alert email embeds a never-expiring (`expires_at = null`, manually revocable by Admin) Google Identity-locked **`✏️ Edit RMA Details & Documents`** button authorized for **ALL active `To` + `CC` recipients** on that email in Live Mode (`mgan@pingconmarketing.com` or Sandbox override in Test Mode), backed by `CustomerRMAInvitesModal` (`✏️ RMA Details Editor` w/ `Never Expires`), `GatekeeperPinModal`, `RmaEmailEditorView`, and `/api/v1/rma-email-edit`.
- **Auto Daily PHT Matrix & 10-Calendar-Day Milestone Follow-Up SLA (`dailyMatrixEmailHandler.js` & `dailyFollowUpHandler.js`)**: Both `/api/send-email?action=daily-matrix` and `/api/send-email?action=daily-followup` respect Settings-configurable `HH:mm Asia/Manila` schedules (default **`13:00` PHT** for both Matrix and Follow-Up), dispatched automatically via GitHub Actions (every 15 min) + `vercel.json` Cron (`0 5 * * *`) + Admin browser scheduler while preserving `API_ROUTE_COUNT === 12` (with zero manual `"Send Follow-Up"` buttons in the UI). Supplier RTV emails follow a **4-step milestone cadence** instead of daily Day 1–10 reminders: **Email 1 (Step 1 – RMA Filed)** on intake, **Email 2 (Step 2 – 10-Day Pickup Window)** sent **once** at Day 1 (not repeated on Days 2–10), **Email 3 (Step 3 – Pickup)** on pickup confirmation + **Email 4 (Step 4 – RMA Closed / Thank You)** on first-time pickup or `✓ Case Close`; if unclaimed after Day 10 (Day 11+), the RMA is auto-disposed to `Scrapped / Disposed` (`Disposal / Scrap Area`) with an **Auto-Dispose / Case Closed** notice (governed by the **`10-Day Auto-Dispose / Case Closed Notices`** External Supplier Email toggle, which defaults to **OFF / internal-only** unless explicitly enabled by Admin). `dailyFollowUpHandler.js` uses a two-phase minimal-column scan and skips idle-cron `rma_settings` writes to protect Supabase Free-Tier egress.

---

## Chapter 13: Standardized `Serial No.` Exports, 2-Way Mirror `.xlsx` Email Replies, Pinpoint GPS & Live Watermarked Capture

### 13.1 `Serial No.` Column A Exports, New RMA Mirror `.xlsx` & Automatic Per-Item Reply Sync
- **Standardized `Serial No.` Column**: Every non-Matrix Excel download (`Customer Inbound`, `Supplier Claims`, `Credit Memos Ledger`, `Tickets Vault`) and every New RMA Alert mirror `.xlsx` (`src/utils/rmaAlertXlsx.js`) uses **`'Serial No.'`** strictly as Column A (`1, 2, 3...`), includes per-item **`Supplier Name`** inside `MANIFEST LINE ITEMS`, and omits `Store / Branch` for `supplier_outbound` RTVs.
- **Automatic 2-Way Email Reply Ingestion (`api/_lib/imapReplySyncHandler.js`)**: Manual `Upload Edited .xlsx` and `Check Email .xlsx Replies` UI buttons have been removed; `/api/send-email?action=sync-email-replies` polls automatically every 60 seconds while Admin View is active plus via `.github/workflows/rma-scheduler.yml` and `vercel.json` (`&syncReplies=1`). Searches Gmail `INBOX` with `UID SEARCH SINCE` (2 days, including already-opened replies, deduplicated via `processed_reply_message_ids`), recursively extracts `.xlsx` inside nested `multipart/*` parts regardless of Content-Type, matches `MANIFEST LINE ITEMS` rows by Barcode, SKU, or 1-based `Serial No.` to update ONLY each edited item's `supplier_name` across `parent.items[idx]`, child `rma_reports`, and `rma_items` without overwriting sibling items, enforces strict Test (`RMA-TEST-` + `[TEST_MODE]`) vs Live isolation, updates `supplier_directory_store`, and appends `EMAIL_XLSX_REPLY_UPDATE` to `audit_trail`.

### 13.2 Pinpoint Reverse-Geocoded GPS, Settings Dock Anchors & Unified Live Watermarked Cameras
- **Server Proxy (`/api/v1/products/lookup?action=reverse-geocode`)**: Resolves coordinates using:
  1. **Priority 1 — Known Warehouse / Dock Geofence Anchors (`rma_settings.known_gps_locations`)**: Editable in SettingsTab -> **Known Warehouse / Dock GPS Anchors** (seeded `Pingcon Warehouse`: `64 Mendez Rd, Baesa, Quezon City, Metro Manila 1106` at `14.6683, 121.0114` within `250m`).
  2. **Priority 2 — Google Maps Geocoding API** (`GOOGLE_MAPS_API_KEY || GOOGLE_GEOCODING_API_KEY`).
  3. **Priority 3 — Nominatim `zoom=18`** prioritizing `[house_number, road]` -> `barangay` -> `city` -> `region` -> `postcode`.
  All Maps links (`getGpsMapUrl`) open exact `/maps/place/{address}/@{lat},{lng},18z` pins.
- **Unified Timestamped Live Cameras (`Take Photo` + `Upload from Gallery`)**: Legacy 3-button `Capture Mode` toggles and normal `<input capture="environment">` camera triggers have been removed everywhere (`App.jsx`, `SimpleSupplierRtvWizardModal`, `ProductEditModal`, `PendingBarcodesModal`). `Take Photo` opens `<CameraCaptureModal />` with a full-bleed `object-cover` viewfinder and corner PHT + GPS Street/ZIP + operator tag HUD, auto-stamping via `cameraWatermark.js`.

### 13.3 Single Stream-Aware Section 3 Input, Full Timeline Reset & Persistent Directory
- **Single Section 3 Field**: Duplicate Section 1 `Supplier / Vendor Name` has been removed; Section 3 renders strictly ONE bordered `rounded-2xl` input — `3. Supplier Name (Optional)` via `<SupplierInput />` on Supplier RTV vs `3. Company / Store Name (Optional)` on Customer Hub — consistently in Live and Test Mode.
- **Full Timeline & Outcome Reset (`resetReportToPending`)**: Clicking `🔄 Reset Timeline` or `↩️ Reset to Pending` clears 4-Choice `disposition`, `supplier_pickup` photos/driver metadata, `picked_up_at`, `case_closed_at`, and `auto_disposed_at`, restoring `Pending (YYYY-MM-DD HH:mm)` (`Step 2 Day 0`, `Step 3 Pending Pickup`, `Step 4 Open`) while keeping saved Supplier Name and Email To/CC intact.
- **Supplier Directory & Prepared Timestamps**: `rma_settings.supplier_directory_store` (`SupplierDirectoryModal.jsx`) auto-fills supplier emails across Wizard, Quick Actions, and Follow-Up emails; US Letter B&W forms display manual `Prepared By` + `Prepared Date & Time`, print reliably offline (`iframe.srcdoc` inline styles), and save all exports/PDFs/PNGs with unique `formatSaveFileTimestamp()` names.

---

## Chapter 14: Incident Email Theme, `RMASTATUS` Supplier Follow-Ups, Encrypted `.xlsx` Attachments & Natural RMA Sorting

- **Unified Incident Email Theme (`followUpWorkflow.js`, `notificationService.js`)**: Initial RMA Alerts (`RMA-...`), 10-Day Supplier Follow-Ups (`RMASTATUS-...`), and Post-Pickup Closure emails (`Thank You & Case Closed`) use a clean white card with a left-blue-bordered callout box containing a dedicated `Status:` line (`MMM DD, YYYY - Day X of 10 Waiting for Supplier Pickup` or `Case Closed (Finished Picked Up)`), the rule *"Each succeeding step may begin earlier if the maximum allotted number of days for the current step is not fully utilized."*, the 4-step 10-day timeline, and the itemized return table (RMA serial #, product, quantity).
- **Scoped Follow-Up `.xlsx` & System-Wide Password Protection (`rmaAlertXlsx.js`, `xlsxCrypto.js`, `exportXlsx.js`)**: Every daily follow-up attaches a minimal, unfrozen, unmerged `.xlsx` workbook (`buildFollowUpScopedXlsxAttachment`) containing **only** the relevant RMA reference number and items to be returned. When `rma_settings.xlsx_protection_config` is enabled in **System Settings → System-Wide Excel (.xlsx) Password Protection**, **all** `.xlsx` files generated anywhere in the RMA system are ECMA-376 password-encrypted with the same Admin-configured password:
  - **All Outbound Email `.xlsx` Attachments**: Initial RMA Alerts and any emailed `.xlsx` via `api/send-email.js`, Daily Follow-Ups (`dailyFollowUpHandler.js`), and Daily Matrix / Daily Summary / 3-Tab Audit Matrix & Supplier `RMASTATUS-` reports (`dailyMatrixEmailHandler.js`, including `includeAttachmentBase64` responses).
  - **All Portal Browser `.xlsx` Downloads**: Customer Inbound Export, Supplier Claims Export, Credit Memos Ledger Export, Tickets Vault Export, Full Audit Log Export, and Manual Matrix / Daily Summary / 3-Tab Audit Matrix downloads (encrypted server-side via `POST /api/send-email?action=encrypt-xlsx` inside `downloadXlsxBytes`).
  - **2-Way IMAP Reply Sync**: Incoming `.xlsx` email replies encrypted with this password are automatically decrypted by `imapReplySyncHandler.js` via `decryptXlsxBufferIfNeeded`.
- **Natural Numeric RMA Sorting (`compareRmaNumbers` in `rmaHelpers.js`)**: All Admin RMA tables (`SupplierClaimsTab`, `CustomerHubTab`, `CreditMemosTab`, `DebitClaimsTab`, `ArchiveAndTrashTab`) default on initial load and page refresh to **`rma_number` descending (`desc`)**, sorting mixed 4-digit (`RMA-2026-0149-...`), 5-digit (`RMA-2026-00268-...`), and Test Mode (`RMA-TEST-2026-...`) sequence numbers strictly by numeric sequence rather than by `created_at` date or database `id`.
- **Unconditional Rows List Tables (Cards / Grid Cards Removed)**: All `Cards` / `Grid Cards` view modes, `Rows List | Cards` toggles, and card-only bulk action bars have been removed from `CustomerHubTab` (Live & Test Mode Sandbox), `SavedProductsTab`, and `ProductSearchTab`. All three render the Rows List table unconditionally on both desktop and mobile inside clean `overflow-x-auto` horizontal scroll containers.






---

## Chapter 15: Unambiguous SLA Timelines, Unified Driver Pickup Recipients, Strict DR/PO Separation, Public Case Pack Count, & Separated Scheduler Logs (2026-12-03)

- **Unambiguous Named-Month Dates (`MMM DD, YYYY`) & Auto-Dispose Closure (`followUpWorkflow.js`, `dailyFollowUpHandler.js`)**:
  - Every Day 0–Day 10 row in the Step 2 Daily Pickup Tracker now includes the full named-month Manila date (`Dec 03, 2026`, or `Dec 03, 2026 09:24:35 (+1m)` in accelerated Test Mode) and declares `(MMM DD, YYYY)` in the table header so Month vs. Day is never ambiguous.
  - Auto-Disposed (>10 Days) and manually Scrapped RMAs recompute the post-closure workflow state before rendering emails so **Step 4 – RMA Closed** reliably shows **`Case Closed (MMM DD, YYYY HH:mm)`** (`Auto-Scrapped (>10 Days)` or `Scrapped / Disposed`)—never `Open`.
- **Unified Driver Pickup Recipients & Accurate Day-N Closure History (`notificationService.js`, `SimpleSupplierRtvWizardModal.jsx`, `followUpWorkflow.js`)**:
  - Driver Pickup emails (`pickup_debit_claim` and `pickup_replacement`) now inherit the exact same recipients as the 10-day follow-up emails (Supplier TO/CC from `pickup`, `follow_up`, `by_supplier`, `item_emails`, items, and active Supplier Directory + internal `new_rma` & `supplier_followup` recipients, including Test Supplier emails in Test Mode).
  - All lifecycle emails (`pickup_debit_claim`, `pickup_replacement`, `restocked`, `scrapped`, `followup_closed`, `new_rma`) pass `testStepIntervalSeconds`, highlight the recorded `picked_up_at` timestamp prominently, preserve pre-pickup/pre-closure follow-up history on Days `1 .. N-1`, highlight Day `N`, and mark Days `N+1 .. 10` as `Halted`.
- **Read-Only Live Production Preview in ALL Test Mode Emails (`api/send-email.js`, `dailyFollowUpHandler.js`, `dailyMatrixEmailHandler.js`, `notificationService.js`, `inviteService.js`)**:
  - Every Test Mode email banner displays both **Actual Test Mode TO / CC** and **Would Send in LIVE Production — TO / CC** (including Live Supplier emails when applicable, or *Excluded — Internal Only* for Scrap) for management review while keeping Live recipients 100% isolated from actual SMTP delivery.
- **Strict Delivery Receipt (DR) vs. Purchase Order (PO) Separation (`rmaHelpers.js`, `QuickRMAActionModal.jsx`, `RmaEmailEditorView.jsx`, `rmaEmailEditHandler.js`, `catalogService.js`, `imapReplySyncHandler.js`, `rmaAlertXlsx.js`)**:
  - Saving a PO-only RMA no longer copies `po_number` or `si_number` into legacy `invoice_dr_number`, and clearing DR sets `dr_number = null`, `invoice_dr_number = null`, and `ai_document_metadata.dr_cleared = true` so deleted DRs never reappear.
- **Public Intake Portal Case Pack Count & Updated 8 Defect Reasons (`App.jsx`, `rmaHelpers.js`)**:
  - Selecting `Unit = case` displays a required **`Pieces per Case (pcs/case)`** input with live total-piece calculation (`Qty × pcs/case`) and a prominent **Count Check Required** physical counting reminder.
  - Standardized 8-item `DEFECT_REASONS`: `1- Damaged Box / Damaged Packaging`, `2- Crushed / Dented Can`, `3- Expired / Near Expiry Date`, `4- Spoiled / Broken Seal / Leaking`, `5- Wrong Item / Incorrect Shipment`, `6- Customer Pull-out / Unsold`, `7- No Label / Damaged Label`, `8- Other Defect`.
- **2026-12-04 Upgrades (VAT-Aware Pricing, Standardized Excel Price Columns, Clean Timelines, RBAC, Test Mode Isolation & Daily Summary Date Picker)**:
  - All Step 2 email timelines use `Day 0 (Report Date): ...` and `Day N: ...` without relative offset suffixes (`(+0s)`, `(+1m)`) and without `Asia/Manila` / `& Manila` labels, with heading `STEP 2 DAILY PICKUP TRACKER — DAY 0 TO DAY 10 (FORMAT: MMM DD, YYYY • HH:MM)`.
  - All 5 price-editing modals provide a `Non-VAT` / `With 12% VAT` toggle (`VatPriceInput`) syncing both `price` and `price_with_vat` in real time, and all Excel workbooks standardize `Unit Price (Non-VAT, PHP)`, `Unit Price (w/ 12% VAT, PHP)`, `Total Price (Non-VAT, PHP)`, and `Total Price (w/ 12% VAT, PHP)` with `=SUM(...)` footers.
  - `Test Mode Sandbox` is restricted to `super_admin` only; `Customer & RMA Invites` is restricted to `admin` and `super_admin` only; duplicate `Full Audit & Reports` (`rma_reports`) tab is removed.
  - `SimpleSupplierRtvWizardModal`, `ProductEditModal`, `notificationService`, and `api/send-email` enforce strict Test Mode recipient isolation even when operating on a Live RMA while Global Test Mode is ON.
  - `RMAMatrixExportModal` Daily Summary mode uses a single `Summary Date` picker (`Today` / `Yesterday`) with single-day preview stats and fixed `targetDate` / `dateYmd` handoff.
- **3 Independent Daily Excel Toggles & Separated IMAP vs. Follow-Up Health Logs (`SettingsTab.jsx`, `dailyMatrixEmailHandler.js`, `dailyFollowUpHandler.js`, `api/send-email.js`)**:
  - **Auto Daily Excel Reports** now offers 3 distinct switches (`1. Overall RMA Matrix`, `2. Daily RMA Summary`, `3. 3-Tab Audit Matrix`) that can be enabled/disabled independently.
  - **Settings → Schedules** now separates **Panel 1: Inbound Edited Excel Reply Sync (IMAP) — Health & Logs** (`?action=reply-sync-logs`, incoming `.xlsx` DB updates with human-friendly trigger labels) from **Panel 2: Outbound 10-Day Daily Follow-Up & Auto-Dispose — Health & Logs** (`?action=followup-logs`, outgoing Day 1–10 reminders & >10-day Auto-Dispose closures).

- **Per-Item Multi-Item `Warehouse Location`, `Account Executive (AE)`, & `AE Email` (`rmaAlertXlsx.js`, `imapReplySyncHandler.js`, `QuickRMAActionModal.jsx`, `RmaEmailEditorView.jsx`, `rmaEmailEditHandler.js`, `followUpWorkflow.js`)**:
  - On multi-item RMAs (2+ line items), `Warehouse Location`, `Account Executive (AE)`, and `AE Email` are now tracked and editable **per item** inside `MANIFEST LINE ITEMS` (both in the RMA Alert `.xlsx` mirror and in the Quick Actions / Email Editor UIs), while `Batch Suppliers` remains a read-only summary at the top and whole-RMA editable location/AE rows are omitted.
- **Dedicated `10-Day SLA Auto-Disposed (>10 Days)` Email Routing & `RMA Restocked` Damaged Item Photos (`notificationService.js`, `SettingsTab.jsx`, `dailyFollowUpHandler.js`, `send-email.js`, `rmaHelpers.js`)**:
  - **Per-Email Recipient Manager** (and the **10-Calendar-Day Pickup Follow-Up Schedule** card) now exposes **`10-Day SLA Auto-Disposed (>10 Days)` (`rma_auto_disposed`)** separately for both Live Mode and Test Mode, with strict supplier-email stripping (`rma_auto_disposed` → `rma_scrapped` → `new_rma` → global/sandbox fallback).
  - **`RMA Restocked to Good Stock`** (and **`RMA Scrapped / Disposed`**) lifecycle emails now collect all real damaged-item intake photos via `collectIntakePhotosFromReports` (single, batch, and child items), embed them inline in the HTML email, and attach them up to the 15-image cap.
- **Per-Item Selection Inside Batch RMAs (`SimpleSupplierRtvWizardModal.jsx`, `rmaHelpers.js`, `catalogService.js`, `supplierClaimService.js`, `followUpWorkflow.js`)**:
  - When opening or bundling a multi-item Batch RMA for a **Debit Claim** or **Replacement / Exchange** (or **Restock** / **Scrap**), staff can check/uncheck individual line items inside `[data-testid="batch-per-item-selector"]`.
  - Only the selected item(s) are included on the generated Letter Form, PDF attachment, lifecycle email, and `RTV-` claim, and **only** those selected items update their status (`ai_document_metadata.item_outcomes`), keeping unselected sibling items `Pending` and active in their 10-day SLA until processed separately.


---

## 2026-12-05 Operational Updates

- **Editable "Our Company" Selector on All Printable Forms:** Supplier Debit Claim, Supplier Replacement, Customer Buffer Replacement, and Finance Credit Memo Vouchers now feature an **Our Company** dropdown with 4 operating entities and their official addresses rendered at the very top-left letterhead:
  1. **Pingcon Marketing Corporation** — `73 Kaingin Road Apolonio Samson 1106 Quezon City`
  2. **Keysys, Inc.** — `37 Insurance St. Brgy Sangandaan Quezon City, 1116`
  3. **A2Z2GO Marketing Corp.** — `37 Insurance St. Brgy Sangandaan Quezon City, 1116`
  4. **Bonita Tissue Clean Corp.** — `Lot 4 1st Metro Industrial Compound Baesa 1106 Quezon City`
- **Credit Memo Label:** Supplier Debit Claim printable forms now display **`Credit Memo #: RTV-...`** (replacing `Claim #: RTV-...`).
- **Email Date & Time Format Standard:** All outbound emails and Step 2 Daily Pickup Trackers omit relative offsets (`+0s`, `+1m`) and explicitly display `MMM DD, YYYY • HHMM` / `MMM DD, YYYY HHMM` whenever time is included.
- **New RMA Supplier Default (`Pending Assignment`):** Every newly reported RMA starts with `supplier_name: "Pending Assignment"` across emails, Admin hubs, printable forms, and REST API responses (never overridden by a catalog product's saved supplier) until an Admin assigns the specific supplier.
- **Coworker REST API `queue=reorder`:** `GET /api/v1/rma?queue=reorder` now returns all newly reported `Pending` / `Pending Triage` RMAs immediately (matching Admin UI `Reorder: Pending`) until patched with `PATCH /api/v1/rma/{id}` (`{"status": "reordered"}`).


---

## Operational Update (2026-12-05)
- **Missing Barcode Resolution:** Saving a real barcode on an unlabeled RMA automatically clears `ai_document_metadata.is_unlabeled` and removes the `"Missing Barcode"` badge across all admin tables and modals.
- **Supplier Emails Directory Single Source of Truth:** Restricted to `admin` and `super_admin` roles with strict Live vs. Test isolation. Drives the Supplier Name dropdown in both the Public Supplier RTV portal and New RMA Alert `.xlsx` attachments (with automatic `To`/`CC` email tallying and auto-upsert of manually typed suppliers).
- **Instant-QR Reliable Database Sync:** Core RMA rows are now committed to Supabase immediately before asynchronous Google Drive photo uploads, displaying live save confirmation (`Confirmed saved to records`) or an error banner with **Retry Save** on the QR card without delaying QR display.

- **New RMA Email Photo & Mirror Excel Reliability (2026-12-05 Hotfix):** New RMA alert emails wait until damaged-item photo uploads complete before dispatching (preserving instant QR display + instant DB persistence), ensuring every New RMA, `RMASTATUS` Follow-Up, Lifecycle, and Case Closed email includes inline & attached damaged item proof photos plus the exact subject-matched `.xlsx` mirror attachment (`RMA-YYYY-NNNNN-XXXXX.xlsx`, zero date/time suffix).
- **Consolidated Batch & Submit Stability:** Fixed white-screen regressions on Public RMA submit (`CheckCircle` icon import) and Supplier Claims **⚡ Process Consolidated Batch** (`SimpleSupplierRtvWizardModal` stale `batchRmaEntries` removal).


---

## 2026-12-09 Operational Upgrade Summary

1. **Admin Photo Preview GPS Badge**: All Admin photo lightboxes (`ImageLightboxModal`) display the clickable GPS street address / coordinates link matching the email notification.
2. **Supplier Directory Live vs. Test Separation + Auto-Sync**: Test Mode and Live Mode Supplier Directories are strictly isolated (`supplier_directory_store` vs `test_supplier_directory_store`). Saving a supplier name + email on any RMA automatically upserts it into that mode's Supplier Directory, auto-populates TO/CC on selection, and backfills existing RMA records.
3. **Dedicated Debit Claims Ledger**: Added standalone **Debit Claims Ledger** tab alongside **Credit Memos Ledger** in the Admin Sidebar, and removed the `CM (0)` pill from the Customer Inbound KPI card.
4. **Customer Hub End-to-End Flow**:
   - **Dispatch Pickup Team (Single, Multi-RMA & Multi-Customer / Multi-Stop)**: Supports bundling multiple pending Customer Hub RMAs in a single driver trip via the **"Add RMA Customer Report"** button inside `CustomerPickupDispatchModal` — supporting both multiple RMAs for the same customer and multiple distinct customer stops under one shared `pickup_batch_id` (with per-stop `pickup_stop_id`). Each stop maintains its own Destination Company/Store, Exact Pickup Address, Site Contact Person, Site Contact Email (auto-included in TO and deduplicated case-insensitively), and Customer Email To/CC — with auto-population from the **Customer Directory** on type or dropdown selection (Live vs. Test Mode isolated), a non-blocking **Duplicate Email Notice** whenever Site Contact Email matches Customer Email, batched Customer Directory saves, concurrent DB updates, and strictly scoped per-customer dispatch & Stage C warehouse arrival emails (zero cross-customer leakage).
   - **Warehouse Arrival & Completeness Gate**: Triggered via QR scan of any 1 RMA in the batch OR Admin button. Verifies actual received qty per RMA against expected qty, captures optional warehouse arrival photos (replacing intake photos in the arrival email), blocks Credit Memo / Replacement / Scrap / Restock / Reject Claim if incomplete, and unlocks resolution once complete.
   - **Reject Claim**: Supports single or multi-RMA rejection with required reason, optional proof photos, and `[Claim Rejected]` email.
   - **Non-Destructive Forward to Supplier RTV**: Creates linked Supplier RTV record(s) while preserving the Customer Hub record with an `In Supplier RTV: RMA-...` badge.
   - **Independent Reorder Flag**: Defaults to `No` (`none`), independently toggleable (`No` / `Needs Reorder` / `Reordered`) without altering pickup, receipt, or resolution status.
5. **Defect Reason #5 (`5- Deflated / Bloated`) & `Condition Grade` Removal**: Added `5- Deflated / Bloated` (renumbering `5-8` → `6-9`, 9 total) and removed `Condition Grade` across UI, exports, and APIs.
6. **Email Recipient "+ Add" Chips & Editable Company Addresses**: Standardized Main TO & CC inputs with explicit `+ Add` buttons and removable chips in both Live and Test modes, and added **Operating Company Addresses** (Pingcon, Keysys, A2Z2GO, Bonita) in Admin Settings.


---

## Appendix: Strict `"Pending Assignment"` 3-Case Rule & Proof-Photo Follow-Up Policy (2026-12-09)
- **Case 1 (Blank Supplier / Customer Return)**: Always saved as `Pending Assignment`. The portal, follow-up scheduler, modals, and Excel/CSV exports **never** guess a supplier from the `products` catalog table and **never** email external suppliers until an Admin assigns one.
- **Case 2 (Explicit Supplier RTV Name in Supplier Directory)**: If a Public Supplier RTV reporter enters/selects a supplier that already has a saved email entry in the active mode's Supplier Directory, the RMA is saved under that supplier name and follow-up emails route to its directory TO/CC recipients.
- **Case 3 (Explicit Supplier RTV Name NOT Yet in Supplier Directory)**: The RMA is saved under that exact supplier name, but because no email exists in the directory, follow-up emails remain strictly internal-only until an email is added.
- **Proof-of-Damage Photos in `RMASTATUS-...` Follow-Ups**: New submissions flag `media_upload_pending: true` until Google Drive/Storage uploads finish. `daily-followup` skips pending/fresh (<3 min) 0-photo RMAs, retries Google Drive thumbnail URLs if primary CDN links return HTML interstitials, and renders clickable fallback links if any remote fetch fails.

---

## 2026-12-09 (Batch 2): Customer Hub Stage-Driven Overhaul, Non-Blocking Credit Memo & Scheduler/Invite Parity
- **Customer Hub Strict 4-Stage Workflow (Live & Test Mode):**
  1. **Pending / Newly Reported:** Row primary action is **`Dispatch Pickup`** (opens `CustomerPickupDispatchModal` for that single RMA). `Process Resolution`, `+ Credit Memo`, and `Reject Claim` are gated/hidden until warehouse arrival is confirmed complete.
  2. **Being Picked Up / Incomplete Arrival (`pickup_dispatched` / `partial_received`):** Row primary action is **`Confirm Arrival`** (opens `CustomerWarehouseReceiptModal` pre-loaded with the entire pickup batch).
  3. **Complete Received in Warehouse:** Row primary action is **`Process Resolution`**, with `+ Credit Memo`, per-row **`Reject Claim`**, and **`Send to Supplier RTV`** in the `...` row menu.
  4. **Resolved / Rejected:** Row primary action is **`Edit Resolution`** (or **`Details`** for rejected RMAs).
- **10-Day Countdown Strictly Supplier RTV Only:** Disabled/hidden in Customer Hub rows, cards, headers (`Stage & Disposition`), and menus; retained strictly for Supplier RTV.
- **Stage-Aware Bulk Bar & Same-Customer Reject Guard:** Bulk selection bar shows only valid stage action(s) + `Print QRs (N)` + compact `More Actions ▾` dropdown (`Send to Supplier RTV`, `Archive Selected`, `Move to Trash`) + `Deselect`. Bulk `Reject Claim` blocks cross-customer/branch selections so each customer only receives their own rejection email.
- **QR Scanner Stage Gating:** Scanning a `pending` Customer Hub RMA opens `Dispatch Pickup` (or RMA Details for read-only users); scanning an in-transit/incomplete RMA opens `Confirm Arrival` with its pickup batch; scanning a complete-received RMA opens Resolution.
- **Non-Blocking Credit Memo Direct Entry:** Admins can open `CreditMemoModal` even for unassigned-SKU or ₱0.00 RMAs. An inline warning prompts entering the Product Name, optional SKU, and Unit Price directly (both Single and Consolidated modes) without forcing catalog SKU assignment first.
- **Unified 3-State Reorder Pill:** Removed legacy `Reorder: Pending` pill; every Customer Hub RMA and Warehouse Arrival row shares a single independent 3-state Reorder status (`Reorder: No` / `Needs Reorder` / `✓ Reordered`).
- **3-Schedule Browser Fallback & Invite Email Chips:** Admin browser fallback scheduler checks all 3 independent PHT schedules (`Overall RMA Matrix`, `Daily RMA Summary`, `3-Tab Audit Matrix`), and `CustomerRMAInvitesModal` uses `EmailChipInput` (`+ Add` + chips) across all 3 stream tabs in both Live and Test modes.

---

## 2026-12-10 (Batch 2): Unified Customer Hub Letter Dual-Copy Forms, Single Credit Memo Flow & Supplier RTV Cleanup
- **Unified Letter Dual-Copy B&W Print & PDF Forms (`SupplierPickupFormModal.jsx` + `pickupFormPdf.js`):**
  - Customer Hub Credit Memo (`CUSTOMER CREDIT MEMO & RETURN VALIDATION FORM`) and Replacement (`CUSTOMER REPLACEMENT & HANDOVER VALIDATION FORM`) now share the exact 8.5" × 11" Letter Pure B&W Ink-Saver toolbar used by Supplier RTV (`Our Company` selector, `Separated Full Pages` vs. `Combined 1-Page (Cut at 50%)`, `Our Company Copies` / `Customer Copies` steppers & presets, `Auto-Combine Identical Items`, and `Open RMA Drive Folder`).
  - Copy badges use `COPY 1 OF 2 — OUR COMPANY COPY (PINGCON RETAIN)` and `COPY 2 OF 2 — CUSTOMER COPY` (plus `[TEST MODE RECORD]` in Test Mode).
  - Includes Customer Party & Logistics Info Box, Non-VAT Base / 12% VAT / Grand Total breakdown, and the 3-column signature block (`FINANCE HEAD` defaulting to `Analiza B. Benoza` + Prepared Date/Time, `ACCOUNT EXECUTIVE` / `Customer Coordination`, and `RECEIVED & ACKNOWLEDGED` / `(Customer Signature)`).
- **Single Credit Memo Flow (Zero Duplicate Entry Points):**
  - Removed the duplicate `CreditMemoModal.jsx` / `CreditMemoVoucherModal.jsx` entry points from Customer Hub, `QuickRMAActionModal`, and `CreditMemosTab`. New Customer Credit Memos are issued through **Customer Returns → Process Resolution (`Customer Credit Memo / Return Handover`)**, auto-generating a `CM-` reference (with Driver/Plate optional when applicable).
  - **Credit Memos Ledger (`CreditMemosTab.jsx`)** merges historical `credit_memos` records with unified `customer_credit` RMAs and prints all records via the unified Dual-Copy Letter modal.
- **Complete Supplier RTV Cleanup Inside Customer Hub:**
  - `QuickRMAActionModal.jsx`, `SupplierFollowUpModal.jsx`, and `SimpleSupplierRtvWizardModal.jsx` hide the 10-day Supplier RTV timeline in Customer Hub (showing `Customer Return Lifecycle Progress` instead), replace `Debit Claim Form` → `Credit Memo Form`, replace `Edit Supplier & Email` → `Edit Customer & Email` (backed strictly by `customerDirectoryService`), and remove all `SUPPLIER:` / `10-Day Countdown` / `AP Deduction` jargon.


---

## Addendum (2026-12-10): Separated Customer & Supplier Ledgers, 3-Status Lifecycle & Scheduled Ledger Excel Reports

1. **Separated Live Operations Sidebar (6 Views):**
   - **Customer Hub**: `Customer Returns`, `Customer Credit Memos`, and `Customer Replacements` (`BUF-` / `REP-`).
   - **Supplier RTV**: `Supplier Claims (RTV)`, `Debit Claims Ledger` (`RTV-`), and `Supplier Replacements` (`RTV-` exchange).
   - Live Operations pages display **Live records only** (`!isTestRecord(r)`). All 6 views are mirrored inside **Test Mode Sandbox** strictly for Test records (`isTestRecord(r) === true`).
2. **Supplier Debit Claim Template & Customer Signature Blanks:**
   - Printing from **Debit Claims Ledger** passes `forceStream="supplier"` so it always renders `SUPPLIER DEBIT CLAIM & PICKUP VALIDATION FORM` with top-right reference `Credit Memo #: RTV-...` (never falling back to Customer Credit Memo).
   - Customer Credit Memo & Replacement forms leave clean blank writing lines for unassigned `ACCOUNT EXECUTIVE` (no `"N/A"`) and `RECEIVED & ACKNOWLEDGED` (no `"(Customer Signature)"`), while keeping `FINANCE HEAD` editable (`Analiza B. Benoza`).
3. **Simplified 3-Status Lifecycle & Deduction SI #(s):**
   - All 4 ledgers use strictly **`Generated`**, **`Settled`**, and **`Cancelled`** (`Acknowledged` removed).
   - Marking a record **`Settled`** opens an optional multi-chip input for **0, 1, or multiple Deduction Sales Invoice (SI) #(s)** (or **Replacement DR/SI #(s)**), displayed as badges, searchable, and exported to `.xlsx`.
4. **4 Dedicated `.xlsx` Ledger Reports & Default-Disabled Auto-Send Schedules:**
   - Every ledger tab has **Download Excel (.xlsx)** and **Email Report Now** buttons.
   - Recipients default to the `new_rma` email profile (customizable per ledger under **System Settings → Email Recipients**) and auto-send schedules under **System Settings → Schedules** are **disabled by default** (`enabled: false`).


---

## Debit Claims Ledger Overhaul (2026-12-10)
1. **Multi-Select Bulk Actions (`src/components/DebitClaimsTab.jsx`, `src/services/supplierClaimService.js`):**
   - Operators can select multiple Debit Claims via checkboxes (or page-level Select All) to **Bulk Update Status** (`Generated` / `Settled` / `Cancelled` + optional Deduction SI #(s)), **Bulk Print Forms**, **Export Selected (`.xlsx`)**, or **Bulk Delete / Void** (Admin / Super Admin only, backed by atomic `updateMultipleClaimsStatus` and `deleteMultipleClaims`).
2. **Supplier RTV Table Parity & Compact Expandable RMAs:**
   - Added `SN` (`#1`, `#2`, ...) column, Supplier filter dropdown, clickable column sorting, `TablePagination`, and a responsive **Mobile Card View** (`useIsDesktopMd()`).
   - Consolidated multi-RMA claims show at most 2 `whitespace-nowrap` RMA pills inline with an expandable `+N more` tray so row height stays uniform.
   - Displays exact **Date & Time (`YYYY-MM-DD HH:mm PHT`)** and clearer **`Total Pieces`** (`pcs` + RMA count) column & **`Total Pieces Claimed`** KPI labels.
3. **Live Sidebar Count Badge & Modal Polish:**
   - `App.jsx` passes live `debitClaims` count into `AdminSidebar` and stays synchronized via `rma-data-changed` events.

---

## 2026-12-11 Operational Updates: Strict Test/Live Isolation, Sandbox Tab Parity & Auto Daily Excel Date Controls
1. **System-Wide Test Mode vs. Live Mode Isolation:**
   - **Supplier Autocompletes (`catalogService.js`, `SupplierInput.jsx`, `QuickRMAActionModal.jsx`, `RmaEmailEditorView.jsx`):** In Test Mode, supplier suggestions never seed the 11 hardcoded live `defaultSuppliers` and never pull live `public.products.supplier_name` values; they pull strictly from Test Mode `rma_reports` and `rma_settings.test_supplier_directory`. Every `<SupplierInput />` scopes its `<datalist>` ID uniquely per instance and mode.
   - **PIN Requests, RMA Invites & Archive/Trash (`PinRequestsQueueModal.jsx`, `CustomerRMAInvitesModal.jsx`, `ArchiveAndTrashTab.jsx`):** Strictly filter records and badge counts by active mode (Live vs. Test). **Archive & 30-Day Trash Bin** defaults `envFilter` to Live in Live Admin and Test in Sandbox, and scopes `Empty Live/Test Trash (N)` strictly to the active filter so Live and Test trash never accidentally mix.
2. **Uniform Sandbox Tab Badges (`TestModeSandboxTab.jsx`):**
   - All 6 Sandbox sub-tabs now uniformly show `(N)`: `Customer Returns (N)`, `Customer Credit Memos (N)`, `Customer Replacements (N)`, `Supplier RTV (N)`, `Sandbox Debit Claims (N)`, and `Sandbox Supplier Replacements (N)`.
3. **Editable Date Ranges & Today/Yesterday Target Day for Auto-Send Daily Excel Emails (`SettingsTab.jsx`, `notificationService.js`, `api/_lib/dailyMatrixEmailHandler.js`):**
   - **Overall RMA Matrix (`RMA-MATRIX.xlsx`) & 3-Tab Audit Matrix (`RMA-AUDITMATRIX.xlsx`)** share a unified 3-mode **Date Window** selector (**All Time**, **Rolling Days** `7 / 14 / 30 / 60 / 90` or custom `1–365`, or **Custom Date Range**) honored by both manual dispatches and scheduled cron runs.
   - **Daily RMA Summary (`RMA-SUMMARY.xlsx`)** provides an explicit **Summary Target Day** selector (**Yesterday** recommended default for 8:00 AM PHT morning runs to capture the full completed `00:00–23:59` prior day, **Today**, or **Custom Date**).
   - `LedgerStatusModal` supports `Escape`-key close and non-truncating SI placeholder; `SupplierPickupFormModal` uses a single scrollable modal body so mobile copy-preset buttons are never clipped.
4. **Customer RMA Lifecycle Fixes & Workflow Upgrades (Batch 2026-12-11):**
   - **Camera Portal Isolation:** `CameraCaptureModal` stops click propagation on its root container, and `CustomerWarehouseReceiptModal` / `CustomerRejectClaimModal` render it as a sibling outside the backdrop `<div>` with `tagName` and proper `File[]` handling.
   - **Email Auto-Commit, Auto-Population & Phone → Email:** `EmailChipInput` auto-commits valid drafts on `onBlur`; `CustomerWarehouseReceiptModal` pre-fills editable **Customer / Store Name** and **To / CC** emails and persists edits back to `ai_document_metadata.customer_pickup`; Test Mode `"Would Send in LIVE Production"` banners explicitly display Customer TO/CC recipients; and Customer Pickup Dispatch + Customer Directory collect **Site Contact Email (Optional)** instead of Phone.
   - **Simplified Customer Credit Memo & Replacement Flow + 3-Column Signatures:** Customer resolution Step 2 hides Supplier-only photo slots and Driver/ID/Plate fields while retaining `Processed By (Staff Full Name) *`. Printable Letter & PDF Customer forms omit Driver/Plate/ID/Contact rows and standardize on a 3-column signature block: **Finance Head** (`Finance Head Approval`), **Warehouse Head** (pre-filled with `Processed By` — `Head of Warehouse / Processed By`), and **Customer / Store Representative** (`Received & Acknowledged`).
   - **Same-RMA-Ref Supplier RTV Linking + Collision Guards:** Forwarding a Customer RMA to Supplier RTV reuses the original `rma_number` (distinguished by `rma_type` and `id`) and shows a `Linked from Customer RMA: {rma_number}` badge in `SupplierClaimsTab`. All frontend QR routing, local state updates, service queries, and backend handlers (`dailyFollowUpHandler`, `imapReplySyncHandler`, `rmaEmailEditHandler`, `upload-photo`) scope by `id` / `rma_type` to prevent cross-stream collisions.
   - **Post-Resolution QR Re-Scan & Reset Unlink:** **Link / Forward to Supplier RTV** stays hidden on the initial 4-choice screen and appears inside the **Current Outcome** banner on post-resolution QR re-scan as well as on the `step === 'done'` confirmation screen. **Reset to Pending** on a Customer RMA also deletes/unlinks any linked `supplier_outbound` row and clears `linked_supplier_rtv` and `customer_pickup` metadata.

---

## 2026-12-12 Operational Updates: Settings-Managed Signatories, 3-Role Separation & PDF Overflow Engine
1. **Settings-Managed `Finance Head` & `Warehouse Head` (Strict Live vs. Test Isolation):**
   - Official signatories (`Finance Head` defaulting to `Analiza B. Benoza`; `Warehouse Head` defaulting to blank until configured) are edited exclusively in **Admin → Settings** (`src/utils/signatorySettings.js`, persisted under `rma_settings` keys `form_signatories_store` for Live and `test_form_signatories_store` for Test).
   - Operational modals (`SimpleSupplierRtvWizardModal`, `SupplierPickupFormModal`, `CreditMemoModal`, `CreditMemoVoucherModal`, `FinanceCreditMemoTab`) display `Finance Head` and `Warehouse Head` as **read-only** fields labeled `"Managed in Settings"`.
2. **Strict Separation of `Processed By (Staff)` vs. `Warehouse Head` vs. `Finance Head`:**
   - Removed the conflated `"Head of Warehouse / Processed By"` signature label everywhere (`pickupFormDescriptors.js`, `SupplierPickupFormModal.jsx`, `pickupFormPdf.js`).
   - Customer forms show `Processed By` (processing staff) in the Party & Logistics box, while the 3-column signature block renders **FINANCE HEAD** (`Finance Head Approval`), **WAREHOUSE HEAD** (`Warehouse Head Approval`), and **CUSTOMER / STORE REPRESENTATIVE** (`Received & Acknowledged`).
   - Lifecycle notification emails (`notificationService.js`) clearly label `Processed By (Staff):`, `Warehouse Head:`, and `Finance Head:` as separate rows.
3. **Attached PDF Layout Fixes & Automatic Overflow Handling (`src/utils/pickupFormPdf.js`):**
   - Fixed canvas `textBaseline` state leakage in `drawBadge()` and added automatic badge wrapping and dynamic header/meta height computation so `COPY 1 OF 2` / `[TEST MODE RECORD]` badges never overlap the form title.
   - Added measured height-based overflow detection (`canFitCompactDualCopy`) so compact 1-page dual-copy sheets automatically promote to full-page US Letter pagination with `Page X of Y` footers whenever content would clip.
   - Added size-aware multi-PDF splitting (`generatePickupFormPdfAttachments` + `planPdfAttachmentChunks`): generates a single multi-page PDF by default and automatically splits by copy (or part) only when a large batch exceeds safe email/Vercel payload limits.


---

## 2026-12-12B Operational Updates: External Email Delivery Controls & Weekly Consolidated Supplier RMA Report
1. **Global & Per-Contact External Email Delivery Controls (Strict Live vs. Test Isolation):**
   - **Settings → Email & Recipients (`ExternalEmailDeliveryCard.jsx`):** Exposes two separate master switches — **Enable External Supplier Emails** and **Enable External Customer Emails** (persisted under `external_email_delivery_config` for Live and `test_external_email_delivery_config` for Test; **both default to OFF / Suppressed** for safe rollout).
   - **Per-Supplier & Per-Customer Directory Toggles (`SupplierDirectoryModal.jsx`, `CustomerDirectoryModal.jsx`):** Every contact has an `email_enabled` switch (editable in the Add/Edit form and via one-click inline status pill in the table/cards). When the global switch is OFF, both directories display a clear status banner explaining that external delivery is currently suppressed globally.
   - **Zero-Leak Enforcement & Intended-Recipient Visibility Banner (`src/utils/externalEmailPolicy.js`, `api/send-email.js`, `api/_lib/dailyFollowUpHandler.js`, `api/_lib/weeklySupplierReportHandler.js`):** When external delivery is disabled (globally or per contact), external supplier/customer addresses are strictly excluded from SMTP `To`/`Cc`/`Bcc`, internal recipients still receive the email, and the email body prepends a prominent **`Intended External Recipients (Not Sent — External Supplier/Customer Emails Disabled)`** audit banner listing the suppressed addresses and reason.
2. **Scheduled Weekly Consolidated Supplier RMA Report (`src/utils/weeklySupplierReport.js`, `api/_lib/weeklySupplierReportHandler.js`, `WeeklySupplierReportCard.jsx`):**
   - Sends **one consolidated email + unencrypted `.xlsx` summary per supplier** (instead of one email per RMA), scheduled by default for **every Tuesday at 1:00 PM Asia/Manila (PHT)** covering the **past 7 days** plus any still-open awaiting-pickup RMAs.
   - **Editable in Settings → Schedules:** Day of Week, Send Time (PHT), Content Date Range (Rolling Days or Custom Date Range), and inclusion checkboxes, plus **Preview (Dry Run)** with rendered HTML preview and **Send Test Consolidated Report Now** in Test Mode.
   - **Auto-Scrapped vs. Manually Scrapped Distinction:**
     - **Auto-Scrapped / Auto-Disposed (>10 Days)** items appear in dedicated **Section C: Items Past the 10-Day Pickup Window (Still Held at Warehouse — Available for Pickup)** with diplomatic wording reassuring suppliers that the physical units remain safely held and available for collection.
     - **Manually Scrapped / Disposed** items appear in **Section B (Completed / Resolved)** clearly marked **`Scrapped / Disposed (No Longer Available for Pickup)`**.


---

## 2026-12-12C Operational Updates: 3-Tab Audit Matrix Upgrade & Scrap vs. Not Returned Accounting Fix
1. **Manual Scrap vs. Auto-Labeled Intake Scrap (`src/utils/rmaHelpers.js`, `exportAuditMatrixXlsx.js`, `exportMatrixXlsx.js`, `exportSummaryXlsx.js`):**
   - Introduced `isManuallyScrappedRecord()` so only explicit admin resolutions (`status` in `['scrapped', 'disposed']`, `workflow_resolution === 'scrapped_no_reorder'`, or `simple_rtv_disposition === 'scrap'`) count as scrapped.
   - Auto-labeled intake/triage `disposition` text containing `"scrap"` or `"dispose"` is no longer treated as scrapped; those items remain physically in warehouse stock and count in `Pcs Not Returned` across all 3 Excel workbooks.
2. **Upgraded 3-Tab Audit Matrix (`RMA-AUDITMATRIX` / `RMASTATUS-AUDITMATRIX`):**
   - Enforces the airtight 20-column (`A–T`) accounting identity **`Qty Returned (H) = Picked Up (I) + Not Returned (J) + Manually Scrapped (K) + Restocked (L)`** across all 3 tabs (`Result`, `Self`, `Second Party`) with live `=Self!<col><row>-'Second Party'!<col><row>` and `=SUM(...)` formulas.
   - Adds aligned **Driver Pickup Details** (`M–P`: `Picked Up by Driver?`, `Driver Pickup Date & Time (YYYY-MM-DD HH:mm)`, `Driver Name, ID & Truck Plate #`, `Pickup Ref / Claim # & Notes`) with consolidated batch pickup inheritance.
   - Adds a wrapped **Row 3 Formula & Positive/Negative Sign Guide** directly above **Row 4 Column Headers** (shifting data rows cleanly to Row 5+) while preserving zero merged cells, zero frozen panes, and strict Live vs. Test isolation across both portal downloads and scheduled email dispatches (`api/_lib/dailyMatrixEmailHandler.js`).

---

## 2026-12-15B Operational Updates: Clone Live Records to Test Mode Sandbox & Zero-Email Leak Defense
1. **Super Admin One-Click Live-to-Sandbox Cloning (`cloneToTestMode.js`, `cloneToTestModeService.js`, `CloneFromLiveModal.jsx`):**
   - Authorized `super_admin` operators can clone any Live **Customer RMA**, **Supplier RTV**, **Credit Memo**, **Debit Claim**, or **Customer/Supplier Replacement** into `Test Mode Sandbox` via either the Live row `⋯ More → Clone to Test Mode` menu or the **`Import from Live`** picker inside `TestModeSandboxTab`.
   - Every cloned record is assigned a fresh isolated `-TEST-` reference (`RMA-TEST-...`, `CM-TEST-...`, `RTV-TEST-...`, `BUF-TEST-...`), tagged with `is_test: true`, `[TEST_MODE]`, and `cloned_from_live` metadata, and displays an amber **`Linked from Live: <sourceRef>`** badge across Desktop tables and Mobile cards.
   - Live source records are **never modified**, and re-cloning a record that already exists in Sandbox triggers the **`Already Cloned in Test Mode`** confirmation dialog (`Open Existing Test Copy` / `Clone Another Copy` / `Cancel`).
2. **Client + Server Zero-Email Leak Defense (`api/send-email.js`, `api/_lib/rmaApiSerializer.js`, `api/_lib/dailyFollowUpHandler.js`):**
   - All live customer, supplier, AE, and issuer email addresses (including nested `ai_document_metadata` fields) and live Drive photo links are scrubbed before inserting cloned copies.
   - `api/send-email.js` enforces server-side auto-escalation whenever any subject, reference number (`RMA-TEST-`, `CM-TEST-`, `RTV-TEST-`, `BUF-TEST-`), or `[TEST_MODE]` marker is detected, guaranteeing real suppliers and customers are never emailed even if a caller omits `isTestMode: true`.
   - `api/_lib/dailyFollowUpHandler.js` blocks both Live Supplier Directory and Live Customer Directory addresses from receiving Test Mode cron dispatches.


---

## 2026-12-16C Operational Updates: Mandatory Unit Price Check & Explicit Linked 4-Choice Mode Selector
1. **Mandatory Unit Price Check Before Releasing Accounting Forms (`resolutionPriceGuard.js`, `MissingUnitPriceGuardCard.jsx`, `SimpleSupplierRtvWizardModal.jsx`, `SupplierPickupFormModal.jsx`, `CreditMemoModal.jsx`):**
   - Before releasing **Customer Credit Memo**, **Customer Replacement**, **Supplier Debit Claim**, or **Supplier Replacement** forms, the system validates every included RMA item using already-loaded report and catalog data.
   - Any item with a missing, blank, `NaN`, or `<= ₱0.00` unit price is highlighted with its exact **RMA#**, **Product Name**, and **Qty**, and form release/printing is strictly blocked until valid unit prices are entered.
   - Non-accounting dispositions (**Scrap** and **Restock Good**) and draft-only saves remain unblocked.
   - Operators can enter valid VAT-aware unit prices (Non-VAT or With 12% VAT) inline and save immediately; `catalogService.patchReportUnitPrices()` patches **only** `price`, `price_with_vat`, and `audit_trail` on the changed `rma_reports` row(s) and updates local state in-place with zero full-table reloads.
   - `CustomerHubTab` and `SupplierClaimsTab` display a compact **`Missing Price`** badge on rows with `₱0.00` unit price so operators spot missing prices early.
2. **Explicit 4-Choice Mode Selector for Linked Customer RMAs (`ResolutionModeSelectorModal.jsx`, `SimpleSupplierRtvWizardModal.jsx`, `App.jsx`):**
   - When opening 4-Choice Resolution on a Customer Hub RMA linked to an active Supplier RTV record, the portal opens **Choose 4-Choice Resolution Flow** presenting two distinct cards: **Customer Hub Resolution (Customer Accounting Flow)** vs. **Supplier RTV Resolution (Supplier Accounting Flow)**.
   - Inside `SimpleSupplierRtvWizardModal`, linked RMAs display a color-coded **Active Flow Banner** and one-click **Switch to Supplier RTV / Customer Hub Resolution** button, and both tabs expose direct overflow menu shortcuts so operators never confuse customer vs. supplier accounting records.


---

## 2026-12-17 Operational Updates: Single Recipient Email & Semaphore Standard SMS Fallback
1. **Removed `Site Contact Email` Confusion (Legacy Fallback Preserved):**
   - Removed the redundant `Site Contact Email` field and `Duplicate Email Notice` from `CustomerDirectoryModal`, `CustomerPickupDispatchModal`, and `rmaAlertXlsx.js` so operators configure one unambiguous recipient block (`Customer Email — Main (TO)` and `CC`).
   - Legacy records containing `contact_email` or `destination_contact_email` automatically fold into `email_to` when `email_to` is blank so no historical contacts are lost.
2. **Optional Semaphore SMS Fallback (Standard 1-Credit Tier, 0 Extra Vercel Functions):**
   - Multiplexed `POST /api/send-email?action=send-sms` and `GET /api/send-email?action=sms-status` via `api/_lib/semaphoreSmsHandler.js` (keeping Vercel at **12/12** functions).
   - Strictly targets Semaphore's cheapest **Standard** endpoint (`POST https://api.semaphore.co/api/v4/messages`, sender `Pingcon`) with GSM-7 ASCII sanitization and `<= 160`-character clamping (1 credit per SMS).
   - Accepts and normalizes Philippine mobile numbers (`09XXXXXXXXX` / `+639XXXXXXXXX`) across Customer Directory, Supplier Directory, Dispatch Pickup, Warehouse Arrival, and Supplier/Customer Follow-Up modals.
   - Automatically sends a 1-credit SMS on Customer Pickup Dispatch / Warehouse Arrival **only when no email is set**, plus an optional **"Send SMS Update (1 credit)"** button in Follow-Up when no email is set.
   - **Strict Test Mode Isolation:** Configured via `Test Mode Sandbox Phone Number` (`rma_settings.test_sandbox_phone`, piggybacked into the existing settings load with zero new tables/polling). When blank, Test Mode SMS runs as a **0-credit dry-run**; when set, Test Mode SMS routes **exclusively** to the sandbox phone with `[TEST] ` prefix and never texts real customers or suppliers.


---

## 2026-12-17C Operational Updates: Warehouse Receiving System API SKU → Supplier Auto-Assignment
1. **Automatic Supplier Resolution on New Supplier RTV RMAs (`api/_lib/receivingLookupHandler.js`, `src/utils/receivingLookupHelpers.js`, `src/services/receivingLookupService.js`, `src/services/catalogService.js`, `api/v1/rma/index.js`):**
   - Newly filed Supplier RTV (`supplier_outbound`) RMAs (direct filing, Customer Hub → Supplier RTV forwarding, external `POST /api/v1/rma`, and late SKU assignment on `Pending Assignment` Supplier RTV RMAs) with a SKU automatically query our server-side proxy `GET /api/receiving?sku=<SKU>` (multiplexed through `api/v1/products/[id].js` to stay at **12/12** Vercel functions).
   - **Exact SKU Verification & Deduplication:** Confirms exact case-insensitive `items[].sku` matches, excludes voided/freebies, and deduplicates multiple deliveries per supplier keeping the most recent `received_at` (`delivered_at`) and `po_number`.
   - **0 / 1 / N Supplier Assignment Rules:**
     - **0 matches or no SKU:** Retains `"Pending Assignment"` with no Delivered Date.
     - **1 unique supplier:** Automatically assigns `supplier_name`, `delivered_at`, and `po_number` (when non-null).
     - **Multiple unique suppliers:** Deterministically selects the supplier with the **most recent delivery date (`delivered_at`)** (`selection_mode: 'latest_multi'`, alphabetical tie-break on identical timestamps) and saves all matched suppliers (sorted newest-first) inside compact `ai_document_metadata.receiving_lookup.matched_suppliers[]` so operators can still switch anytime via the inline switcher or Edit RMA Details dropdown in `QuickRMAActionModal` (automatically syncing `delivered_at`, `po_number`, and Supplier Directory email).
4. **Scoped Report Loading & Zero-Egress `HEAD` Bucket Counts (`src/utils/reportScopeHelpers.js`, `src/services/catalogService.js`, `src/App.jsx`):**
   - `catalogService.getRecentReports({ scope, limit, withCount })` filters `rma_reports` directly in Postgres into three disjoint operational scopes (`live_active`, `test_active`, `archive_trash`) using NULL-safe PostgREST `isdistinct` / `or` predicates.
   - Routine Live Admin loads fetch **only** `live_active` rows (up to 500) plus zero-byte `HEAD` exact-count queries (`select('id', { count: 'exact', head: true })`) for the **Archive & Trash** and **Test Mode Sandbox** sidebar badges.
   - **Archive & Trash** and **Test Mode Sandbox** row payloads are lazy-loaded strictly on demand when their tabs/modes are opened, guaranteeing that newly created Test Mode or Archived/Trashed records can **never** evict Live Supplier RTVs or shrink the `Supplier RTVs` KPI count while reducing routine Supabase Free-Tier egress.
2. **Supplier Directory Auto-Population & Live/Test Isolation (`supplierDirectoryService.js`):**
   - Matched suppliers automatically populate `supplier_email_to` / `supplier_email_cc` from the active mode's Supplier Directory (strictly isolated Live vs. Test).
   - Newly discovered suppliers not yet in the directory are auto-registered as a stub entry in the active mode's Supplier Directory (or saved via `+ Save to Supplier Directory` in `QuickRMAActionModal`) so once an email is stored, all future RMAs auto-populate it.
3. **RMA Email Templates (`notificationService.js`, `followUpWorkflow.js`):**
   - SKU-matched Supplier RTV emails (Initial RMA Alert, Lifecycle, and Step 2 Follow-Up) display **Supplier Name**, **Delivered Date (YYYY-MM-DD)**, and **PO Number** (when present). Unmatched / no-SKU RMAs continue showing `"Pending Assignment"` without a delivery date.
4. **Supabase Free-Tier Egress & Security Guardrails:**
   - `RECEIVING_API_BASE_URL` and `RECEIVING_API_KEY` are stored strictly in server-side env vars (`.env.local` + Vercel Environment Variables — never `VITE_*`).
   - Zero bulk sync and zero new Supabase tables: on-demand lookup with 5-minute in-memory LRU cache (250 SKUs), in-flight deduplication, 50 req/min rate-limit guard, and 4s fail-open timeout.


---

## Appendix: System-Wide Semaphore Standard-Tier SMS Fallback (Item #83)

To ensure suppliers and customers without email addresses still receive timely RMA notifications while strictly minimizing SMS credit costs, Semaphore Standard-Tier SMS fallback (`POST https://api.semaphore.co/api/v4/messages`, 1 credit per `<= 160`-char GSM-7 ASCII message) is enforced across **all 7 Supplier-facing and 6 Customer-facing external notification flows**:

1. **Email-Primary Cost-Saving Rule:**
   - **Valid external email present + mobile number present** → **Email ONLY** (0 SMS credits spent).
   - **No external email + valid PH mobile (`09XXXXXXXXX` / `+639XXXXXXXXX`)** → **1-credit SMS fallback** alongside normal internal staff email.
   - **Neither email nor valid PH mobile** → no external SMS; internal staff emails still send normally.
2. **Unified External Delivery Controls (`Settings → External Email Delivery Controls`):**
   - External SMS strictly obeys the exact same 3-layer gate as external email: Global party master switch (`supplierExternalEmailsEnabled` / `customerExternalEmailsEnabled`), Per-notification-type toggle (including default-OFF `rma_auto_disposed`), and Per-contact `email_enabled` toggle in Supplier/Customer Directory.
3. **Strict Test Mode Isolation:**
   - In Test Mode, live supplier/customer mobile numbers are **never** texted. SMS routes exclusively to `test_sandbox_phone` with `[TEST] ` prefix, or runs as a **0-credit dry-run** when `test_sandbox_phone` is blank.
4. **Covered Flows:**
   - **7 Supplier Types:** `weekly_supplier_report`, `supplier_followup`, `pickup_debit_claim`, `pickup_replacement`, `followup_closed` (deduplicated against pickup SMS on same handover), `rma_auto_disposed` (default OFF), `supplier_invite`.
   - **6 Customer Types:** `customer_pickup_dispatch`, `customer_warehouse_arrival`, `customer_credit_memo`, `customer_replacement`, `customer_claim_rejected`, `customer_invite`.


---

## Appendix: Pure-JS Vector PDF 1.4 Email Attachments & Print Parity (Item #84)

All emailed PDF attachments across the system — **Supplier Debit Claim** (`Debit-Claim-Form-*.pdf`), **Supplier Replacement** (`Replacement-Form-*.pdf`), **Customer Credit Memo** (`Customer-Credit-Handover-Form-*.pdf`), and **Customer Replacement** (`Customer-Buffer-Replacement-Form-*.pdf`) — are generated by a zero-dependency pure-JS **Vector PDF 1.4 engine** (`src/utils/pickupFormPdf.js` + shared formatting helpers in `src/utils/pickupFormDescriptors.js`):

1. **Exact Visual Parity with Printed US Letter Forms (`8.5" × 11"` / `612 × 792 pt`):**
   - Crisp selectable vector typography (`Helvetica`, `Helvetica-Bold`, `Courier`, `Courier-Bold`, `ZapfDingbats`) with an inline vector `₱` (Peso) glyph — eliminating blurry rasterized Canvas-to-JPEG output.
   - Tight, proportionate outer copy frames with signatures positioned cleanly below the item summary table (zero awkward empty whitespace voids).
   - Shared `formatDriverIdDisplay()` (`Driver's License (LTO): ___________________`) and dashed 50% scissors cut-line pill (`✂ CUT HERE (50%) — SEPARATE COMPANY & SUPPLIER COPIES` / `CUSTOMER COPIES`).
2. **Automatic Clean Multi-Page Pagination:**
   - 2-copy forms that fit comfortably within half-sheet bounds render on **1 US Letter dual-copy page** with the centered 50% cut-line.
   - Multi-item or multi-copy batches that exceed half-sheet bounds automatically paginate across full US Letter pages with `(Continued)` header strips, repeated 6-column table headers, `Page X of Y` footers, and an atomic Totals + 3-Column Signatures block that never splits or clips.
3. **Compact Payloads & Infrastructure Limits:**
   - Typical single-item dual-copy PDFs are **~12 KB** (~95% smaller than prior JPEG PDFs) and 20-item 6-page batches are **~61 KB**, staying far below `MAX_PDF_BASE64_CHARS` (2.4M chars), Vercel's 4.5 MB body limit, and Gmail SMTP limits with **0 Supabase egress** and **12/12 Vercel functions**.

---

## 2026-12-18B Operational Updates: Multi-RMA Support in Confirm Warehouse Arrival
1. **Inline Zero-Egress `Add RMA` Picker (`CustomerWarehouseReceiptModal.jsx`, `CustomerHubTab.jsx`, `App.jsx`):**
   - Warehouse staff can now click **Add RMA** inside the Confirm Warehouse Arrival modal to bundle additional eligible Customer Hub RMAs (`in_transit_or_incomplete` stage, strictly isolated by Live vs. Test Mode) into a single receiving session—using already-loaded report state passed from `CustomerHubTab` (`customerReportsOnly`) and `App` (`recentReportsList`) with **zero extra Supabase egress queries**.
   - Supports live search by RMA #, customer/store branch, product name, SKU, barcode, or pickup batch, per-RMA received quantity and shortage handling, `✓ Mark All Expected`, per-RMA 3-state Reorder Status, dynamic **Remove** buttons (shown whenever `> 1` RMA is selected), and shared warehouse arrival photos (max 10, including background non-blocking uploads).
2. **Multi-Customer Notification Safety (`catalogService.js`, `notificationService.js`):**
   - Single-customer sessions keep the editable `Customer / Store Name`, `Mobile #`, `Email To`, and `Email CC` fields.
   - When RMAs from **multiple customers** are included in the same receiving session, the modal displays a `{N} Customers` badge and a **Per-Customer Arrival Notifications** summary, preserves each RMA's own contact metadata (`preservePerReportContact: true`), and dispatches strictly scoped per-customer arrival emails/SMS via `sendCustomerWarehouseArrivalEmailsByStop` with zero cross-customer email or phone leakage.


---

## 2026-12-18 Operational Updates: PO-First Supplier Auto-Assignment, Single Supplier Source of Truth & Processed-RMA Supplier Protection
1. **PO-First Receiving Lookup Auto-Assignment (`src/utils/receivingLookupHelpers.js`, `api/_lib/receivingLookupHandler.js`, `src/services/catalogService.js`, `api/v1/rma/index.js`):**
   - When a new Supplier RTV (`supplier_outbound`) RMA is created (Public Intake, Admin Intake, Customer → Supplier RTV forwarding, late SKU assignment, or REST API `POST /api/v1/rma`), Warehouse Receiving System lookup now prioritizes **Priority 1: the most recent non-voided, non-freebie transaction that has a non-empty `po_number`** across all matched suppliers (`selection_mode: 'latest_po_multi'` or `'single'`), carrying that exact PO transaction's `po_number` and `delivered_at`.
   - **Priority 2 (Fallback):** Only if **no** matched transaction across **any** supplier has a PO number does it fall back to the most recent delivered transaction without a PO (`selection_mode: 'latest_multi'`).
   - Per-supplier deduplication preserves each supplier's latest PO-bearing transaction even if a newer non-PO delivery exists for that same supplier (never mixing a newer non-PO date with an older PO number).
2. **Single Canonical Supplier Source of Truth (`src/utils/supplierIntegrity.js`):**
   - `resolveCanonicalSupplierName()` unifies supplier display across `SupplierClaimsTab`, `QuickRMAActionModal`, Weekly Supplier Reports (Excel + Email), Debit Claims / Replacements Ledgers, Matrix/CSV exports, and `GET /api/v1/rma`.
   - Every write path synchronizes `rma_reports.supplier_name`, `ai_document_metadata.supplier_pickup.supplier_name`, and `ai_document_metadata.follow_up.supplier_name` in a single atomic `PATCH` via `syncSupplierNameAcrossMetadata()`.
3. **Processed-RMA Supplier Protection (Automated Guard + UI Soft-Lock):**
   - Any RMA that already has a processed document (**Debit Claim**, **Supplier Replacement**, **Credit Memo**, or **verified Supplier Pickup**) is protected by `getProcessedSupplierDocuments()`:
     - **Automated Overwrite Guard:** Admin Catalog edits (`catalogRmaSync`), late SKU backfills (`catalogService`), and inbound IMAP `.xlsx` replies (`imapReplySyncHandler`) never overwrite `supplier_name` on processed RMAs.
     - **UI Soft-Lock + Explicit Warning Override:** In `QuickRMAActionModal`, `RmaEmailEditorView`, and `SupplierFollowUpModal`, the Supplier Name input is locked/read-only by default with an amber lock badge naming the linked document(s) (and the inline one-click receiving switcher is hidden). Clicking **Unlock to Edit Supplier** shows a prominent accounting mismatch warning confirmation before allowing edits, and saving logs a `SUPPLIER_OVERRIDE_ON_PROCESSED_RMA` entry in `audit_trail` while synchronizing all metadata fields.

---

## 2026-12-21 Operational Updates: End-to-End Email Reliability & Supabase Free-Tier Egress Hardening (Item #87)
1. **Same-Day (Day 0) Step 2 Pickup Window Notice & Catch-Up (`followUpWorkflow.js`, `dailyFollowUpHandler.js`, `notificationService.js`):**
   - Step 2 (`RMASTATUS-...`) is sent **once on Day 0 (the same day the Supplier RTV report is submitted)** after proof-of-damage photo uploads finish (protected by the `MEDIA_UPLOAD_PENDING` / `WAITING_FOR_MEDIA_SYNC` guard), stays silent on Days 1–10, and auto-disposes on Day 11 (`>10 Days`).
   - Submitting or unblocking a Live Supplier RTV after the scheduled PHT cron window sets a lightweight `catchUpRequestedAt` flag inside `daily_followup_config` so the next **15-minute `cron-job.org` tick** dispatches Step 2 on the same day and clears the flag. Pre-schedule manual runs and pending-media skips never lock out the scheduled daily sweep.
2. **Supplier RTV & Customer Hub Email Reliability (`notificationService.js`, `inviteService.js`, UI Modals):**
   - All email dispatches use a unified resilient `_postSendEmail()` helper (25s timeout, transient retry, strict `success === true` checks).
   - `SimpleSupplierRtvWizardModal` merges `pickup_*` + `new_rma` + `supplier_followup` internal recipients and surfaces a visible amber warning banner (`wizard-email-warning`) if SMTP returns `{ success: false }`.
   - `sendCaseClosedThankYouEmail()` (`followup_closed`) merges `new_rma` internal recipients into CC and falls back to Live `new_rma` TO (never `sandboxEmail`) when a supplier email is absent.
   - Customer Hub Dispatch, Warehouse Arrival, and Claim Rejected emails include `from`, `fromName`, `text` fallback, Live-mode `ae_email` CC, and `isLiveRecordInGlobalTest` leak protection; `inviteService.sendInviteEmail()` throws cleanly on HTTP 200 `{ success: false }`.
3. **Supabase Free-Tier Egress Protection (5 GB/Month Limit):**
   - `dailyFollowUpHandler.js` executes an ultra-lightweight **Phase 0 2-key preflight** (`daily_followup_config` + `daily_followup_last_completed_pht_date`, ~300 bytes) before reading directories or `rma_reports`, reducing skipped 15-minute cron ticks to **~4.3 MB/month** (<0.1% of 5 GB).
   - `imapReplySyncHandler.js` defers `email_reply_sync_logs` reads to non-idle ticks and replaces `SELECT *` with explicit column projection (**~115 MB/month** at 15-minute intervals).
   - **Recommended `cron-job.org` Intervals:** **Every 15 minutes** for Daily Follow-Up & Test SLA and **Every 15 minutes** for IMAP Reply Sync (~120 MB/month combined, ~2.4% of Supabase Free Tier).

---

## 2026-12-21B Operational Updates: Zero-Egress Email & SLA Transparency UX (Item #88)
1. **Zero-Egress Delivery State Indicators (`src/utils/emailDeliveryTransparency.js`):**
   - All External Email Delivery indicators (`External ON` vs. `Internal Only`) and Day-0 SLA schedule hints derive 100% synchronously from already-loaded row data + cached `notificationService.getExternalEmailConfig()` / `getDailyFollowUpConfig()` (listening to `SETTINGS_SYNC_EVENT`) with **zero extra Supabase queries**.
   - **Hero Delivery Strips:** Both `Supplier Claims (RTV)` and `Customer Returns & Credit Memo Hub` display a live summary banner showing how many external email types are enabled vs. Internal Only (e.g., `Step 2`, `Driver Pickup`, `Auto-Dispose`, `Dispatch`, `Arrival`, `Credit Memo`).
   - **Truthful Modal Routing & CTAs:** `FollowUpTimelineCard`, `SupplierFollowUpModal`, `CustomerPickupDispatchModal`, `CustomerWarehouseReceiptModal`, and `SimpleSupplierRtvWizardModal` dynamically display amber `Internal Team Only` notices and adjust primary submit labels / SMS hints whenever the relevant external email type is OFF in **System Settings → Email & Recipients**.
2. **Day-0 SLA Schedule Clarity & Plain Operational Labels:**
   - `SupplierClaimsTab` displays concise Day-0 next-email & Auto-Dispose hints directly under `Day X of 10` (`Step 2: <date> <time>` + `Ext ON`/`Int Only` pill + `Auto-Dispose: <date>`) and widens `Vendor & Bin` / `Disposition & SLA` columns so vendor emails and bin labels do not clip prematurely.
   - `FollowUpTimelineCard` displays a 3-milestone strip (**Step 2 (`RMASTATUS`)**, **Driver Pickup Email**, **Auto-Dispose (>10d)**) without requiring the operator to expand the 11-step table, and renames Step 3 to plain-English **`Step 3 – Pickup / Disposal`**.
3. **Settings Cleanup, Modal Ergonomics & Mobile Parity:**
   - Removed the dead/contradictory **`Default Follow-Up ON for Customer Hub RMAs`** checkbox from **System Settings → Schedules & 10-Day SLA** (Customer Hub uses Stage B/C/D milestones) and added a live `Step 2` / `Auto-Dispose` delivery cross-link button (`Manage in Email & Recipients →`).
   - Moved `Case Close` inside `SupplierFollowUpModal` behind a collapsed **`Advanced / Manual Case Close`** disclosure (removing the duplicate literal `✓`) so the modal footer has one primary action (`Save Supplier & Email`) alongside `Cancel`.
   - Fixed Consolidated Multi-RMA copy in `SimpleSupplierRtvWizardModal` (plural `"What do you want to do with these N items?"`, hiding single-item `Expiry Date`), and added responsive `< md` mobile cards to `CustomerHubTab` matching `SupplierClaimsTab` parity.

---

## 2026-12-21C Operational Updates: Vercel Fluid Active CPU Optimization & Hobby Guardrails (Item #89)
1. **Zero-Static-Import Multiplexed Routing & Lazy Dynamic Loading (`api/send-email.js`, `api/_lib/xlsxCrypto.js`, `api/upload-photo.js`, `api/docs.js`, `api/v1/*`):**
   - `api/send-email.js` now has **zero** static top-level handler or library imports; each `requestedAction` (`daily-matrix`, `daily-summary`, `daily-audit-matrix`, `daily-followup`, `weekly-supplier-report`, `sync-email-replies`, `encrypt-xlsx`, `send-sms`, `sms-status`, log reads, and default SMTP) lazily loads only the exact module it requires via `await import(...)`.
   - `api/_lib/xlsxCrypto.js` lazily imports `officecrypto-tool` only when encrypting or decrypting OLE2-encrypted buffers (normal ZIP `.xlsx` workbooks skip `officecrypto-tool` completely).
   - `dailyFollowUpHandler.js`, `imapReplySyncHandler.js`, `weeklySupplierReportHandler.js`, and `dailyMatrixEmailHandler.js` lazily load heavy sub-dependencies (`imapReplySyncHandler`, `smtpMailer`, `emailCidImages`, `semaphoreSmsHandler`, `ledgerReportEmailHandler`, and XLSX builders), and `weeklySupplierReportHandler.js` splits its 14-key settings read into a 2-key preflight before schedule evaluation.
   - `api/upload-photo.js` lazy-loads `geminiInspector.js`; `api/docs.js` lazy-loads `openapiRegistry.js` (`zod` + schemas) and adds CDN `Cache-Control: public, max-age=300, s-maxage=3600`; `api/v1/api-keys/index.js`, `api/v1/products/[id].js`, and `api/v1/rma/index.js` lazy-load multiplexed sub-handlers.
   - Strictly preserves Vercel Hobby limits: **12/12 serverless functions** and **2/2 Vercel crons**.
2. **Ultra-Fast Pre-Import Cron Preflight Gate (`api/_lib/cronPreflight.js`):**
   - Runs **before** any heavy module import in `api/send-email.js` for `daily-matrix`, `daily-summary`, `daily-audit-matrix`, `daily-followup`, `weekly-supplier-report`, and `sync-email-replies`.
   - Skipped schedule ticks return `200 { success: true, skipped: true, preflightOnly: true, reason }` in **< 50ms Fluid Active CPU** with minimal (~100–500 bytes) Supabase egress while respecting `catchUpRequestedAt`, `testAutoCronEnabled`, companion reports, and enabled ledger schedules.
   - **IMAP Reply Sync (`sync-email-replies`) Guards:** Automated cron and `admin_auto_poll` triggers enforce **PHT Quiet Hours** (default active **07:00–20:00 PHT**, configurable via `rma_settings.imap_sync_config`), a **10-minute (600s) minimum cooldown**, active lock detection, and a **Zero Active Open RMAs fast-skip** (`head: true, count: 'exact'` query) so no Gmail IMAP TLS connection is opened when nothing can match. Manual Admin `"Sync Now"` clicks and `force=true` / `ignoreQuietHours=true` always bypass quiet hours and the 0-RMA skip.
3. **Frontend Polling & Duplicate Scheduler Removal (`src/App.jsx`, `.github/workflows/rma-scheduler.yml`):**
   - Admin `runReplySyncTick` interval increased from 5 minutes to **15 minutes** (aligned with the 10-minute server cooldown); `runSchedulerTick` increased from 60s to **5 minutes** (visible tabs only).
   - `.github/workflows/rma-scheduler.yml` switched to manual `workflow_dispatch` backup only (eliminating ~2,000 duplicate monthly calls alongside `cron-job.org`).
4. **Recommended `cron-job.org` Schedule Settings (PHT Business-Hour Windows — <10% Vercel Fluid CPU & <5% Supabase Egress):**
   - **Important (Custom Domain Only):** Always target `https://rma.pingconmarketing.com` — **never** use `https://rma-portal-pingconmarketing.vercel.app`, which responds with `308 Permanent Redirect` to the custom domain and causes external cron POSTs to fail.
   - **Daily Follow-Up & Auto-Dispose** (`POST https://rma.pingconmarketing.com/api/send-email?action=daily-followup&respectSchedule=true&alsoSyncReplies=false`): Every **30 min**, **08:00–19:00 PHT** (`*/30 0-11 * * *` UTC, daily; temporarily use 15 min only during active Test Sandbox accelerated SLA runs).
   - **IMAP Email Reply Sync** (`POST https://rma.pingconmarketing.com/api/send-email?action=sync-email-replies&source=cron_job_org`): Every **30 min**, **08:00–19:00 PHT** (`*/30 0-11 * * 1-6` UTC, Mon–Sat).
   - **Daily Matrix + Summary + Audit + Ledgers** (`POST https://rma.pingconmarketing.com/api/send-email?action=daily-matrix&respectSchedule=true`): Hourly at `:05`, **08:00–18:00 PHT** (`5 0-10 * * *` UTC, daily — dispatches all companion daily reports and enabled ledgers in 1 call).
   - **Weekly Consolidated Supplier RMA Report** (`POST https://rma.pingconmarketing.com/api/send-email?action=weekly-supplier-report&respectSchedule=true`): Hourly at `:10` on **Tuesday**, **08:00–18:00 PHT** (`10 0-10 * * 2` UTC).
   - **Combined Budget:** ~510–760s/month Fluid Active CPU (**~3.5%–5.3%** of Vercel Hobby's 4h/month limit) and ~55–69 MB/month Supabase egress (**~1.3%** of the 5 GB Free Tier).

---

## 2026-12-21D Operational Updates: Reliable Bulk Empty Trash, Standardized Permanent Delete Modal & Free-Tier Guardrails (Item #90)
1. **Batched Low-Egress Permanent Trash Purge (`src/services/catalogService.js`):**
   - `catalogService.deleteMultipleReports()` is now serialized via `enqueueLifecycleOp`, processes numeric IDs in **chunks of 50**, harvests media/folder references with a single narrow `.select('id, rma_number, barcode, photos, paperwork_photos, google_drive_folder_id, google_drive_folder_url')` per chunk (zero `SELECT *`, zero N+1 loops), bulk-unlinks `parent_rma_id` split children before hard-deleting via `.delete().in('id', chunk).select('id')`, cleans up orphan unverified products in bulk, and chunks Google Drive folder/file deletion in batches of **15 RMAs** (concurrency 2) to stay well within Vercel's 30s timeout.
   - Returns accurate `{ success, count, deletedCount, failedCount, deletedIds, deletedRmaNumbers, failedItems }` and only deletes media assets for confirmed-deleted rows. `autoPurgeExpiredTrash()` also delegates to `deleteMultipleReports()` instead of looping one-by-one.
   - Single-item `deleteReport()` now uses `.select('id')` instead of bare `.select()` to minimize Supabase egress.
2. **Unified `DeleteConfirmationModal` for Archive & 30-Day Trash Bin (`src/components/DeleteConfirmationModal.jsx`, `src/components/ArchiveAndTrashTab.jsx`, `src/App.jsx`):**
   - Replaced native `window.confirm` dialogs for both **Empty Trash** and single-item **Delete Forever** with `DeleteConfirmationModal` (matching `"Clear All Sandbox Test Records?"`), displaying a clear scope badge (`🟢 Live Production`, `🧪 Test Mode Sandbox`, or `All Scopes (Live + Test)`), exact record count, permanent-destruction warning, and a non-dismissible loading spinner (`Purging N Record(s)...` / `Deleting Forever...`) until Supabase confirms deletion.
   - Removed premature optimistic deletion from `handleEmptyTrash` and `handlePermanentlyDeleteReport`, added `mutationEpochRef` protection before and after the purge, and updated local state strictly from confirmed `deletedIds` / `deletedRmaNumbers` with honest success/partial-failure toasts.
3. **Vercel Hobby & Supabase Free-Tier Guardrails (Permanent Architectural Contract):**
   - **Vercel Hobby Limits:** Hard cap of **12/12 Serverless Functions** under `api/`, **2/2 Vercel Cron Jobs** in `vercel.json`, **100 GB Fast Data Transfer / 10 GB Fast Origin Transfer** per month, and Fluid Active CPU budget. Always multiplex new backend actions into existing routes (`?action=...` or `vercel.json` rewrites).
   - **Supabase Free Tier Limits:** **500 MB** database, **1 GB** storage, **5 GB** monthly egress. Always use narrow column projections, chunked bulk operations, and `.select('id')` on deletes.

---

## 2026-12-21E Operational Updates: Zero Native Browser Popups (`ConfirmActionModal` & Global In-App Toast Bridge — Item #91)
1. **Shared `ConfirmActionModal` (`src/components/ConfirmActionModal.jsx`, `z-[160]`):**
   - Replaces all 14 remaining `window.confirm` dialogs across active `src/` (API key rotate/revoke, Customer & Supplier Directory deletes with Live/Sandbox scope badges, Customer RMA invite revoke/delete, Pending Barcode dismiss/delete, PIN request delete, QR Access Profile cooldown reset & delete, Product historical version removal, 4-step Supplier RTV & Customer Return timeline resets, and Demo Data reset).
   - Matches `DeleteConfirmationModal` (*"Clear All Sandbox Test Records?"*) with `danger` (rose) and `warning` (amber) variants, mobile bottom-sheet / desktop centered card parity, Escape key handling, and non-dismissible `isLoading` spinner states, floating above nested modals (`z-[60]`–`z-[110]`).
2. **Global In-App Toast Bridge (`src/utils/appToast.js` → `src/App.jsx`, `z-[180]`):**
   - Replaces all 31 remaining `alert(...)` calls across `src/utils/exportCsv.js`, `ApiKeysManagementSection`, `CustomerRMAInvitesModal`, `FinanceCreditMemoTab`, `PortalAccessKeysModal`, `PortalAccessQRModal`, `QuickRMAActionModal`, `SubmitRMATab`, and `SupplierClaimsTab` with in-app toast notifications (`emitAppToast`) and contextual inline error/warning banners.
   - Enforced permanently by `tests/unit/noNativeBrowserPopups.test.mjs` (0 native `confirm`/`alert`/`prompt` calls allowed in active `src/`), with zero extra Supabase egress and zero new Vercel `api/` functions (`12/12` preserved).

---

## 2026-12-23 Operational Updates: Public Portal Invite-Link Header Layout & Custom Domain Docs (Item #92)
1. **Public Portal Invite-Link Header Non-Overlap (`src/App.jsx`):**
   - Updated the Public Portal top header pill bar (`[data-testid="public-portal-header"]`) so the authorized identity block uses `flex-[1_1_280px] min-w-0` with `[overflow-wrap:anywhere]` on the authorized email/profile title and `ml-auto max-w-full flex-wrap` on the action toolbar.
   - Guarantees zero overlap between the authorized email / `"Authorized Return Intake Active"` status and `Session QRs (N)`, `Scan RMA QR`, `Lock Device`, and the theme toggle across both Desktop (`1280×800`) and Mobile (`375×812`) viewports, with zero Supabase egress impact.
2. **Custom Domain (`https://rma.pingconmarketing.com`) Doc & Cron Standardization:**
   - Replaced all remaining stale `.vercel.app` references in `docs/MANUAL_QA_TESTING_CHECKLIST.md`, explicitly documented full `https://rma.pingconmarketing.com/api/send-email?...` URLs (with a `308 Permanent Redirect` warning against `rma-portal-pingconmarketing.vercel.app`) in `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md`, and regenerated `PROJECT_CONTEXT.txt`.


---

## 2026-12-23 Operational Updates: Hide Zero-RMA Suppliers in Supplier Reports & Merge Duplicate Supplier/Customer Names (Item #93)
1. **Hide Orphaned Zero-RMA Suppliers in Supplier Reports (`src/utils/weeklySupplierReport.js`, `src/components/SupplierReportsTab.jsx`):**
   - `SupplierReportsTab` now resolves each `supplier_outbound` RMA using canonical `resolveSupplierNameForReport()` and filters rows through `filterActiveSupplierReportRows()`, hiding any Supplier Directory entry that has **0 active Supplier RTV RMAs** in the current mode (`Live` vs. `Test Sandbox`) — e.g., orphaned `Gains Group Inc` after all RMAs were renamed to `Gains Group Inc.`.
   - Suppliers that still have `1+` active Supplier RTV RMAs (even if older than the current 7-day rolling window) remain visible so admins can switch them to All Time or Custom Range as needed.
2. **Merge / Link Duplicate Supplier & Customer Names (`src/utils/entityMergeHelpers.js`, `src/services/entityMergeService.js`, `src/components/EntityMergeModal.jsx`):**
   - Admin & Super Admin users can select **2 or more duplicate Supplier Names** in **Supplier Directory** (or via **Merge Duplicates** in **Supplier Reports**) or **2 or more duplicate Customer Names** in **Customer Directory**, choose or type the **final canonical name**, preview all affected records and consolidated contacts, and merge them safely.
   - **Supplier Merge** updates matching `supplier_outbound` `rma_reports` (`supplier_name` + `ai_document_metadata.follow_up` / `supplier_pickup`), `supplier_claims` + `rma_settings.supplier_claims_store`, consolidates `supplier_directory_store` / `test_supplier_directory_store` (unioning `email_to`/`email_cc`, preserving phone/contact/notes, saving `aliases`, removing duplicate entries), migrates/cleans `weekly_supplier_report_config` overrides, and (Live Mode only, opt-in) updates matching `products.supplier_name` catalog rows.
   - **Customer Merge** updates matching `customer_inbound` `rma_reports` (`store_branch` + `ai_document_metadata.customer_pickup.destination_name` & matching `stops[]`), `credit_memos` + `consolidated_cm_items_store`, `rma_invites`, and consolidates `customer_directory_store` / `test_customer_directory_store` (with preferred pickup address selector when merged entries differ, unioned emails/phone, and saved `aliases`).
   - **Alias-Aware Lookups & Backfill:** `supplierDirectoryService` and `customerDirectoryService` preserve `aliases: string[]` and resolve old spellings automatically during lookups and RMA backfill so merged names never recreate duplicate directory entries.
   - **Free-Tier Compliance:** Zero new Vercel serverless functions (stays strictly at `12/12`), zero extra on-load queries (preview computed from in-memory state), and targeted `.in(...)` updates returning only minimal keys (`id` / `claim_number` / `credit_memo_number`) with strict Live vs. Test Sandbox isolation.
