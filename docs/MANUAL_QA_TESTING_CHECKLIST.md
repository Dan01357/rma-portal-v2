# Wholesale RMA Portal v2 — Comprehensive Manual QA Testing Checklist

**QA Director:** Lead QA Director & Principal Software Architect  
**Test Suite:** End-to-End Functional, Regression, UI/UX, and Database Integrity Suite  
**Application Target:** `https://rma.pingconmarketing.com`  
**Execution Type:** Manual QA with checkable verification boxes `[ ]`  

---

> [!IMPORTANT]
> ### 📜 LIVING DOCUMENTATION CONTRACT & QA PROTOCOL
> 1. **Single Source of Truth**: This checklist (`docs/MANUAL_QA_TESTING_CHECKLIST.md`) is our binding contract for Quality Assurance.
> 2. **Mandatory Simultaneous Update**: WHENEVER any developer, DevOps engineer, or AI assistant modifies, adds, or removes any UI button, modal, form input, or API endpoint in this project, they **MUST simultaneously update this document** with the corresponding test cases and checkboxes `[ ]`.
> 3. **Free-Tier Protection**: All tests verify strict adherence to Vercel Hobby limits (12/12 serverless functions, 2/2 crons, 100 GB Fast Data Transfer / 10 GB Fast Origin Transfer, Fluid Active CPU) and Supabase Free Tier quotas (500 MB database, 1 GB storage, 5 GB egress, narrow projections, zero N+1 `SELECT *` loops).

---

## Document Structure & Legend
Each test scenario defines:
* **Location**: Specific screen, modal, or tab.
* **Button / Input Label**: Exact text as rendered in the interface.
* **Action**: User interaction (Click, Type, Scan, Touch, Keypress).
* **Expected Behavior (UI + Database)**: Exact frontend response and Supabase table mutation.
* **Edge-Case / Failure Test**: Negative test case verifying validation, error handling, and recovery.

---

## Section 1: Customer RMA Invites & Cryptographic Google Identity Lock Gatekeeper

### 1.0A Customer Directory & Customer Hub Pickup Dispatch
- [ ] **TC-CUSTDIR-01 (Customer Directory CRUD & Live vs. Test Mode Isolation)**
  * **Location**: Admin Sidebar → **Directory & Locations → Customer Directory**
  * **Action**: Toggle between **Live Mode** and **Test Mode**, click **Add Customer Location**, enter Customer/Store Name, Pickup Address, Contact Person/Phone, and Main (To) / CC Emails, then save, search, edit, and delete.
  * **Expected Behavior**: Records persist in `rma_settings` under `customer_directory_store` (Live) or `test_customer_directory_store` (Test) with zero cross-mode leakage. Live Mode rejects placeholder/test emails (`@example.com`, `*.local`).

- [ ] **TC-DISPATCH-01 (Pickup Destination Auto-Fill, Structured Items Table & Timestamp Camera)**
  * **Location**: Customer Returns Hub → Select RMA(s) → **Dispatch Pickup Team** (`CustomerPickupDispatchModal`)
  * **Action**: Inspect items table on Desktop/Mobile; select a customer from the Pickup Destination combobox (or type manually with Quick-Save checked); capture a photo via **Timestamp Camera** and upload a file via **Upload Photo(s)**; click **Dispatch Pickup Team & Send Email**.
  * **Expected Behavior**:
    1. Items render in a clean structured table (Desktop) / stacked cards (Mobile) with no nested vertical scrollbars and no text clipping.
    2. Selecting a Customer Directory entry auto-fills Pickup Address, Site Contact, and Customer To/CC Emails.
    3. Both Timestamp Camera and Upload Photo(s) upload via base64 JSON (`catalogService.uploadPhoto`) with immediate thumbnails, lightbox preview, and remove buttons (zero `Base64 fileData is required` error).
    4. `[Pickup Team Dispatched]` email uses the enterprise template with Destination Company/Store & Address, Driver/Vehicle Details, Itemized Breakdown, Dispatch & Customer Damage Photos — and omits 10-day countdown, RTV Debit Claim wording, and PDF attachments.

### 1.0B Unique Barcode / Multi-Barcode SKU Mapping & Display-Only Multiple Suppliers
- [ ] **TC-CATALOG-SKU-01 (Unique Barcode = 1 Row; Updating SKU on Same Barcode Updates In-Place)**
  * **Location**: Admin Sidebar → **Saved Products Catalog** (`SavedProductsTab`) + `ProductEditModal`
  * **Action**: Click **Add Product** and enter an existing barcode with a new/updated SKU and Product Name, then save. Open DevTools Network/Console tab.
  * **Expected Behavior**:
    1. `ProductEditModal` shows a clear amber notice explaining that the barcode already exists and saving will **update that existing row** instead of creating a duplicate (and does **not** render confusing Scanner Default Match checkboxes).
    2. Saving completes cleanly with **zero `400 Bad Request` or `409 Conflict` errors**, updating the existing barcode row in place (no duplicate row).
- [ ] **TC-CATALOG-SKU-02 (1 SKU → Multiple Barcodes Creates Separate Rows & Sibling-Safe Delete)**
  * **Location**: Admin Sidebar → **Saved Products Catalog** (`SavedProductsTab`) + `ProductEditModal`
  * **Action**: Add a **new** barcode for an existing SKU (e.g., after a manufacturer barcode/packaging change). Filter by `Shared SKUs`. Delete one barcode row and confirm the sibling barcode row remains untouched.
  * **Expected Behavior**:
    1. `ProductEditModal` shows the `Shared SKU` notice explaining that saving with a new barcode creates a separate catalog row for that SKU.
    2. Both rows appear in `SavedProductsTab` (Rows List & Grid Cards) with `Shared (2 Barcodes)` / `Shared SKU (2 Barcodes)` badges, and deleting one row by `id` preserves the sibling row.
- [ ] **TC-CATALOG-SUP-01 (Display-Only Multiple Suppliers per Item from Existing Records)**
  * **Location**: Admin Sidebar → **Saved Products Catalog** (`SavedProductsTab`) + `ProductEditModal`
  * **Action**: View a product whose barcode or SKU appears across multiple real suppliers in existing catalog/RMA records (excluding placeholders like `Pending Assignment`). Search or filter by one of the secondary suppliers.
  * **Expected Behavior**:
    1. All real suppliers associated with the item render as clean badges in the Supplier column (Table View), Grid Cards, and as a read-only `All Suppliers Seen in Existing Records` pill list in `ProductEditModal`.
    2. Emailing logic, `Pending Assignment` rules, and saved product payloads remain completely unchanged.
- [ ] **TC-CATALOG-MOBILE-01 (Mobile SKU Assignment Scroll-vs-Tap, Barcode Search & Responsive Spinner)**
  * **Location**: Mobile viewport (`390×844`) → SKU Assignment (`PendingBarcodesModal` / `ProductEditModal` `ProductAutoSuggest`)
  * **Action**: Type a numeric barcode (e.g., `4800194114516`), verify results load from both Saved Products (`Master Catalog`) and Coworker's Live Catalog API (`Erply Catalog`), drag/scroll vertically (> 8px) inside the dropdown, then perform a stationary tap on a result.
  * **Expected Behavior**:
    1. Barcode search returns matches from both Saved Products and Coworker's API fast with a smooth, non-lagging spinner (stale requests cancelled via `AbortController`).
    2. Touch-scrolling inside the dropdown keeps the list open and **never** selects an item when lifting the finger.
    3. Stationary tap selects the item cleanly and auto-populates Product Name, SKU, Price, and Unit.
- [ ] **TC-CATALOG-SYNC-01 (Catalog Edit Propagation to Linked RMAs & Zero Duplicate Versions)**
  * **Location**: Admin Sidebar → **Saved Products Catalog** → **Edit Product** (`ProductEditModal`)
  * **Action**: (1) Open an existing product with `brand_name` and `pieces_per_case`, click **Save Changes** twice without editing any fields. (2) Edit the Product Name to the canonical description and click **Save Changes**.
  * **Expected Behavior**:
    1. Re-saving an unchanged product keeps `sku_versions.length` unchanged (zero duplicate `Version 2`/`Version 3` entries) and preserves `brand_name`.
    2. Editing the description updates all linked RMAs matching the barcode + same/blank SKU in Supabase and the UI, preserves their current `status`, never backfills `supplier_name` onto Customer Hub RMAs, leaves historical RMAs with a *different* SKU untouched, and sends zero duplicate alert emails for already-inspected RMAs.

### 1.0C Manual Resend Initial RMA Alert Email (Individual RMAs)
- [ ] **TC-RESEND-01 (Manual Resend Initial RMA Email — Live vs. Test Mode Isolation & Recipient Preview)**
  * **Location**: Customer Returns Hub (`CustomerHubTab`) or Supplier Claims (`SupplierClaimsTab`) → Row `⋯ More` menu → **Resend Initial RMA Email** (or inside `QuickRMAActionModal` → **Initial RMA Alert Email** card)
  * **Action**: Click **Resend Initial RMA Email** on both a Test Mode RMA and a Live RMA. Inspect the inline **Confirm Resend Details** panel (Subject, `To`, `CC`, Attachments summary, and Environment Badge), then click **Confirm & Send Email**.
  * **Expected Behavior**:
    1. Test RMAs / active Test Mode strictly display `🧪 Test Mode Sandbox` and route ONLY to configured Test Mode / Sandbox recipients (never live suppliers, customers, or Account Executives).
    2. Live RMAs display `Live Production` and route to the configured `new_rma` profile recipients plus Customer AE CC (matching initial submission).
    3. Button disables (`Sending Email...`) during dispatch to prevent double-sends, sends the exact initial RMA report payload (`emailType: 'new_rma'`, inline/CID proof photos, `.xlsx` mirror workbook, and Google Identity-locked editor link), updates the status pill to `Resent YYYY-MM-DD HH:mm`, and appends `INITIAL_RMA_EMAIL_RESENT` to `audit_trail` and `ai_document_metadata.initial_rma_email`.
- [ ] **TC-RESEND-02 (Delivery Failure Feedback & Legacy RMA Resilience)**
  * **Location**: `QuickRMAActionModal` → **Initial RMA Alert Email** card
  * **Action**: Trigger a resend on an older RMA missing optional fields (no photos, no SKU/expiry) or when SMTP delivery returns an error.
  * **Expected Behavior**:
    1. Missing optional fields never crash HTML or `.xlsx` mirror generation.
    2. SMTP or network failures display a clear rose error banner with the failure reason, update the status pill to `Last Send Failed`, and append `INITIAL_RMA_EMAIL_RESEND_FAILED` to `audit_trail`.

### 1.0 Google Identity Lock & Station Authentication
- [ ] **TC-GATE-01 (Direct Public URL Access Blocking)**
  * **Location**: Public Root (`/`)
  * **Action**: Open `https://rma.pingconmarketing.com/` in a clean incognito window without an active session token or invite parameter.
  * **Expected Behavior**: The intake form is strictly blocked by the Branded Gatekeeper overlay displaying: *"Authorization Required — Please contact your assigned Pingcon representative or Account Executive to receive your store's personalized return authorization link."* An **"Admin & Staff Login"** button is accessible at the bottom.
  * **Edge Case**: Verify direct URL navigation cannot bypass the lock overlay until a valid invite token is validated.

- [ ] **TC-GATE-02 (Valid Invite Link Token Resolution & Zero Manual Email Typing)**
  * **Location**: Customer Invite URL (`/intake?token=inv_...`)
  * **Action**: Visit a valid personalized invite URL generated by Admin Staff.
  * **Expected Behavior**: Token is automatically parsed. The Gatekeeper screen renders:
    1. Header: *"Verified Return Authorization — Pingcon RMA Portal"*
    2. Recipient Card: *"Private Return Link Issued Exclusively To:"* with authorized email (e.g. `daniloalvaro031717@gmail.com`), store/branch name, and live expiration countdown.
    3. Notice: *"Google Identity Lock — To prevent fraud and unauthorized returns, access is cryptographically locked to the authorized Google account above."*
    4. Prominent Button: `[ 🔵 Continue with Google ]` with official Google 'G' icon.
    5. **CRITICAL SECURITY REQUIREMENT**: There is NO manual email text input field. Users cannot type in an email address to bypass OAuth.
  * **Edge Case**: If token is expired or revoked, displays a 401/403 Amber alert explaining the link has expired and directing customer to request a fresh authorization from Pingcon Operations.

- [ ] **TC-OAUTH-01 (Cross-Account Rejection & Local Sign-Out)**
  * **Location**: Gatekeeper Modal (`/intake?token=inv_...` issued to `daniloalvaro031717@gmail.com`)
  * **Action**: User forwards the private link to another party, or signs into Google using an unauthorized account (e.g. `bargarareymond@gmail.com`).
  * **Expected Behavior**:
    1. System queries `supabase.auth.getUser()` and detects `bargarareymond@gmail.com !== daniloalvaro031717@gmail.com`.
    2. **DO NOT UNLOCK THE PORTAL**.
    3. System immediately signs out locally: `await supabase.auth.signOut({ scope: 'local' })` to eradicate unauthorized JWT tokens.
    4. Displays the 403 Forbidden Screen:
       * Badge: `403 FORBIDDEN — IDENTITY MISMATCH`
       * Title: *"Access Denied — Identity Mismatch"*
       * Signed in as: `bargarareymond@gmail.com`
       * Authorized account: `daniloalvaro031717@gmail.com`
       * Notice: *"Forwarding private return links is prohibited under Pingcon Wholesale Governance."*
       * Action: `[ Switch Google Account ]` and `[ Admin Staff Login ]`.

- [ ] **TC-OAUTH-02 (Switch Google Account with Forced Account Picker)**
  * **Location**: 403 Forbidden Screen
  * **Action**: Click `[ Switch Google Account ]`.
  * **Expected Behavior**:
    1. Re-triggers Google OAuth with `prompt: 'select_account'` and `access_type: 'offline'`.
    2. Google displays the full account chooser modal, preventing silent auto-login into the previous unauthorized account.
    3. User can choose or sign into the authorized account (`daniloalvaro031717@gmail.com`).

- [ ] **TC-OAUTH-03 (Matching Email Unlock & ReadOnly Reporter Lock)**
  * **Location**: Gatekeeper Modal (`/intake?token=inv_...` issued to `daniloalvaro031717@gmail.com`)
  * **Action**: Click `[ 🔵 Continue with Google ]` and authenticate with matching account (`daniloalvaro031717@gmail.com`).
  * **Expected Behavior**:
    1. Supabase OAuth callback redirects to portal.
    2. Identity verification matches `user.email === invite.authorized_email`.
    3. Portal immediately unlocks with toast: *"Portal Unlocked: daniloalvaro031717@gmail.com"*.
    4. Gate session saved to `localStorage.rma_portal_gate_session`.
    5. Section 4 (Reporter Information) `reporterContact` is populated with `daniloalvaro031717@gmail.com` and made permanently `readOnly` with verified badge: *"✓ Verified Google Identity (daniloalvaro031717@gmail.com)"*.
    6. Store/Branch is auto-populated if included in the invite.
    7. Clicking `[ Lock Device ]` clears the gate session, calls `supabase.auth.signOut({ scope: 'local' })`, and re-locks the station.

- [ ] **TC-OAUTH-04 (Pre-Flight Provider Probe & Secure Email OTP Fallback)**
  * **Location**: Gatekeeper Modal (`/intake?token=inv_...`)
  * **Action**: Click `[ 🔵 Continue with Google ]` when Google OAuth provider is not yet enabled in the Supabase Dashboard.
  * **Expected Behavior**:
    1. Pre-flight API check (`/api/auth-provider-check?provider=google`) detects provider is not active.
    2. Browser is **PREVENTED** from navigating to `https://<ref>.supabase.co/auth/v1/authorize` (preventing raw JSON 400 screen).
    3. Displays in-modal alert: *"Google Authentication Configuration Required"* with step-by-step Supabase dashboard setup instructions.
    4. Secure passwordless option: `[ ✉️ Email One-Time Access Link to <authorized_email> ]` strictly dispatches a magic login link to the authorized email address.
    5. Zero client-side bypass buttons exist. Unauthorized accounts (`finance2@a2z2go.com`) cannot unlock an invite issued to `daniloalvaro031717@gmail.com`.

- [ ] **TC-INV-DELETE (Expired-Only Invite Deletion Guard)**
  * **Location**: Admin Dashboard -> **"🎫 RMA Invites"** Modal -> Authorized Invites Table
  * **Action**:
    1. Inspect an **Active** invite (`status: active`, remaining duration > 0).
    2. Inspect an **Expired** or **Revoked** invite (`status: expired` or `status: revoked`).
  * **Expected Behavior**:
    1. Active invites display ONLY Copy Link, Send Email, and Revoke Access buttons. The Delete trash can icon is **HIDDEN**.
    2. Expired or Revoked invites display the red Delete trash can icon `[ 🗑️ Delete Expired Invite ]`.
    3. Clicking delete prompts: *"Permanently delete expired invite record for <email>?"* and removes the record from `rma_invites` and `rma_settings`. Active invites cannot be deleted.

- [ ] **TC-GATE-05A (Customer Return vs Supplier RTV Invite Creation)**
  * **Location**: Admin Dashboard -> **"🎫 Customer & Supplier RMA Invites"** Modal
  * **Action**:
    1. Select stream toggle: `[ 📥 Customer Return Invite ]` vs `[ 📤 Supplier RTV Invite ]`.
    2. For Customer Return: Enter Customer Google Email and Store / Supermarket Branch Location (`Savemore Taguig`).
    3. For Supplier RTV: Enter Supplier / Vendor Representative Email and Master Supplier / Vendor Name (`Liwayway Marketing`).
    4. Set Expiration: Choose preset chips (`15m`, `2h`, `12h`, `24h`, `2d`, `7d`) or input custom number + unit (`minutes`, `hours`, `days`).
    5. Click **"Generate Customer Return Invite"** or **"Generate Supplier RTV Invite"**.
  * **Expected Behavior**: Generates cryptographic token `inv_...`. Saves record to Supabase `rma_invites` table (`stream_type: customer_inbound | supplier_outbound`) with `rma_settings` fallback. Displays 1-click **"Copy Private Link"** and **"📧 Send Invite Email"** buttons with stream-tailored email templates.

- [ ] **TC-GATE-05B (Intake Stream Lock & Automatic Field ReadOnly Guard)**
  * **Location**: Intake Portal (`/intake?token=inv_...`)
  * **Action**: Authenticate via matching Google account for a Customer Return vs Supplier RTV invite.
  * **Expected Behavior**:
    1. For `customer_inbound`: Section 3 is labeled *"3. Store / Branch Location *"*, locked to the invite's branch name, and marked `readOnly` with badge `Locked via Customer Invite`.
    2. For `supplier_outbound`: Section 3 is labeled *"3. Master Supplier / Vendor Name *"*, locked to the master supplier name, and marked `readOnly` with purple badge `Locked via Supplier RTV Invite`.
    3. Section 4 (Reporter Contact) is permanently locked to the authenticated Google email as `readOnly` with badge `✓ Verified Google Identity`.
    4. Submitting the RMA assigns the ticket's `rma_type` to match the invite stream (`customer_inbound` vs `supplier_outbound`).

- [ ] **TC-GATE-06 (QA Sandbox Test Mode Bypass)**
  * **Location**: Gatekeeper Modal when `isTestMode: true`
  * **Action**: Click `[ ⚡ Test Mode Sandbox Bypass (QA Only) ]`.
  * **Expected Behavior**: Bypasses Google OAuth for rapid QA testing and unlocks the portal using the invite's authorized email without external redirect.

- [ ] **TC-GATE-06 (Print Poster & Sticker Sheet with Optional PIN)**
  * **Location**: QR Keys & PINs Manager -> Quick Action: **"Print Poster / Sticker"**
  * **Action**: Open print preview for `dock` profile, toggle **"Include PIN Code on Poster"** checkbox, and click **"Print Poster (Sheet)"**.
  * **Expected Behavior**: Generates high-resolution printable sheet with the exact station QR code (`https://rma.pingconmarketing.com/intake/dock`), official warehouse intake instructions, and optional large 6-digit PIN display.
  * **Edge Case**: Unchecking the PIN toggle hides the PIN and replaces it with *"PIN Provided by Dock Supervisor"*.

- [ ] **TC-GATE-07 (Revoke / Deactivate Profile)**
  * **Location**: QR Keys & PINs Manager -> Status Toggle Switch
  * **Action**: Click the status toggle switch on a profile to set `is_active: false`.
  * **Expected Behavior**: Status badge updates to amber `Inactive`. Visiting that station slug displays: *"QR Code Inactive / Contact Supervisor"*, completely blocking intake submissions.

- [ ] **TC-GATE-08 (QA Sandbox Quick Unlock in Test Mode)**
  * **Location**: Gatekeeper Modal when `Test Mode: ON` is active in Super Admin
  * **Action**: With test mode active, load `/`. Click **"Sandbox Quick Unlock (Warehouse Dock)"**.
  * **Expected Behavior**: Instantly unlocks the portal for rapid QA testing without requiring manual PIN entry.

- [ ] **TC-GATE-09 (Invite-Link Top Header Non-Overlap on Desktop & Mobile)**
  * **Location**: Public Portal Top Header Bar (`[data-testid="public-portal-header"]`) with an active invite-link `gateSession` and ≥ 1 submitted RMA (`Session QRs (N)` visible)
  * **Action**: Open the Public Portal via an invite link with a long authorized email (e.g., `warehouse.coordinator@pingconmarketing.com`), submit at least one RMA so `Session QRs (N)` renders, and inspect on Desktop (`1280×800`) and Mobile (`375×812`).
  * **Expected Behavior**: Authorized email and `"Authorized Return Intake Active"` subtitle remain 100% readable with zero overlap from `Session QRs (N)`, `Scan RMA QR`, `Lock Device`, or the theme toggle, and zero horizontal overflow.

### 1.1 Unbypassable Cooldown Lockout & Anti-Fraud Security
- [ ] **Active Session 2-Hour Expiration Trigger**
  * **Location**: Customer Intake Gateway (`/intake/returns`)
  * **Action**: Scan customer box QR code, enter PIN `654321`. Verify active session countdown starts at 2 hours. Fast-forward clock or expire session.
  * **Expected Behavior**: Upon expiration, the intake portal immediately locks and transitions the physical device into the configured 6-hour Cooldown Period.

- [ ] **Server-Side Cooldown Lockout Verification**
  * **Location**: `/api/v1/auth/verify-pin`
  * **Action**: With device or IP currently in an active cooldown, attempt to send a POST request to `/api/v1/auth/verify-pin` with valid PIN `654321`.
  * **Expected Behavior**: Server rejects authentication with HTTP `429 Too Many Requests` and JSON payload `{ error: "COOLDOWN_ACTIVE", cooldownRemainingMinutes: ..., unlocksAt: ... }`. The UI displays the Cooldown Lockout Screen with live ticking timer (`HH:MM:SS`).

- [ ] **Incognito / Different Browser Bypass Prevention Test**
  * **Location**: Secondary Browser / Incognito Tab (e.g. Chrome -> Safari, Brave, or Private Window)
  * **Action**: On the same physical device in active cooldown, open an incognito tab or switch browsers. Navigate to `/intake/returns` and enter PIN `654321`.
  * **Expected Behavior**: The deterministic hardware fingerprint engine (`src/utils/deviceFingerprint.js`) identifies the identical physical GPU, audio context, and display metrics. The server blocks authentication with HTTP 429 and displays the Cooldown Lockout Screen. Browser switching or cache wiping CANNOT bypass the lockout.

- [ ] **Admin Emergency Cooldown Reset Test**
  * **Location**: Admin Dashboard -> **"QR Keys & PINs Manager"** -> Profile Action: **"Clear Cooldowns"**
  * **Action**: As Super Admin or Admin, click **"Clear Cooldowns"** on the `Customer Delivery Boxes` profile. Confirm the prompt.
  * **Expected Behavior**: Server calls `/api/v1/auth/clear-cooldown` and purges matching records from `public.device_intake_sessions`. Previously locked devices are instantly unlocked and can scan and authenticate with the PIN immediately.

---

## Section 2: Public Intake Form Features

### 1.1 Super Admin Awareness Banner
- [ ] **TC-PUB-01 (Unauthenticated User View)**
  * **Location**: Top of Public Portal (`/`)
  * **Action**: Load `/` in an incognito browser window (unauthenticated).
  * **Expected Behavior**: No Sandbox / Live mode banner is shown. The portal is strictly locked to **Live Mode**.
  * **Edge Case**: Verify unauthenticated users cannot toggle test mode or simulate returns.

- [ ] **TC-PUB-02 (Super Admin Sandbox Active)**
  * **Location**: Top of Public Portal (`/`)
  * **Action**: Log in as `super_admin` in Admin, enable Test Mode in Settings, then return to `/`.
  * **Expected Behavior**: Amber warning banner appears: `🧪 Super Admin Sandbox Active — Test emails routed safely to mgan@pingconmarketing.com • Reports saved to database.` The toggle switch indicates ON.
  * **Edge Case**: Submitting a return records `is_test: true` (`RMA-TEST-`) in `rma_reports` and dispatches test emails exclusively to the configured Sandbox email (`mgan@pingconmarketing.com`).

- [ ] **TC-PUB-03 (Super Admin 1-Click Toggle)**
  * **Location**: Top banner toggle switch
  * **Action**: Click the toggle switch on the amber banner.
  * **Expected Behavior**: Banner instantly transitions to emerald green: `✓ Super Admin Live Mode Active — All return reports and emails are live.`
  * **Edge Case**: Refresh the page; verify the selected mode persists via `localStorage.rma_portal_test_mode`.

---

### 1.2 Barcode Intake & Camera Scanner
- [ ] **TC-PUB-04 (Handheld Laser Scanner Input)**
  * **Location**: Section 1: `PRODUCT BARCODE / QR CODE`
  * **Input**: `#barcode-input`
  * **Action**: Scan or type a known barcode (`4806518330012` for *Bonita Soft Facial Tissue 200 pulls*) and press Enter.
  * **Expected Behavior**: Blue spinner shows briefly; product card appears below displaying product name, image, supplier (*Bonita Mills Inc.*), net price (₱68.50), and VAT price (₱76.72).
  * **Edge Case**: Scan an uncatalogued barcode (e.g., `4809999888877`). System displays amber `Uncatalogued Barcode` notice, allowing submission to proceed as `pending_admin_details`.

- [ ] **TC-PUB-04B (Anonymous Coworker Live Catalog Fallback)**
  * **Location**: Section 1: `PRODUCT BARCODE / QR CODE`
  * **Action**: In an incognito / unauthenticated window, scan or type barcode `4801234165512` (*Mr. Muscle Toilet Bowl Cleaner Citrus Scent 500mL x1*).
  * **Expected Behavior**: Recognizes product name, supplier (*Monheim Distributors, Inc.*), net price (₱92.31), and VAT price (₱103.39) from coworker's live ERP API without requiring an admin login.
  * **Edge Case**: Verifies `purchaseOrdersApi.loadApiKeyFromCloud()` automatically retrieves `EXTERNAL_API_KEY_DANILO` from Supabase `rma_settings`.

- [ ] **TC-PUB-05 (Mobile Camera Scanner Modal)**
  * **Location**: Button **"Scan with Phone Camera"**
  * **Action**: Click button.
  * **Expected Behavior**: Scanner overlay modal opens, activates the rear/environment camera with active green laser viewfinder line.
  * **Edge Case**: Scan a printed QR code containing `https://rma.pingconmarketing.com/?rma=RMA-2026-1020-0001`. Scanner parses the RMA number directly and redirects to the Quick Processing modal.

- [ ] **TC-PUB-06 (Quantity Counter Stepper)**
  * **Location**: Quantity `+` and `-` buttons
  * **Action**: Click `+` 4 times; click `-` 2 times.
  * **Expected Behavior**: Value displays `3`.
  * **Edge Case**: Click `-` until value reaches `1`. Clicking `-` again does nothing (quantity cannot drop below 1).

---

### 1.3 Proof Photo Capture, WebP Compression & Google Drive Storage
- [ ] **TC-PUB-07 (In-Browser Aggressive WebP Compression)**
  * **Location**: Section 2: `PROOF PHOTOS (REQUIRED)`
  * **Action**: Upload a high-resolution 48MP / 10MB mobile phone camera JPG.
  * **Expected Behavior**: Canvas compressor resizes the image to $\le$ 1280px max dimension and encodes it as `image/webp` at `0.7` quality. The payload is reduced by $>95\%$ to approximately 80KB–180KB, preventing Vercel 10s serverless timeout errors.
  * **Edge Case**: Upload an image on a browser with canvas WebP disabled; verify automatic fallback to JPEG 0.7 without crashing.

- [ ] **TC-PUB-07B (Google Workspace Drive Primary Photo Upload)**
  * **Location**: Section 2: `PROOF PHOTOS (REQUIRED)` -> Submission workflow
  * **Action**: Submit report with Google Service Account credentials configured.
  * **Expected Behavior**: Photo is uploaded via `/api/upload-photo` directly into Google Workspace Drive (`keysysincorporated.com` / `pingconmarketing.com`) within dedicated directory `Wholesale RMA Photos/YYYY-MM/`. Public reader permission is granted, and resulting CDN preview URL (`https://lh3.googleusercontent.com/d/{fileId}`) is saved into `rma_reports.photos`.
  * **Verification**: URL loads directly inside `<img>` tags without CORS errors or download redirects.

- [ ] **TC-PUB-07C (Supabase Storage Secondary Fallback)**
  * **Location**: Section 2: `PROOF PHOTOS (REQUIRED)` -> Submission workflow
  * **Action**: Temporarily unset Google Drive credentials in environment.
  * **Expected Behavior**: System automatically and gracefully falls back to Supabase Storage `rma-photos` bucket (`reports/[timestamp]_[filename].webp`). Submission succeeds seamlessly with zero errors shown to warehouse staff.

- [ ] **TC-PUB-07D (Offline Base64 Tertiary Fallback)**
  * **Location**: Section 2: `PROOF PHOTOS (REQUIRED)`
  * **Action**: Disconnect network immediately after selecting photo and submit.
  * **Expected Behavior**: Photo safely falls back to in-memory Base64 Data URL, ensuring warehouse staff never lose evidence during dock connectivity drops.

- [ ] **TC-PUB-08 (Multi-Photo Lightbox Preview)**
  * **Location**: Uploaded photo thumbnail
  * **Action**: Upload 3 distinct photos, then click thumbnail 2.
  * **Expected Behavior**: `ImageLightboxModal` opens displaying photo 2 with navigation arrows `<-` and `->`, zoom control, and subtitle `Photo 2 of 3`. Supporting both Google Drive CDN URLs and Supabase storage URLs.

- [ ] **TC-AI-01 (Damaged Item Photo Capture vs. Paperwork Receipt Photo Capture - Multi-Photo up to 3)**
  * **Location**: Section 2: Dual-Zone Photo Capture (`/`)
  * **Action**: Verify two distinct visual cards: `[ 📸 Photo of Damaged Product (Required) ]` (max 3 photos, single/batch modes) and `[ 📄 Photo of Delivery Receipt / DR / Invoice / PO (Required) ]` (max 3 photos, single/batch modes).
  * **Expected Behavior**: Damaged product photos are slotted into `photoFiles`; paperwork is slotted into `paperworkPhotos`. Both allow up to 3 high-res photos. Attempting submission without paperwork triggers shake animation and error toast: *"Official paperwork photo (Delivery Receipt / Invoice / PO) is required."* Prominent visibility reminder warns reporters that SI#, DR#, and PO# must be completely legible.

