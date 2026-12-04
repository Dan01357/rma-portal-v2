# Playwright End-of-Day Verification Queue — 2026-12-03

> **Purpose:** Consolidated checklist of all new implementations & bug fixes completed on **2026-12-03**, prepared so Playwright E2E/visual tests can be executed in a single end-of-day batch to conserve tokens during development.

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
  6. Add to manifest and submit → assert `pieces_per_case: 24` persists in the queued manifest card (with inline editable `Pcs/Case`) and on the submitted RMA payload.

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

## 10. Multi-Item Per-Item `Warehouse Location`, `Account Executive (AE)`, & `AE Email`
- **Files Changed:** `src/utils/rmaAlertXlsx.js`, `api/_lib/imapReplySyncHandler.js`, `src/components/QuickRMAActionModal.jsx`, `src/components/RmaEmailEditorView.jsx`, `api/_lib/rmaEmailEditHandler.js`, `src/utils/followUpWorkflow.js`
- **What to Verify with Playwright:**
  1. Open a multi-item (2+ line items) Test RMA in **Quick Actions → Edit Details** (`QuickRMAActionModal`):
     - Assert each item card inside `Batch Line Items` renders its own **Warehouse Location**, **Account Executive (AE)**, and **AE Email** inputs (`Batch item 1 warehouse location`, `Batch item 1 AE name`, `Batch item 1 AE email`, etc.).
     - Set distinct values for Item #1 (`Rack A1`, `AE One`, `ae1@pingconmarketing.com`) vs Item #2 (`Rack B4`, `AE Two`, `ae2@pingconmarketing.com`), save, reopen, and verify each item retains its own values.
  2. Open the same multi-item RMA in **Edit RMA Details & Documents** (`RmaEmailEditorView` via `/intake?token=...&editRma=...`):
     - Assert per-item **Warehouse Location**, **Account Executive (AE)**, and **AE Email** inputs appear inside each `Manifest Line Items` row (`Item #1 Warehouse Location`, `Item #1 AE Name`, `Item #1 AE Email`) and save cleanly via `PATCH /api/v1/rma-email-edit`.
  3. Generate the multi-item RMA Alert `.xlsx` (`buildRmaAlertXlsxBytes`):
     - Assert the top summary table keeps `Batch Suppliers` as a read-only summary (`Auto-summarized from item suppliers below`) and does **not** render whole-RMA yellow editable `Warehouse Location`, `Account Executive (AE)`, or `AE Email` rows at the top.
     - Assert `MANIFEST LINE ITEMS` includes per-item **`Warehouse Location`**, **`Account Executive (AE)`**, and **`AE Email`** columns with each item's distinct values, and verify `extractRmaUpdatesFromXlsxBuffer` parses them back per item.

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

## 13. Per-Item Batch Selection for Debit Claim / Replacement Forms & Independent Item Status
- **Files Changed:** `src/utils/rmaHelpers.js`, `src/components/SimpleSupplierRtvWizardModal.jsx`, `src/services/catalogService.js`, `src/services/supplierClaimService.js`, `src/utils/followUpWorkflow.js`, `src/components/SupplierClaimsTab.jsx`, `src/components/CustomerHubTab.jsx`
- **What to Verify with Playwright:**
  1. Create or open a multi-item Test Batch RMA (e.g., 2+ items under one `RMA-TEST-...` ticket), then open the 4-Choice / Driver Pickup Wizard (or scan a single RMA and add/bundle a Batch RMA).
  2. Assert `[data-testid="batch-per-item-selector"]` renders checkboxes for each individual item inside the batch RMA (with quick buttons `Match <Supplier>`, `Open Only`, `All`, `Clear`).
  3. Uncheck Item #2 so **only Item #1** (plus any single-item RMA) is checked, verify the `Per-Item Scoped` badge and line-item summary update to include **only** the checked item(s), and complete **Return to supplier for Debit Claim** (or **Replacement / Exchange**).
  4. Verify the generated **Debit Claim / Replacement Form** (`SupplierPickupFormModal`), PDF attachment, `POST /api/send-email` payload, and saved `RTV-` claim record contain **only Item #1** (never Item #2).
  5. Reload the portal and check **Supplier Hub** / **Customer Hub** / **FollowUpTimelineCard**:
     - Assert **Item #1** shows `Picked Up — Debit Claim` / `RTV-...`.
     - Assert **Item #2** remains **`Pending`** (`Open` for 10-day SLA follow-up), without inheriting Item #1's picked-up status or `RTV-` claim ID.
