---
trigger: always_on
description: Always-on Senior Frontend and UX engineering standards for modal/form state coherence, honest labels, layout containment, and risk isolation.
---

# Senior Frontend & UX Standards

Apply these standards before proposing or implementing any UI, modal, drawer, or form changes in this repository:

## 1. Mode & State Coherence Before Adding Controls
- Before adding a new input, toggle, or action button to any existing modal or form, inspect every existing control across all active modes and states:
  - **Single-RMA vs. Consolidated Multi-RMA Claim/Form** (standalone single-item RMA vs. multi-RMA consolidated `RTV-` / `BUF-` / Credit Memo forms)
  - **Public Intake vs. Admin Operations**
  - **Customer Return vs. Supplier RTV** (e.g., Store/Branch fields vs. Vendor/Supplier fields)
- **Hide, merge, or conditionally render** controls that become redundant, contradictory, or unsafe in a given mode—never stack new fields on top of obsolete or conflicting ones.
- Audit modal/card headers and footers for duplicate or competing action buttons; keep one clear primary action per active state.

## 2. Honest Labels & Plain Operational Language
- Field labels, placeholders, and hints must accurately match the **native input format** and behavior (e.g., date, time, 24-hour clock, numeric quantities, units).
- Use plain, task-oriented warehouse and finance wording. Avoid technical, legalistic, or internal jargon in user-facing buttons and labels (for example, never use `"Restitution"` in buttons—use clear terms like `"Refund"`, `"Replacement"`, `"Credit Memo"`, or `"Resolution"`).

## 3. Isolate Risky Overrides Behind Collapsed Disclosure
- Never expose raw IDs (UUIDs, folder/record IDs), environment/sandbox overrides, force-status overrides, or destructive/diagnostic controls inline with routine operator fields.
- Tuck them behind a clearly labeled, **collapsed-by-default** `"Advanced / Danger Zone"` disclosure section.

## 4. Layout Containment, Scrolling & Input Sizing
- **Avoid nested double scrollbars**: Design modals and drawers with a single predictable scroll region (sticky header/footer with one scrollable body), avoiding scrollable containers nested inside an already-scrolling modal body.
- **Prevent text and name truncation**: Give inputs, dropdowns, and summary fields sufficient width (`min-w-*`, responsive column spans, or full-width stacking on mobile) so product names, SKUs, supplier/customer names, and store branches remain readable without premature clipping.