- [ ] **TC-AI-02 (Gemini Paperwork Validator: Zero Synthetic Numbers & Strict Rejection)**
  * **Location**: Section 2: Zone 2 `Photo of DR / Invoice / PO`
  * **Action**: Upload a non-paperwork image (selfie, floor, desk, food, or snack packaging).
  * **Expected Behavior**: Card triggers shake animation (`animate-shake`), invalid photo is blocked from upload list, and red alert displays: *"Invalid document photo: Photo does not appear to be an authentic Sales Invoice, DR, or PO, or document numbers are unreadable."* **CRITICAL**: The system NEVER synthesizes or generates fake numbers (e.g. `DR-2026-XXXX`). If numbers are missing or key is absent, the upload is rejected.

- [ ] **TC-AI-03 (AI OCR Auto-Fill: SI#, DR#, and PO# Independent Fields + Store Branch Extraction)**
  * **Location**: Section 2 & 3: Zone 2 `Photo of DR / Invoice / PO` and `Commercial Document Numbers`
  * **Action**: Upload a paper document with visible Sales Invoice, Delivery Receipt, and Purchase Order numbers.
  * **Expected Behavior**: Gemini Flash extracts the metadata within < 2s; displays green verification badge; independently auto-populates `Sales Invoice (SI) #`, `Delivery Receipt (DR) #`, and `Purchase Order (PO) #` in their dedicated input fields with `✓ Detected` badges. Also auto-fills Section 3 `Store / Branch Location *`. Reporters can manually edit or input them at any time.

- [ ] **TC-QR-01 (Physical Reporter Signature Block on ALL RMA QR Codes & US Letter Printouts)**
  * **Location**: Success Screen Ticket Preview, Resizeable B&W Return QR Modal (`80x80 mm`, `100x100 mm`, `140x195 mm Half Letter`, custom mm), and Downloaded PNGs/US Letter Sheets
  * **Action**: Generate an RMA ticket or open any QR code view / printout (`letter portrait`, plain B&W).
  * **Expected Behavior**: Every sticker, modal, and high-resolution downloadable canvas features a dedicated physical signature block:
    * `REPORTER SIGNATURE / HANDOVER ACKNOWLEDGEMENT:`
    * `__________________________   Date: ____________________`
    * `Signed by [Reporter Name] • Physical Return Handover Sign-Off`
    Enables warehouse clerks and receiving drivers to physically sign the ticket immediately after printing.

- [ ] **TC-AI-04 (Deferred Upload Guarantee & 6-Tier Google Drive Storage Hierarchy)**
  * **Location**: Google Workspace Drive -> Root: `Wholesale RMA Reports`
  * **Deferred Upload Verification**:
    1. Open public intake, snap or upload 2 photos of damaged merchandise, and attach a paperwork photo.
    2. Before clicking submit, check Google Drive: **Zero files or folders must be created.** All images remain purely in client-side memory (`URL.createObjectURL`).
    3. Cancel or remove one photo and change input fields. Verify still zero orphaned files on Google Drive.
  * **Hierarchy Creation upon Final Submission**:
    1. Click **"Submit Return Report"**.
    2. Google Drive background worker automatically resolves the exact 6-tier directory path:
       `Wholesale RMA Reports` -> `[Customer Folder OR Supplier Folder]` -> `[YYYY-MM]` -> `[RMA_NUMBER]` -> `Proof of Damage` OR `Invoice`.
    3. Damaged product photos are stored under `Proof of Damage/`.
    4. Verified DR, SI, or PO paperwork photos are stored under `Invoice/`.
    5. Customer returns (`rma_type: 'customer_inbound'`) route into customer store branch folder (e.g., `Savemore Market - Taguig`).
    6. Warehouse floor defects (`rma_type: 'supplier_outbound'`) route into master vendor folder (e.g., `Liwayway Marketing`).

- [ ] **TC-AI-05 (Admin Side-by-Side Paperwork Inspection & DR# Manual Override)**
  * **Location**: Admin Return Reports -> Quick RMA Action Modal
  * **Action**: Click RMA row with attached paperwork.
  * **Expected Behavior**: Paperwork photo displays with zoom thumbnail; "AI Verified" badge shows confidence and extracted DR#; 1-click **"Copy DR#"** button copies number to clipboard for credit memo creation; Admin can click **"Edit DR# / Branch"** to manually override misread values. Direct link opens the specific Google Drive subfolder.

- [ ] **TC-AI-06 (Google Drive Asset Cleanup on Admin Record Deletion)**
  * **Location**: Admin Return Reports -> Delete RMA Report / Bulk Delete
  * **Action**: Delete an RMA report (single or bulk) that has damaged photos, paperwork photos, and an associated Google Drive folder.
  * **Expected Behavior**: System deletes or trashes the entire RMA folder (`google_drive_folder_id`) in Google Drive along with all subfolder files (`01_Damaged_Items` & `02_Official_Paperwork`). No orphan files or folders remain on Google Drive after record deletion.

---

### 1.4 Enterprise Wholesale Intake Fields (FMCG Logistics Alignment)
- [ ] **TC-PUB-09A (Origin / Store / Branch / Warehouse Location - Required)**
  * **Location**: Section 3: `Origin & Logistics Reference` -> Input `Store / Branch / Warehouse Location *`
  * **Action**: Attempt to submit intake report with `Store / Branch` left empty.
  * **Expected Behavior**: Form triggers validation error and warns: *"Store / Branch / Warehouse Location is required."* Report submission is blocked until filled.
  * **Auto-Fill Verification**: When official paperwork is uploaded, Gemini Flash AI extracts store name and automatically populates this field.

- [ ] **TC-PUB-09B (Sales Invoice SI / Delivery Receipt DR Reference - Optional / Recommended)**
  * **Location**: Section 3: `Origin & Logistics Reference` -> Input `Sales Invoice (SI) / DR #`
  * **Action**: Enter `DR-2026-8891` or let Gemini Flash AI auto-fill from receipt photo.
  * **Expected Behavior**: Value is recorded in `rma_reports.invoice_dr_number`, displayed in Admin Return Reports table, and rendered in Quick RMA Action Modal for finance reconciliation.

- [ ] **TC-PUB-09C (Smart Conditional Product Expiry Date Selector)**
  * **Location**: Section 4: `Why are you returning this item?`
  * **Action**: Select reason `2- Expired / Near Expiry Date`.
  * **Expected Behavior**: Form dynamically reveals the `Product Expiry Date *` date-picker card. If user attempts submission without choosing an expiry date, form alerts: *"Product expiry date is required when returning expired items."*
  * **Positive Path**: Selecting a date saves to `rma_reports.expiry_date`, visible on Admin table/card badges and Excel (`.xlsx`) export.

- [ ] **TC-PUB-09D (Batch / Lot Number Quality Control Tracking)**
  * **Location**: Section 3: `Origin & Logistics Reference` -> Input `Batch / Lot Number`
  * **Action**: Enter batch code `LOT-B42`.
  * **Expected Behavior**: Value persists into `rma_reports.batch_lot_number`, appears in admin table as `Lot: LOT-B42`, and exports in the Excel (`.xlsx`) spreadsheet.

---

### 1.5 Defect Reason, Reporter Specs & GPS Geofence
- [ ] **TC-PUB-09 (Defect Reason Chips)**
  * **Location**: Section 4: `Why are you returning this item?`
  * **Action**: Click **"1- Damaged Box / Crushed Packaging"**.
  * **Expected Behavior**: Chip highlights with bold rose border and checkmark icon. Selected reason is stored in submission payload.
  * **Edge Case**: Click **"6- Other Defect"**. Additional textarea appears requesting custom defect explanation.

- [ ] **TC-PUB-10 (Dock GPS Accuracy Filter)**
  * **Location**: Section 5: `Reporter Information (Required) *`
  * **Action**: Allow browser location permissions when prompted.
  * **Expected Behavior**: If GPS accuracy is within $\le$ 150m (mobile GPS), green badge displays: `✓ Dock Coordinates Verified (±18m)`.
  * **Edge Case**: On a desktop device where Wi-Fi geolocation accuracy is $\pm 800\text{m}$, badge displays: `Coordinates Filtered (Inaccurate Geolocation)`. `gps_latitude` and `gps_longitude` are sent as `null` to prevent false data corruption.

---

### 1.6 Submission & Box QR Sticker Generation
- [ ] **TC-PUB-11 (Submit Return Report)**
  * **Location**: Button **"Submit Return Report"**
  * **Action**: Click button with valid barcode, photo, reason, and reporter name.
  * **Expected Behavior**: Button shows loading spinner; confetti animation triggers (`canvas-confetti`); screen switches to Success confirmation displaying generated `RMA-YYYY-MMDD-XXXX`.
  * **Database Verification**: New row exists in `public.rma_reports` with correct `barcode`, `photo_urls`, `status = 'received_at_dock'` (or `'pending_admin_details'`), and initial `audit_trail` entry.

- [ ] **TC-PUB-12 (Unified Printable QR Card & `Save QR (PNG)` Download)**
  * **Location**: Success Screen & Table Row buttons **`Save QR (PNG)`** and **`Resize / Print QR`**
  * **Action**: Click `Save QR (PNG)` (or open `Resize / Print QR` studio).
  * **Expected Behavior**: A high-resolution PNG file `RMA-QR-[RMA-NUMBER].png` downloads using ONE unified centered B&W QR Card design across preview, PNG export, and US Letter print.
  * **Visual Layout Verification**:
    1. RMA Number font dynamically scales between 26px–54px and **never overlaps** the QR code frame.
    2. Long item names wrap cleanly without truncation ellipses, with **Quantity & Packaging Unit** clearly displayed (`e.g. 5 pc` / `2 box`).
    3. Defect reason and reporter display cleanly with **zero Supplier Name clutter** on the QR card.
    4. Dashed cut border and footer instructions are crisp and legible.

- [ ] **TC-PUB-13 (Optional Document Numbers & 10 Photo Max)**
  * **Location**: Public Portal (`/`) -> Section 1 (Item Photos) & Section 2 (Commercial Document Numbers)
  * **Action**:
    1. Select multiple damaged product photos in Section 1 (up to 10 photos).
    2. Leave Sales Invoice (SI) #, Delivery Receipt (DR) #, and Purchase Order (PO) # completely blank.
    3. Fill in required reporter name, contact, and store branch.
    4. Click "Submit Return Report".
  * **Expected Behavior**:
    1. Photo counter badge shows `{count}/10 photos` and allows snapping or uploading up to 10 photos.
    2. Section 2 label displays `(Optional / Recommended)`.
    3. Form submits successfully without requiring any commercial document numbers.
    4. The generated RMA report is saved with `si_number = null`, `dr_number = null`, `po_number = null`.

- [ ] **TC-PUB-09 (Uncatalogued Return Catalog Isolation)**
  * **Location**: Public Portal (`/`) -> Submission
  * **Action**: Submit an uncatalogued barcode return (e.g. barcode `999123`).
  * **Expected Behavior**: Return is saved to `public.rma_reports`, but **DOES NOT** insert an `Unidentified Item` row into `public.products`.
  * **Verification**: Query `public.products` in Supabase; table remains clean and only contains verified catalog SKUs.

---

## Section 2: Admin Top Nav, Global Controls & KPI Cards

- [ ] **TC-NAV-01 (Admin Login Modal & Role Detection)**
  * **Location**: Header button **"Admin"** (or navigating to `/admin` or pressing `Shift+A`)
  * **Action**: Enter employee email (e.g., `danilo.alvaro@a2z2go.net`) and PIN.
  * **Expected Behavior**: Modal authenticates against `authService`; toast notification announces: `Welcome back, Danilo Alvaro Jr. (Super Admin)! Authenticated as super_admin.` Admin workspace reveals.

- [ ] **TC-NAV-02 (Universal Dark / Light Theme Toggle)**
  * **Location**: Header Moon / Sun icon button
  * **Action**: Click toggle.
  * **Expected Behavior**: Interface switches seamlessly between dark slate palette (`bg-slate-950`) and clean light palette (`bg-slate-50`). Theme persists across browser reloads via `localStorage.theme`.

- [ ] **TC-NAV-03 (Public Portal QR & Poster Modal)**
  * **Location**: Header button **"Portal QR & Poster"**
  * **Action**: Click button.
  * **Expected Behavior**: `PortalAccessQRModal` opens with large high-contrast QR code pointing to `https://rma.pingconmarketing.com/`, dock worker instructions, and **"Download Printable A4 Poster"** button.

- [ ] **TC-NAV-04 (5 Symmetrical Operational KPI Cards Synchronization)**
  * **Location**: Dashboard Top Metric Cards
  * **Action**: Click each of the 5 KPI cards:
    1. **Saved Products Card**: Switches to `products` tab.
    2. **Customer Inbound Card**: Switches to `customer_reports` tab (`Customer RMA Hub` w/ Customer Returns & Credit Memos Ledger sub-tabs).
    3. **Supplier RTVs Card**: Switches to `supplier_claims` tab (`Supplier Hub (RTV Claims)`).
    4. **Pending Barcodes Card**: Opens `PendingBarcodesModal`.
    5. **Staff Directory Card**: Opens `EmployeeManagementModal` (Super Admin).

- [ ] **TC-NAV-05 (Instant Cross-Tab Logout Synchronization)**
  * **Location**: Global Application State
  * **Action**: Open `https://rma.pingconmarketing.com/admin` in Tab A (authenticated). Open the same URL in Tab B. Click **"Logout"** in Tab A.
  * **Expected Behavior**: Tab A logs out and resets URL to `/`. Tab B **instantly** receives the `BroadcastChannel('rma_auth_bus')` event, resets to `/`, clears all session modals, and destroys all cached admin tokens.
  * **Edge Case**: Copy the previous logged-in `/admin` URL and paste into a new browser tab; verifies the user remains unauthenticated and is prompted with the login gate.

- [ ] **TC-NAV-06 (4 Consolidated Operational Navigation Tabs)**
  * **Location**: Admin Top Tab Switcher
  * **Action**: Inspect the tab strip to verify exact consolidation with zero duplicate or standalone Credit Memos tab:
    * `[ ] Saved Products Tab` (`adminActiveTab === 'products'`)
    * `[ ] Customer RMA Hub (Inbound)` (`adminActiveTab === 'customer_reports'` -> segmented `📥 Customer Returns` + `💳 Credit Memos Ledger` sub-tabs)
    * `[ ] Supplier Hub (RTV Claims)` (`adminActiveTab === 'supplier_claims'`)
    * `[ ] Settings & SMTP` (`adminActiveTab === 'settings'`, Super Admin only)
  * **Expected Behavior**: Only 4 top-level Admin tabs exist; `Credit Memos Ledger` renders inside `Customer RMA Hub` in both Live Mode and Test Mode Sandbox. Active tab highlights cleanly with appropriate theme accents.

---

## Section 3: Tab 1 — Saved Products Catalog

- [ ] **TC-CAT-01 ("+ Add Product" Modal)**
  * **Location**: Tab 1 button **"+ Add Product"**
  * **Action**: Click button.
  * **Expected Behavior**: `ProductEditModal` opens in creation mode with title `Add New Product to Catalog`.

- [ ] **TC-CAT-02 (Live ERP Auto-Suggest during SKU Registration)**
  * **Location**: `ProductEditModal` -> Product Name input
  * **Action**: Type `Oishi` into the product name field.
  * **Expected Behavior**: Dropdown appears showing matching products from live ERPLY catalog (e.g., *Oishi Prawn Crackers 50g*). Clicking a suggestion auto-fills SKU, price, 12% VAT price, and supplier.

- [ ] **TC-CAT-03 (Mandatory Customer AE Enforcement)**
  * **Location**: `ProductEditModal` -> Customer AE Selector
  * **Action**: Try to save product without selecting an AE.
  * **Expected Behavior**: Error banner displays: `Customer Account Executive (AE) is required. Please search and select an AE from the employee directory.` Form submission is blocked.

- [ ] **TC-CAT-04 (Unconditional Catalog Rows List Table — Desktop & Mobile)**
  * **Location**: Admin Dashboard -> Verified Products Catalog (`SavedProductsTab`)
  * **Action**: Inspect catalog on desktop (`1440x900`) and mobile (`390x844`).
  * **Expected Behavior**: No `Grid Cards` or `Rows List` view toggle is shown; the Rows List table renders unconditionally inside a clean `overflow-x-auto` container with zero horizontal page bleed or double scrollbars.

- [ ] **TC-CAT-05 (Product Search & Supplier Filter)**
  * **Location**: Search bar and Supplier dropdown
  * **Action**: Type `Bonita` in search and select `Bonita Mills Inc.` from supplier dropdown.
  * **Expected Behavior**: Products list filters in real-time, displaying only matching Bonita tissue items.

- [ ] **TC-CAT-06 (Delete Product with Cascading Safety)**
  * **Location**: Product row Trash icon
  * **Action**: Click Delete on a test product.
  * **Expected Behavior**: `DeleteConfirmationModal` opens requiring explicit confirmation. Deleting soft-deletes or removes product and updates catalog count immediately.

---

## Section 4: Tab 2 — Incoming Return Reports Table (Parity Audit)

- [ ] **TC-REP-01 (Table Row Click to Inspect / Triage)**
  * **Location**: Return Reports Table row
  * **Action**: Click anywhere on a report row (not on a checkbox or button).
  * **Expected Behavior**: `QuickRMAActionModal` opens immediately with that report's RMA number, condition grade, disposition, and rack/bin location pre-populated.

- [ ] **TC-REP-02 (RMA Number Link Click)**
  * **Location**: Column 2 `RMA #` text link
  * **Action**: Click the blue monospaced RMA number link.
  * **Expected Behavior**: `QuickRMAActionModal` opens immediately.

- [ ] **TC-REP-03 ("Inspect / Triage" Action Button)**
  * **Location**: Column 10 `Actions` -> Button **"Inspect / Triage"**
  * **Action**: Click button.
  * **Expected Behavior**: `QuickRMAActionModal` opens immediately.

- [ ] **TC-REP-04 (Streamlined `QuickRMAActionModal` & Immediate Optimistic UI Sync)**
  * **Location**: Inside `QuickRMAActionModal` (`RMA Details & Quick Actions`)
  * **Action**: Verify removed clutter widgets (`Condition Grade`, `Automated Lifecycle Stage`, `Hold / Quarantine`, `5/6 Physical Action cards`, `Buffer Stock`, `Driver QR Widget`, `4x6" Thermal`) are absent. Use **Stream Switcher**, **Open 4-Choice / Pickup Window**, **Split Qty (`-B` child)**, and **Edit Details & Documents** (`ProductAutoSuggest` + `SI/DR/PO` + `Expiry Date (YYYY-MM-DD)`).
  * **Expected Behavior**:
    1. All changes sync immediately to the active Customer Hub / Supplier RTV table without requiring a page reload.
    2. `rma_reports` updates cleanly with an audit trail entry formatted in `YYYY-MM-DD HH:mm` (Asia/Manila).

- [ ] **TC-REP-05 (US Letter Plain B&W Box QR Sticker Printing from Row Action)**
  * **Location**: Row action `QrCode` button -> `ReturnQRModal`
  * **Action**: Click QR sticker icon and toggle presets (`80x80 mm`, `100x100 mm`, `Extra Large (Half Letter) 140x195 mm`, custom mm, `Reset`) and print.
  * **Expected Behavior**: Prints crisp pure black-and-white US Letter (`letter portrait`, never A4) sticker sheet with explicit `Date & Time (YYYY-MM-DD HH:mm)` and `Expiry Date (YYYY-MM-DD)`.

- [ ] **TC-REP-06 (Mobile Rows List Table & Action Buttons)**
  * **Location**: Mobile viewport ($\le 768\text{px}$) in Customer Hub (`CustomerHubTab`)
  * **Action**: Inspect table rows and horizontal scroll container at `390x844` and `840x390`.
  * **Expected Behavior**: The Rows List table renders unconditionally inside `overflow-x-auto` (no Cards toggle or blank screen), defaulting to `rma_number` descending (`RMA #` column header), with clickable RMA link, primary action, and overflow menu intact.

### 4.1 Mobile Viewport & Zero-Overflow Safeguards (Portrait & Landscape)
- [ ] **Return Reports Header Actions Wrap Test (Portrait 360px-420px)**
  * **Location**: Tab 2 Incoming Return Reports Header on Mobile (< 640px viewport, e.g. iPhone / Galaxy portrait 390px).
  * **Action**: Resize browser to 390px width.
  * **Expected Behavior**: Header title and count wrap cleanly. Export actions group cleanly with compact padding and zero `Rows List / Cards` toggle clutter. Zero buttons bleed beyond the right edge of the screen.

- [ ] **Filter Controls Grid Wrap Test (No right-edge clipping)**
  * **Location**: Tab 2 Filter Controls Toolbar on Mobile (< 640px).
  * **Action**: Inspect search input, Reason dropdown, Condition Grade dropdown, Status dropdown, and Date Range inputs at 390px width.
  * **Expected Behavior**: Search input spans full width. Dropdowns dynamically occupy responsive grid columns with `box-border` and `truncate`. The `From` and `To` date pickers sit cleanly side-by-side in a 2-column grid without stretching the container horizontally.

- [ ] **Disposition Horizontal Touch-Scroll Swipe Test**
  * **Location**: Tab 2 Quick-Filter Disposition Pill Bar on Mobile Touchscreen.
  * **Action**: In mobile viewport, swipe horizontally across the disposition pill chips (`All Dispositions`, `Pending Triage`, `Restock`, `RTV`, `Quarantine`, `Scrap`).
  * **Expected Behavior**: Pills have `shrink-0 whitespace-nowrap` and do not wrap or crush text. The container smoothly scrolls horizontally with native touch momentum (`overflow-x-auto scroll-smooth no-scrollbar`). No elements clip outside the viewport.

- [ ] **Landscape Mode (840px) Viewport Boundary Check**
  * **Location**: Admin Dashboard across all tabs (Saved Products, Return Reports, Credit Memos, Claims, Settings) in Landscape (~840px width).
  * **Action**: Rotate mobile device or set viewport to 840px width x 390px height.
  * **Expected Behavior**: Root container safeguards (`w-full max-w-full overflow-x-hidden box-border min-w-0`) prevent any horizontal page scrolling. Headers, tables, and cards adapt fluidly within viewport bounds.

- [ ] **TC-REP-07 (Multi-Select & Bulk Delete)**
  * **Location**: Table row checkboxes
  * **Action**: Select 3 reports; click floating bar button **"Delete Selected (3)"**.
  * **Expected Behavior**: Super Admin confirmation modal verifies deletion. All 3 rows are removed from Supabase and UI simultaneously.

- [ ] **TC-REP-08 (Excel `.xlsx` Export)**
  * **Location**: Full Audit Log Modal -> Button **"Export Excel (.xlsx)"**
  * **Action**: Click button.
  * **Expected Behavior**: Downloads `Pingcon_RMA_Reports [timestamp].xlsx` (or `TEST_Pingcon_RMA_Reports [timestamp].xlsx` in Test Mode) containing all filtered reports with RMA number, barcode, name, quantity, price, supplier, triage status, and expiry date.

---

## Section 5: Customer RMA Hub — Credit Memos Ledger Sub-Tab

- [ ] **TC-FIN-01 ("+ Issue Credit Memo" Modal)**
  * **Location**: `Customer RMA Hub` -> `💳 Credit Memos Ledger` sub-tab -> **"+ Issue Credit Memo"**
  * **Action**: Click button.
  * **Expected Behavior**: `CreditMemoModal` opens. Selecting an RMA report from the dropdown auto-populates barcode, item name, quantity, unit price, and gross amount.

- [ ] **TC-FIN-02 (12% VAT Breakdown & Calculations)**
  * **Location**: `CreditMemoModal`
  * **Action**: Select an item with price ₱1,120.00 inclusive of VAT.
  * **Expected Behavior**: System accurately calculates:
    * Gross Amount: ₱1,120.00
    * Net Amount: ₱1,000.00
    * 12% VAT: ₱120.00
  * **Edge Case**: Toggle credit deduction chips (100%, 75%, 50%, 25%). Credit amount calculates correctly to 2 decimal places.

- [ ] **TC-FIN-03 (High-Value Claim ₱10,000 Governance Enforcement)**
  * **Location**: `CreditMemoModal`
  * **Action**: Attempt to issue credit memo for total value ₱14,500.00 while logged in as a standard `admin` or `inventory_staff`.
  * **Expected Behavior**: Action is blocked with amber warning: `High-Value Claim (> ₱10,000.00). Super Admin authorization required to issue credit memo.`
  * **Edge Case**: Log in as `super_admin`; the button unlocks and credit memo issues successfully.

- [ ] **TC-FIN-04 (Official Credit Memo Voucher View & Print)**
  * **Location**: Credit Memos Table -> Button **"CM Voucher"**
  * **Action**: Click button.
  * **Expected Behavior**: `CreditMemoVoucherModal` opens with formal BIR-compliant header, linked RMA number, Pull-Out Reference (`POR-...`), VAT breakdown, and triple signature blocks.
  * **Edge Case**: Click **"Print Letter Voucher / PDF"**; triggers clean plain black-and-white print CSS formatted strictly for US Letter (`8.5" x 11"`, `letter portrait`) without UI chrome or color backgrounds.

---

## Section 6: Tab 4 — Supplier Claims (RTV)

- [ ] **TC-RTV-01 (Supplier Account Filtering)**
  * **Location**: Supplier dropdown filter
  * **Action**: Select `Liwayway Marketing Corporation`.
  * **Expected Behavior**: List displays only returns linked to Oishi/Liwayway items triaged for RTV.

- [ ] **TC-RTV-02 (Batch Selection & Debit Calculator)**
  * **Location**: RTV items checkboxes
  * **Action**: Check 4 separate return items.
  * **Expected Behavior**: Bottom summary bar instantly computes:
    * Total Selected Items: `4`
    * Total Units: `[Sum of quantities]`
    * Total Claim Debit: `₱[Sum of line totals]`

- [ ] **TC-RTV-03 (Generate RTV Debit Claim Voucher)**
  * **Location**: Button **"Generate RTV Debit Claim"**
  * **Action**: Click button with items selected.
  * **Expected Behavior**: Bundles returns into a supplier debit note and displays a formal printable debit voucher.

- [ ] **TC-RTV-04 (Unassigned Item SKU & Vendor Assignment from Supplier Hub Table)**
  * **Location**: Supplier Hub Table -> `[ Assign SKU ]` button on unassigned / ₱0.00 items
  * **Action**: Click `[ Assign SKU ]` on an unassigned or unpriced return item.
  * **Expected Behavior**: Opens `ProductEditModal` pre-populated with the item's barcode. Searching and selecting an official ERPLY catalog SKU or saving master supplier and unit price immediately updates the Supplier Hub row with the official item name, vendor, unit price, and recomputed total claim amount without requiring a page reload.

- [ ] **TC-RTV-05 (₱0.00 & Unassigned Vendor Financial Validation Safety Guard)**
  * **Location**: Supplier Hub Table -> `+ Debit Claim` button on an unpriced item or batch with ₱0.00 total
  * **Action**: Attempt to click `+ Debit Claim` or `+ Batch Debit Claim` on an item with ₱0.00 price or `Pending Assignment` vendor.
  * **Expected Behavior**: System blocks voucher generation and displays the Financial Validation & Safety Guard modal: *"Cannot issue RTV Debit Claim for ₱0.00 or unassigned vendor. Please click 'Assign SKU' first to set the official item price and master supplier."* Clicking "Assign SKU Now" in the warning modal opens the product editor directly.

- [ ] **TC-RTV-06 (Row Click-to-Open Quick Action / Triage Modal)**
  * **Location**: Supplier Hub Table row body
  * **Action**: Click anywhere on an item's table row (outside checkboxes and action buttons).
  * **Expected Behavior**: Immediately opens `QuickRMAActionModal` preloaded with the selected RMA number, allowing physical inspection, grading (A/B/C/D), rack/bin updates, and note audits.

- [ ] **TC-RTV-07 (Strictly 2 Supplier RTV Printables: Box QR Sticker & Unified US Letter Pickup Form)**
  * **Location**: Supplier Hub Table Actions -> `QrCode` Sticker icon & `Debit Claim Form` / `Replacement Form` / `4-Choice / Pickup` button
  * **Action**: Open both printable forms (`ReturnQRModal` & `SupplierPickupFormModal`).
  * **Expected Behavior**: Renders plain black-and-white US Letter (`letter portrait`) layouts with dynamic header (`SUPPLIER DEBIT CLAIM & PICKUP VALIDATION FORM` vs `SUPPLIER REPLACEMENT / EXCHANGE & PICKUP FORM`) and smart compact half-sheet dual-copy (1–4 items) vs repeating full-page copy per copy (5+ items). No deprecated thermal 4x6" or Gate Pass modals exist.

---

## Section 7: Tab 5 — Settings, Diagnostics & API Key Vault

- [ ] **TC-SET-01 (Supabase Backend Diagnostic Test)**
  * **Location**: Card `Supabase Database Connection` -> Button **"Test Supabase Backend"**
  * **Action**: Click button.
  * **Expected Behavior**: Performs query against `rma_reports` and displays green badge: `✓ Supabase Backend Connected (Latency: ~120ms)`.

- [ ] **TC-SET-02 (Google SMTP Credential Test)**
  * **Location**: Card `Google SMTP Notification Service` -> Button **"Test SMTP Credentials"**
  * **Action**: Click button.
  * **Expected Behavior**: Calls `/api/send-email?diagnostic=true`; validates App Password length, eliminates whitespace, and reports: `✓ SMTP Authentication Successful (finance2@keysysincorporated.com)`.

- [ ] **TC-SET-03 (Configurable Email Recipients & CC Management)**
  * **Location**: Section `Automated RMA Email Notification Recipients`
  * **Action**: Add CC email `audit@pingconmarketing.com` and click **"Save Email Settings"**.
  * **Expected Behavior**: Updates `public.rma_settings` table. Subsequent RMA submissions CC the new address.

- [ ] **TC-SET-04 (External Catalog API Key Configuration)**
  * **Location**: Section `External Catalog & Purchase Orders API Key`
  * **Action**: Enter private key `pk_live_...` and click **"Save Key"**.
  * **Expected Behavior**: Saves key to Supabase `rma_settings` and `products` config row, enabling immediate auto-suggest for dock staff.

- [ ] **TC-SET-05 (SHA-256 API Key Generation & Reveal Modal)**
  * **Location**: Section `Multi-System REST API Keys` -> Button **"+ Generate API Key"**
  * **Action**: Select partner system `Jarmen`, set rate limit `120 req/min`, and click **"Generate Key"**.
  * **Expected Behavior**: Modal generates cryptographically secure `rma_live_[32-chars]`, stores SHA-256 hash in `api_keys`, and reveals the plain key with a copy button. Warning reminds user the key will not be shown again.

- [ ] **TC-SET-06 (API Key Revocation & Deletion)**
  * **Location**: API Keys table -> Trash icon
  * **Action**: Click Delete on a test key.
  * **Expected Behavior**: Prompts for confirmation; removes key from `api_keys`. Subsequent calls using that key return `401 Unauthorized`.

- [ ] **TC-SET-07 (Scalar Interactive API Documentation Link)**
  * **Location**: Button **"Open API Docs (/docs)"**
  * **Action**: Click link.
  * **Expected Behavior**: Opens `/docs` displaying modern Scalar interactive documentation generated from OpenAPI 3.1 specification.

- [ ] **TC-SET-08 (Supabase Free-Tier Connection Pooling & Client Reuse Test)**
  * **Location**: Serverless backend `api/_lib/supabase.js`
  * **Action**: Rapidly trigger 20 consecutive health checks (`/api/v1/health`) and product queries (`/api/v1/products`).
  * **Expected Behavior**: Client reuses connection agent cached on `globalThis._supabaseServerlessClient`. Zero `remaining connection slots are reserved for non-replication superuser connections` errors appear; connection pooling remains healthy and within free-tier threshold.

- [ ] **TC-SET-09 (Database Free-Tier Indexing Verification Test)**
  * **Location**: Supabase SQL Editor / `optimize_free_tier_indexes.sql`
  * **Action**: Execute `EXPLAIN ANALYZE SELECT * FROM public.rma_reports WHERE rma_number = 'RMA-2026-0001-A14R' ORDER BY created_at DESC;`.
  * **Expected Behavior**: Query plan executes via `Index Scan using idx_rma_reports_rma_number` with execution time $< 5\text{ms}$ (instead of sequential table scan), conserving free-tier database CPU quota.

- [ ] **TC-SET-10 (Vercel 10s Serverless Execution Cap & WebP Timing Test)**
  * **Location**: Mobile Intake photo submission `/api/upload-photo`
  * **Action**: Trigger photo upload with client-side WebP compression.
  * **Expected Behavior**: Execution completes within $\approx 250\text{ms}–800\text{ms}$, well below Vercel Hobby's 10-second timeout limit. If Google Drive network stalls, internal abort controller terminates cleanly at 7.5s and signals Supabase fallback.

---

- [ ] **TC-SET-11 (Dynamic OpenAPI Specification Generation)**
  * **Location**: `/api/openapi.json`
  * **Action**: Send `GET /api/openapi.json`.
  * **Expected Behavior**: Server dynamically compiles OpenAPI 3.1 JSON from Zod schemas on the fly (`generateCodeFirstOpenApiSpec()`). Includes all newly added query parameters (`disposition`, `condition_grade`, `warehouse_location`), schemas, and responses with HTTP 200 and standard CORS headers.

- [ ] **TC-SET-12 (Automated Living Project Context Pipeline)**
  * **Location**: Edge CDN `/PROJECT_CONTEXT.txt` & Serverless `/api/context`
  * **Action**: Trigger `GET /PROJECT_CONTEXT.txt` and `GET /api/context`.
  * **Expected Behavior**: Automatically compiled during `npm run build` by `scripts/build_context.js`. Returns consolidated text context (>1.8MB) containing active directory tree, `package.json` dependencies, and all 109+ project source files. Features `Content-Type: text/plain; charset=utf-8` and cache-busting headers (`X-Context-Size-Bytes`, `X-Context-Updated-At`).

- [ ] **TC-SET-13 (Restocking Triage Query Filter Parameters)**
  * **Location**: REST API `GET /api/v1/rma`
  * **Action**: Send `GET /api/v1/rma?disposition=Restock+to+Inventory&condition_grade=A&warehouse_location=RACK-03` with valid `x-api-key`.
  * **Expected Behavior**: Supabase query filters records by matching disposition, condition grade, and bin location. Returns matching array of RMA records with HTTP 200.

---

## Section 8: Auxiliary Modals & Workflows

### 8.1 Pending Unknown Barcodes Modal
- [ ] **TC-MOD-01 (Pending Barcodes Batch Review)**
  * **Location**: Admin Top Nav or Dashboard Alert -> Click **"Pending Unknown Barcodes"**
  * **Action**: Review uncatalogued items.
  * **Expected Behavior**: Modal lists all returns needing SKU assignment with proof photo lightbox and quick search.
- [ ] **TC-MOD-02 (Assign Details & Verify in Batch Modal)**
  * **Action**: Select an item, assign SKU and Customer AE, and click **"Save & Verify"**.
  * **Expected Behavior**: Product saves to `products`, updates pending `rma_reports` to `logged`, and fires AE notification email.

### 8.2 Employee Access & Roles Management Modal
- [ ] **TC-MOD-03 (Role Modification)**
  * **Location**: Header button **"Staff Roles"**
  * **Action**: Change an employee's role from `inventory_staff` to `admin`.
  * **Expected Behavior**: Updates role in database; user immediately receives admin privileges upon their next session refresh.
- [ ] **TC-MOD-04 (Super Admin Role Protection)**
  * **Action**: Attempt to delete the last active Super Admin account.
  * **Expected Behavior**: System strictly blocks deletion with alert: `Cannot delete primary Super Admin account.`

### 8.3 Return Authorization QR Code & Quick Actions Modal
- [ ] **TC-MOD-05 (RMA QR Scan Protected 2-Step OTP Gate)**
  * **Location**: Visiting `/?rma=[RMA_NUMBER]` or scanning RMA Box QR code on mobile camera
  * **Action**: Open an RMA quick processing URL while unauthenticated.
  * **Expected Behavior**:
    1. Report summary card loads and displays RMA details.
    2. Quick Actions controls are locked behind **Admin Verification Required** gate.
    3. Step 1: User types company email. System checks if account is an active `admin` or `super_admin`. Unrecognized or public customer emails are blocked with `Access Denied`.
    4. Step 2: System dispatches genuine 6-digit OTP code to employee email.
    5. User enters 6-digit OTP code and clicks **"Verify & Unlock"**.
    6. Triage and Quick Actions unlock exclusively for that session.
  * **Security Check**: Verify `localStorage` is **never** used to persist quick auth across tabs or browser restarts.

- [ ] **TC-MOD-06 (Re-opening Quick Actions from Box Sticker Modal)**
  * **Location**: Return QR Box Sticker Modal -> Quick Actions button
  * **Action**:
    1. Submit an RMA return.
    2. Click **"Print Box Sticker"**.
    3. Click **"Quick Actions"**.
    4. Click **"X"** to close.
    5. Click **"Print Box Sticker"** again.
    6. Click **"Quick Actions"** again.
  * **Expected Behavior**: Modal re-opens smoothly with zero console errors or `TypeError: Cannot read properties of null (reading 'inspected_by')` crashes. All report fields load safely.

### 8.4 Defects & Refinements Verification Suite (Oct 2026 QA Run)

#### 8.4.1 RMA Return Reports Table Columns Separation & Display
- [ ] **TC-REP-01 (4 Distinct Columns Display)**
  * **Location**: Admin Return Reports Table (`/admin`) and RMA Return Reports Modal
  * **Action**: View reports table.
  * **Expected Behavior**: 
    1. Table displays 4 distinct, sortable columns: `Catalog Status`, `Lifecycle Stage`, `Disposition`, and `Location`.
    2. `Catalog Status` displays either `LOGGED` (green) or `PENDING SKU` (amber).
    3. `Lifecycle Stage` displays color-coded badge (`Received at Dock`, `Under Inspection`, `Pending Finance`, `Credit Memo Issued`, `Closed / Restocked`, `Rejected / Invalid`).
    4. `Disposition` displays untruncated badge (`Restock to Inventory`, `Return to Vendor (RTV)`, `Quarantine`, `Scrap / Dispose`, or `Pending Triage`).
    5. `Location` displays mono rack/bin badge (e.g. `RACK-03-BIN-A`) or `—` if unassigned.
  * **Edge Case**: Click column headers to verify multi-directional sorting (asc/desc) works for each column.

#### 8.4.2 Lifecycle Stage Auto-Update on Credit Memo Issuance
- [ ] **TC-CM-01 (Auto-Update Lifecycle Stage to Credit Memo Issued)**
  * **Location**: Credit Memo Modal (`+ Credit Memo`)
  * **Action**: Issue a new credit memo for an RMA report in `Received at Dock` or `Under Inspection` stage.
  * **Expected Behavior**:
    1. Credit memo is saved successfully.
    2. Associated RMA report's lifecycle stage is automatically updated to `credit_memo_issued` in database and UI.
    3. Row in Return Reports immediately updates to green `Credit Memo Issued` badge without manual page reload.
    4. RMA remains fully editable via `Inspect / Triage` modal for any subsequent adjustments or warehouse restock updates.

#### 8.4.3 Permanent Image Asset Purge on Report & Product Deletion
- [ ] **TC-DEL-01 (Single Report Deletion Photo Cleanup)**
  * **Location**: RMA Return Reports -> Delete button (Trash icon)
  * **Action**: Delete an RMA report with proof photos stored in Google Drive and Supabase Storage.
  * **Expected Behavior**:
    1. Report is deleted from `rma_reports`.
    2. Associated photos in Google Workspace Drive and Supabase `rma-photos` bucket are permanently deleted via `DELETE /api/upload-photo`.
    3. No orphan images remain in storage.
- [ ] **TC-DEL-02 (Bulk Report Deletion Photo Cleanup)**
  * **Action**: Select multiple RMA reports with checkboxes and click **"Delete Selected"**.
  * **Expected Behavior**: All selected reports are purged and all corresponding images across Google Drive and Supabase are deleted in parallel.
- [ ] **TC-DEL-03 (Product Deletion Reference Image Cleanup)**
  * **Action**: Delete a product with an uploaded image from Catalog.
  * **Expected Behavior**: Product record is deleted and stored image is purged from Google Drive / Supabase storage.

#### 8.4.4 Instant Public Portal RMA Submission
- [ ] **TC-SUB-01 (Sub-1.5s Submission Latency)**
  * **Location**: Public Portal (`/`)
  * **Action**: Fill in barcode, quantity, reason, reporter info, attach proof photo, and click **"Submit Return Report"**.
  * **Expected Behavior**:
    1. Photos upload in parallel via `Promise.all`.
    2. Submission completes and displays QR Sticker screen in under 1.5 seconds (previously 7–8 seconds).
    3. Background refreshes (email notification, catalog sync, data reload) proceed non-blockingly without delaying the user's QR confirmation.

#### 8.4.5 Unit Selection Dropdowns ("pc" or "case")
- [ ] **TC-UNT-01 (Strict Unit Selection)**
  * **Location**: Public Portal intake form, Product Edit modal, Pending Barcodes modal, and Credit Memo modal.
  * **Action**: Inspect unit input in each modal.
  * **Expected Behavior**: All unit inputs are strict `<select>` dropdowns offering only `"pc"` or `"case"`. Free-text typos are impossible. Default is `"pc"`. If a recognized barcode has `"case"` in catalog, the dropdown automatically selects `"case"`.

#### 8.4.6 Official Signatures & Voucher Issuer Enforcement
- [ ] **TC-CM-BEN-01 (Credit Memo Finance Head Strictly Analiza B. Benoza)**
  * **Location**: Finance Credit Memo Voucher (`CreditMemoVoucherModal`) & Credit Memo Forms
  * **Action**: Generate and preview any Finance Credit Memorandum Voucher.
  * **Expected Behavior**:
    1. Finance Head signature block strictly displays **Analiza B. Benoza** (never Danilo Alvaro Jr.).
    2. Role displays cleanly as `Finance Head`.
    3. Danilo Alvaro Jr. is never included on official accounting credit memo vouchers.

- [ ] **TC-RTV-PREP-01 (Supplier Claims Prepared By Pure Name Without Role)**
  * **Location**: Supplier Claims & RTV Chargeback Batching Voucher (`SupplierClaimsTab`)
  * **Action**: Generate a Supplier Debit Claim Voucher while logged in as any employee (e.g., `Elisa (Admin)` or warehouse staff).
  * **Expected Behavior**:
    1. `PREPARED BY (LOGISTICS / WAREHOUSE)` displays the active user's pure name without parenthetical roles (e.g. `Elisa`, not `Elisa (Admin)`).
    2. Danilo Alvaro Jr. is never printed as Logistics/Warehouse preparer (defaults to active warehouse staff).
    3. The Prepared By field is also directly editable prior to printing.

#### 8.4.7 Barcode Lock & Catalog Protection
- [ ] **TC-BC-LOCK-01 (Read-Only Barcode When Assigning SKU)**
  * **Location**: Catalog / Pending Barcodes -> Edit / Assign SKU Modal (`ProductEditModal`)
  * **Action**: Open an existing barcode to assign SKU or update catalog details.
  * **Expected Behavior**:
    1. Barcode input field is locked and strictly non-editable (`readOnly` / `disabled`).
    2. A lock icon and tooltip clearly indicate the barcode is permanently fixed to prevent accidental corruption.
    3. SKU, Product Name, Category, Unit, and Price remain freely editable.

#### 8.4.8 Supplier Claims (RTV) Multi-Vendor Validation & Dropdown Filter
- [ ] **TC-RTV-VEND-01 (Single Vendor RTV Bundling Enforcement)**
  * **Location**: Supplier Claims (RTV) Tab
  * **Action**: Attempt to generate an RTV claim voucher while items from multiple different suppliers (e.g. Suysing and Walter Mart) are selected.
  * **Expected Behavior**:
    1. System warns user that an RTV debit claim must belong to a single vendor.
    2. Prevents misattributing Suysing returns under a Walter Mart voucher (`RTV-WALTERMA-...`).
- [ ] **TC-RTV-SUP-01 (Supplier Clean Dropdown Filter)**
  * **Location**: Supplier Claims (RTV) Tab
  * **Action**: View supplier filter on desktop and mobile.
  * **Expected Behavior**:
    1. Horizontal pill buttons are replaced with a clean `<select>` dropdown menu with supplier item counts.
    2. Easily accommodates large directories of 50+ vendors without cluttering the screen.

#### 8.4.9 Filtering & Column Sorting in Credit Memos & Supplier Claims
- [ ] **TC-CM-SORT-01 (Credit Memos Table Filtering & Sorting)**
  * **Location**: `Customer RMA Hub` -> `💳 Credit Memos Ledger` sub-tab
  * **Expected Behavior**:
    1. Search filter, Supplier `<select>` dropdown, and Date Range filters filter rows reactively.
    2. Table headers (CM #, RMA, Product, Qty, Gross, Pull Out Ref, Credit Amount, Issued By) are clickable and sort ascending/descending with arrow indicators.
- [ ] **TC-RTV-SORT-01 (Supplier Claims Table Filtering & Sorting)**
  * **Location**: Supplier Claims (RTV) Tab
  * **Expected Behavior**:
    1. Search filter, Supplier dropdown, and Triage Disposition dropdown filter claims table.
#### 8.4.10 Supplier Claims (RTV) Streamlined Actions, Database Persistence & Sequential RTV ID Suite
- [ ] **TC-RTV-ACT-02 (Streamlined Actions & Individual Debit Claim Generation)**
  * **Location**: Supplier Claims (RTV) Tab
  * **Action**: View claims table rows.
  * **Expected Behavior**:
    1. Unnecessary buttons (**Inspect / Triage**, **CM Voucher**, **RMA QR display / Print 4x6 Label**, and **Assign SKU**) are completely removed from the table rows.
    2. Each row displays an individual Debit Claim action:
       - Displays amber **"+ Debit Claim"** button if no debit claim has been generated for that RMA report yet.
       - Displays emerald **"RTV Voucher"** button if a claim has already been logged.
    3. Dedicated **Delete** (rose trash icon) button is retained per row for authorized users, purging proof photos from Google Drive & Supabase storage upon deletion.

- [ ] **TC-RTV-DB-01 (Supplier Claim Database Persistence & RMA Report Sync)**
  * **Location**: Supplier Claims (RTV) Tab -> Generate Claim (Individual or Batch)
  * **Action**: Click "+ Debit Claim" or batch "Generate Claim".
  * **Expected Behavior**:
    1. Claim record is persisted to the database (`rma_settings` fallback store + `public.supplier_claims` table) with claim number, vendor, item list, totals, and preparer.
    2. Each associated `rma_reports` record has its disposition automatically set to `"Return to Vendor (RTV)"`.
    3. Report notes are tagged with `[RTV: {claim_number}]` and an audit event (`RTV Debit Claim Generated`) is logged in `audit_trail`.
    4. Claim and voucher data persist across browser restarts, page reloads, and across different user accounts.

- [ ] **TC-RTV-ID-01 (RTV ID Sequential Format: RTV-YYYY-XXXX-RAND)**
  * **Action**: Inspect the generated RTV Claim ID in modal and voucher.
  * **Expected Behavior**:
    1. Format strictly matches `RTV-{YYYY}-{SEQUENCE}-{ALPHANUMERIC}` (e.g. `RTV-2026-0001-HY67`).
    2. Prefix is `RTV`.
    3. Year matches current year (e.g. `2026`).
    4. Sequence is a 4-digit strictly increasing number (`0001`, `0002`, `0003`, ...).
    5. Suffix is a 4-character uppercase alphanumeric string (e.g. `HY67`, `8K9P`).

- [ ] **TC-RTV-SEL-01 (Multi-Select Operations: Printing or Deleting Only)**
  * **Location**: Supplier Claims (RTV) Tab -> Multi-Select Checkboxes
  * **Action**: Select one or more rows or click **"Select All"**.
  * **Expected Behavior**:
    1. Selection bar appears with count badge and actions strictly limited to:
       - **Print Vouchers**: Prints RTV vouchers for all selected items.
       - **Delete Selected (N)**: Bulk deletes selected RMA reports and cleans up proof photos from Google Drive and Supabase storage.
       - **Deselect All / Clear**: Clears selection state.
    2. The yellow/amber "Generate Claim" button is **excluded** from Select All, the top banner, and the selection toolbar to eliminate confusion and completely prevent doubling or re-generating vouchers for transactions that already have one.
    3. Debit claim generation is handled strictly individually per row via amber **"+ Debit Claim"** (for unassigned claims) or emerald **"RTV Voucher"** (for reviewing already logged claims).

- [ ] **TC-RTV-08 (Supplier Hub Line-Item Isolation & Duplicate Elimination)**
  * **Location**: Admin Portal -> Supplier Hub (RTV Claims) Tab
  * **Action**:
    1. Submit a multi-item batch manifest return with 3 distinct items.
    2. Navigate to the Supplier Hub tab.
    3. Inspect the table rows, Vendor dropdown, and debit claim actions.
    4. Generate an RTV Debit Claim for an item.
  * **Expected Behavior**:
    1. Generic parent manifest rows (`Batch Return Manifest...`, `is_parent: true`) are strictly filtered out; only individual product line items are displayed.
    2. Each line item appears exactly once with its true SKU, name, quantity, and unit price (zero duplicate rows).
    3. Vendor / Supplier filter dropdown reflects real master vendors (e.g. Liwayway, Mondelez, Jentech, Savemore), never grouping unrelated items under a blank vendor.
    4. When an RTV Debit Claim is generated, the item's lifecycle stage updates to `vendor_claimed` (or `under_inspection`), and an emerald badge `RTV Voucher Active` appears on the row.
    5. In the printable voucher, "Prepared By (Logistics / Warehouse)" defaults cleanly to `currentUser?.name || 'Warehouse Staff'` without any role prefixes.

- [ ] **TC-DEL-GD-01 (Google Drive Shared Drive Photo Deletion & Trash Fallback)**
  * **Location**: RMA Reports / Supplier Claims Delete Action
  * **Action**: Delete an RMA return report whose photos are stored in a Google Workspace Shared Drive.
  * **Expected Behavior**:
    1. System attempts permanent deletion via `DELETE /drive/v3/files/{id}?supportsAllDrives=true`.
    2. If permanent deletion is rejected due to Shared Drive permissions (e.g. Service Account is Content Manager without Manager privileges), system automatically falls back to `PATCH` with `{"trashed": true}`.
    3. File is moved to trash and removed from the active folder in Google Shared Drive.
    4. Exact deletion status and hints are logged for full observability.

- [ ] **TC-BC-RACE-01 (Barcode Lookup Race Condition & Persistent Display)**
  * **Location**: Public Portal (`/`) -> Barcode Input
  * **Action**: Type or scan an existing barcode (e.g. `4801234165512`).
  * **Expected Behavior**:
    1. System queries the database and displays the recognized product card in green (`MH117P Mr. Muscle Toilet Bowl Cleaner...`).
    2. The recognized product remains permanently displayed without disappearing or being overwritten by slower out-of-order responses from preceding keystrokes (stale in-flight requests are aborted via `AbortController`).
    3. Accidental Enter keys from hardware scanners or keyboards trigger immediate (`0ms`) lookup and do not prematurely submit or clear the form.

- [ ] **TC-BC-REL-02 (Saved Products + Live Catalog API + Transient Failure Retry UX)**
  * **Location**: Public Portal (`/`) -> Barcode Input & Lookup Status Banner
  * **Action**: Test (1) a Saved Products barcode, (2) a Coworker Live Catalog (`erply_products`) barcode, (3) a simulated `503` / network failure followed by clicking **Retry Lookup**, and (4) a confirmed unregistered barcode.
  * **Expected Behavior**:
    1. Saved Products and Live Catalog barcodes immediately populate catalog description, SKU, unit, and pack size (`pcs/case`) with the matching source badge (`Saved Products` / `Live Catalog`).
    2. On transient `503` / network error, the intake UI displays the rose connection-error banner (`"Could not check the product catalog right now."`) with a **Retry Lookup** button — NEVER falsely claiming `"Barcode not yet registered"`.
    3. Clicking **Retry Lookup** resolves and populates the product immediately without deleting/re-typing any characters.
    4. Only a confirmed unregistered barcode (`200 { found: false, confirmedUnregistered: true }`) displays the amber `"Barcode not yet registered"` banner.

---

## Phase 9: Role-Based QR Gatekeeper & Automated PIN Request Approval Engine

- [ ] **TC-PIN-REQ-01 (User "Request PIN" Form Submission & Supabase Row Creation)**
  * **Location**: Public Intake (`/intake/:slug`, e.g. `/intake/returns`) -> Gatekeeper PIN Screen
  * **Action**: Click *"Don't have the 6-digit PIN? Request Access Here"*, fill in email (`reporter@supermarket.com`), full name, store location, optional delivery reference, and submit.
  * **Expected Behavior**:
    1. System creates a pending row in `public.pin_requests` (or fallback store) with `status = 'pending'`.
    2. UI displays confirmation state instructing the user to check their email inbox.
    3. If **Test Mode: ON** is active, a sandbox banner immediately surfaces the active 6-digit PIN on-screen with an "Auto-Fill PIN & Unlock Now" button so developers and testers bypass email latency.

- [ ] **TC-PIN-NOTIF-02 (Admin Notification Counter Badge Update)**
  * **Location**: Admin Top Navigation Header -> `PIN Requests (X pending)` Button
  * **Action**: Submit one or more PIN authorization requests from external QR scans.
  * **Expected Behavior**:
    1. The live header badge automatically updates its counter (e.g. `PIN Requests (1)` with amber pulse indicator).
    2. Counter updates reactively without requiring a full page refresh via `rma-pin-requests-changed` custom event dispatch.

- [ ] **TC-PIN-APPROVE-03 (Admin "Approve & Dispatch PIN" Action & Google SMTP Email Delivery)**
  * **Location**: Admin Top Header -> `PIN Requests` Modal -> Pending Tab
  * **Action**: Click `[ Approve & Dispatch PIN ]` on a pending request (or use "Approve Selected" for batch approval).
  * **Expected Behavior**:
    1. System fetches the target station's active 6-digit PIN from `public.portal_access_keys`.
    2. An official, branded HTML email is dispatched via Google SMTP (`/api/send-email`) featuring the prominent 6-digit PIN box, station instructions, and direct return portal URL.
    3. The request's status transitions to `approved`, logging `approved_by` (Super Admin name) and `reviewed_at`.
    4. Feedback toast confirms email dispatch, and pending badge decrements.

- [ ] **TC-PIN-REJECT-04 (Admin "Reject" Action Test)**
  * **Location**: Admin Top Header -> `PIN Requests` Modal -> Pending Tab
  * **Action**: Click `[ Reject ]`, provide an optional rejection reason (e.g. "Unrecognized customer branch"), and confirm.
  * **Expected Behavior**:
    1. The request status transitions to `rejected` with the rejection note stored in `notes`.
    2. Item moves from Pending tab to Rejected tab.
    3. Pending counter decrements immediately.

- [ ] **TC-PIN-REUSE-05 (Re-using Approved PIN for Subsequent Sessions Without Re-requesting)**
  * **Location**: Return Portal Intake (`/intake/:slug`)
  * **Action**: Enter the approved 6-digit PIN received in the approval email on a second session or after device lock.
  * **Expected Behavior**:
    1. System verifies the 6-digit PIN against the active station key.
    2. Intake form unlocks immediately without requiring the user to submit another authorization request.
    3. Active session cookie/storage is established based on the profile's configured duration.


---

## Section 10: Google Gemini Flash Paperwork OCR & Hierarchical Google Drive Storage

### 10.1 Gemini Flash Paperwork Validation & Rejection
- [ ] **TC-AI-OCR-01 (Valid Delivery Receipt / Sales Invoice Validation & Auto-Fill)**
  * **Location**: Public Intake Form -> Section 2.1 "Official Paperwork (DR / Invoice / PO)"
  * **Action**: Upload or snap a clear photo of an authentic logistics Delivery Receipt (DR) or Sales Invoice (SI).
  * **Expected Behavior**:
    1. UI enters scanning radar state: *"Gemini Flash Inspecting Paperwork..."*
    2. Endpoint `/api/v1/ai/inspect-paperwork` analyzes the image via `@google/genai` and `gemini-2.5-flash`.
    3. Document is validated with `is_valid_document: true` and confidence score >= 0.70.
    4. Small green badge displays: `✓ Verified Delivery Receipt (DR-XXXX-XXXX) • XX% AI Confidence`.
    5. Form fields `invoice_dr_number` and `store_branch` are auto-populated behind the scenes for zero-typing UX.
  * **Edge Case**: Verify handwritten or stamped DR numbers are extracted accurately. Clicking "Edit" allows manual adjustments.

- [ ] **TC-AI-OCR-02 (Invalid Non-Paperwork Photo Rejection & Card Shake Animation)**
  * **Location**: Public Intake Form -> Section 2.1 "Official Paperwork (DR / Invoice / PO)"
  * **Action**: Upload an invalid photo (e.g., person's selfie, empty warehouse floor, food item, or damaged box with no paper document).
  * **Expected Behavior**:
    1. Endpoint rejects with `is_valid_document: false` and `rejection_reason: "Photo does not appear to be an official invoice, DR, or PO."`
    2. Frontend triggers CSS shake animation (`.animate-shake`) on the upload card.
    3. Prominent warning alert is displayed: *"Invalid document photo: Please take a clear picture of the paper delivery receipt or invoice."*
    4. The invalid photo is discarded and not added to paperwork attachments.

- [ ] **TC-AI-OCR-03 (Admin Manual Override in Quick RMA Action Modal)**
  * **Location**: Admin Dashboard -> Click any RMA row -> `QuickRMAActionModal`
  * **Action**: Inspect the "Official Logistics Paperwork & AI Verification" section. Click **"Edit DR# / Branch"**, modify handwritten DR number, and click **"Save Updated Details"**.
  * **Expected Behavior**:
    1. Mutates `public.rma_reports` (`invoice_dr_number` and `store_branch`) via Supabase update.
    2. Real-time state updates without page reload.
    3. Audit trail records update event.

### 10.2 Structured Google Drive Storage Hierarchy Verification
- [ ] **TC-GDRIVE-HIERARCHY-01 (6-Tier Directory Structure & Deferred Upload Verification)**
  * **Location**: Google Workspace Drive Service (`/api/upload-photo`)
  * **Deferred Upload Check**: Snapping or selecting photos in the public reporter must hold images strictly in memory (`URL.createObjectURL`); no network requests are sent to Google Drive and zero folders are created until the report is officially submitted.
  * **6-Tier Path Resolution**:
    1. Root Folder: `Wholesale RMA Reports` (with seamless fallback detection of legacy `Wholesale RMA Records`).
    2. Level 2 Entity Folder:
       - Customer return (`rma_type: 'customer_inbound'`): Named after customer/branch (e.g. `Savemore Market - Taguig`).
       - Supplier RTV (`rma_type: 'supplier_outbound'`): Named after master supplier (e.g. `Liwayway Marketing`).
    3. Level 3 Monthly Folder: `[YYYY-MM]` (e.g. `2026-11`).
    4. Level 4 RMA Subfolder: Dedicated folder named `[RMA_NUMBER]` (e.g. `RMA-20261103-9841`).
    5. Level 5 Category Subfolders:
       - `Proof of Damage/` for damaged merchandise photos.
       - `Invoice/` for official delivery receipts, commercial invoices, or purchase orders.
    6. Level 6 Files: WebP compressed images stored securely inside their respective category subfolder.
  * **Database Persistence**:
    - `rma_reports.photos` array stores public preview URLs for files in `Proof of Damage/`.
    - `rma_reports.paperwork_photos` array stores public preview URLs for files in `Invoice/`.
    - `rma_reports.google_drive_folder_url` stores the direct URL to the `[RMA_NUMBER]` parent folder.

- [ ] **TC-GDRIVE-HIERARCHY-02 (Direct Link to Organized RMA Folder in Admin Modal)**
  * **Location**: `QuickRMAActionModal` -> Ticket Details
  * **Action**: Click the **"Open RMA Drive Folder"** button with amber Folder icon.
  * **Expected Behavior**: Directly opens the specific `[RMA_NUMBER]` folder in Google Drive in a new tab, displaying `Proof of Damage` and `Invoice` neatly organized under the proper Customer/Supplier and Month path.

---

## Section 11: Logistics Segregation — Inbound Customer Returns vs Outbound Supplier Claims (RTV)

### 11.1 Intake Auto-Attribution by Gatekeeper Station
- [ ] **TC-LOG-01 (External Customer QR Intake Auto-Attribution)**
  * **Location**: Public Portal `/intake/returns` (Unlocked via External Customer gatekeeper profile)
  * **Action**: Submit an RMA report with proof photos, customer branch, and SI/DR document number.
  * **Expected Behavior**: 
    1. Report is automatically saved with `rma_type: 'customer_inbound'`.
    2. Zero manual typing or dropdown selection required from the user to select return classification.
    3. Item immediately appears in Tab 2: **Customer RMA Hub (Inbound Logistics)**.

- [ ] **TC-LOG-02 (Internal Warehouse Dock QR Intake Auto-Attribution)**
  * **Location**: Public Portal `/intake/dock` (Unlocked via Internal Warehouse Floor profile)
  * **Action**: Submit a defective warehouse report.
  * **Expected Behavior**:
    1. Report is automatically saved with `rma_type: 'supplier_outbound'`.
    2. Item routes directly to Tab 4: **Supplier RMA Hub (Outbound / RTV)**.

### 11.2 Admin Dashboard Navigation & KPI Metrics Isolation
- [ ] **TC-LOG-03 (Customer RMA Hub Listing & Filter Isolation)**
  * **Location**: Admin Dashboard -> Tab 2 **Customer RMA Hub (Inbound Logistics)**
  * **Action**: Switch to Customer RMA Hub.
  * **Expected Behavior**:
    1. Only reports with `rma_type: 'customer_inbound'` (or legacy unclassified records) are displayed.
    2. Table columns emphasize customer billing: `[ Customer Branch ]`, `[ Invoice / DR # ]`, `[ Defect Reason ]`, and `[ Credit Memo Status ]`.
    3. Warehouse internal supplier defects (`rma_type: 'supplier_outbound'`) are strictly excluded.

- [ ] **TC-LOG-04 (Supplier RMA Hub Listing & Filter Isolation)**
  * **Location**: Admin Dashboard -> Tab 4 **Supplier RMA Hub (Outbound / RTV)**
  * **Action**: Switch to Supplier Claims Tab.
  * **Expected Behavior**:
    1. Combines `rma_type: 'supplier_outbound'` warehouse returns and all items triaged with `Return to Vendor (RTV)`.
    2. Table columns emphasize vendor recovery: `[ Master Supplier ]`, `[ Warehouse Bin ]`, `[ Batch / Lot # ]`, and `[ Debit Claim Status ]`.
    3. Standard customer returns pending credit memo are strictly excluded.

- [ ] **TC-LOG-05 (QuickRMAActionModal Type Reclassification Toggle)**
  * **Location**: Inside `QuickRMAActionModal`
  * **Action**: Click the segmented switcher `[ 📥 Customer Return (Inbound) ]` / `[ 📤 Supplier Claim (Outbound / RTV) ]` to reclassify an item.
  * **Expected Behavior**:
    1. The badge updates instantly in optimistic UI.
    2. Modal triggers `catalogService.updateRMAType` which mutates `public.rma_reports.rma_type` in Supabase.
    3. The item moves between Customer RMA Hub and Supplier RMA Hub without requiring a hard browser refresh.
    4. Audit trail records `RMA_TYPE_RECLASSIFIED`.

### 11.3 Independent Inbound vs. Outbound Excel (`.xlsx`) Exports
- [ ] **TC-LOG-06 (Customer Inbound RMA `.xlsx` Export)**
  * **Location**: Customer RMA Hub -> Click **"Export Inbound (.xlsx)"**
  * **Expected Behavior**:
    1. File downloads as `Pingcon_Customer_Inbound_RMAs [Date].xlsx` (prefixed with `TEST_` in Test Mode).
    2. Columns include: `Store Branch`, `Reporter Name`, `Reporter Contact`, `Sales Invoice (SI) #`, `Delivery Receipt (DR) #`, `Purchase Order (PO) #`, `Customer AE`, and `Credit Memo #`.

- [ ] **TC-LOG-07 (Supplier Outbound Claims `.xlsx` Export)**
  * **Location**: Supplier RMA Hub -> Click **"Export Supplier Claims (.xlsx)"**
  * **Expected Behavior**:
    1. File downloads as `Pingcon_Supplier_Outbound_Claims [Date].xlsx` (prefixed with `TEST_` in Test Mode).
    2. Columns include: `Master Supplier`, `Warehouse Bin / Location`, `Batch / Lot #`, `Expiry Date`, `Net Purchase Price`, `Total Debit Value`, and `Purchase Order (PO) #`.

---

## Section 12: Multi-Item Manifest Operations & Asynchronous Polling

### 12.1 Quick Processing Modal Asynchronous Sync Polling
- [ ] **TC-MAN-01 (Async Polling on Box Sticker Quick Actions)**
  * **Location**: Public Portal -> Return Submission Success -> Print Box Sticker QR Code -> Scan with mobile device or navigate to `/admin?rma=RMA-XXXX`
  * **Action**: Immediately open the Quick RMA Action Modal right after a return is submitted.
  * **Expected Behavior**:
    1. If the Supabase write or network replication is still syncing (e.g. background Google Drive photo uploads), modal does NOT immediately display a red "Return Record Not Found" error.
    2. Displays a clean loading state with spinning loader and attempt counter: *"Finalizing return submission sync... Attempt X of 12"*.
    3. Retries every 1000ms up to 12 attempts (12-second tolerance window), continuously checking both local in-memory report list and Supabase `rma_reports`.
    4. Upon successful sync resolution, seamlessly renders the ticket details and triage controls without page reload.
    5. If record is still not found after 12 attempts, presents a red error notice with an interactive **"Retry Sync"** button that restarts the 12-attempt polling sequence.

### 12.2 Multi-Item Manifest Handling & Line-Item Triage
- [ ] **TC-MAN-02 (Multi-Item Manifest Line-Item Triage & SKU Assignment)**
  * **Location**: Admin Dashboard -> Customer RMA Hub (Rows List Table)
  * **Action**: Submit a multi-item return manifest containing 2 or more distinct products (e.g., 5x Oishi Snacks, 10x Detergent).
  * **Expected Behavior in Customer RMA Hub**:
    1. Parent row displays `📦 Manifest (2)` badge and expandable chevron; parent row does NOT display a generic "Assign SKU" button.
    2. Clicking the manifest badge or row expander reveals a dedicated sub-table drawer displaying each distinct child line item with its own photo thumbnail, name, barcode, quantity, defect reason, and SKU status.
    3. Each child line item features an independent **"Assign SKU"** button that opens `ProductEditModal` pre-populated with that child's exact barcode and product name (strictly NEVER pre-populating with "Batch Return Manifest").
    4. Once an official SKU is assigned, the badge turns green and a "+ Credit Memo" action button is enabled for that specific child line item to issue a credit memo pre-populated with that child's SKU and quantity.
    5. Warehouse location tags (e.g. 📍 RACK-A-01) and saved triage dispositions are displayed directly in the drawer beside each item's quantity.
  * **Expected Behavior in Quick RMA Processing Modal**:
    1. Opening the quick triage modal for a multi-item manifest displays the *"Multi-Item Manifest Triage"* section with individual line items.
    2. Warehouse staff can triage each item independently: select condition grade (A/B/C/D), enter rack/bin location (e.g., `RACK-A-01`), and choose physical disposition (Restock, Scrap/Dispose, RTV, Buffer Swap) per line item.
    3. Clicking **"Save Manifest Triage"** updates all child records in `rma_items`, updates parent report items array in `rma_reports`, logs audit trail, and shows success toast.

### 12.3 Multi-Item Buffer Stock Replacement Dispatch Slip
- [ ] **TC-MAN-03 (Multi-Item Buffer Slip Print Breakdown)**
  * **Location**: Customer RMA Hub or Quick Processing Modal -> Dispatch 1-to-1 Buffer Stock Replacement -> `BufferExchangeSlipModal`
  * **Action**: Open Buffer Replacement Dispatch Slip for a multi-item return manifest.
  * **Expected Behavior**:
    1. The printable slip renders each distinct product as an individual line in the replacement merchandise table (e.g., Row 1: 5 pc Oishi Snacks, Row 2: 10 pc Detergent), displaying individual SKU/barcode, unit name, defect reason, and replacement quantity.
    2. Strictly does NOT collapse all items into a single generic row of "Batch Return Manifest".
    3. Displays a summary footer row showing total replacement units across all manifest items.
    4. Official dispatch signatures (Driver, Warehouse Dispatcher, Receiving Store) and Gate Pass voucher number remain fully formatted for print/PDF export.

- [ ] **TC-MAN-04 (Manifest Drawer Exact SKU Item Targeting & Responsive Layout)**
  * **Location**: Customer RMA Hub -> Expand Manifest Drawer Table
  * **Action**: Click "Assign SKU" or "Edit SKU" on a specific child line item inside a multi-item manifest drawer.
  * **Expected Behavior**:
    1. `ProductEditModal` opens strictly pre-populated with THAT individual child item's barcode, name, and unit price. It never loads sibling item data or the generic "Batch Return Manifest" title.
    2. Saving the product assigns the SKU only to that child item in `rma_items` and updates the parent report's `items` array.
    3. The line item's badge immediately updates from amber "Awaiting SKU" to verified green SKU code.
    4. The drawer table features proportional column widths (#: 40px, Photo: 48px, Barcode: 120px, SKU: 110px, Qty: 80px, Triage: 160px, Actions: 180px) and truncates long product titles with native tooltips, preventing horizontal scroll clipping on desktop screens.

### 12.4 Batch Manifest Split Guard & Double-Compensation Safeguard
- [ ] **TC-MAN-05 (Parent Split Qty Guard for Multi-Item Batches)**
  * **Location**: `QuickRMAActionModal` -> Top Action Bar
  * **Action**: Open Quick RMA Processing modal for a batch manifest (`items.length > 1` or `is_parent: true`).
  * **Expected Behavior**:
    1. The generic parent-level "Split Qty" button is disabled with cursor-not-allowed and tooltip: *"Multi-item manifest: Each product's disposition is triaged individually in the line items below."*
    2. The single parent-level "+ Issue Credit Memo" button is hidden, replaced with an informative banner directing finance staff to issue credit memos per verified child item in the Hub drawer.
    3. The Triage section displays a clear guide: *"💡 Multi-item manifest: Each product's disposition (Restock, Scrap, RTV, Quarantine) is triaged individually in the line items below."*
    4. If a linked Credit Memo has already been issued for this return, opening the Buffer Replacement Slip displays an amber double-compensation alert: *"⚠️ Note: A Finance Credit Memo was already issued for this return. Only dispatch buffer stock if physical replacement is also authorized."* (hidden in print layout).

---

## Section 13: Strict Barcode vs SKU Decoupling & Empty SKU Governance

- [ ] **TC-SKU-01 (Strict Barcode vs SKU Decoupling & Empty SKU Defaulting)**
  * **Location**: Public Portal (`/`), Customer RMA Hub Drawer, Quick RMA Processing Modal, and Product Catalog Edit Modal
  * **Action**:
    1. Scan or type an unregistered custom barcode (e.g. `214124124`) in the public return intake form or batch manifest builder.
    2. Inspect the submitted report and queued manifest items.
    3. Open `QuickRMAActionModal` and inspect line items.
    4. Click "Assign SKU" to open `ProductEditModal`.
    5. Test `ProductAutoSuggest` selection.
  * **Expected Behavior**:
    1. `sku` and `code` never default to the barcode value. If no verified SKU exists, `sku` remains empty/null.
    2. The UI renders an amber badge: `Awaiting SKU` (or `SKU: Awaiting SKU` in Quick Processing line items), strictly preventing raw barcode digits from masquerading as official SKUs.
    3. In `ProductEditModal`, if `product.code === product.barcode`, the SKU input field renders blank for the user to assign, strictly independent of the locked barcode input.
    4. `ProductAutoSuggest` suggestions only populate valid SKUs and never inject barcode values into the SKU field.
    5. `api/_lib/lookupHandler.js` and `catalogService.js` strictly return `code: item.code !== item.barcode ? item.code : null` across all lookup methods.

---

## Section 14: 1-Click Google Identity Lock & Customer RMA Invites (No-OTP Gatekeeper)

- [ ] **TC-INV-01 (Staff-Generated Invite Link with Google Identity Lock)**
  * **Location**: Admin Header -> "🎫 Customer RMA Invites" (`CustomerRMAInvitesModal.jsx`) & Gatekeeper (`GatekeeperPinModal.jsx`)
  * **Action**:
    1. In Admin view, click "🎫 Customer RMA Invites" in the top header.
    2. Input Customer Email: `daniloalvaro031717@gmail.com`, Customer Store / Branch: `Savemore Market Taguig`, Expiry: `24 Hours`.
    3. Click "Generate Invite Link".
    4. Copy the personalized link (`https://rma.pingconmarketing.com/intake?token=inv_...`) or click "Send Link via Email".
    5. Open the link in a fresh incognito browser window.
  * **Expected Behavior**:
    1. The invite record is stored in Supabase with token, `authorized_email: daniloalvaro031717@gmail.com`, and `expires_at` timestamp.
    2. Customer arrives at private portal displaying: *"🔒 Private RMA Portal issued exclusively to daniloalvaro031717@gmail.com"* and live countdown (`23h 59m remaining`).
    3. Clicking "[ 🔵 Continue with Google ]" authenticates via Supabase Google OAuth.
    4. When authenticated with `daniloalvaro031717@gmail.com`, the return intake portal unlocks immediately.
    5. In Section 4 (Reporter Information), Reporter Email is automatically pre-filled and locked as `readOnly` with a green badge: *"Verified Google Identity (daniloalvaro031717@gmail.com)"*.
    6. Store / Branch is automatically pre-filled with `Savemore Market Taguig`.

- [ ] **TC-INV-02 (Anti-Forwarding Protection & Cross-Account Rejection)**
  * **Location**: Gatekeeper (`GatekeeperPinModal.jsx`)
  * **Action**:
    1. Take the invite link issued to `daniloalvaro031717@gmail.com`.
    2. Click "[ 🔵 Continue with Google ]" but sign in with a different Google account (e.g. `anotheruser@gmail.com`).
    3. Test visiting the base portal (`/` or `/intake`) without any token.
    4. In Admin Invites modal, click "Revoke Link" on an active invite and try accessing that link.
  * **Expected Behavior**:
    1. The mismatched Google session is immediately rejected with an unbypassable 403 Forbidden screen: *"Access Denied — Identity Mismatch. This private link was issued exclusively to daniloalvaro031717@gmail.com. You are signed in as anotheruser@gmail.com. Forwarding is prohibited."*
    2. Visiting `/` or `/intake` directly without token displays: *"Pingcon RMA Portal — Authorization Required. Please contact your assigned Pingcon representative to receive your store's personalized return link."*
    3. Accessing a revoked or expired token displays: *"Authorization Revoked"* or *"Authorization Expired"*, blocking all intake submissions.
    4. Public gatekeeper screens strictly display zero internal admin login buttons.

---

## Section 15: Batch RMA Reporting, Real-Time Link Revocation & Live Countdown Timer

- [ ] **TC-BAT-01 (Multi-Item Batch RMA Submission without Schema Cache Error)**
  * **Location**: Public Portal (`/`) -> Manifest Mode
  * **Action**:
    1. Scan or add 2 or more distinct products into the manifest (e.g., `14124` and `12414`).
    2. Attach photos, set Defect Reason, and click "Submit Return Authorization".
    3. Observe network payload and console output.
  * **Expected Behavior**:
    1. Submission completes with status 200 without `Could not find pieces_per_case column` errors.
    2. Parent record is created with `is_parent: true`, `items` JSON array, `total_items: 2`, and `total_quantity: 2`.
    3. In Admin Customer RMA Hub, expanding the batch drawer renders all manifest line items with barcode, SKU, quantity, and photo without showing `(0 Items)`.

- [ ] **TC-CAT-02 (Catalog Product SKU Creation & Pack Size Resilience)**
  * **Location**: Admin Portal -> Saved Products Tab / Assign SKU Modal (`ProductEditModal.jsx`)
  * **Action**:
    1. Click "Add Product" or click "Assign SKU" from an uncatalogued return item.
    2. Fill in SKU Code (e.g. `SS1742P`), Product Name, Prices, and Pieces per Case (`24`).
    3. Click "Save Product".
  * **Expected Behavior**:
    1. Product saves with HTTP 200 without throwing `column products.pieces_per_case does not exist`.
    2. Pack size is safely preserved and decoded into `pieces_per_case: 24` across UI views.

- [ ] **TC-INV-03 (Unbypassable Real-Time Revoke and Delete Watchdog)**
  * **Location**: Admin Portal -> Generate RMA Invites Modal (`CustomerRMAInvitesModal.jsx`) & Public Portal (`App.jsx`)
  * **Action**:
    1. Authenticate an invite link in a browser tab.
    2. In another tab or admin browser, open "Generate RMA Invites" and click **Revoke** or **Delete** on that invite.
    3. Observe the user's portal tab.
    4. Attempt to submit an RMA report under the revoked/deleted session.
  * **Expected Behavior**:
    1. Within 4 seconds (via background poll or Supabase Realtime channel), the portal detects the revoked/deleted state.
    2. `rma_portal_gate_session` is immediately deleted from `localStorage`.
    3. Active session state is wiped and the portal immediately locks with the dedicated 403 Forbidden screen (*"Authorization Revoked"* or *"Authorization Unavailable"*).
    4. Form submission pre-flight check hard-blocks submission with an error toast.
    5. Zero admin login buttons appear on any gatekeeper error screens.

- [ ] **TC-INV-04 (Live Public Portal Countdown Timer & Instant Expiry Lock)**
  * **Location**: Public Portal (`/`) with active invite session
  * **Action**:
    1. Open an active return link and observe the top navigation bar and intake form header.
    2. Wait for the session duration to reach expiration (or test with a short duration invite).
  * **Expected Behavior**:
    1. Top navigation displays a live ticking countdown badge (`⏱️ Link expires in: 1h 45m 22s`).
    2. Badge color is green when > 30m, amber when < 30m, and pulsing rose when < 5m.
    3. Intake form displays an authorized return identity banner with branch name, verified Google identity, and the live ticking clock.
    4. When countdown reaches 0s, session is automatically terminated and the portal locks with an amber *"Authorization Expired"* screen.

---

## Section 16: 4-Pillar Operational Action Trigger System (Restock, Re-order, RTV, Hold) & Coworker Queues

### 16.0 4-Pillar Operational Action Triggers in Quick Action Modal

- [ ] **TC-PILLAR-10 (Customer Hub 6-Card Stream Isolation & Rejection Gate Pass)**
  * **Location**: Customer RMA Hub -> Quick RMA Action Modal (`QuickRMAActionModal.jsx`)
  * **Action**:
    1. Open any customer inbound ticket.
    2. Verify exactly 6 action cards are rendered: *1. Restock to Shelf*, *2. Move to Supplier RTV*, *3. Scrap / Dispose*, *4. Buffer Stock Swap*, *5. On Hold / Quarantine*, *6. Reject & Return*.
    3. Click *6. Reject & Return*.
    4. Type a customer rejection reason (*"Physical water damage caused in customer store"*).
    5. Click "Save Physical Triage".
    6. Click **[ 🖨️ Print Rejected Return Gate Pass ]**.
  * **Expected Behavior**:
    1. Printable Rejected Return Gate Pass launches in a new window with red border, rejection reason, reference numbers, and courier handover signatures.
    2. Disposition updates to `"8- Rejected / Return to Customer"` and status updates to `"rejected"`.
    3. Staging location is automatically set to `"OUTBOUND-RETURN-TO-STORE"`.
    4. `+ Issue Credit Memo` is permanently disabled with tooltip: *"Claim is Rejected. Credit Memos cannot be issued."*
    5. Item appears in the top workstation queue under **⚫ Rejected Claims**.

- [ ] **TC-PILLAR-11 (Supplier Hub 5-Card Stream Isolation & Free Replacement Routing)**
  * **Location**: Supplier RTV Hub -> Quick RMA Action Modal (`QuickRMAActionModal.jsx`)
  * **Action**:
    1. Open any supplier outbound ticket in Supplier Hub.
    2. Verify exactly 5 action cards are rendered: *1. Pending Vendor Pickup*, *2. Vendor Credit Settled*, *3. Replacement Received*, *4. Vendor Rejected Claim*, *5. Under Vendor Dispute*.
    3. Click *3. Replacement Received*.
    4. Enter bin location: `SHELF-04-A`.
    5. Click "Save Physical Triage".
  * **Expected Behavior**:
    1. Card activates with teal highlight.
    2. `needs_reorder` is automatically set to `false` (cancelling re-orders since vendor replaced goods free).
    3. Item immediately reflects under the **📦 Ready to Restock** queue.
    4. Row displays `[ ✓ Confirm Restocked in WMS ]`.

- [ ] **TC-PILLAR-12 (Explicit Purchasing Replenishment Switch [Re-Order: YES / NO])**
  * **Location**: Quick RMA Action Modal (`QuickRMAActionModal.jsx`)
  * **Action**:
    1. Select *Scrap / Dispose* or *Move to Supplier RTV*.
    2. Observe the **Purchasing Replenishment Switch**.
    3. Click **[ 🚫 NO — Do Not Re-Order ]** and save.
  * **Expected Behavior**:
    1. Switch toggles to grey/slate with indicator *"Write-Off / No Re-Order"*.
    2. Item is saved without triggering Supabase `400 Bad Request` (flag is stored safely inside `ai_document_metadata` and tagged `[REORDER: NO]` in notes).
    3. Item does NOT appear under **🔄 Re-Order Needed**, but instead appears under **🗑️ Scrapped — No Re-Order**.
    4. Table row displays `[ ✓ Confirm Written Off ]` instead of `[ ✓ Confirm Re-Ordered (PO Placed) ]`.

- [ ] **TC-PILLAR-01 (Restock to Inventory Workflow)**
  * **Location**: Admin Portal -> Customer RMA Hub / Supplier Hub -> Quick RMA Action Modal (`QuickRMAActionModal.jsx`)
  * **Action**:
    1. Click "Inspect / Triage" on any received RMA ticket.
    2. Click the **🟢 Restock to Inventory** Action Card.
    3. Verify that the Rack / Bin Location input field is displayed.
    4. Type a valid warehouse location (e.g. `RACK-03-BIN-A`).
    5. Click "Save Physical Triage".
  * **Expected Behavior**:
    1. Card is selected with high-contrast emerald border and checkmark indicator.
    2. Disposition updates to `"2- Restock to Inventory"`.
    3. Status transitions to `"under_inspection"`.
    4. Audit log records: `Restock to Inventory staged by [Inspector Name]`.
    5. The item immediately reflects in the top filter strip under **🟢 Ready to Restock**.

- [ ] **TC-PILLAR-02 (Supplier Re-Order / Scrap Workflow)**
  * **Location**: Admin Portal -> Quick RMA Action Modal (`QuickRMAActionModal.jsx`)
  * **Action**:
    1. Click the **🔴 Supplier Re-Order / Scrap** Action Card.
    2. Observe the warehouse rack/bin field.
    3. Click "Save Physical Triage".
  * **Expected Behavior**:
    1. Card is selected with rose border and alert indicator.
    2. Warehouse rack/bin is automatically locked and set to `"SCRAP-BIN"`.
    3. A clear operational notice appears explaining that total loss goods are flagged for replacement re-ordering.
    4. Disposition updates to `"5- Scrap / Dispose"`.
    5. Status updates to `"under_inspection"` (or preserves `"scrapped"`).
    6. Audit log records: `Supplier Re-order / Scrap staged by [Inspector Name]`.
    7. The item immediately reflects under the **🔴 Re-order Needed** queue.

- [ ] **TC-PILLAR-03 (Vendor Recovery / Outbound RTV Workflow)**
  * **Location**: Admin Portal -> Quick RMA Action Modal (`QuickRMAActionModal.jsx`)
  * **Action**:
    1. Click the **🟣 Vendor Recovery / RTV** Action Card.
    2. Click "Save Physical Triage".
  * **Expected Behavior**:
    1. Card is selected with purple border and truck icon.
    2. Disposition updates to `"3- Return to Vendor (RTV)"`.
    3. Status updates to `"vendor_claimed"`.
    4. Audit log records: `Vendor Recovery / RTV triage confirmed by [Inspector Name]`.
    5. If in Customer Hub (`customer_inbound`), a prominent button appears offering to transfer the item to the Outbound Supplier Hub (`rma_type: 'supplier_outbound'`).
    6. In Supplier Hub, the item is unlocked for `[ + Debit Claim ]`.
    7. The item appears in the top filter strip under **🟣 Vendor RTV**.

- [ ] **TC-PILLAR-04 (Hold / Quarantine Action Card & Mandatory Hold Reason Guard)**
  * **Location**: Admin Portal -> Quick RMA Action Modal (`QuickRMAActionModal.jsx`)
  * **Action**:
    1. Click the **🟡 Hold / Quarantine** Action Card.
    2. Leave the "Mandatory Hold / Quarantine Reason" textarea completely blank.
    3. Click "Save Physical Triage".
  * **Expected Behavior**:
    1. Form submission is blocked with an error banner: *"Please enter a mandatory hold note / reason before placing this item on Hold / Quarantine."*
    2. Type a reason: *"Suspected batch defect from factory — pending QC audit"*.
    3. Click "Save Physical Triage".
    4. Disposition updates to `"4- Quarantine"` and status updates to `"quarantine"`.
    5. Audit log records: `Placed on Hold / Quarantine by [Inspector Name]: Suspected batch defect...`.
    6. The item appears under the **🟡 On Hold** filter chip.

- [ ] **TC-PILLAR-05 (Strict Financial Claims Safety Guard on Held Items)**
  * **Location**: Admin Portal -> Quick Action Modal, Customer Hub Table, and Supplier Hub Table
  * **Action**:
    1. View an RMA item that is on Hold (`disposition: '4- Quarantine'` or `status: 'quarantine'`).
    2. In `QuickRMAActionModal.jsx`, observe the `+ Issue Credit Memo`, `Buffer Stock Replacement Slip`, and `+ Debit Claim` buttons.
    3. In `App.jsx` and `SupplierClaimsTab.jsx`, observe the `+ Credit Memo` and `+ Debit Claim` action buttons.
  * **Expected Behavior**:
    1. In Quick Action Modal, all financial action buttons are completely disabled (grayed out with lock icon).
    2. Tooltip / Title displays: *"Item is on Hold / Quarantine. Resolve hold before issuing financial claims."*
    3. In Customer Hub table, `+ Credit Memo` is disabled and labeled `"Locked (On Hold)"`.
    4. In Supplier Hub table, `+ Debit Claim` (both per-row and batch buttons) is disabled with lock tooltip.
    5. Attempting to click triggers a warning alert blocking financial claims until hold is resolved.

- [ ] **TC-PILLAR-06 (Release Hold Re-Triage Workflow)**
  * **Location**: Admin Portal -> Customer Hub Table, Supplier Hub Table, or Quick Action Modal
  * **Action**:
    1. Locate an item on hold with a `[ 🔓 Release Hold ]` button.
    2. Click `[ 🔓 Release Hold ]`.
  * **Expected Behavior**:
    1. A confirmation prompt asks the user to release the hold and choose a new operational path (Restock, Vendor RTV, or Scrap).
    2. Upon release, `disposition` is reset from `"4- Quarantine"`, status returns to active triage (`under_inspection`), and financial buttons are unlocked.
    3. Audit trail logs: `Hold released by [Actor Name]`.

- [ ] **TC-PILLAR-07 (Top Queue Filter Strip & Active Badges)**
  * **Location**: Customer RMA Hub (`App.jsx`) & Supplier Claims Tab (`SupplierClaimsTab.jsx`)
  * **Action**:
    1. Observe the filter chips above the search bar: `[ All ]` | `[ 🟢 Ready to Restock (count) ]` | `[ 🟣 Vendor RTV (count) ]` | `[ 🔴 Re-order Needed (count) ]` | `[ 🟡 On Hold (count) ]`.
    2. Click on each filter chip one by one.
  * **Expected Behavior**:
    1. The badge counts accurately calculate the number of items in each queue.
    2. Clicking a chip filters the table to only show items belonging to that operational pillar.
    3. Batch manifests are intelligently unpacked so line items with different dispositions are correctly surfaced.
    4. A "Reset" button appears to return to the full unsegmented table view.

- [ ] **TC-PILLAR-08 (1-Click WMS and Re-order Row Actions)**
  * **Location**: Customer Hub Table / Batch Drawer & Supplier Hub Table
  * **Action**:
    1. On an item in the Restock queue, click `[ ✓ Restocked in WMS ]`.
    2. On an item in the Re-order queue, click `[ ✓ PO Placed ]`.
  * **Expected Behavior**:
    1. `[ ✓ Restocked in WMS ]` immediately updates the item status to `"6- Restocked"`, saves the rack location, and appends `ERP Restock confirmed by [User]` to the audit log.
    2. `[ ✓ PO Placed ]` immediately updates the item status to `"7- Scrapped / Disposed"` and appends `Supplier Re-order confirmed by [User]` to the audit log.
    3. The completed items disappear from the pending coworker queues, preventing double-processing.

- [ ] **TC-PILLAR-09 (Coworker Inventory REST API Queues & Manifest Unpacking)**
  * **Location**: Partner Integration API (`/docs`, `/api/v1/rma`)
  * **Action**:
    1. Send `GET /api/v1/rma?queue=restock` with valid API key.
    2. Send `GET /api/v1/rma?queue=reorder` with valid API key.
    3. Send `GET /api/v1/rma?queue=rtv_debit` with valid API key.
    4. Send `GET /api/v1/rma?queue=quarantine` with valid API key.
    5. Send `PATCH /api/v1/rma/{id}` with `{"status": "restocked", "warehouse_location": "RACK-03-BIN-A"}`.
  * **Expected Behavior**:
    1. All 4 queue queries return HTTP 200 with JSON payload containing only items matching that operational state.
    2. Parent manifest containers are unpacked into individual child line items, preventing double counting.
    3. Once patched to `restocked` or `scrapped`, the item is excluded from subsequent pending queue queries.

---

## Section 17: Video Audit 9 Bug Fixes, UI Simplification & Constraint Safety

### 17.0 PostgreSQL Check Constraint & Status Enum Protection
- [ ] **TC-BUGFIX-01 (Zero 400 Bad Request on Status Mutation)**
  * **Location**: Customer Hub, Supplier Hub, Quick Action Modal (`QuickRMAActionModal.jsx`), Catalog Service (`confirmCoworkerQueueAction`), and REST API (`PATCH /api/v1/rma/:id`)
  * **Action**:
    1. Click `[ ✓ Restocked in WMS ]` on a restock candidate.
    2. Click `[ ✓ PO Placed ]` on a re-order candidate.
    3. Click `[ ✓ Written Off ]` on a scrap item.
    4. Send `PATCH /api/v1/rma/{id}` with `{"status": "restocked"}` or `{"status": "scrapped"}`.
  * **Expected Behavior**:
    1. ZERO PostgreSQL `400 Bad Request` or `rma_reports_status_check` errors in browser console or Supabase logs.
    2. Database column `status` is safely stored as `'resolved'`.
    3. Operational outcome is recorded in `ai_document_metadata.workflow_resolution = 'restocked' | 'reordered' | 'scrapped_no_reorder'`.
    4. UI badge reflects lifecycle stage: `6- Restocked` (emerald), `7- Re-Ordered (PO Placed)` (emerald/amber), or `7- Scrapped / Written Off` (slate/rose).

### 17.1 UI Streamlining: Elimination of Duplicate Filter Rows & Stray Characters
- [ ] **TC-BUGFIX-02 (Single Dark Navy Workstation Bar with 3 Scoped Buttons)**
  * **Location**: Customer RMA Hub (`src/App.jsx`) and Supplier RTV Hub (`src/components/SupplierClaimsTab.jsx`)
  * **Action**: Observe the top workstation toolbar in both tabs.
  * **Expected Behavior**:
    1. The redundant secondary row of 6 pill filter buttons is completely removed from both tabs.
    2. The top dark navy bar contains exactly 3 operational workstation buttons:
       - `[ 📦 Ready to Restock (N) ]`
       - `[ 🔄 Supplier Re-Order (N) ]`
       - `[ 🚫 No Re-Order / Write-Off (N) ]`
       - `[ ✕ Clear Queue Filter ]` (appears dynamically when any queue filter is active).
    3. When a filter is selected, it highlights with a bold glowing border and filtering the table beneath it.

- [ ] **TC-BUGFIX-03 (Strict Hub Scope for Button Counts)**
  * **Location**: Customer RMA Hub vs. Supplier RTV Hub
  * **Action**: Note the counts on the 3 dark navy buttons in Customer Hub, then switch to Supplier RTV Hub and observe the counts.
  * **Expected Behavior**:
    1. In Customer Hub, counts calculate ONLY customer inbound items (`rma_type: 'customer_inbound'`).
    2. In Supplier Hub, counts calculate ONLY supplier outbound items (`rma_type: 'supplier_outbound'`).
    3. No cross-stream count leakage occurs.

- [ ] **TC-BUGFIX-04 (Zero Stray Dollar Signs in Headers & Tabs)**
  * **Location**: Supplier Claims Tab (`SupplierClaimsTab.jsx`)
  * **Action**: Inspect all tab headers, table headers, and badges.
  * **Expected Behavior**:
    1. Header reads cleanly: `All Returns (N)` (e.g. `All Returns (4)`).
    2. No literal `$4` or `${queueCounts.all}` artifacts appear.

### 17.2 RMA Stream Isolation & Clean Notes / Explanations
- [ ] **TC-BUGFIX-05 (Strict RMA Type Isolation Under Active Filter)**
  * **Location**: Customer RMA Hub (`src/App.jsx`)
  * **Action**: Click `[ 🔄 Supplier Re-Order ]` or `[ 🚫 No Re-Order / Write-Off ]` in Customer Hub.
  * **Expected Behavior**:
    1. Table filters to customer returns flagged for re-order or write-off.
    2. ZERO supplier outbound items (`rma_type: 'supplier_outbound'`) appear in Customer Hub.
    3. Strict filter guard `if (item.rma_type === 'supplier_outbound') return false;` guarantees complete isolation.

- [ ] **TC-BUGFIX-06 (Clean Notes & Stripping of Raw Bracket Tags)**
  * **Location**: Customer Hub Table, Supplier Hub Table, and "Read Whole Explanation" Modal
  * **Action**: Open an RMA ticket that previously had `[REORDER: NO]`, `[HOLD REASON: ...]`, or `[REJECTED: ...]`.
  * **Expected Behavior**:
    1. The bracket tags are cleanly stripped by `cleanExplanationText()`.
    2. Table and card note previews display clean human text without ugly brackets.
    3. The full explanation modal (`viewingExplanationModal`) renders readable text with zero bracket junk.
    4. Saving triage stores `needs_reorder: boolean` inside `ai_document_metadata` instead of prepending bracket strings to `notes`.

### 17.3 Stream-Specific Triage Cards & Rejection Boundaries
- [ ] **TC-BUGFIX-07 (Supplier Card #4 vs Customer Card #6 Boundaries)**
  * **Location**: Quick RMA Action Modal (`QuickRMAActionModal.jsx`)
  * **Action**:
    1. Open an RMA in Supplier RTV stream. Select Card #4 (`5 - Claim Rejected by Vendor`).
    2. Open an RMA in Customer stream. Select Card #6 (`8- Rejected / Return to Customer`).
  * **Expected Behavior**:
    1. In Supplier Stream (Card #4): The red Customer Rejection Box (`CUSTOMER REJECTION REASON *`) is **NEVER SHOWN**. Instead, the Purchasing Replenishment Switch (`[ 🔄 Re-Order: YES ]` vs `[ 🚫 Re-Order: NO ]`) is displayed, and the rack location defaults to `SCRAP-BIN`.
    2. In Customer Stream (Card #6): The red Customer Rejection Box (`CUSTOMER REJECTION REASON *`, Store Gate Pass, AE Alert) is displayed properly.

- [ ] **TC-BUGFIX-08 (Clean Layer Icon & Header Prefix)**
  * **Location**: Quick RMA Action Modal (`QuickRMAActionModal.jsx`)
  * **Action**: Inspect the section header above the operational action cards.
  * **Expected Behavior**:
    1. Corrupted `??` character is replaced with `<Layers className="w-3.5 h-3.5" />`.
    2. Text reads: `Supplier RTV Physical Actions (5 Cards)` or `Customer RMA Physical Actions (6 Cards)`.

- [ ] **TC-BUGFIX-09 (Stream Switch Default Disposition & Status Sync)**
  * **Location**: Quick RMA Action Modal -> Stream Toggle (`customer_inbound` <-> `supplier_outbound`)
  * **Action**: Switch an item from Supplier Outbound to Customer Inbound.
  * **Expected Behavior**:
    1. `disposition` immediately updates to `'2- Restock to Inventory'`.
    2. `status` immediately updates to `'under_inspection'`.
    3. Triage can be completed without manual resetting.

- [ ] **TC-BUGFIX-10 (No Re-Order / Write-Off Filter Coverage)**
  * **Location**: Dark Navy Bar -> `[ 🚫 No Re-Order / Write-Off ]`
  * **Action**:
    1. In Quick Action Modal, set any loss disposition (Scrap, RTV, Buffer Swap, Vendor Rejected) and toggle `Re-Order: NO`. Save triage.
    2. In the hub, click `[ 🚫 No Re-Order / Write-Off ]`.
  * **Expected Behavior**:
    1. The item appears in the `No Re-Order / Write-Off` filtered view.
    2. Coworkers can audit the write-off and click `[ ✓ Written Off ]` to resolve it.

---

## Phase 18: Enterprise Upgrade (Zero Stock Photos, Standard Locations, Excel CSV Formatting, Test Sandbox Hub, Archive & 30-Day Trash Vault)

- [ ] **TC-ENT-01 (Zero Fake Stock Photos & Real Photo Fallback)**
  * **Location**: Public Portal (`/`) -> "Report Item for Return"
  * **Action**:
    1. Submit an RMA return without attaching any photos.
    2. Verify in Customer Hub and database that `photos` is strictly `[]` (empty array), never an Unsplash stock image.
    3. Submit another RMA return with 1 photo attached. Disconnect Google Drive upload or simulate failure.
    * **Expected Behavior**:
      1. Photo is converted to base64 fallback and saved to database without error.
      2. Lightbox displays the real uploaded photo. Legacy Unsplash URLs are filtered out by `getRealPhotos`.

- [ ] **TC-ENT-02 (Standardized Warehouse Locations & Admin Editor Modal)**
  * **Location**: Quick RMA Action Modal & Settings Tab
  * **Action**:
    1. Click `[ ⚙️ Manage Locations ]` in `QuickRMAActionModal` or Settings Tab.
    2. Add custom location `Aisle 4 Bin 12` or rename an existing location.
    3. Open triage for any return.
  * **Expected Behavior**:
    1. The Warehouse Location dropdown `<select>` immediately reflects the new location without page reload.
    2. Selecting an action card auto-fills standard locations (`Good Stock Area`, `Supplier Return Area (RTV)`, `Disposal / Scrap Area`, `Hold / Inspection Area`, `Customer Return Area`).
    3. Legacy messy strings (`DOCK`, `RTV-DOCK`, `SCRAP-BIN`) are normalized by `normalizeWarehouseLocation`.

- [ ] **TC-ENT-03 (CSV / Excel Export Formula Text Wrapping & Clean Dates)**
  * **Location**: Customer Hub & Supplier Hub -> `[ 📥 Export CSV ]`
  * **Action**:
    1. Export CSV reports from Customer RMA Hub and Supplier RTV Hub.
    2. Open in Microsoft Excel or Google Sheets.
  * **Expected Behavior**:
    1. Barcodes, SKUs, RMA numbers, contact numbers, and invoice numbers render with `="value"` escaping and NEVER display in scientific notation (`8.02E+12`).
    2. Dates render cleanly as `YYYY-MM-DD` without `T00:00:00.000Z` or `#######` column overflows.
    3. Warehouse locations display standardized plain-English names.

- [ ] **TC-ENT-04 (Split Tickets in Supplier RTV Hub with Coworker Action Buttons)**
  * **Location**: Supplier Hub (RTV Claims)
  * **Action**:
    1. Split a supplier return ticket into Part 1 (Restock) and Part 2 (Scrap).
  * **Expected Behavior**:
    1. Both split tickets remain visible in Supplier RTV Hub.
    2. Part 1 displays teal badge `📦 Restock to Shelf` and `[ ✓ Confirm Restocked in WMS ]` button (never `+ Debit Claim`).
    3. Part 2 displays `[ ✓ Confirm Re-Ordered (PO Placed) ]` / `[ ✓ Confirm Written Off ]` (never `+ Debit Claim`).
    4. Neither item can be selected for batch debit claim vouchers.

- [ ] **TC-ENT-05 (Missing Barcode Intake Lock & Badge)**
  * **Location**: Public Portal (`/`) & Hub Tables
  * **Action**:
    1. In Return Intake, click `🏷️ Missing Barcode / Unlabeled Item? Click here to report`.
  * **Expected Behavior**:
    1. A provisional tracking barcode `UNLABELED-YYYYMMDD-XXXX` is generated.
    2. The barcode input is locked (`readOnly`) with amber styling.
    3. In Customer and Supplier Hubs, amber `🏷️ Missing Barcode` badge is prominently displayed.

- [ ] **TC-ENT-06 (Dedicated Test Mode Sandbox & Shared Coworker API)**
  * **Location**: Admin Portal -> `🧪 Test Mode Sandbox`
  * **Action**:
    1. Toggle Test Mode ON from the Public Portal or Settings.
    2. Submit an RMA return.
    3. Navigate to Admin Portal -> `🧪 Test Mode Sandbox`.
  * **Expected Behavior**:
    1. The return is tagged with `is_test: true` and isolated strictly to `🧪 Test Mode Sandbox`.
    2. Live Customer Hub, Supplier Hub, and Credit Memos lists do NOT show the test record.
    3. Coworkers calling `GET /api/v1/rma?test_mode=true` receive only test records.
    4. Clicking `[ 🧹 Clear Sandbox Test Records ]` purges only test records, keeping live records completely intact.

- [ ] **TC-ENT-07 (Enterprise Archive Vault & 30-Day Trash Bin — Bulk Empty Trash & Delete Forever Modal)**
  * **Location**: Hubs -> Row Action `[ 🗄️ Archive ]` & `[ 🗑️ Trash ]`, and Tab `🗄️ Archive & Trash`
  * **Action**:
    1. Click `[ 🗄️ Archive ]` on an RMA report.
    2. Click `[ 🗑️ Trash ]` on another RMA report -> confirm "Move to Trash (30-Day Recovery)?".
    3. Open `🗄️ Archive & Trash` tab.
    4. Click `[ 🔥 Delete Forever ]` on a single trashed item -> verify styled `DeleteConfirmationModal` opens (NO browser `window.confirm` alert) with scope badge (`🟢 Live Production` or `🧪 Test Mode Sandbox`), permanent-destruction warning, and `Deleting Forever...` spinner until Supabase deletion completes.
    5. With multiple trashed items (e.g., 32 items), click `[ 🔥 Empty Live Trash (32) ]` or `[ 🔥 Empty Test Trash (32) ]` -> verify styled `DeleteConfirmationModal` opens with scope badge and exact count, stays open with `Purging 32 Record(s)...` spinner until the batched Supabase `DELETE` completes, and refresh the browser (`F5`).
  * **Expected Behavior**:
    1. Trashed and archived records immediately disappear from active hubs (<100ms).
    2. In `Archive Vault` view, the archived item is listed with `[ ↩️ Restore ]` button.
    3. In `30-Day Trash Bin` view, the countdown badge shows `⏳ 30 days remaining` with `[ ↩️ Restore ]` and `[ 🔥 Delete Forever ]`.
    4. Restoring any record brings it back to its active hub.
    5. Empty Trash executes a batched bulk hard-delete (chunks of 50, zero N+1 `SELECT *` queries), cleans up Google Drive folders in chunks of 15, reports accurate deleted/failed counts, and stays completely empty after browser reload (`F5`).
    6. Trashed items past 30 days are auto-purged in bulk on system load.

---

## Section 19: Video QA Audit Resolution & Workflow Refinements

### 19.1 Video Audit Fixes & Quality Hardening
- [ ] **TC-V2-01 (Mandatory Damaged Product Photo Guard)**
  * **Location**: Public Portal (`/`) Return Intake Form
  * **Action**:
    1. Scan or type product barcode without uploading any photos.
    2. Attempt to click `[ + Add to Return Manifest ]` or submit the single return report.
  * **Expected Behavior**:
    1. Submission is strictly blocked with warning toast: *"Photo of damaged product is required before submitting return report."*
    2. Photo section badge displays `Damaged Product Photo` with `[ Required * ]` in high-contrast rose styling.
    3. Auto-generated stock images or Unsplash placeholders are NEVER used.
  * **Edge Case**: Multi-item manifests ensure each individual line item possesses at least one valid proof photo before submission.

- [ ] **TC-V2-02 (Test Mode Sandbox Row Actions Integration)**
  * **Location**: Admin Portal -> `🧪 Test Mode Sandbox` (Customer & Supplier Sub-Tabs)
  * **Action**: Inspect the table rows under Sandbox Customer RMAs and Sandbox Supplier RTVs.
  * **Expected Behavior**:
    1. The `Actions` column is fully populated with action controls.
    2. Renders: `[ 📋 Triage ]` (opens Quick Processing modal), `[ 📦 Assign SKU ]` (for unassigned items), `[ 🖨️ ]` (4x6 thermal box label), `[ ↩️ Reset ]` (for resolved records), `[ 🗄️ ]` (Archive to Vault), and `[ 🗑️ ]` (Move to 30-day Trash).
    3. No blank table cells exist.

- [ ] **TC-V2-03 (Supplier Claims Hub Stream-Specific Action Buttons)**
  * **Location**: Admin Portal -> `🚚 Supplier RTV Hub`
  * **Action**: Review rows with disposition `Return to Vendor (RTV)` or `1- Pending Vendor Pickup`.
  * **Expected Behavior**:
    1. Rows display `[ + Debit Claim ]` (or `[ RTV Voucher Active ]` if debit claim note already exists).
    2. The red `[ ✓ Confirm Re-Ordered (PO Placed) ]` button is strictly reserved for items whose disposition is explicitly `Scrap / Dispose` or `5- Scrap / Dispose`.
    3. Restock items display `[ ✓ Confirm Restocked in WMS ]`.

- [ ] **TC-V2-04 (Trash Bin & Archive Vault Instant Optimistic Rendering)**
  * **Location**: Customer Hub, Supplier Hub, or Sandbox -> `[ 🗑️ Trash ]` -> `🗄️ Archive & Trash` Tab
  * **Action**:
    1. Click Trash on any report and confirm "Move to Trash (30-Day Recovery)?".
    2. Immediately switch to `🗄️ Archive & Trash` tab without manually refreshing the page.
  * **Expected Behavior**:
    1. Tab badge instantly updates count (e.g. `Trash Bin — 30-Day Auto-Delete (1)`).
    2. The trashed record is immediately visible in the table.
    3. Clicking `[ ↩️ Restore ]` returns the record to its active hub and updates the UI instantaneously.
    4. Clicking `[ 🔥 Delete Forever ]` permanently deletes the item from database and storage.

- [ ] **TC-V2-05 (Excel `.xlsx` Export Master Supplier Name Resolution)**
  * **Location**: Supplier Claims Hub -> `[ Export Supplier Claims (.xlsx) ]`
  * **Action**: Download and open `Pingcon_Supplier_Outbound_Claims [Date].xlsx` in Excel or Google Sheets.
  * **Expected Behavior**:
    1. The `Master Supplier / Vendor` column displays the resolved vendor (e.g. `Savemore`, `Guy Sing Commercial Corp`, `Marina Sales Inc`, `Landmark Corporation`).
    2. It never displays a blank cell or generic fallback `Pending Assignment` for items whose barcode matches the catalog.

- [ ] **TC-V2-06 (Warehouse Location Dropdown Placeholder Clarity)**
  * **Location**: RMA Quick Processing Modal -> Target Rack/Bin Location
  * **Action**: Select physical action card (Restock, Supplier RTV, Quarantine, or Scrap).
  * **Expected Behavior**:
    1. The location selector placeholder displays `-- Select Warehouse Location --` rather than hardcoded `-- Select Restock Location --` across non-restock actions.

- [ ] **TC-V2-07 (Public Portal Test Mode Banner Responsive Header)**
  * **Location**: Public Portal (`/`) with Test Mode enabled for Super Admin
  * **Action**: Resize window or view on desktop/tablet/mobile screens.
  * **Expected Behavior**:
    1. The Super Admin identity badge and test mode toggle do not squish text into vertical 1-character columns.
    2. Clean 2-row layout with clear distinction between identity status and the stream destination selector (`📥 Customer RMA Hub` vs `📤 Supplier RTV Hub`).

---

## Section 20: Phase 20 — Senior RMA Engineering Audit, SI/DR/PO Document Standardization, and Silent Record Restitution

- [ ] **TC-V3-01 (Standardized SI, DR, PO in Supplier Claims Hub & `.xlsx` Export)**
  * **Location**: `🚚 Supplier RTV Hub` -> Table View & `[ Export Supplier Claims (.xlsx) ]`
  * **Action**:
    1. Inspect table rows in Supplier Claims Hub for commercial document tags (`SI: ...`, `DR: ...`, `PO: ...`).
    2. Click **"Export Supplier Claims (.xlsx)"** and open `Pingcon_Supplier_Outbound_Claims [Date].xlsx` in Excel.
  * **Expected Behavior**:
    1. The single ambiguous `Supplier PO #` column is replaced by three distinct, standardized columns:
       - `Sales Invoice (SI) #` (Supplier original sales invoice)
       - `Delivery Receipt (DR) #` (Supplier delivery receipt)
       - `Purchase Order (PO) #` (Pingcon purchase order placed with vendor)
    2. Document numbers map accurately to their respective fields with zero blanks caused by column conflation.

- [ ] **TC-V3-02 (Standardized SI, DR, PO in Customer RMA Hub Table & Main `.xlsx` Export)**
  * **Location**: `📥 Customer RMA Hub` -> Table Header & `[ Export Excel (.xlsx) ]`
  * **Action**:
    1. Inspect table column header: Displays `Commercial Docs (SI, DR, PO)` clearly.
    2. Click **"Export Excel (.xlsx)"** in Full Audit Log and open `Pingcon_RMA_Reports [Date].xlsx` in Excel.
  * **Expected Behavior**:
    1. Legacy `Invoice / DR #` header is cleanly separated into `Sales Invoice (SI) #`, `Delivery Receipt (DR) #`, and `Purchase Order (PO) #`.
    2. Document numbers format cleanly without scientific notation truncation.

- [ ] **TC-V3-03 (Super Admin Silent Record Restitution & RMA ID Re-creation)**
  * **Location**: `QuickRMAActionModal` -> `[ Edit Details & Documents ]`
  * **Action**:
    1. As Super Admin, open any return record in Triage.
    2. Click **"Edit Details & Documents"**.
    3. Notice the green **🔒 100% Silent Record Restitution Guarantee** banner.
    4. Modify the **RMA Identifier (Ticket ID)** (e.g. change to match a previously deleted record like `RMA-2026-0099-6KKW`).
    5. Modify the **Date Logged (Historical Ingest Timestamp)** to the original historical date.
    6. Click **"Save & Apply Restitution"**.
  * **Expected Behavior**:
    1. The database row updates with the exact specified RMA Number and historical timestamp.
    2. Child manifest records automatically cascade to the new RMA Number.
    3. **Zero email notifications are dispatched** to boss, coworkers, AE, or suppliers.

- [ ] **TC-V3-04 (Promote Test Mode Sandbox Record to Live Production Without Emails)**
  * **Location**: `QuickRMAActionModal` -> `Record Environment & Destination Hub`
  * **Action**:
    1. In Test Mode, submit an intake return (which routes safely to Sandbox with zero live emails).
    2. Open the ticket in `QuickRMAActionModal` -> `[ Edit Details & Documents ]`.
    3. Toggle Environment from **`🧪 Test Mode Sandbox`** to **`🟢 Live Production Hub`**.
    4. Click **"Save & Apply Restitution"**.
  * **Expected Behavior**:
    1. Record immediately leaves the Sandbox and appears in the live `📥 Customer RMA Hub` or `🚚 Supplier RTV Hub`.
    2. `is_test: false` is written to database, and `[TEST_MODE]` tag is purged from notes.
    3. **100% SILENT**: Zero notification emails are sent. Boss and coworkers see the record appearing as if it was there all along.

- [ ] **TC-V3-05 (Coworker API Simulation via Scalar Documentation Site `/docs`)**
  * **Location**: Scalar Documentation Site (`https://rma.pingconmarketing.com/docs`)
  * **Action**:
    1. Open `/docs` and authenticate with coworker test API key `sk_test_wms_restock_simulation_key_2026`.
    2. Select `GET /api/v1/rma` -> Click **"Test Request"** with query param `test_mode=true`.
    3. Select `PATCH /api/v1/rma/{id}` -> Send `{"status": "restocked", "warehouse_location": "Good Stock Area"}`.
  * **Expected Behavior**:
    1. `GET` returns 200 OK with sandbox records isolated from production books.
    2. `PATCH` executes ERP restock lifecycle update cleanly.
    3. Coworkers can verify automated integrations without risk of corrupting live accounting ledgers.

- [ ] **TC-V3-06 (Unlabeled Barcode SKU Assignment Without 400 Bad Request)**
  * **Location**: Public Portal -> `Awaiting SKU` Modal -> Assign ERPLY Catalog Item
  * **Action**: Intake an unlabeled product (`NO-LABEL-2026-...`), open Admin `Awaiting SKU` queue, and assign a catalog product.
  * **Expected Behavior**:
    1. Supabase update checks numeric ID validity before executing `rma_items` lookup.
    2. SKU assignment succeeds with zero HTTP 400 Bad Request errors in browser developer tools console.

---

## Section 21: Video 4 QA Audit Resolution (Driver Handover Proof, Test Sequence Isolation, Mandatory Expiration Date, Restitution Schema Fix)

- [ ] **TC-V4-01 (Driver Delivery Handover QR Widget & Proof Photos Verification)**
  * **Location**: Mobile Device / QR Scanner or `/?rma=[RMA_NUMBER]&action=delivery`
  * **Action**:
    1. As a delivery driver or courier, scan the QR code printed on the RMA Box Label or Return Gate Pass.
    2. The dedicated **Driver Delivery Handover Widget** opens directly without requiring an admin password.
    3. Verify destination counterparty is prominently displayed (e.g. *Deliver Directly to Vendor: Mondelez Philippines* or *Deliver to Pingcon Receiving Dock*).
    4. Attempt to confirm delivery without photos: verify warning appears requiring proof photos.
    5. Attach **Photo 1 (Required)**: Photo of the delivery driver / courier handling the delivery.
    6. Attach **Photo 2 (Required)**: Photo of the delivered items placed on the counterparty / supplier receiving dock counter.
    7. Enter driver name / vehicle plate number and tap the large green **`[ 🚚 Confirm Delivered to Supplier ]`** button.
  * **Expected Behavior**:
    1. System automatically compresses both photos (WebP) and records handover proof in `rma_reports.ai_document_metadata.delivery_handover`.
    2. RMA lifecycle status updates to `vendor_claimed` (for Supplier RTV) or `received_at_dock` (for customer inbound).
    3. Celebration screen displays with handover summary, timestamp, and photo thumbnails.
    4. Admin Portal instantly receives real-time broadcast and displays `🚚 Delivered (Driver Juan)` badge and side-by-side photos in Triage modal.

- [ ] **TC-V4-02 (Strict RMA ID Sequence Isolation: Test Mode Never Consumes Live Ascending Sequence)**
  * **Location**: Test Mode Sandbox vs. Live Production Inbound
  * **Action**:
    1. Turn **Test Mode: ON** in top bar.
    2. Submit 3 test returns sequentially.
    3. Observe the generated RMA numbers: `RMA-TEST-2026-0001-XXXX`, `RMA-TEST-2026-0002-YYYY`, `RMA-TEST-2026-0003-ZZZZ`.
    4. Turn **Test Mode: OFF** (Live Mode).
    5. Submit a live return.
  * **Expected Behavior**:
    1. Test mode RMA numbers ALWAYS have the `RMA-TEST-` prefix.
    2. The live return sequence is **completely unaffected** by the 3 test returns. If the highest live RMA was `0005`, the new live return receives sequence `0006`, NOT `0009`.
    3. Test mode and live mode sequences operate on independent ascending counters and can never collide or share the same RMA ID.

- [ ] **TC-V4-03 (Mandatory Product Expiration Date Across Customer Hub & Supplier RTV)**
  * **Location**: Single Return Intake & Multi-Item Batch Manifest Table
  * **Action**:
    1. Open return report intake on Customer Inbound or Supplier RTV.
    2. Notice the **Product Expiration Date** field is always visible and marked **Required \*** with a badge.
    3. Select a defect reason other than "Expired" (e.g. "Damaged Box / Crushed Packaging").
    4. Leave the Expiration Date blank and click **"Add to Manifest"** or **"Submit Return Report"**.
  * **Expected Behavior**:
    1. Submission is blocked with warning toast: *"Product expiration date is required before adding item to manifest."* / *"Product expiration date is required before submitting return report."*
    2. Selecting a date satisfies validation and allows submission.
    3. Every item in multi-item manifest displays its verified expiration date badge.

- [ ] **TC-V4-04 (Super Admin Silent Restitution Saves Cleanly Without `is_test` Column Error)**
  * **Location**: `QuickRMAActionModal` -> `[ Edit Details & Documents ]`
  * **Action**:
    1. Open any RMA ticket in `QuickRMAActionModal` and click **"Edit Details & Documents"**.
    2. Change the historical timestamp, commercial SI/DR/PO numbers, or toggle between Test Mode Sandbox and Live Production Hub.
    3. Click **"Save & Apply Restitution"**.
  * **Expected Behavior**:
    1. Changes save immediately without throwing `PGRST204: Could not find the 'is_test' column of 'rma_reports' in the schema cache`.
    2. Test/Live mode state is safely preserved inside `ai_document_metadata.is_test` and notes `[TEST_MODE]`.
    3. Dynamic fallback automatically strips non-existent root columns from Postgres update payloads.

---

## Phase 22: Stream-Scoped Expiry Validation, QR Print Hook Safety, Full Test Mode Parity & Standardized Tables

- [ ] **TC-P22-01 (Stream-Scoped Expiration Date Validation — Customer Optional vs Supplier RTV Mandatory)**
  * **Action**:
    1. Log in as Super Admin and switch to the Public Intake Portal (`/`).
    2. Set Stream to **Inbound Customer RMA** (test in both **Live Mode** and **Test Mode**) -> confirm the Expiration Date badge displays **`Optional`**, and submitting a single item or adding items to a manifest without selecting an expiration date succeeds cleanly without blocking.
    3. Switch Stream to **Outbound Supplier RTV** (test in both **Live Mode** and **Test Mode**) -> confirm the Expiration Date badge switches to **`Required *`** (`required={true}`), and clicking **Submit** or **Add to Manifest** without an expiration date displays a validation warning and blocks submission until a date is chosen.
    4. Repeat via an invited External Customer Link vs an Outbound Supplier RTV Invite Link / Internal Warehouse Station.
  * **Expected Behavior**: Expiration Date is strictly optional on inbound customer submissions (`customer_inbound`) and strictly mandatory across both single-item and multi-item manifest submissions for outbound supplier RTVs (`supplier_outbound` / `internal_warehouse`).

- [ ] **TC-P22-02 (QR Sticker & Print Modals — Zero React Hook / Print Crashes)**
  * **Action**:
    1. Open any Customer RMA or Supplier RTV row's **Quick-View Box QR Sticker** (`ReturnQRModal`), click **Print Sticker** (`#rma-qr-box-sticker`), and confirm `printIsolatedElement` renders the clean print iframe without throwing `Minified React error #310` or console errors.
    2. Open **Thermal Box Label** (`ThermalBoxLabelModal`) and **Buffer Exchange Slip** (`BufferExchangeSlipModal`) across closed -> opened -> closed transitions and trigger print preview.
  * **Expected Behavior**: All hooks (`useState`, `useEffect`, `useRef`) execute unconditionally before any early returns across every printable modal, and clicking Print works seamlessly on both Live (`RMA-`) and Sandbox (`RMA-TEST-`) tickets.

- [ ] **TC-P22-03 (Full Super Admin Test Mode Parity Across Customer RMAs, Supplier RTVs & Credit Memos)**
  * **Action**:
    1. Navigate to `/admin` -> **🧪 Test Mode Sandbox** and test each sub-tab:
       - **📥 Sandbox Customer RMAs**: Verify **Full Audit Log** shows Test-only records with Sandbox badge, **Sandbox Customer Matrix (.xlsx)** downloads test-only data with unique report reference numbers, and row actions (QR Sticker, Thermal Print, Triage Quick Action + Add Photo, Assign SKU, Issue/View Credit Memo, Restocked/PO Placed, Reset to Pending, Archive, Trash) operate identically to Live Customer Hub.
       - **🚚 Sandbox Supplier RTVs**: Verify **1-Click Simple RTV Wizard**, **Dual-Copy A4 Pickup Form**, **Generate Debit Claim (`RTV-TEST-` isolated ID)**, **Sandbox Supplier RTV Matrix (.xlsx)**, **Print Selected**, **Archive**, and **Delete** operate identically to Live Supplier RTV without creating Live `RTV-` claims.
       - **💳 Sandbox Credit Memos**: Click **+ Issue Credit Memo** inside Sandbox (`CM-TEST-` auto-generated, Ticket Picker scoped strictly to Sandbox Customer RMAs, `[TEST_MODE]` preserved in `notes` on create/edit), print voucher, and confirm the Live top KPI card and Live `Credit Memos` tab badge counts remain strictly unaffected by test memos.
    2. Click **Clear Sandbox** and confirm all Sandbox RMAs, `CM-TEST-` Credit Memos, and `RTV-TEST-` claims are purged while Live production data remains untouched.
  * **Expected Behavior**: Super Admin Test Mode achieves 100% feature parity with Live Mode while maintaining strict financial/database isolation via `RMA-TEST-`, `CM-TEST-`, `RTV-TEST-`, and `[TEST_MODE]` notes.

- [ ] **TC-P22-04 (Standardized Customer Hub & Supplier RTV Tables + Quick-View QR Column)**
  * **Action**:
    1. Compare **Customer RMA Hub** (Live) column headers, row/card layouts, filter controls, and action toolbars against **🧪 Test Mode Sandbox -> 📥 Sandbox Customer RMAs**.
    2. Compare **Supplier RTV** (Live) column headers, row layouts, manifest drawer (`colSpan=12`), and action toolbars against **🧪 Test Mode Sandbox -> 🚚 Sandbox Supplier RTVs**, specifically verifying the new dedicated **QR** column header and clickable `<QrCode />` button in every row.
    3. Click the `<QrCode />` button in both Live Supplier RTV and Sandbox Supplier RTV rows to verify `ReturnQRModal` opens immediately with the matching QR sticker and Print button.
  * **Expected Behavior**: Both Customer Hubs render via shared `CustomerHubTab`, both Supplier RTV views render via shared `SupplierClaimsTab`, and both Live & Test Supplier RTV tables include a functional **QR** column/button.

---

## Phase 23: Public Portal QR Scanner -> 4-Option Wizard Routing & Strict Live/Test Isolation

- [ ] **TC-P23-01 (Live Mode — Public Portal QR Scanner Opens 4-Option Wizard & Persists Choices)**
  * **Location**: Public Portal (`/`) with **Test Mode: OFF** (`🟢 Live Delivery Mode Active`) or Live Invite Session
  * **Action**:
    1. Submit a return report in **Live Mode** (single item or multi-item batch manifest) to generate a Live RMA QR (`PINGCON-RMA:LIVE:RMA-2026-...`).
    2. Click **"Scan RMA QR"** (`ScannerModal`) and scan the generated Live QR sticker (or enter `PINGCON-RMA:LIVE:<RMA>`, raw `RMA-...`, or `?rma=...` in the scanner's manual/USB input).
    3. Confirm the scanner modal closes cleanly without errors and `SimpleSupplierRtvWizardModal` opens immediately displaying all 4 options:
       - `Return to supplier for Debit Claim` (`supplier_credit`)
       - `Return to supplier for Replacement / Exchange` (`supplier_exchange`)
       - `Throw Away / Dispose (Scrap)` (`scrap`)
       - `Put Back on Good Shelf (Restock)` (`restock_good`)
    4. Execute each option (including **Save Choice Only** and **Driver Is Here — Upload Photos & Print Letter** with 5 pickup photos + `SupplierPickupFormModal`) and verify Supabase saves cleanly with HTTP 200 and updates the Live Hubs.
  * **Expected Behavior**: Scanner stops the camera cleanly, closes, and immediately opens the 4-option wizard without silent failures, HTTP 406 `.maybeSingle()` errors on batch manifests, or HTTP 400 status check-constraint errors.

- [ ] **TC-P23-02 (Test Mode — Public Portal QR Scanner Opens 4-Option Wizard & Preserves Sandbox Isolation)**
  * **Location**: Public Portal (`/`) with **Test Mode: ON** (`🧪 Super Admin Sandbox Active`) or Test Invite Session
  * **Action**:
    1. Submit a return report in **Test Mode** to generate a Test RMA QR (`PINGCON-RMA:TEST:RMA-TEST-...`).
    2. Click **"Scan RMA QR"** (`ScannerModal`) and scan the generated Test QR payload (`PINGCON-RMA:TEST:<RMA-TEST-...>`).
    3. Confirm the scanner closes and `SimpleSupplierRtvWizardModal` opens with the **`🧪 Test Mode`** badge and all 4 options visible.
    4. Save a choice (e.g., `scrap`, `restock_good`, `supplier_credit`, or `supplier_exchange`) and verify the record remains tagged as test (`RMA-TEST-`, `[TEST_MODE]` in `notes`, `ai_document_metadata.is_test === true`) and appears strictly inside **🧪 Test Mode Sandbox** (never in Live Hubs).
  * **Expected Behavior**: All 4 wizard options persist cleanly in Test Mode with zero console/network errors and complete Sandbox isolation.

- [ ] **TC-P23-03 (Cross-Mode QR Security Block & High-Visibility Error Alerts)**
  * **Location**: Public Portal (`/`) `ScannerModal`
  * **Action**:
    1. While in **Live Mode** (`Test Mode: OFF`), open **"Scan RMA QR"** and scan a **Test Mode** QR sticker (`PINGCON-RMA:TEST:RMA-TEST-...`).
    2. Switch to **Test Mode** (`Test Mode: ON`), open **"Scan RMA QR"** and scan a **Live Mode** QR sticker (`PINGCON-RMA:LIVE:RMA-...`).
    3. Scan an unknown/non-existent RMA code (`PINGCON-RMA:TEST:RMA-TEST-2026-9999-XXXX`).
  * **Expected Behavior**:
    1. Cross-mode scans are strictly blocked without opening the 4-option wizard, displaying a high-visibility red **`role="alert"`** banner and error toast explaining the Live vs Test security block.
    2. Unknown RMA codes display a clear visible **"RMA Record Not Found"** warning alert rather than silently closing with no feedback.

---

## Section 23: Phase 23 — Email Expiry Date, Pingcon Email Branding & Genuine `.xlsx` Spreadsheet Exports

- [ ] **TC-P23-01 (RMA Email HTML & Plain-Text Include Expiry Date — Live Mode & Test Mode)**
  * **Location**: Public Portal (`/`) or Super Admin Test Mode Sandbox -> Submit an RMA with a specific `Expiry Date` (e.g., `2026-12-31`).
  * **Action**: Inspect the `/api/send-email` payload (or received email) for both Live Mode and Test Mode submissions (including multi-item batch manifests).
  * **Expected Behavior**:
    1. The `Item Details` card in `html` includes an **Expiry Date** row displaying `2026-12-31` (or per-item expiry dates for multi-item manifests, or `Not specified` if empty).
    2. The plain-text `text` fallback includes `Expiry Date: 2026-12-31` (or per-item dates).

- [ ] **TC-P23-02 (All Outbound Emails Use "Pingcon" Branding with Zero "Wholesale" Wording)**
  * **Location**: Outbound email payloads from `notificationService.js`, `pinRequestService.js`, and `authService.js`.
  * **Action**: Trigger RMA submission, PIN request/approval, and OTP fallback emails in Live Mode and Test Mode.
  * **Expected Behavior**:
    1. `subject`, `html`, `text`, and `fromName` contain `"Pingcon"` branding (e.g. `Pingcon RMA Returns`, `Pingcon RMA Finance Portal`, `Official Pingcon Logistics`).
    2. Zero occurrences of `"wholesale"` (case-insensitive) appear anywhere in any outbound email payload, and no duplicate `"Pingcon Pingcon"` phrasing exists.

- [ ] **TC-P23-03 (All Report, Hub & Credit Memo Exports Download Genuine `.xlsx` in Live Mode & Test Mode)**
  * **Location**:
    - **Customer RMA Hub** -> `Export Inbound (.xlsx)`
    - **Supplier Hub (RTV)** -> `Export Supplier Claims (.xlsx)`
    - **Customer RMA Hub -> `💳 Credit Memos Ledger`** -> `Export Excel (.xlsx)`
    - **Full Audit Log Modal** -> `Export Excel (.xlsx)`
    - **Test Mode Sandbox** -> Sub-tab exports (`Customer`, `Supplier`, `Credit Memos`)
  * **Action**: Click each export button in both Live Mode and Test Mode Sandbox.
  * **Expected Behavior**:
    1. Every downloaded filename ends strictly in `.xlsx` (zero `.csv` downloads anywhere), with `TEST_` or `Sandbox_` prefix in Test Mode.
    2. Every downloaded file is a valid OOXML ZIP archive starting with `PK` (`0x50 0x4B`) containing `xl/worksheets/sheet1.xml`, bold frozen header row, numeric/currency cells for quantities/amounts, and plain-text cells for barcodes/SKUs/RMA# (no `8.02E+12` scientific notation and no raw `="..."` formula strings).

---

## Section 24: Streamlined Portal v2, US Letter B&W Printables, Lifecycle PDF Emails, Overall Matrix (`.xlsx`), & Multi-RMA Consolidation

- [ ] **TC-P24-01 (Deprecated Widget Removal & Streamlined `QuickRMAActionModal`)**
  * **Location**: `QuickRMAActionModal`, `CustomerHubTab`, `SupplierClaimsTab`
  * **Expected Behavior**: Zero instances of `Driver QR Widget`, `Print 4x6" Label`, `Buffer Stock Replacement`, `Vendor RTV Gate Pass`, `Rejected Return Gate Pass`, `Condition Grade`, `Automated Lifecycle Stage`, `Hold / Quarantine`, `5 Supplier RTV Cards`, or `6 Customer RMA Cards`. Strictly exposes Stream Switcher, 4-Choice Outcome Banner, `Split Qty`, `Edit Details & Documents`, `+ Issue Credit Memo`, and `RMA Audit Trail`.

- [ ] **TC-P24-02 (Case-Insensitive ERPLY Auto-Suggest & Unified Field Preservation)**
  * **Location**: `ProductAutoSuggest` across Assign SKU, Edit Product, & Quick Details Edit
  * **Expected Behavior**: Lowercase SKU (`ss1319p`) or item name (`Magnolia`) queries Supabase + Laravel `erply_products` (`[trimmed, capitalized, uppercase, lowercase]` + `?code=`), preserving `supplierName`/`supplier_name`, prices, units, and pieces/case while locking existing barcodes on SKU assignment.

- [ ] **TC-P24-03 (Unambiguous `(YYYY-MM-DD)` / `(YYYY-MM-DD HH:mm)` Dates & `mgan@pingconmarketing.com` Sandbox Routing)**
  * **Location**: All tables, filter labels, ISO readouts, US Letter printables, `.xlsx` Matrix headers, and `/api/send-email` Test Mode payloads.
  * **Expected Behavior**: All dates render in Asia/Manila `YYYY-MM-DD` / `YYYY-MM-DD HH:mm`; Test Mode emails route strictly to the configured Sandbox email (default `mgan@pingconmarketing.com`, editable in Settings) with `[TEST] ` as the very first word of the subject line (`[TEST_MODE]` metadata) and zero live vendor/customer leaks.

- [ ] **TC-P24-04 (4 Lifecycle Emails w/ All 5 Pickup Photos & Official PDF Form Attachments)**
  * **Location**: `SimpleSupplierRtvWizardModal` + `notificationService.js`
  * **Expected Behavior**:
    1. `scrapped` -> `[RMA Scrapped]` with `Re-Order Requested?`.
    2. `restocked` -> `[RMA Restocked]`.
    3. `pickup_debit_claim` -> `[Driver Picked Up - Debit Claim]` to internal + supplier `To`/`CC`, embedding all **5/5 pickup photos** (`driver_license_front`, `driver_license_back`, `truck_plate`, `driver_handover`, `pickup_items`) and attaching **`Debit-Claim-Form-*.pdf`** (`%PDF-1.4`).
    4. `pickup_replacement` -> `[Driver Picked Up - Replacement]` with all 5 pickup photos and **`Replacement-Form-*.pdf`** (`%PDF-1.4`).

- [ ] **TC-P24-05 (Overall RMA Matrix `.xlsx` Export)**
  * **Location**: Admin Hubs -> `Overall RMA Matrix (.xlsx)` / `Sandbox Overall Matrix (.xlsx)` (`RMAMatrixExportModal`)
  * **Expected Behavior**: Exports freeze-paned (`xSplit="5" ySplit="5" topLeftCell="F6"`), grouped/outlined OOXML `.xlsx` containing `DAILY RETURNED PIECES (YYYY-MM-DD)`, Good/Bad stock split, `Re-Ordered?`/`Restocked?`/`Scrapped?`/`Replaced?`/`Picked Up by Driver?`, `Driver Pickup Date & Time (YYYY-MM-DD HH:mm)`, and zero legacy template columns (`BASKETPOPROC`, `Arlito`, `Jarmen`, `Buffer (30%)`, `Final Quantity to Order`).

- [ ] **TC-P24-06 (Multi-RMA Consolidation — Supplier RTV Batch & Customer Credit Memos)**
  * **Location**: `SupplierClaimsTab`, `CustomerHubTab`, `SimpleSupplierRtvWizardModal`, `SupplierPickupFormModal`, `CreditMemoModal`, `CreditMemoVoucherModal`
  * **Expected Behavior**:
    1. **Supplier RTV Batch**: 1-click `Select All Unclaimed for <Supplier>`, Single-Supplier Guard across mixed suppliers, `Process Consolidated Batch (N RMAs)` creates ONE shared `RTV-` / `RTV-TEST-` claim ID, `Auto-Combine Identical Items: ON/OFF` toggle & `Auto`/`Full Page per Copy` layout switch in `SupplierPickupFormModal`, ONE consolidated email + PDF, and Re-Edit Claim Preservation.
    2. **Customer Credit Memos**: Checking multiple Customer Hub RMAs enables `+ Consolidated Credit Memo (N RMAs)`, runs Missing-SKU Validation Guard, persists consolidated items safely via `rma_settings.consolidated_cm_items_store` (zero `PGRST204`), renders `CONSOLIDATED (N RMAs)` US Letter B&W voucher & `🔗 Consolidated (N RMAs)` ledger badge, and Voiding cleanly resets all linked RMAs.

- [ ] **TC-P24-07 (Automated Playwright End-to-End Regression Suite (`tests/01`–`08`))**
  * **Location**: `tests/01-public-intake.spec.js` through `tests/08-api-docs-and-responsive.spec.js`
  * **Expected Behavior**: Full Playwright suite executes with global `pageerror`, `console.error`, React hook warning (`#310`), and HTTP `>=400` traps across Desktop (`1280x800`), Mobile Portrait (`390x844`), and Mobile Landscape (`840x390`), plus REST API v1 + `/docs` + `PROJECT_CONTEXT.txt`.

- [ ] **TC-P24-08 (Strict Microsoft Excel OOXML Validity for `.xlsx` Matrix & Table Exports)**
  * **Location**: `exportMatrixXlsx.js` & `exportXlsx.js`
  * **Expected Behavior**: Exported workbooks (`Overall_RMA_Matrix_Report_*.xlsx`, `TEST_Overall_RMA_Matrix_Report_*.xlsx`, and table `.xlsx` downloads) emit compact single-line `[Content_Types].xml`, `_rels/.rels`, `workbook.xml`, and `xl/_rels/workbook.xml.rels` with zero inter-element whitespace, zero overlapping `<mergeCell>`, valid `SUM(...)` formulas (including 0-row workbooks), and `<selection>` elements inside `<sheetViews>` — opening cleanly in desktop Microsoft Excel without `"file format is not valid"` errors.

- [ ] **TC-P24-09 (Any Valid Philippine Government / Legal ID Verification in 4-Choice Pickup Flow)**
  * **Location**: `SimpleSupplierRtvWizardModal`, `SupplierPickupFormModal`, `pickupFormPdf.js`, `notificationService.js`, `api/_lib/geminiInspector.js`
  * **Expected Behavior**: Pickup supports selectable Philippine Government / Legal ID Types (`Driver's License (LTO)`, `PhilSys National ID`, `Philippine Passport`, `UMID Card`, `SSS ID`, `Postal ID`, `PRC Professional ID`, `Voter's ID / COMELEC`, `TIN / BIR Card`, `Company / Agency ID`, `Other Valid PH Gov't / Legal ID`) with Gemini OCR auto-detect, persisting `driver_id_type` alongside `driver_license_no` and rendering both cleanly in US Letter B&W forms, PDFs, emails, and Matrix exports.

- [ ] **TC-P24-10 (Email-Bound Google Identity RMA Details Editor Link & Standalone Editor)**
  * **Location**: `CustomerRMAInvitesModal`, `GatekeeperPinModal`, `RmaEmailEditorView`, `notificationService.js`, `/api/v1/rma-email-edit`
  * **Expected Behavior**:
    1. `CustomerRMAInvitesModal` adds `✏️ RMA Details Editor` stream mode (`rma_editor` / `inv_edit_` / `inv_test_edit_`) and filter pill (`✏️ Editor`).
    2. New RMA Alert emails auto-generate a never-expiring (`expires_at: null`, revocable by Admin) Google Identity-locked editor invite authorized for **`To` + ALL `CC` recipients** in Live Mode (`mgan@pingconmarketing.com` or Sandbox override in Test Mode) and render a clickable **`✏️ Edit RMA Details & Documents`** button/link.
    3. Opening the link reuses `GatekeeperPinModal` Google Identity Lock (NO OTP; enforces 403 Identity Mismatch and Admin Revoked checks without false expiration), unlocking ONLY `RmaEmailEditorView` (zero Admin tabs/settings/trash/API keys) and saving updates server-side via `/api/v1/rma-email-edit` (`401`/`403` blocked when unauthenticated, non-recipient, revoked, or cross-mode).

- [ ] **TC-P24-11 (Automated Daily 1:00 PM PHT Overall RMA Matrix `.xlsx` Email & `[TEST]` First-Word Enforcement)**
  * **Location**: `vercel.json` cron (`0 5 * * *`), `api/send-email.js?action=daily-matrix`, `api/_lib/dailyMatrixEmailHandler.js`, `SettingsTab.jsx`, `RMAMatrixExportModal.jsx`
  * **Expected Behavior**:
    1. Vercel Cron hits `/api/send-email?action=daily-matrix` daily at 1:00 PM PHT (`05:00 UTC`), adhering to the 12-function limit (`API_ROUTE_COUNT === 12`) and enforcing `CRON_SECRET` / Admin Bearer JWT authentication (`401` unauthenticated).
    2. Queries Live `rma_reports`, `products`, and `credit_memos`, reads `rma_settings.daily_matrix_config` (Rolling Days or Custom Date Range `YYYY-MM-DD`, Scope `overall` / `customer_inbound` / `supplier_outbound`, `includeZeroCatalogSkus`) and per-type recipient profiles (`daily_matrix_auto` vs `manual_matrix`), builds the strict Microsoft-Excel-valid `.xlsx` workbook, and dispatches once per Manila day (`daily_matrix_last_sent_pht_date`) for cron runs.
    3. Clicking **Send Manual Matrix Email Now** in Settings or **📧 Email Matrix -> Send Matrix Email Now** in `RMAMatrixExportModal` dispatches on demand with custom scope/date range/recipients (plus optional Sync Auto & Manual recipients); when Test Mode is active, subject strictly starts with `[TEST] ` as the very first word and sends only to the configured Sandbox email (`mgan@pingconmarketing.com`).

- [ ] **TC-P24-12 (Per-Email Editable TO/CC Recipient Profiles & Unified QR/Hub Architecture)**
  * **Location**: `EmailRecipientsEditor.jsx`, `notificationService.js` (`email_recipients_by_type`), `SettingsTab.jsx` (Card 1B), `App.jsx` (`/` intake), `SimpleSupplierRtvWizardModal.jsx`, `ProductEditModal.jsx`, `CustomerRMAInvitesModal.jsx`, `CustomerHubTab.jsx`, `ReturnQRModal.jsx`
  * **Expected Behavior**:
    1. Super Admin can customize multiple comma/chip **To** and **CC** recipients for all 10 outgoing email profiles (`new_rma`, `pickup_debit_claim`, `pickup_replacement`, `rma_scrapped`, `rma_restocked`, `daily_matrix_auto`, `manual_matrix`, `supplier_followup`, `product_update`, `invite_email`) with reset-to-global-defaults and multi-TO normalization in `/api/send-email`.
    2. Inline collapsible `<EmailRecipientsEditor compact />` appears on `/` intake ONLY for authenticated Staff/Admin/Super Admin (strictly hidden for external invited customers `!currentUser`), in Wizard Step 1 & Step 2, Product Edit modal, Invites modal, and `RMAMatrixExportModal`. Active `new_rma` To + CC recipients automatically receive `rma_editor` access on that RMA's edit link in Live Mode.
    3. `Credit Memos Ledger` lives cleanly as a sub-tab inside Customer RMA Hub (Live & Sandbox), and QR downloads/printing share one unified `Save QR (PNG)` / `Resize / Print QR` (`QR Print Studio`) design with Quantity & Unit plus multi-QR page packing.

- [ ] **TC-P24-13 (4-Step Milestone Workflow, 10-Calendar-Day Pickup Window & Default-OFF Auto-Dispose Supplier Toggle)**
  * **Location**: `followUpWorkflow.js`, `externalEmailPolicy.js`, `ExternalEmailDeliveryCard.jsx`, `dailyFollowUpHandler.js`, `SupplierFollowUpModal.jsx`, `SettingsTab.jsx`, `SupplierClaimsTab.jsx`, `TestModeSandboxTab.jsx`
  * **Expected Behavior**:
    1. Intake Section 1 provides `Supplier / Vendor Name (Optional)` (`<SupplierInput />`, catalog auto-populated) without breaking Section 3 Store/Branch. Blank/placeholder supplier RMAs render inline **`+ Set Supplier & Email`** buttons to configure `supplier_name`, `supplier_email_to`, `supplier_email_cc`, and `10-Day Pickup Window & Auto-Dispose SLA` toggle.
    2. Each Supplier RTV follows the 4-step milestone email cadence: **Email 1 (Step 1 – RMA Filed)** on intake, **Email 2 (Step 2 – 10-Day Pickup Window)** sent **once** at Day 1 (NOT repeated daily on Days 2–10), **Email 3 (Step 3 – Pickup)** + **Email 4 (Step 4 – Thank You / Case Closed)** on first-time Supplier Pickup or `✓ Case Close`; if unclaimed after Day 10 (Day 11+), `/api/send-email?action=daily-followup` auto-disposes the RMA (`status: 'resolved'`, `5- Scrap / Dispose`, `Disposal / Scrap Area`) and sends the Auto-Dispose notice.
    3. Settings **External Email Delivery Controls** includes **`10-Day Auto-Dispose / Case Closed Notices`** (`rma_auto_disposed`) defaulted to **OFF / Internal Only** in both Live and Test scopes so external suppliers never receive Auto-Dispose emails unless explicitly enabled by Admin.
    4. Accelerated Test Mode SLA speed (`30s` / `60s` / `120s` per simulated day) verifies both the Picked-Up (4 emails) and Auto-Dispose (3 emails) paths end-to-end in Sandbox without affecting Live Production RMAs or emailing Live Directory addresses.

---

## Section 25: Phase 25 — OpenAPI Sync, Customer 4-Choice, 5x10 Multi-Photo + Plate OCR, Custom Copy Counts, Unified QR Studio, & 10-Day Follow-Up SLA Verification

- [ ] **TC-P25-01 (OpenAPI 3.1 `/docs` & Living Context Synchronization)**
  * **Location**: `/api/openapi.json`, `/docs`, `/api/context`, `/PROJECT_CONTEXT.txt`
  * **Expected Behavior**: Dynamic Zod OpenAPI spec documents Customer 4-Choice (`customer_credit`, `customer_exchange`, `scrap`, `restock_good`), `SupplierPickupMetadata` (`ourCopyCount`, `counterpartyCopyCount`, `pageLayout`, `processed_by`), `FollowUpMetadata`, `POST /api/upload-photo` (`?action=inspect-plate|inspect-driver-id|inspect-paperwork`), and `GET`/`POST /api/send-email` (`?action=daily-followup|daily-matrix`) with `API_ROUTE_COUNT === 12` preserved and zero legacy sandbox domain references (`mgan@pingconmarketing.com` active everywhere).

- [ ] **TC-P25-02 (Customer Hub 4-Choice Labels, Plain B&W Separated Forms & Custom Copy Counts)**
  * **Location**: `SimpleSupplierRtvWizardModal`, `SupplierPickupFormModal`, `CreditMemoVoucherModal`
  * **Expected Behavior**:
    1. Customer Hub 4-Choice shows Customer Credit Memo / Return Handover (`customer_credit`), Customer Buffer Replacement / Good Stock Exchange (`customer_exchange`), Scrap, and Restock Good, rendering plain B&W **Customer Credit Return Form** & **Customer Buffer Replacement Form**.
    2. Both `SupplierPickupFormModal` and `CreditMemoVoucherModal` default to separated Letter pages (`pageLayout: 'repeating'`), expose `1 + 1 (2 Papers)` & `2 Ours + 1 Theirs (3 Papers)` presets plus manual `Our Company Copies` & `Customer/Supplier Copies` inputs (verifying `2 + 2 = 4` renders `Total Output: 4 Copies` / `4` `.voucher-sheet` pages and `COPY 4 OF 4 — CUSTOMER COPY`), and disable Print when totals equal `0`.

- [ ] **TC-P25-03 (Up to 10 Photos/Slot [50 Total], Truck Plate OCR, Any PH Gov't ID OCR & Mandatory `Processed By`)**
  * **Location**: `SimpleSupplierRtvWizardModal` Step 2 + `api/upload-photo.js?action=inspect-plate`
  * **Expected Behavior**: All 5 pickup slots accept multiple images up to `10` per slot (`Total: 7/50 photos` across 5/5 slots verified), uploading a blank Slot 3 (`truck_plate`) image invokes `?action=inspect-plate` to auto-populate `Plate #` (`NAA-7788`), PhilSys National ID selection + OCR populates Driver ID #, and Next/Finalize remains gated until manual `Processed By` is entered.

- [ ] **TC-P25-04 (Debit Claim Email Rules & Multi-Recipient `new_rma` Editor Authorization)**
  * **Location**: `notificationService.js`, `rmaHelpers.js`, `/api/v1/rma-email-edit`
  * **Expected Behavior**: `pickup_debit_claim` email bodies include `Explanation / Defect Notes:` (merged cleanly across items), completely omit `Store / Branch:` and `Warehouse Location:`, embed all pickup slot photos, attach `Debit-Claim-Form-*.pdf`, and New RMA Alert emails grant never-expiring Google Identity edit links to active `To` + `CC` recipients.

- [ ] **TC-P25-05 (10-Calendar-Day Follow-Up Workflow, Pickup/Case-Close Stopping, >10-Day Auto-Dispose & `.xlsx` Human Statuses)**
  * **Location**: `CustomerHubTab`, `SupplierClaimsTab`, `SupplierFollowUpModal`, `/api/send-email?action=daily-followup`
  * **Expected Behavior**:
    1. Seeded blank-supplier RMAs expose `+ Set Supplier & Email` (`SupplierFollowUpModal`), `📧 Send Follow-Up`, and `✓ Case Close` in both Supplier Hub and Customer Hub (Live & Sandbox).
    2. `buildFollowUpEmailContent` renders `[TEST] ... Day 1 of 10` through `Day 10 of 10`, the 4-Step table, and the 10-day sanitation warning for both streams.
    3. Picked-up / closed RMAs return `CASE_ALREADY_CLOSED` on `/api/send-email?action=daily-followup`; backdated >10-day open RMAs return inside `autoDisposed` (`Disposal / Scrap Area`, `status: 'resolved'`) and notify `new_rma` recipients (`buildAutoDisposedEmailContent`).
    4. Inbound Customer Hub & Outbound Supplier Claims `.xlsx` exports emit valid OOXML with `Workflow Step (1-4)`, `Follow-Up Day (of 10)`, `Case Closed Date (YYYY-MM-DD)`, and zero raw snake_case status strings.

- [ ] **TC-P25-06 (Unified Printable QR Card & Multi-QR US Letter Studio)**
  * **Location**: `ReturnQRModal.jsx`, `qrDownload.js`, `customStickerCanvas.js`
  * **Expected Behavior**: Single unified B&W QR Card preview matches `Save QR (PNG)` and US Letter printshots, clearly shows **Quantity & Unit**, omits redundant Supplier Name pills, supports per-QR custom mm & scale, defaults to `US Letter` (`letter`), and toggles cleanly between `Auto-Fit All to 1 Page` and `Multiple Pages` in multi-select QR printing.

- [ ] **TC-P25-07 (Relocated Credit Memos IA, Per-Email Recipients, Editable Schedules & Production Verification)**
  * **Location**: `CustomerHubTab`, `SettingsTab`, `RMAMatrixExportModal`, `vercel.json`, `.github/workflows/rma-scheduler.yml`
  * **Expected Behavior**: `Credit Memos Ledger` operates seamlessly inside Customer Hub (Live & Sandbox); `manual_matrix` & other recipient editors persist To/CC chips and `Custom Date Range`; Settings persists custom `Matrix Auto-Send Time` & `Follow-Up Auto-Send Time` (`Asia/Manila`) + `mgan@pingconmarketing.com`; full `tests/01`–`08` Playwright suite passes 100%; live Vercel production responds HTTP 200 across `/`, `/docs`, `/api/v1/health`, `/PROJECT_CONTEXT.txt`.

---

## Section 26: Phase 26 — RMA Alert Mirror `.xlsx` 2-Way Replies, Reverse-Geocoded GPS & Watermarks, Day 0..10 Timeline, Supplier Directory & Offline Printables

- [ ] **TC-P26-01 (New RMA Alert Mirror `.xlsx` Email Attachment & 2-Way Reply / Upload Ingestion)**
  * **Location**: `rmaAlertXlsx.js`, `notificationService.js`, `api/send-email.js`, `api/_lib/imapReplySyncHandler.js`, `QuickRMAActionModal`, `SettingsTab`, `.github/workflows/rma-scheduler.yml`
  * **Expected Behavior**:
    1. Every New RMA Alert email attaches a `.xlsx` worksheet (`buildRmaAlertFilename` using subject + `formatSaveFileTimestamp`) containing the complete `Field | Value` table + `MANIFEST LINE ITEMS` (for multi-item batches), keeps `✏️ Edit RMA Details & Documents`, and passes `replyTo`.
    2. Editing cells in the `.xlsx` and uploading via **📤 Upload Edited .xlsx** (`POST /api/send-email?action=ingest-xlsx-reply`) or replying via Gmail IMAP (`?action=sync-email-replies`) validates authorization + Live/Test isolation, updates `rma_reports` + `supplier_directory_store`, and appends `EMAIL_XLSX_REPLY_UPDATE` to `audit_trail`.

- [ ] **TC-P26-02 (Reverse-Geocoded Street/Barangay/City/ZIP GPS & Live Watermarked Cameras)**
  * **Location**: `/api/v1/products/lookup?action=reverse-geocode`, `cameraWatermark.js`, `CameraCaptureModal.jsx`, `App.jsx`, `SimpleSupplierRtvWizardModal`, `ProductEditModal`, `PendingBarcodesModal`, `exportCsv.js`
  * **Expected Behavior**:
    1. Accurate GPS capture (`<= 150m`) resolves clean Street/Barangay/City/Region/ZIP via OpenStreetMap Nominatim (`gps_address` + `ai_document_metadata.gps_address` dual persistence with `PGRST204` safety) and drives human-readable address links (`https://www.google.com/maps/search/?api=1&query=...`) across Customer Hub, Supplier Hub, `RMAReportsModal`, `QuickRMAActionModal`, Excel exports, and emails.
    2. Clicking **Live Cam** / **Live Camera** opens `CameraCaptureModal` showing ticking PHT timestamp (`YYYY-MM-DD HH:mm:ss PHT`), resolved address, and `#User` HUD overlay, stamping a crisp compact corner watermark on captured and file-selected images without hiding Driver IDs, Truck Plates, or paperwork text.

- [ ] **TC-P26-03 (Strict `Pending` Default, `(YYYY-MM-DD HH:mm)` Badges, Day 0..10 Workflow Timeline & Optional 5 Pickup Photos)**
  * **Location**: `catalogService.js`, `rmaHelpers.js`, `FollowUpTimelineCard.jsx`, `SimpleSupplierRtvWizardModal`, `QuickRMAActionModal`, `CustomerHubTab`, `SupplierClaimsTab`
  * **Expected Behavior**:
    1. Newly created RMAs default strictly to `Pending` (`pending`) and never appear falsely `Scrapped` due to condition grade or intake reason; resolved pills display `Status (YYYY-MM-DD HH:mm)`.
    2. `FollowUpTimelineCard` renders Step 1–4 progress + Day 0 through Day 10 daily schedule grid clearly in Wizard Step 1 and `QuickRMAActionModal`.
    3. Pickup photos are optional across all 5 categories, and `+ Bundle Additional RMAs` inside the 4-Choice Wizard lets operators group extra same-stream RMAs directly in-flow.

- [ ] **TC-P26-04 (Persistent Supplier Emails Directory, Offline US Letter Printables, `Prepared Date & Time` & Unique Timestamped Filenames)**
  * **Location**: `supplierDirectoryService.js`, `SupplierDirectoryModal.jsx`, `printIsolatedElement.js`, `SupplierPickupFormModal`, `CreditMemoVoucherModal`, `ReturnQRModal`, `PortalAccessQRModal`, `exportCsv.js`, `exportMatrixXlsx.js`
  * **Expected Behavior**:
    1. Supplier Directory (`rma_settings.supplier_directory_store`) supports Add/Edit/Delete and auto-fills `supplier_email_to`/`supplier_email_cc` across Wizard, Quick Actions, Follow-Up, and Matrix exports.
    2. `printIsolatedElement.js` renders crisp `iframe.srcdoc` print documents with inlined `@page` / layout rules cleanly offline without Tailwind CDN dependencies; US Letter B&W Pickup & Credit Memo forms display `Prepared Date & Time` below manual `Prepared By`, and all XLSX/PDF/PNG artifacts append unique `formatSaveFileTimestamp()` (`Nov 25, 2026 HHmm`) suffixes.

---

## Section 27: Phase 27 — `Serial No.` Exports, Test Mode Sandbox Isolation & Recipients, Multi-QR Sheet, Full Reset, Pinpoint GPS, Security & Live Camera

- [ ] **TC-P27-01 (`Serial No.` Column A Standardization & Backward-Compatible `.xlsx` Reply Sync)**
  * **Location**: `rmaAlertXlsx.js`, `exportCsv.js`, `CreditMemosTab.jsx`, `TicketsVaultTab.jsx`, `api/_lib/imapReplySyncHandler.js`
  * **Expected Behavior**:
    1. Every non-Matrix Excel download (`Customer Inbound`, `Supplier Claims`, `Credit Memos Ledger`, `Tickets Vault`) and every New RMA Alert mirror `.xlsx` workbook (`Serial No. | Field | Value | Format / Notes` plus `MANIFEST LINE ITEMS`) places `'Serial No.'` strictly in **Column A** with 1-indexed sequential numbers (`1, 2, 3...`).
    2. `/api/send-email?action=sync-email-replies` and `?action=ingest-xlsx-reply` seamlessly parse both new `Serial No.`-shifted Column A workbooks (`Field` in B / `Value` in C) and legacy unshifted attachments, plus Test Mode `RMA-TEST-...` replies preserving `[TEST_MODE]` isolation.

- [ ] **TC-P27-02 (Admin-Only Test Mode Editable Recipients & Test `.xlsx` Reply Isolation)**
  * **Location**: `App.jsx` (`/`), `SettingsTab.jsx`, `RMAMatrixExportModal.jsx`, `SimpleSupplierRtvWizardModal.jsx`, `notificationService.js`, `api/send-email.js`
  * **Expected Behavior**:
    1. `<EmailRecipientsEditor />` (`"New RMA Email Alert Recipients"`) is **NOT rendered anywhere on the Public Portal (`/`)** for any user (Live Mode or Test Mode) and both Wizard editors are strictly `{isAdmin && ...}` gated.
    2. Inside `/admin` -> `Settings & SMTP` and `RMAMatrixExportModal`, Super Admin can customize Test Mode TO & CC recipients (`test_email_recipients`, `test_email_recipients_by_type`), Test RMA emails deliver strictly to those configured Test recipients with `[TEST] ` prefix and zero Live recipient leakage, and ingested `RMA-TEST-...` `.xlsx` replies update only Test records without mutating Live reports.

- [ ] **TC-P27-03 (Public Portal & QR Studio `"Add More RMA QRs to Sheet"` Multi-QR Consolidation)**
  * **Location**: `App.jsx`, `ReturnQRModal.jsx`
  * **Expected Behavior**: Submitting 2+ RMAs in a public session (Live or Test) and opening `Resize / Print QR` exposes **`➕ Add More RMA QRs to Sheet`** and `Add Recent Session QRs`, letting users search and consolidate multiple RMAs from the same scoped session/mode onto one US Letter print sheet with zero cross-mode or other-customer RMA leakage.

- [ ] **TC-P27-04 (Full Timeline & Outcome Reset via `🔄 Reset Timeline` / `↩️ Reset to Pending`)**
  * **Location**: `catalogService.resetReportToPending`, `FollowUpTimelineCard.jsx`, `QuickRMAActionModal.jsx`, `SimpleSupplierRtvWizardModal.jsx`, `CustomerHubTab.jsx`, `SupplierClaimsTab.jsx`
  * **Expected Behavior**: Resetting a `Scrapped` or `Picked Up` RMA via `🔄 Reset Timeline` or `↩️ Reset to Pending` clears 4-Choice `disposition`, `supplier_pickup` photos/driver fields, `picked_up_at`, `case_closed_at`, and `auto_disposed_at`, restores status to `Pending (YYYY-MM-DD HH:mm)` with `Step 2` active (`Day 0` restarted), `Step 3` = `Pending Pickup`, and `Step 4` = `Open`, while preserving saved `supplier_name`, `supplier_email_to`, and `supplier_email_cc`.

- [ ] **TC-P27-05 (Pinpoint Geofence & Street+ZIP Reverse-Geocode + Google Maps `/maps/place/` Pins + Settings Anchors)**
  * **Location**: `api/_lib/lookupHandler.js`, `src/utils/rmaHelpers.js`, `src/components/SettingsTab.jsx`, `src/App.jsx`
  * **Expected Behavior**:
    1. `GET /api/v1/products/lookup?action=reverse-geocode` resolves Priority 1 Known Warehouse / Dock Geofence Anchors (`rma_settings.known_gps_locations`, seeded `Pingcon Warehouse` `14.6683, 121.0114` -> `64 Mendez Rd, Baesa, Quezon City, Metro Manila 1106`, never `Rising Sun Village II`), Priority 2 Google Maps Geocoding API, and Priority 3 Nominatim `zoom=18` Street+ZIP resolution.
    2. `getGpsMapUrl` builds `https://www.google.com/maps/place/<encodedAddress>/@<lat>,<lng>,18z` links across public portal, hubs, modals, emails, and Excel exports, and Settings displays the editable **Known Warehouse / Dock GPS Anchors** card (`[data-testid="known-gps-anchors-card"]`).

- [ ] **TC-P27-06 (Unified Live Watermarked Camera & Single Bordered Section 3 Stream Input)**
  * **Location**: `App.jsx`, `CameraCaptureModal.jsx`, `cameraWatermark.js`, `SimpleSupplierRtvWizardModal.jsx`, `ProductEditModal.jsx`, `PendingBarcodesModal.jsx`, `SupplierInput.jsx`
  * **Expected Behavior**:
    1. All `Capture Mode` 3-way toggles and `<input capture="environment">` triggers are removed across intake, Wizard 5 slots, Product Edit, and Pending Barcodes, leaving strictly **2 buttons**: **`Take Photo`** (opening full-bleed `object-cover` `<CameraCaptureModal />` with live PHT time, full Street/Barangay/City/ZIP HUD & watermark) and **`Upload from Gallery`**.
    2. Duplicate Section 1 `Supplier / Vendor Name (Optional)` is removed cleanly; Section 3 renders strictly ONE bordered `rounded-2xl` field — **`3. Supplier Name (Optional)`** (`<SupplierInput />` with left icon & Clear `×`) on Supplier RTV vs **`3. Company / Store Name (Optional)`** on Customer Hub — symmetrically in both Live Mode and Test Mode.

---

## Section 28: Phase 28 — Multi-Item QR Consolidated vs Per-Item Studio, Zero `store_branch` on Supplier RTV, `13:00` PHT Automated Follow-Ups & Per-Item `.xlsx` Reply Sync

- [ ] **TC-P28-01 (Public & Admin `ReturnQRModal` Consolidated vs Single/Per-Item QRs & Isolated Iframe Print)**
  * **Location**: `/` Public Submission Success screen & `/admin` -> `ReturnQRModal.jsx` (`#rma-qr-batch-sheet-root`), `printIsolatedElement.js`, `customStickerCanvas.js`
  * **Action**:
    1. Submit a 2+ item Batch Manifest RMA on `/` (or open any multi-item RMA in Admin).
    2. Click `Resize / Print QR`.
    3. Verify toolbar shows the `Consolidated (1 QR per RMA)` *(default active)* and `Single / Per-Item QRs (1 QR per Item)` segmented buttons.
    4. Switch to `Single / Per-Item QRs (1 QR per Item)`, then click `Print` and `Save QR (PNG)`.
  * **Expected Behavior**:
    1. Default `Consolidated` renders **1** QR card (`Batch Manifest (N SKUs)`).
    2. Switching to `Single / Per-Item QRs` expands into `N` separate `.rma-qr-card` items showing each item's own Name, Barcode/SKU, **Qty & Unit**, Expiry Date, and `• ITEM X/N`.
    3. Clicking `Print` injects **only** `#rma-qr-batch-sheet-root` into an isolated `iframe.srcdoc` with `--u: 1mm !important` — NEVER calling main-window `window.print()` or printing the website header/form (`#root`).
    4. Both `Print` and `Save QR (PNG)` respect whichever mode is active (`Consolidated` vs `Per-Item`).

- [ ] **TC-P28-02 (Complete Removal of `Store Branch` from Supplier RTV `supplier_outbound`)**
  * **Location**: `App.jsx` (`handleSubmitReport` + Success screen), `SupplierClaimsTab.jsx`, `QuickRMAActionModal.jsx`, `RmaEmailEditorView.jsx`, `notificationService.js`, `rmaAlertXlsx.js`, `exportMatrixXlsx.js`, `customStickerCanvas.js`
  * **Action**:
    1. Submit a `supplier_outbound` (Supplier RTV) RMA (with a Vendor Name typed in Section 3).
    2. Inspect the Supabase `rma_reports` row, Public Success screen, New RMA Alert `.xlsx`, `SupplierClaimsTab`, `QuickRMAActionModal`, `RmaEmailEditorView`, lifecycle emails, and Supplier Claims `.xlsx` / Matrix export.
  * **Expected Behavior**:
    1. Submitted `supplier_outbound` report saves `store_branch: null` in `rma_reports` (Vendor Name is never stored in `store_branch`).
    2. `Store Branch` / `Store / Customer Branch` labels, inputs, rows, and columns are strictly hidden/omitted across all Supplier RTV UI views, emails, and `.xlsx` files, while remaining active for Customer Hub (`customer_inbound`).

- [ ] **TC-P28-03 (Removal of Manual `Send Follow-Up` & `.xlsx` Sync Buttons + Default `13:00` PHT Follow-Up Time)**
  * **Location**: `QuickRMAActionModal.jsx`, `SupplierClaimsTab.jsx`, `CustomerHubTab.jsx`, `SupplierFollowUpModal.jsx`, `SettingsTab.jsx`, `followUpWorkflow.js`, `dailyFollowUpHandler.js`, `vercel.json`, `App.jsx`
  * **Action**: Open `Settings & SMTP`, `Customer Hub`, `Supplier Hub`, `Quick Actions Modal`, and `Supplier Follow-Up Modal`.
  * **Expected Behavior**:
    1. Zero `Send Follow-Up`, `Upload Edited .xlsx`, or `Check Email .xlsx Replies` buttons are rendered anywhere in the UI (`✓ Case Close` remains visible on open cases).
    2. `Follow-Up Auto-Send Time (Asia/Manila HH:mm)` defaults to **`13:00`** (1:00 PM PHT), remains editable & persists to `rma_settings.daily_followup_config`, and `vercel.json` runs `daily-followup` on `"0 5 * * *"` (`13:00 PHT`) with `&syncReplies=1`.
    3. Admin View polls `/api/send-email?action=sync-email-replies` automatically every 60 seconds and calls `refreshAllData()` whenever `updatedCount > 0`.

- [ ] **TC-P28-04 (Automatic Per-Item `.xlsx` Reply Ingestion in Multi-Item Batch RMAs & Test Mode)**
  * **Location**: `src/utils/rmaAlertXlsx.js`, `api/_lib/imapReplySyncHandler.js` (`/api/send-email?action=sync-email-replies` & `?action=ingest-xlsx-reply`)
  * **Action**:
    1. Generate a 2-item Test Mode Batch RMA `.xlsx` (`RMA-TEST-...`, Item 1 `Gains Group Inc`, Item 2 `Marina Sales Inc`).
    2. Edit **only** Item 1's `Supplier Name` column inside `MANIFEST LINE ITEMS` to `Suy Sing Commercial Corp`, keeping Item 2 as `Marina Sales Inc`.
    3. Feed via `imapReplySyncHandler` (`UID SEARCH SINCE` 2-day recursive MIME pipeline or `ingest-xlsx-reply`).
  * **Expected Behavior**:
    1. `rmaAlertXlsx.js` renders `'Serial No.'` in Column A and per-item `Supplier Name` in `MANIFEST LINE ITEMS`.
    2. `imapReplySyncHandler.js` searches `INBOX` via `UID SEARCH SINCE <2 days ago>` (including already-opened emails, deduped via `processed_reply_message_ids`), extracts `.xlsx` inside nested `multipart/*` regardless of MIME content type, matches Item 1 by Barcode/SKU/`Serial No.`, and updates **only** Item 1's `supplier_name` to `Suy Sing Commercial Corp` across `parent.items[0]`, child `rma_reports`, and `rma_items` while leaving Item 2 untouched as `Marina Sales Inc` and preserving `[TEST_MODE]` + `ai_document_metadata.is_test = true`.

---

## Section 30: Phase 30 — System-Wide Excel (`.xlsx`) Password Protection Across All Emails & Downloads

- [ ] **TC-P30-01 (System-Wide `.xlsx` Password Protection Settings UI)**
  * **Location**: Admin -> `System Settings` -> `[data-testid="xlsx-password-protection-card"]` (`SettingsTab.jsx`)
  * **Action**:
    1. Verify the card title reads **`System-Wide Excel (.xlsx) Password Protection`** and the checkbox reads **`Require Password to Open All Generated .xlsx Files`**.
    2. Enable the checkbox, enter a password, and click **`Save .xlsx Password`**.
  * **Expected Behavior**: Persists `{ enabled: true, password }` to `rma_settings.xlsx_protection_config` and displays `Protected` badge + system-wide confirmation banner.

- [ ] **TC-P30-02 (All Outbound Email `.xlsx` Attachments & `includeAttachmentBase64` Encrypted)**
  * **Location**: `api/send-email.js`, `api/_lib/dailyFollowUpHandler.js`, `api/_lib/dailyMatrixEmailHandler.js`, `api/_lib/xlsxCrypto.js`
  * **Expected Behavior**:
    1. All `.xlsx` attachments dispatched through `/api/send-email` (regardless of `emailType`), `daily-followup`, `daily-matrix`, `daily-summary`, `daily-audit-matrix`, and supplier `RMASTATUS-` emails start with OLE2 magic bytes (`0xD0 0xCF 0x11 0xE0`) and decrypt cleanly using the Admin password.
    2. `includeAttachmentBase64=true` responses from `dailyMatrixEmailHandler.js` also return encrypted bytes when protection is enabled.

- [ ] **TC-P30-03 (All Browser Portal `.xlsx` Downloads Encrypted via `/api/send-email?action=encrypt-xlsx`)**
  * **Location**: `src/utils/exportXlsx.js` (`downloadXlsxBytes`, `downloadTableXlsx`), `exportMatrixXlsx.js`, `exportSummaryXlsx.js`, `exportAuditMatrixXlsx.js`, `exportCsv.js`, `RMAMatrixExportModal.jsx`, `CustomerHubTab.jsx`, `SupplierClaimsTab.jsx`, `CreditMemosTab.jsx`, `TicketsVaultTab.jsx`, `RMAReportsModal.jsx`
  * **Action**: With password protection enabled, click any Excel download button (`Download Excel Matrix (.xlsx)`, `Download Daily Summary (.xlsx)`, `Download 3-Tab Audit Matrix (.xlsx)`, `Export Inbound (.xlsx)`, `Export Supplier Claims (.xlsx)`, `Export Excel (.xlsx)` in Credit Memos / Full Audit Log, `Export Vault (.xlsx)`).
  * **Expected Behavior**: Every downloaded `.xlsx` file is encrypted server-side via `POST /api/send-email?action=encrypt-xlsx` using the Admin-configured password (never exposing the password in API responses) and opens in Excel/LibreOffice only when that password is entered. When protection is disabled, files download unencrypted (`PK` ZIP header).

---

## QA Director Sign-Off & Verification Protocol

| Verification Stage | Target System | Status | Lead QA Signature |
| :--- | :--- | :--- | :--- |
| **Phase 1: Dock Arrival & Geofence** | Public Portal (`/`) | `VERIFIED (PLAYWRIGHT 01)` | *Lead QA Director* |
| **Phase 2: Admin SKU & ERP Lookup** | Return Reports & Catalog | `VERIFIED (PLAYWRIGHT 02)` | *Lead QA Director* |
| **Phase 3: Unified QR Print Studio & Letter B&W** | ReturnQRModal & Pickup Form | `VERIFIED (PLAYWRIGHT 01/03/06/07)` | *Lead QA Director* |
| **Phase 4: Credit Memo Ledger Sub-Tab & 2+2 Vouchers** | Customer Hub & Accounting | `VERIFIED (PLAYWRIGHT 05)` | *Lead QA Director* |
| **Phase 5: Supplier RTV Single & Batch Claims** | Supplier Hub & RTV Claims | `VERIFIED (PLAYWRIGHT 03/06/07)` | *Lead QA Director* |
| **Phase 6: SHA-256 REST API Vault** | Partner Integration (`/docs`) | `VERIFIED (PLAYWRIGHT 08)` | *Lead QA Director* |
| **Phase 7–23: Core Infrastructure, Queues, AI OCR, `.xlsx`** | Full Platform & Supabase | `VERIFIED (PLAYWRIGHT 01-08)` | *Lead QA Director* |
| **Phase 24: Streamlined UI, US Letter B&W, 4 PDF Emails, Matrix & Consolidation** | End-to-End Platform & Docs | `VERIFIED (PLAYWRIGHT 01-08)` | *Lead QA Director* |
| **Phase 25: OpenAPI Sync, 4-Choice Customer Hub, 5x10 Photos, Plate OCR, 10-Day SLA** | Live Production & Full E2E | `VERIFIED (PLAYWRIGHT 01-08)` | *Lead QA Director* |
| **Phase 26: Mirror `.xlsx` 2-Way Replies, Reverse-Geocode & Watermark, Day 0..10, Supplier Directory** | Live Production & Full E2E | `VERIFIED (PLAYWRIGHT 01-08)` | *Lead QA Director* |
| **Phase 27: `Serial No.` Exports, Test Mode Recipients/Sync, Multi-QR Sheet, Full Reset, Pinpoint GPS & Live Cam** | Live Production & Full E2E | `VERIFIED (PLAYWRIGHT 01-09)` | *Lead QA Director* |
| **Phase 28: QR Consolidated vs Per-Item Toggle, Zero `store_branch` on RTV, `13:00` Auto Follow-Up & Per-Item `.xlsx` Sync** | Live Production & Full E2E | `VERIFIED (PLAYWRIGHT 01-10)` | *Lead QA Director* |
| **Phase 29: Incident Email Theme, `RMASTATUS` Follow-Ups, Encrypted Scoped `.xlsx` & Natural RMA Sorting** | Emails, Exports & Admin Tables | `VERIFIED (UNIT + PLAYWRIGHT)` | *Lead QA Director* |
| **Phase 30: System-Wide `.xlsx` Password Protection (All Emails + All Browser Downloads)** | `xlsxCrypto`, `send-email`, & All Exporters | `VERIFIED (UNIT + BUILD)` | *Lead QA Director* |



---

## Addendum (2026-12-03): 10-Day Follow-Up, Driver Pickup, Test Live Previews, Strict DR/PO, Case Pack Count, & Separated Scheduler Logs

> Full end-of-day Playwright verification queue is maintained in `docs/PLAYWRIGHT_VERIFICATION_QUEUE.md`.

- [ ] **TC-20261203-01 (Auto-Dispose Dates & Closed Status)**: Verify Auto-Dispose email includes `MMM DD, YYYY` dates in Day 0–Day 10 rows (with header `Day & Manila Date (MMM DD, YYYY)`) and renders `Step 4 – RMA Closed` as `Case Closed (MMM DD, YYYY HH:mm)` | `Auto-Scrapped (>10 Days)` (never `Open`).
- [ ] **TC-20261203-02 (Driver Pickup Recipients & Day-N Accuracy)**: Verify Driver Pickup (Debit Claim & Replacement) sends to the exact same Supplier + Internal recipients as 10-day follow-ups, highlights the recorded `picked_up_at` timestamp, and marks Day 5 pickup in `1 min / day` Test Mode on **Day 5** (preserving Days 1–4 follow-up history and halting Days 6–10).
- [ ] **TC-20261203-03 (Test Mode Live Production Recipient Preview)**: Verify all Test Mode emails (New RMA, Pickup Debit/Replacement, Restock, Scrap, Follow-Up, Auto-Dispose, Daily Matrix/Summary/Audit Matrix, Invites) show **Would Send in LIVE Production — TO / CC** inside the yellow banner without emailing live recipients.
- [ ] **TC-20261203-04 (DR Overwrite & Delete Bug Fix)**: Verify a PO-only RMA (`PO-30832`) leaves `Delivery Receipt (DR) #` blank in `QuickRMAActionModal`, `RmaEmailEditorView`, and `.xlsx` alerts, and deleting DR persists cleanly after saving and reloading.
- [ ] **TC-20261203-05 (Public Portal Case Pack Count & 7 Defect Reasons)**: Verify selecting `Unit = case` displays the required `Pieces per Case` input, live piece total, and physical count reminder, and verify the Defect Reason dropdown shows the exact 7 approved items starting with `1- Damaged Box / Damaged Packaging` and `2- Crushed / Dented Can`.
- [ ] **TC-20261203-06 (3 Daily Excel Toggles & Split IMAP / Follow-Up Logs)**: Verify **Settings → Schedules** shows 3 independent checkboxes (`Overall RMA Matrix`, `Daily RMA Summary`, `3-Tab Audit Matrix`) and two clearly separated diagnostic cards: **Inbound Edited Excel Reply Sync (IMAP)** vs. **Outbound 10-Day Daily Follow-Up & Auto-Dispose**.
- [x] **TC-20261203-07 *(SUPERSEDED — Single-Item RMA Architecture)***: Multi-item Batch RMAs have been removed. Verify standalone single-item RMAs expose `Warehouse Location`, `Account Executive (AE)`, and `AE Email` directly in `QuickRMAActionModal`, `RmaEmailEditorView`, and Column C of the 4-column single-item RMA Alert `.xlsx` mirror.
- [ ] **TC-20261203-08 (Dedicated `10-Day SLA Auto-Disposed` Email Profile in Settings & Routing)**: Verify Settings → Per-Email Recipient Manager (11 Email Profiles) and the 10-Calendar-Day Pickup Follow-Up Schedule card both expose `10-Day SLA Auto-Disposed (>10 Days)` (`rma_auto_disposed`) in Live Mode and Test Mode, and verify Auto-Dispose (>10 Days) sends to `rma_auto_disposed` recipients instead of falling back to `mgan@pingconmarketing.com` while still blocking any external supplier emails.
- [ ] **TC-20261203-09 (`RMA Restocked` Email Includes Damaged Item Photos)**: Mark a single-item RMA with uploaded intake photos as **Restocked to Good Stock** (via Coworker Queue or 4-Choice Wizard) and verify the `[RMA Restocked]` email includes the `Damaged / Returned Item Photos` section inline (CID-inlined) and attaches the images in `POST /api/send-email`.
- [x] **TC-20261203-10 *(SUPERSEDED — Replaced by TC-20261204-01 & TC-20261204-02)***: Per-item batch checkboxes are permanently removed along with multi-item Batch RMAs.

---

## Addendum (2026-12-04): Full Removal of Multi-Item Batch RMAs (1 RMA = 1 Item) & Edit Claim Removal Safety

- [ ] **TC-20261204-01 (Public Portal Strictly Single-Item Intake & Sticky Reporter Details)**: Open Public Intake (`/`) on Desktop & Mobile. Confirm zero `"Add Another Item"` button and zero `"Queued Return Manifest"` card exist. Submit Item #1, confirm 1 unique RMA # and 1 unique QR code are generated, then start a second report and confirm reporter name, contact, and store/branch remain auto-saved while `"Session QRs"` multi-RMA sheet printing (`#rma-qr-batch-sheet-root`) still works.
- [ ] **TC-20261204-02 (Edit Consolidated Claim Removal Auto-Reset & Duplicate Email Prevention)**: Open an existing multi-RMA consolidated `RTV-...` claim in `SimpleSupplierRtvWizardModal`, remove one RMA from the claim, and confirm: (a) `[data-testid="removed-claim-rmas-notice"]` appears showing which RMA(s) will revert to `Pending`, (b) `[data-testid="wizard-send-pickup-email-checkbox"]` defaults to **unchecked** on edits, and (c) after saving, the removed RMA returns to `Pending` with its 10-day SLA clean and **zero** duplicate pickup email is dispatched unless explicitly checked.
- [ ] **TC-20261204-03 (Migrated Legacy `RMA-2026-0137-UGS9-1..4` & Legacy QR Scan Fallback)**: Verify `RMA-2026-0137-UGS9-1` is `picked_up` inside `RTV-2026-0038-94DD`, while `-2`, `-3`, and `-4` are `pending`. Confirm scanning the old printed QR `RMA-2026-0137-UGS9` resolves cleanly without error.
- [ ] **TC-20261204-04 (Zero Batch UI Remnants + Split Qty Preserved + REST API `400 BATCH_RMA_REMOVED`)**: Verify Customer Hub, Supplier Claims Hub, Quick Actions Modal (with `Split Qty` `-B`/`-C` still functional), Email Editor, Follow-Up Modal, and ReturnQRModal show zero batch/manifest UI remnants, and verify `POST /api/v1/rma` with `items.length > 1` returns `400 BATCH_RMA_REMOVED`.


---

## Batch 2026-12-05 Manual QA Checks
- [ ] **Missing Barcode Clearing:** Edit an unlabeled RMA in Quick Actions to save a real barcode → verify `"🏷️ Missing Barcode"` disappears immediately in Quick Actions, Supplier Claims, Customer Hub, and Pending Barcodes.
- [ ] **Supplier Emails Directory Role & Mode Isolation:** Log in as `viewer` → confirm Supplier Directory is hidden from Sidebar and Settings; log in as `admin` / `super_admin` → verify Live vs. Test directories are isolated and support multiple `To` & `CC` emails.
- [ ] **Excel Dropdown & Auto-Upsert:** Open a New RMA Alert `.xlsx` in Excel → verify `Supplier / Vendor Name` has a working dropdown of saved suppliers, allows manual typing, and auto-populates `To`/`CC` emails; verify manual entries upsert into the active mode's Supplier Emails Directory on sync.
- [ ] **Public Supplier RTV Dropdown:** Verify Supplier Name dropdown lists saved directory names and tallies saved `To`/`CC` emails on submit.
- [ ] **Instant-QR Reliable DB Sync:** Submit a new RMA → verify QR appears instantly with `"Saving to database..."` → `"Confirmed saved to records"`, and verify error banner + **Retry Save** when offline/failing.
- [ ] **New RMA Email Photos + Subject-Matched `.xlsx` Attachment:** Submit a new RMA with damaged-item photo(s) → confirm the QR card renders without white screen, and the delivered email includes both inline `PROOF PHOTOS` / photo attachments AND `<RMA-YYYY-NNNNN-XXXXX>.xlsx` (matching the exact email subject with no date/time suffix).
- [ ] **Process Consolidated Batch Button:** Select 2+ RMAs in Supplier Claims Hub and click **⚡ Process Consolidated Batch** → confirm `SimpleSupplierRtvWizardModal` opens cleanly with zero white screen.


---

## Section 2026-12-09: Critical Bug Fixes & Static Reference Regression Checks
- [x] **TC-SUP-01 (Strict Pending Assignment — 3-Case Rule)**: Verify blank supplier stays `Pending Assignment` (zero catalog `products.supplier_name` fallback, zero external supplier email); explicit Supplier RTV name in Supplier Directory emails directory TO/CC; explicit Supplier RTV name not in directory saves name and stays internal-only.
- [x] **TC-PHO-01 (RMASTATUS Follow-Up Proof Photos & Race Guard)**: Verify `daily-followup` skips `media_upload_pending: true` / fresh (<3 min) empty-photo RMAs, inlines proof photos via CID (with Google Drive thumbnail retry & clickable link fallback).
- [x] **TC-RUN-01 (Zero Undefined References & Hard-Refresh Stability)**: Verify `npm run lint:undef` exits 0 (0/122 undefined references) and `/admin` hard refresh + all 7 sidebar tabs pass Playwright with zero `pageerror` / `ReferenceError`.

---

## Section 2026-12-09 (Batch 2): Customer Hub Stage-Driven Overhaul, Credit Memo Direct Entry & Parity Fixes
- [ ] **TC-CHUB-01 (No 10-Day Countdown in Customer Hub)**: Verify Customer Hub table/cards/menus display zero 10-day SLA countdown badges, zero `Sent: N` counters, and zero `"10-Day SLA"` tooltips while Supplier RTV retains its 10-day countdown.
- [ ] **TC-CHUB-02 (Stage-Driven Row Actions & QR Gating)**: Verify `pending` → `Dispatch Pickup` (row button & QR scan), `pickup_dispatched`/`partial_received` → `Confirm Arrival` (loads full batch), `complete_received` → `Process Resolution` (+ per-row `Reject Claim`, `+ Credit Memo`, `Send to Supplier RTV` in `...`), and `resolved`/`rejected` → `Edit Resolution` / `Details`.
- [ ] **TC-CHUB-03 (Stage-Aware Bulk Bar & Same-Customer Reject Guard)**: Verify bulk bar renders only valid stage action(s) + `Print QRs (N)` + `More Actions ▾` (`Send to Supplier RTV`, `Archive Selected`, `Move to Trash`) + `Deselect`, and blocks bulk `Reject Claim` across multiple customers/branches.
- [ ] **TC-CHUB-04 (Unified Single Reorder Pill)**: Verify Customer Hub displays a single interactive Reorder pill (`Reorder: No` / `Needs Reorder` / `✓ Reordered`) with zero legacy `Reorder: Pending` badge, matching the 3-state Reorder selector in `CustomerWarehouseReceiptModal`.
- [ ] **TC-CM-01 (Non-Blocking Credit Memo SKU/Price Entry)**: Verify clicking `+ Credit Memo` on an unassigned-SKU / ₱0.00 RMA opens `CreditMemoModal` directly with an inline warning and allows entering Product Name, optional SKU, and Unit Price (> ₱0.00) directly in Single or Consolidated mode.
- [ ] **TC-SCHED-01 (3-Schedule Browser Fallback & Invite Email Chips)**: Verify Admin browser fallback scheduler checks `matrixAutoSendTimePht`, `summaryAutoSendTimePht`, and `auditMatrixAutoSendTimePht` independently, and `CustomerRMAInvitesModal` renders `EmailChipInput` (`+ Add` + removable chips) across all 3 stream tabs in Live & Test modes.


---

## Section 2026-12-10: Separated Ledgers, Template Fixes, 3-Status Lifecycle & Scheduled Ledger Excel Reports

- [ ] **TC-LEDGER-01 (Supplier Debit Claim Template Guard & `Credit Memo #: RTV-...` Label)**
  * Open **Supplier RTV → Debit Claims Ledger** → click **Print Form** on any row.
  * Verify `SUPPLIER DEBIT CLAIM & PICKUP VALIDATION FORM` renders (never Customer Credit Memo) and the top-right reference label reads `Credit Memo #: RTV-...` while all other `"Debit Claim"` titles/purposes remain intact.
- [ ] **TC-LEDGER-02 (Customer Credit Memo & Replacement Clean Signature Blanks)**
  * Open **Customer Credit Memos** or **Customer Replacements** → click **Print Form** on a record without an assigned AE.
  * Verify `ACCOUNT EXECUTIVE` has no `"N/A"` text, `RECEIVED & ACKNOWLEDGED` has no `"(Customer Signature)"` text (clean blank above the line, `Signature Over Printed Name & Date` / `Customer Authorized Rep` below), and `FINANCE HEAD` remains editable (`Analiza B. Benoza`).
- [ ] **TC-LEDGER-03 (3-Status Lifecycle + Multi-Chip Deduction SI #(s) + Admin Delete/Void)**
  * Verify `Acknowledged` is absent from all filters, dropdowns, badges, and modals.
  * Click **Update Status** on a Debit Claim or Credit Memo → select **Settled** → add 2 Deduction SI #(s) (`SI-2026-0412`, `SI-2026-0415`) → Save → reload and verify persistence, badges, table search, and `.xlsx` export column.
  * Verify Admin / Super Admin **Delete / Void** confirmation modal removes orphaned Debit Claim rows safely.
- [ ] **TC-LEDGER-04 (6 Separated Live Logs & 6 Mirrored Sandbox Logs — Strict Isolation)**
  * Verify Admin Sidebar groups **Customer Hub** (3 views) and **Supplier RTV** (3 views) with zero inline Live/Sandbox toggles on Live pages.
  * Verify **Test Mode Sandbox** mirrors all 6 separated views strictly showing `isTestRecord === true` records.
- [ ] **TC-LEDGER-05 (4 Dedicated `.xlsx` Ledger Reports & Disabled-by-Default Auto-Send Schedules)**
  * Verify all 4 ledger tabs have working **Download Excel (.xlsx)** and **Email Report Now** buttons.
  * Verify **System Settings → Email Recipients** lists all 4 ledger report profiles defaulting to `new_rma` recipients (strict Live vs. Test separation).
  * Verify **System Settings → Schedules** displays all 4 ledger auto-send schedules **disabled by default** (`enabled: false`), with frequency, optional date, Manila time picker, and **Send Now / Send Test** buttons.


---

## Debit Claims Ledger Overhaul QA Checklist (2026-12-10)
- [ ] **Sidebar Count Badge:** Confirm `Debit Claims Ledger` shows the live count pill on both Desktop sidebar and Mobile slide-out drawer, matching the `Total Debit Claims` KPI.
- [ ] **Multi-Select Bulk Bar:** Select 2+ debit claims and verify `Update Status (N)`, `Print Forms (N)`, `Export Selected (.xlsx)`, `Delete Selected (N)` (Admin/Super Admin), and `Clear` all work cleanly.
- [ ] **Compact Multi-RMA Rows:** Verify rows with 3+ RMAs display max 2 single-line RMA pills + clickable `+N more` expandable tray without bloating row height.
- [ ] **Date/Time & Total Pieces:** Confirm exact `YYYY-MM-DD HH:mm PHT` timestamps, `Total Pieces` column (`N pcs` + `M RMAs`), `Total Pieces Claimed` KPI, `SN` badges, sorting, and pagination.
- [ ] **Mobile Responsiveness (`390×844`):** Verify Debit Claims render as clean vertical cards (no horizontal table clipping or blank gaps) and the Print Form modal toolbar shows all preset buttons unclipped.

---

## Section 2026-12-11: Test/Live Isolation, Sandbox Tab Uniformity & Auto Daily Excel Date Controls
- [ ] **TC-ISO-01 (Test vs. Live Supplier Autocomplete Isolation):** In Test Mode, verify `SupplierInput`, `QuickRMAActionModal`, and `RmaEmailEditorView` only suggest Test Mode `rma_reports` and Test Supplier Directory entries (zero live `defaultSuppliers` or `products.supplier_name` leaks) and use unique mode-scoped `<datalist>` IDs.
- [ ] **TC-ISO-02 (Invites, PIN Requests & Archive/Trash Scope Isolation):** Verify `CustomerRMAInvitesModal`, `PinRequestsQueueModal`, and `ArchiveAndTrashTab` default to the active environment (`Live` vs. `Test`), scope all counts accordingly, and ensure `Empty Live/Test Trash (N)` only purges records in the active scope.
- [ ] **TC-SBX-01 (Sandbox 6-Tab Uniform Count Badges):** Open Admin → Test Mode Sandbox and confirm all 6 tabs display `(N)`, including `Sandbox Debit Claims (N)`.
- [ ] **TC-XLS-01 (Auto Daily Excel Date Window & Summary Target Day):** In **System Settings → Schedules**, verify **All Time / Rolling Days (`7/14/30/60/90`/custom) / Custom Date Range** applies to both `RMA-MATRIX.xlsx` and `RMA-AUDITMATRIX.xlsx`, and **Daily RMA Summary Target Day** (`Yesterday` default / `Today` / `Custom Date`) persists and is honored by both manual sends and scheduled cron runs.
- [ ] **TC-CUST-CAM-01 (Timestamp Camera Portal Isolation):** Open *Confirm Warehouse Arrival* and *Reject Claim*, launch **Timestamp Camera**, click inside the camera dialog and capture a photo; verify the parent modal remains open, the photo attaches without error, and the staff watermark tag displays properly.
- [ ] **TC-CUST-EMAIL-01 (Email Auto-Commit, Auto-Population & Phone → Email):** Type a customer email in `EmailChipInput` and click Submit directly without pressing Enter; verify the email auto-commits and appears in the Test Mode `"Would Send in LIVE Production"` banner. Verify *Confirm Warehouse Arrival* pre-fills editable Customer/Store Name & Emails and *Dispatch Pickup* / *Customer Directory* collect **Site Contact Email (Optional)** instead of Phone.
- [ ] **TC-CUST-FORM-01 (Simplified Customer Credit Memo / Replacement Modals & 3-Column Printable Forms):** Resolve a Customer RMA as Credit Memo and Replacement; verify Step 2 omits photo slots and Driver/ID/Plate fields (retaining `Processed By *`), and printable Letter/PDF forms omit Driver/Plate/ID/Contact rows with the 3-column signature block (**Finance Head** / **Warehouse Head** / **Customer / Store Representative**).
- [ ] **TC-CUST-LINK-01 (Same RMA Ref Supplier RTV Link, Post-Resolution Re-Scan & Reset Unlink):** Verify **Link / Forward to Supplier RTV** is hidden before resolution, appears after resolution on `step === 'done'` and on QR re-scan, reuses the exact same `rma_number` in Supplier RTV with a `Linked from Customer RMA` badge, keeps Customer & Supplier rows isolated on QR scan/edit/delete, and removes the linked Supplier RTV row when **Reset to Pending** is triggered on the Customer RMA.


---

## Batch 2026-12-12B: External Email Delivery Controls & Weekly Consolidated Supplier RMA Report
- [ ] **Settings → Email & Recipients (`ExternalEmailDeliveryCard`):** Both **Enable External Supplier Emails** and **Enable External Customer Emails** default to OFF (`Suppressed — Internal Only`) and persist independently for Live Mode vs. Test Mode.
- [ ] **Supplier & Customer Directories:** Per-contact `email_enabled` checkbox in Add/Edit form and inline one-click `Enabled` / `Suppressed` toggle persist cleanly; global-OFF notice banner displays when the corresponding global switch is OFF.
- [ ] **Zero-Leak Suppression & Banner:** With external supplier or customer emails disabled (globally or per contact), SMTP `To`/`Cc` excludes external addresses, internal recipients still receive the email, and the body displays **`Intended External Recipients (Not Sent — External Supplier/Customer Emails Disabled)`**.
- [ ] **Settings → Schedules (`WeeklySupplierReportCard`):** Day of Week (default Tuesday), Send Time PHT (default 1:00 PM / `13:00`), Content Date Range (default Past 7 Days / Weekly), and inclusion checkboxes persist across reload.
- [ ] **Weekly Report Preview & Test Mode Send:** **Preview (Dry Run)** groups 1 report per supplier with Sections A (Waiting Pickup), B (Completed / Resolved — including manually scrapped items as no longer available), and C (Auto-Scrapped >10-Day items noted as still physically held at the warehouse and available for pickup); **Send Test Consolidated Report Now** dispatches safely to Test Mode recipients with unencrypted `.xlsx` attachment and zero live supplier emails.


## Batch 2026-12-15: Consolidated Supplier Reports (2-Group Separation, 2-Tab `.xlsx`, Missing Price Warnings & UX Audit)
- [ ] **Accurate 2-Group Classification:** Open **Admin → Supplier RTV → Supplier Reports** and confirm picked-up `Debit Claim`, `Replacement`, `Credit Memo`, and `Restocked` items count under **`picked up`** (and appear in Group 2: **2. ALREADY PICKED UP — Resolved & Claimed** in Report Preview), never under `Not Picked Up`.
- [ ] **Strict Scrap & Late Pickup Rules:** Confirm raw intake `disposition` scrap text does not mark an active unpicked item as manually disposed, and a previously auto-scrapped item that is later picked up by a driver moves cleanly to **Already Picked Up**.
- [ ] **Missing Price (`₱0.00`) Warnings:** Confirm the **`Missing Prices`** filter pill, per-supplier **`N unpriced`** row badge (Desktop & Mobile), pre-send confirmation warning, email **`Price Notice`** banner + row-level **`Price Pending (₱0.00)`** badge, and `.xlsx` **`Price Status`** column + subtitle warning all appear when any item has a `₱0.00` price.
- [ ] **2-Tab `.xlsx` Workbook (`Not Picked Up` & `Already Picked Up`):** Download `.xlsx` for a supplier and verify both tabs exist, both start with Column A = `SN` (`1, 2, 3...`), include `Expiration Date` and `Price Status`, and Tab 2 includes dedicated `Driver Name` and `Pickup Date & Time` columns.
- [ ] **Desktop & Mobile UX Polish:** Confirm the Schedule panel is collapsed by default, `Report Preview` has a single smooth scroll container (no nested 520px iframe scrollbar), long `.xlsx` attachment names wrap cleanly on Mobile (`390×844`), and the 2-card email KPI strip stacks without horizontal clipping.

---

## Batch 2026-12-15B: Clone Live Records to Test Mode Sandbox & Zero-Email Leak Defense
- [ ] **TC-CLONE-TEST-01 (Live Row `⋯ More` Menu & Super Admin Role Gating):** Logged in as `super_admin`, open Live **Customer Returns**, **Supplier Claims (RTV)**, **Customer Credit Memos**, **Debit Claims Ledger**, and **Customer Replacements**; confirm `Clone to Test Mode` appears inside each row's `⋯ More` dropdown without crowding primary buttons. Log in as `inventory_staff` and confirm `Clone to Test Mode` is hidden.
- [ ] **TC-CLONE-TEST-02 (Non-Mutating Clone, Toast & Duplicate Guard):** Click `Clone to Test Mode` on a Live Customer RMA; confirm the toast displays `RMA-... → RMA-TEST-...` with `Open in Test Mode`, the Live row remains unmodified, and clicking `Clone to Test Mode` again opens **`Already Cloned in Test Mode`** with the `"Test Mode only — real suppliers and customers will not be emailed"` notice, `Open Existing Test Copy`, `Clone Another Copy`, `Cancel`, and `Escape` close.
- [ ] **TC-CLONE-TEST-03 (`Import from Live` Modal & Mobile `390×844` Ergonomics):** Inside **Test Mode Sandbox**, click **`Import from Live`**, switch across all 5 category tabs, clone a record, and confirm inline confirmation appears, `Done` is full-width and immediately clickable on Mobile (not obstructed by any toast), and there is zero horizontal overflow.
- [ ] **TC-CLONE-TEST-04 (`Linked from Live` Badge Parity & Zero-Email Leak Isolation):** Confirm the cloned record appears immediately in **Test Mode Sandbox** with the amber **`Linked from Live: <sourceRef>`** badge on both Desktop table rows and Mobile cards, and verify zero live supplier/customer/AE emails are present in the cloned record or reachable via Test Mode email dispatches.


---

## Batch 2026-12-16C: Resolution & Accounting Safeguards (Mandatory Unit Price Check & Linked 4-Choice Mode Selector)
- [ ] **TC-PRICE-GUARD-01 (Customer Hub Accounting Form Block & Inline Fix):** On a Customer Hub RMA with `₱0.00` unit price, confirm the red **`Missing Price`** badge appears; open 4-Choice Resolution → select **Customer Credit Memo** or **Customer Replacement** → verify the inline missing-price blocker lists the offending item and Step 2's Confirm & Release button is disabled until a valid unit price (`> ₱0.00`) is saved inline; confirm saving patches only `price`, `price_with_vat`, and `audit_trail` with zero full-table reloads and unlocks the printable form with accurate totals.
- [ ] **TC-PRICE-GUARD-02 (Supplier RTV Accounting Block vs. Scrap/Restock):** On a Supplier RTV RMA with `₱0.00` unit price, confirm **Scrap** and **Restock Good** remain unblocked, while **Debit Claim** and **Replacement / Exchange** block form release and printing (`SupplierPickupFormModal`) until valid unit prices are entered inline.
- [ ] **TC-MODE-SEL-01 (Linked Customer RMA ↔ Supplier RTV Mode Selector & Switcher):** On a Customer Hub RMA linked to an active Supplier RTV, click **Process Resolution** / **Edit Resolution** → confirm the **Choose 4-Choice Resolution Flow** modal opens with distinct **Customer Hub Resolution (Customer Accounting Flow)** and **Supplier RTV Resolution (Supplier Accounting Flow)** cards; open either stream and confirm the in-wizard active-flow banner and **Switch** button transition cleanly between streams with zero cross-contamination.

---

## Batch 2026-12-17B: Single Recipient Email & Semaphore Standard SMS Fallback
- [ ] **TC-SMS-01 (Removed `Site Contact Email` + PH Mobile Validation):** Open **Customer Directory** and **Dispatch Pickup Team**; confirm `Site Contact Email` is no longer shown, `Mobile # for SMS (Optional)` accepts `09XXXXXXXXX` / `+639XXXXXXXXX` (rejects invalid numbers), and saves normalized `09XXXXXXXXX` displaying `SMS: 09XX-XXX-XXXX`.
- [ ] **TC-SMS-02 (No-Email SMS Fallback & Follow-Up On-Demand SMS):** On a Customer/Supplier stop with **no Email TO** and a valid PH mobile #, confirm the inline SMS Fallback notice appears in **Dispatch Pickup**, **Warehouse Arrival**, and **Follow-Up** (`<= 160` GSM-7 chars = 1 Standard credit) and triggers `POST /api/send-email?action=send-sms` without spamming stops that already have an email.
- [ ] **TC-SMS-03 (Strict Test Mode SMS Sandbox Isolation):** In **Settings → Test Mode, Diagnostics & Portal**, confirm **Test Mode Sandbox Phone Number** runs as a **0-credit Dry-Run** when blank, routes exclusively to the saved Sandbox Phone with `[TEST] ` prefix when set, and never texts real customer/supplier numbers.


---

## Batch 2026-12-17C: Warehouse Receiving System API SKU → Supplier Auto-Assignment
- [ ] **TC-RCV-01 (Single-Supplier SKU Auto-Assignment — Live & Test Mode):** File a new Supplier RTV RMA with a SKU delivered by 1 supplier in the Warehouse Receiving System; confirm `supplier_name`, `Delivered: YYYY-MM-DD` badge, and `PO` auto-populate, Supplier Email auto-fills from the active mode's Supplier Directory (or registers a stub entry in the active mode's directory only), and the RMA alert email displays Supplier Name, Delivered Date, and PO Number.
- [ ] **TC-RCV-02 (Multi-Supplier Latest-Delivery Pick & Editable Switcher):** File/open a Supplier RTV RMA whose SKU was delivered by 2+ unique suppliers; confirm the supplier with the **most recent `delivered_at`** is deterministically selected (`Latest Delivery (1 of N receiving suppliers)` badge), open the RMA modal, switch to another matched supplier via **Switch Receiving Supplier** (or **Edit RMA Details**), and confirm `supplier_name`, `Delivered Date`, `PO Number`, and Supplier Directory emails update immediately via a single minimal `PATCH` with zero Live/Test cross-contamination.
- [ ] **TC-RCV-03 (No-SKU / Unmatched Fallback):** File a Supplier RTV RMA with no SKU or an unmatched SKU; confirm it retains `"Pending Assignment"` with no Delivered Date badge in the UI and no Delivered Date row in the RMA alert email.

---

## Batch 2026-12-17D: Email-Only Reporter Contact, Latest-Delivery Supplier Auto-Assignment & Egress-Safe Scoped Report Counts
- [ ] **TC-EMAIL-01 (Public Portal Email-Only Contact & `Mail` Icon):** Open Public Portal → verify Section 3/4 reporter contact displays the **`Mail`** icon (no `Phone` icon), `type="email"`, and `"Email Address *"` placeholder. Enter a phone number (e.g., `09171234567`) → confirm inline error appears, `localStorage` does not persist it, and submission is blocked until a valid email address is entered.
- [ ] **TC-SCOPE-01 (Stable `Supplier RTVs` KPI & Lazy-Loaded Archive/Trash + Sandbox):** Open Admin in Live Mode → verify the **Supplier RTVs** KPI count stays stable even after creating new Test Mode RMAs or archiving/trashing records. Confirm **Archive & Trash** and **Test Mode Sandbox** sidebar badges display accurate counts immediately (via zero-byte `HEAD` queries) while their row payloads only fetch when those tabs are clicked.


---

## Section: System-Wide Semaphore SMS Fallback Verification (Item #83)

- [ ] **TC-SMS-01 (Email-Primary Cost Guard — No Double-Spend)**
  * **Action**: Trigger any external supplier or customer notification (e.g., Customer Claim Rejected, Dispatch Pickup, Supplier Pickup, Weekly Report) for a contact that has BOTH a valid email address and a valid PH mobile (`09XXXXXXXXX`).
  * **Expected Behavior**: Email is dispatched normally; **zero** Semaphore SMS requests are fired (0 credits spent).

- [ ] **TC-SMS-02 (No-Email + Valid PH Mobile + External Toggles ON)**
  * **Action**: Clear email for a contact with a valid PH mobile (`+63 917-XXX-XXXX` normalized to `0917XXXXXXX`), ensure Global party toggle, per-type toggle, and Directory contact toggle are ON, and trigger the workflow.
  * **Expected Behavior**: Internal staff email sends normally AND a concise `<= 160`-char pure GSM-7 ASCII SMS is dispatched (1 Semaphore Standard credit) with an audit trail entry recorded on the RMA.

- [ ] **TC-SMS-03 (External Delivery Controls Enforcement — Toggle OFF)**
  * **Action**: Turn OFF either the Global Supplier/Customer switch, the specific notification type toggle (e.g. `rma_auto_disposed` default OFF or `customer_claim_rejected`), or the per-contact toggle in Supplier/Customer Directory.
  * **Expected Behavior**: External SMS is strictly blocked (0 Semaphore calls, 0 credits) and modals display the exact policy block reason.

- [ ] **TC-SMS-04 (Strict Test Mode Sandbox Phone Isolation)**
  * **Action**: In Test Mode with `Test Mode Sandbox Phone Number` blank, trigger an SMS fallback; then configure a sandbox number and trigger again.
  * **Expected Behavior**: Blank sandbox phone runs as a **0-credit dry-run** (Semaphore API not called). Configured sandbox phone routes strictly to the sandbox number with `[TEST] ` prefix and **never** texts any Live directory mobile number.

---

## Section: Vector PDF Email Attachment Parity & Multi-Page Pagination (Item #84)

- [ ] **TC-PDF-01 (Single-Item Dual-Copy Visual Parity — All 4 Form Types)**
  * **Action**: Trigger a pickup/resolution email for Supplier Debit Claim, Supplier Replacement, Customer Credit Memo, and Customer Replacement with 1 item and download the emailed `.pdf` attachment.
  * **Expected Behavior**:
    1. PDF opens at exact US Letter (`8.5" × 11"`) with razor-sharp selectable vector text (no fuzzy rasterized JPEG), crisp `₱` peso symbols, and compact file size (~10–20 KB).
    2. Layout matches printed Save-as-PDF (`SupplierPickupFormModal`): centered letterhead/title, side-by-side badges, `Driver's License (LTO): ___________________` (never `[Driver's License (LTO)]`), centered 50% dashed scissors cut-line pill (`✂ CUT HERE (50%) — SEPARATE COMPANY & SUPPLIER COPIES` / `CUSTOMER COPIES`), and **zero awkward empty gap** between the item table and the 3-column signature boxes.

- [ ] **TC-PDF-02 (Multi-Item Multi-Page Overflow Pagination)**
  * **Action**: Process a consolidated batch with 15–20+ line items and download the emailed `.pdf` attachment.
  * **Expected Behavior**: Automatically paginates cleanly across multiple US Letter pages per copy with `(Continued)` header strips, repeated 6-column table headers on overflow pages, `Page X of Y` footers, intact Totals + 3-Column Signatures block (never clipped or split), and compact file size well within SMTP / Vercel limits.
- [ ] **TC-CUST-ARRIVAL-MULTI-01 (Multi-RMA Confirm Warehouse Arrival, Zero-Egress Picker & Multi-Customer Isolation):**
  * Open **Confirm Warehouse Arrival** (`CustomerWarehouseReceiptModal`) on a single in-transit or incomplete Customer Hub RMA (both from Customer Hub row/bulk action and QR scan).
  * Click **Add RMA**, search by RMA #, store branch, product name, or SKU, and add one same-customer RMA and one different-customer RMA.
  * **Expected Behavior**: Zero extra Supabase `rma_reports` network requests are triggered; per-RMA Actual Received qty, shortage badges, Reorder Status, `✓ Mark All Expected`, and `Remove` buttons (visible only when `> 1` RMA is selected) work dynamically; when 2+ customers are present, the modal switches to **Per-Customer Arrival Notifications** so each customer receives a strictly scoped arrival email/SMS with zero cross-customer contact leakage; Desktop and Mobile layouts show zero nested double scrollbars and zero truncated product names, SKUs, or store branches.


---

## 2026-12-18 Verification: PO-First Receiving Lookup, Split-Brain Elimination & Processed-RMA Supplier Soft-Lock
- [ ] **TC-SUP-PO-01 (PO-First Auto-Assignment & Per-Supplier Dedup):** Submit a new Supplier RTV RMA for a SKU where Supplier A has a newer non-PO delivery and Supplier B has an older PO-bearing delivery (or Supplier B has both a newer non-PO and older PO delivery). Confirm Supplier B is auto-assigned with its exact PO transaction's `po_number` and `delivered_at` (`Latest PO Delivery` badge). Confirm fallback to the newest non-PO delivery occurs only when zero suppliers have a PO.
- [ ] **TC-SUP-SYNC-02 (Single Supplier Source of Truth):** Open any processed Supplier RTV RMA (e.g., `RMA-2026-00165-B87VL` linked to `RTV-2026-0044-UXCR`). Confirm the exact same supplier name displays in `Supplier Claims (RTV)`, `Edit Details & Documents`, `Debit Claims Ledger`, and the Weekly Supplier Report.
- [ ] **TC-SUP-LOCK-03 (Processed-RMA Supplier Soft-Lock & Warning Override):** Open **Edit Details & Documents** on an RMA with a Debit Claim, Supplier Replacement, or Credit Memo. Confirm the inline receiving switcher is hidden, the Supplier Name field is locked with the amber document badge, clicking **Unlock to Edit Supplier** displays the mismatch warning confirmation, and confirming + saving updates `rma_reports.supplier_name`, `supplier_pickup.supplier_name`, and `follow_up.supplier_name` together while appending `SUPPLIER_OVERRIDE_ON_PROCESSED_RMA` to `audit_trail`.

---

## 2026-12-21 Verification: End-to-End Email Workflows & Supabase Free-Tier Egress Protection (Item #87)
- [ ] **TC-EMAIL-AUDIT-01 (Day 0 Step 2 & Same-Day Catch-Up):** Submit a new Supplier RTV RMA after the scheduled PHT cron window. Confirm Step 1 alert sends immediately, `catchUpRequestedAt` is set in `daily_followup_config`, and the next 15-minute `cron-job.org` tick dispatches Step 2 (`RMASTATUS-...`) once on Day 0 (after photo sync) and stays silent Days 1–10 until Day 11 Auto-Dispose.
- [ ] **TC-EMAIL-AUDIT-02 (Supplier Pickup + Case Closed Recipients & Non-Silent Warning):** Complete a Supplier RTV Driver Pickup in `SimpleSupplierRtvWizardModal`. Confirm both `pickup_debit_claim`/`pickup_replacement` (with Vector PDF) and `followup_closed` include supplier TO + merged internal (`new_rma` + `supplier_followup`) CCs, and that an SMTP `{ success: false }` response renders `[data-testid="wizard-email-warning"]` in the Done step.
- [ ] **TC-EMAIL-AUDIT-03 (Customer Hub Dispatch, Arrival, Reject & Invites):** Verify Customer Hub Dispatch, Warehouse Arrival, and Claim Rejected emails include `from`, `fromName`, `text`, Live `ae_email` CC, and zero Live-to-Test email leakage; verify Customer Portal Invite surfaces an error when `/api/send-email` returns HTTP 200 `{ success: false }`.
- [ ] **TC-EGRESS-04 (2-Key Preflight & Deferred IMAP Logs):** Trigger `/api/send-email?action=daily-followup&respectSchedule=true` on a skipped tick and confirm `{ skipped: true, preflightOnly: true }` returns without querying Supplier/Customer Directories or `rma_reports`. Confirm idle IMAP sync ticks skip reading `email_reply_sync_logs`.

---

## 2026-12-21B Verification: Zero-Egress Email & SLA Transparency UX (Item #88)
- [ ] **TC-UX-EMAIL-01 (Table Delivery Strips & Day-0 SLA Hints):** Open **Supplier Claims (RTV)** and **Customer Returns & Credit Memo Hub**. Confirm the top hero banner displays the live External Email Delivery status strip (`External ON` vs. `Internal Only`), and Supplier Claims Day-0 rows display `Step 2: <date> <time>`, `Ext ON`/`Int Only` pill, and `Auto-Dispose: <date>` with zero extra Supabase network requests.
- [ ] **TC-UX-EMAIL-02 (Honest Timeline & Modal Delivery Banners):** Open an RMA with a supplier email while `Step 2` is set to `Internal Only` in Settings. Confirm `FollowUpTimelineCard` shows the 3-milestone strip (**Step 2**, **Driver Pickup**, **Auto-Dispose**), plain-English **`Step 3 – Pickup / Disposal`**, and an amber `Internal Team Only` routing banner instead of claiming external delivery. Verify `CustomerPickupDispatchModal`, `CustomerWarehouseReceiptModal`, and `SimpleSupplierRtvWizardModal` show matching `Internal Team Only` notices and adapted submit buttons.
- [ ] **TC-UX-SETTINGS-03 (Dead Checkbox Removal & Cross-Link):** Open **System Settings → Schedules & 10-Day SLA**. Confirm `Default Follow-Up ON for Customer Hub RMAs` is removed, the Supplier-RTV-only scope note + live `Step 2` / `Auto-Dispose` delivery badges appear, and clicking **Manage in Email & Recipients →** switches directly to `ExternalEmailDeliveryCard`.
- [ ] **TC-UX-MODAL-04 (Case Close Disclosure, Multi-RMA Copy & Mobile Customer Hub):** Verify `SupplierFollowUpModal` tucks `Case Close` behind collapsed **Advanced / Manual Case Close** with no duplicate `✓`; verify Consolidated Multi-RMA 4-Choice asks `"What do you want to do with these N items?"` without single-item `Expiry Date`; verify `CustomerHubTab` on `390×844` mobile renders stacked mobile cards with zero horizontal table clipping.

---

## 2026-12-21C Verification: Vercel Fluid Active CPU Optimization & Hobby Guardrails (Item #89)
- [ ] **TC-CPU-01 (Lazy Dynamic Imports & Vercel Hobby 12/12 + 2/2 Caps):** Confirm `api/send-email.js` has zero static top-level imports, `api/upload-photo.js` / `api/docs.js` / `api/_lib/xlsxCrypto.js` lazy-load heavy dependencies, `api/` stays strictly at `12/12` serverless functions, and `vercel.json` stays at `2/2` crons (`tests/unit/vercelCpuOptimization.test.mjs`).
- [ ] **TC-CPU-02 (Pre-Import Cron Preflight Early-Exit):** Invoke `/api/send-email?action=daily-followup&respectSchedule=true`, `daily-matrix&respectSchedule=true`, and `weekly-supplier-report&respectSchedule=true` outside their scheduled PHT windows or after same-day completion. Confirm HTTP 200 `{ success: true, skipped: true, preflightOnly: true }` returns in `<50ms` CPU without importing XLSX/crypto/SMTP modules, while `catchUpRequestedAt`, `testAutoCronEnabled`, companion reports, and enabled ledger schedules still execute normally.
- [ ] **TC-CPU-03 (IMAP Reply Sync Quiet Hours, 10-Min Cooldown & 0-Open-RMA Fast-Skip):** Confirm automated `sync-email-replies` ticks return `QUIET_HOURS_PHT` during `20:00–07:00 PHT`, `SYNC_COOLDOWN` within 10 minutes of the last run, and `NO_ACTIVE_RMAS_AWAITING_REPLY` when 0 open RMAs exist (never opening an IMAP TLS socket), while manual Admin `"Sync Now"` clicks and `force=true` / `ignoreQuietHours=true` always bypass quiet hours.
- [ ] **TC-CPU-04 (`cron-job.org` PHT Windows & Frontend Polling):** Confirm Admin IMAP auto-poll runs every 15 minutes (`src/App.jsx`), `.github/workflows/rma-scheduler.yml` is manual `workflow_dispatch` only, and `docs/WHOLESALE_RMA_OPERATIONS_GUIDE.md` documents the recommended PHT business-hour `cron-job.org` schedules (<10% monthly Vercel Fluid Active CPU & <5% Supabase egress).

---

## 2026-12-21E Verification: Zero Native Browser Popups (`ConfirmActionModal` & Global In-App Toast — Item #91)
- [ ] **TC-NOPOPUP-01 (Destructive & Warning Confirmations Use `ConfirmActionModal`):** Trigger Rotate/Revoke API Key, Delete Supplier/Customer Directory contact, Revoke/Delete Customer RMA Invite, Delete Pending Barcode, Delete PIN Request, Reset Cooldowns / Delete QR Access Profile, Remove Historical Product Version, Reset 4-Step RTV / Customer Return Timeline, and Reset Demo Data. Confirm every action opens the in-app `ConfirmActionModal` (`z-[160]`, mobile bottom-sheet / desktop centered card) cleanly above parent modals with Cancel + non-dismissible loading spinner on Confirm, and zero native `window.confirm` popups.
- [ ] **TC-NOPOPUP-02 (Validation, Export & Error Notices Use In-App Toasts / Banners):** Click Export Excel on an empty list, enter invalid split quantities or missing Credit Memo fields, or simulate an API error in QuickRMAActionModal / SupplierClaimsTab / PortalAccessQRModal / ApiKeysManagementSection. Confirm feedback appears via `[data-testid="global-app-toast"]` (`z-[180]`) and/or inline modal error banners with zero native `window.alert` popups.
- [ ] **TC-NOPOPUP-03 (Static Guard & Free-Tier Compliance):** Run `node --test tests/unit/noNativeBrowserPopups.test.mjs` and confirm 0 active `confirm`/`alert`/`prompt` calls in `src/` (excluding `src/archive_v1/`), 0 extra Supabase queries, and `12/12` Vercel `api/` functions unchanged.


---

## 2026-12-23 Verification: Hide Zero-RMA Suppliers in Supplier Reports & Merge Duplicate Supplier/Customer Names (Item #93)
- [ ] **TC-MERGE-01 (Hide Orphaned Zero-RMA Suppliers in Supplier Reports):** Rename all RMAs from `Gains Group Inc` to `Gains Group Inc.` so `Gains Group Inc` has 0 active Supplier RTV RMAs while still existing in Supplier Directory. Open **Supplier RTV → Supplier Reports** and confirm `Gains Group Inc.` appears while orphaned `Gains Group Inc` (`0 not picked up`) is completely hidden.
- [ ] **TC-MERGE-02 (Merge Duplicate Suppliers — Live & Test Isolation):** In **Supplier Directory**, select 2+ duplicate supplier names (or click **Merge Duplicates** from **Supplier Reports**), pick or type the canonical name, verify the live preview (RMAs count, Debit Claims count, consolidated TO/CC/SMS/aliases, and Live-only Saved Products checkbox), and confirm. Verify all matching Live RMAs, Debit Claims, weekly report overrides, and directory entries consolidate cleanly without affecting Test Mode Sandbox records.
- [ ] **TC-MERGE-03 (Merge Duplicate Customers — Address & Credit Memo Consolidation):** In **Customer Directory**, select 2+ duplicate customer/store names, pick or type the canonical name (and choose preferred pickup address if entries differ), preview affected Customer Hub RMAs & Credit Memos, and confirm. Verify `store_branch`, `customer_pickup.destination_name`, `credit_memos`, and consolidated directory entry + `aliases` update cleanly on both Desktop (`1440×900`) and Mobile (`390×844`) with zero horizontal overflow and zero native popups.
