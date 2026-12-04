---
name: ux-audit
description: >-
  Run a read-only visual UX audit for a user-specified page, modal, or flow using a fast targeted Playwright screenshot script (no full test suite, no source edits). Captures Stream/Mode variants and Desktop vs Mobile PNGs into a temporary gitignored folder, visually inspects every screenshot as a strict Senior Frontend/UX Engineer judging from a warehouse/finance user perspective, cleans up temporary artifacts, and outputs a prioritized fix plan waiting for user approval.
---

# UX Audit (`/ux-audit`)

Perform a strict, **read-only** visual UX review of the specific page, modal, or user flow named by the user.

## Non-Negotiable Constraints
- **DO NOT edit any application source files, styles, config, or `tests/` specs** during the audit.
- **DO NOT run the full Playwright test suite** (never invoke all `tests/*.spec.js` tests).
- **DO NOT mutate live database records or send real emails**: prefer Test/Sandbox mode, read-only state setup, or Playwright `page.route(...)` stubs if form submission or uploads are needed to open a target modal.
- **Wait for explicit user approval** after delivering the prioritized findings before editing any files.

---

## Step 1: Confirm Target Scope
1. Identify the exact page, modal, or flow the user specified with `/ux-audit`.
2. If the user invoked `/ux-audit` without naming a target page/modal/flow, ask them which target to audit before launching Playwright.

## Step 2: Capture Fast Targeted Screenshots via Playwright
1. Check whether the local Vite dev server is already listening on `https://localhost:5173`. If not, start `npm run dev` temporarily in the background (and remember to stop it during cleanup).
2. Create a minimal, targeted Playwright script inside `scratch/ux-audit/` (for example `scratch/ux-audit/capture.mjs` and screenshots in `scratch/ux-audit/screenshots/`). Note that `scratch/` is already listed in `.gitignore`.
   - Use `import { chromium } from '@playwright/test'` with `ignoreHTTPSErrors: true` (matching `playwright.config.js`).
   - Load `tests/.auth/admin.json` as `storageState` when auditing `/admin` views (if present).
   - Navigate **only** to the target page/modal/flow.
3. Capture clear full-page and modal/drawer screenshots covering all applicable states:
   - **Single-RMA** state vs. **Consolidated Multi-RMA** state (when claim/form consolidation modes exist on the target flow).
   - **Relevant role/stream variants** when applicable (e.g., Public vs. Admin, Customer vs. Supplier RTV).
   - **Desktop** (e.g., `1440x900`) and **Mobile** (e.g., `390x844`) viewports when responsive behavior applies.
   - If a modal scrolls, also capture a scrolled-to-footer view so footer actions and nested scrollbars are visible.
4. Run only that targeted capture script (`node scratch/ux-audit/capture.mjs`) and confirm the PNG files exist.

## Step 3: Visually Inspect Every Screenshot PNG
1. Open and inspect **every captured PNG** directly with `read_file`.
2. **Ignore the source code temporarily** and judge the rendered UI strictly as a Senior Frontend/UX Engineer evaluating it through the eyes of a real warehouse or finance operator:
   - **Illogical, Duplicated, or Contradictory Widgets**: Are any fields/toggles leftover from another mode (e.g., Single-RMA vs. Consolidated Claim, Customer vs. Supplier RTV, Public vs. Admin), duplicated, or giving conflicting instructions?
   - **Labels vs. Actual Input Formats**: Do labels/placeholders match the native control and expected format (date/time, 24h vs. 12h, number/unit)? Is there confusing jargon (such as `"Restitution"`) instead of plain operational terms?
   - **Footer Button Redundancy**: Are modal/drawer footer actions duplicated, cluttered, poorly ordered, or missing a clear primary vs. cancel hierarchy?
   - **Nested Double Scrollbars & Overflow**: Are there nested scrollbars inside a scrollable modal, clipped content, or horizontal overflow on Desktop/Mobile?
   - **Truncation & Width Cramping**: Do product names, SKUs, store branches, supplier names, or button labels truncate prematurely?
   - **Exposed Risky Controls**: Are raw IDs, environment overrides, or dangerous actions sitting inline instead of tucked behind a collapsed `"Advanced / Danger Zone"` toggle?

## Step 4: Clean Up Temporary Files
1. Remove `scratch/ux-audit/` completely (both the capture script and all temporary PNG screenshots).
2. Stop any dev server process you started solely for the audit.
3. Run `git status --short` to verify no source changes or untracked screenshot artifacts remain.

## Step 5: Present Prioritized Findings & Wait for Approval
Output a concise, prioritized audit report grouped by severity (`P0 Critical`, `P1 High`, `P2 Polish`) and concrete action type:
- **Remove** (dead, redundant, or contradictory controls)
- **Hide / Conditionalize** (mode-specific fields, or risky overrides to tuck into `"Advanced / Danger Zone"`)
- **Merge** (duplicated inputs, overlapping status/action controls, or redundant footer buttons)
- **Reorganize / Fix Labels & Sizing** (honest format labels, jargon removal, single scroll container, wider inputs/columns)

Specify which viewport and mode (`Desktop` vs. `Mobile`, stream/consolidation variant) exhibited each issue, then **stop and ask for the user's approval** before making any code edits.
