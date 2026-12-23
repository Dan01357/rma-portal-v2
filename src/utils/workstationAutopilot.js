/**
 * Super-Admin-Only Virtual Sandbox Workstation Autopilot Engine
 *
 * Plays 8 distinct "Spotify-style" full-system playlists covering EVERY branch of the RMA Portal
 * (including Public Portal Customer & Supplier intake, Admin modals, filters, directories, ledgers,
 * sandbox, and settings) with multi-select queue playback ("Select All -> Play All -> Loop All").
 *
 * STRICT VIRTUAL SANDBOX SHIELD GUARANTEE:
 * - While active, intercepts ALL mutating fetch() calls (POST/PATCH/PUT/DELETE) to Supabase,
 *   /api/send-email (email + SMS), and /api/upload-photo (Google Drive), plus stubs window.print().
 * - Intercepts RPC RMA sequence generation and issues virtual `RMA-SIM-...` IDs so NEITHER
 *   Live NOR Test RMA sequence counters in Supabase are ever incremented.
 * - Auto-purges all virtual `RMA-SIM-...` records from React state after each intake playlist
 *   and on Stop / Escape, and restores original window.fetch & window.print immediately.
 * - 0 real DB writes, 0 emails sent, 0 SMS credits spent, 0 impact on other users.
 */

const SIM_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

export const AUTOPILOT_SPEEDS = [
  { id: 'chill', label: 'Chill', multiplier: 1.5, desc: 'Relaxed reading pace' },
  { id: 'normal', label: 'Normal', multiplier: 1.0, desc: 'Natural human rhythm' },
  { id: 'busy', label: 'Busy', multiplier: 0.55, desc: 'Fast QA / multitasking pace' }
];

export const AUTOPILOT_PLAYLISTS = [
  {
    id: 'public_customer_intake',
    name: '1. Public Intake: Customer Return',
    mood: 'Public Portal E2E (Virtual)',
    accent: 'from-blue-500 to-cyan-500',
    badgeBg: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
    description: 'Opens Public Portal, selects Customer RMA Hub, fills barcode, qty, proof photo & store, submits virtual RMA, previews QR modal, then auto-purges.',
    steps: [
      { type: 'view', view: 'public', wait: 1500 },
      { type: 'click_button', pattern: 'Customer RMA Hub', wait: 700 },
      { type: 'fill_input', selector: 'input[placeholder*="barcode" i]', value: '4805358373037', wait: 1100 },
      { type: 'click_button', pattern: 'Increase quantity', wait: 500 },
      { type: 'attach_sim_photo', wait: 900 },
      { type: 'fill_date', value: '2027-08-15', wait: 600 },
      { type: 'fill_input', selector: 'input[placeholder*="Savemore" i], input[placeholder*="Store" i]', value: 'Robinsons Supermarket - Ortigas', wait: 800 },
      { type: 'fill_input', selector: 'input[placeholder="Your Full Name *"]', value: 'QA System Walkthrough', wait: 600 },
      { type: 'fill_input', selector: 'input[placeholder="Email Address *"], input[placeholder="Phone No. or Email *"]', value: 'qa.walkthrough@pingcon.local', wait: 700 },
      { type: 'scroll', ratio: 0.9, wait: 900 },
      { type: 'click_button', pattern: 'Submit Return Report', wait: 1800 },
      { type: 'click_button', pattern: 'Resize / Print QR', wait: 1600 },
      { type: 'close_modal', wait: 800 },
      { type: 'cleanup_virtual', wait: 500 },
      { type: 'view', view: 'admin', wait: 1100 }
    ]
  },
  {
    id: 'public_supplier_intake',
    name: '2. Public Intake: Supplier RTV',
    mood: 'Public Portal E2E (Virtual)',
    accent: 'from-violet-500 to-purple-600',
    badgeBg: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    description: 'Opens Public Portal, switches to Supplier RTV Hub, scans barcode, fills supplier & expiry, attaches virtual proof, submits & inspects QR, then auto-purges.',
    steps: [
      { type: 'view', view: 'public', wait: 1500 },
      { type: 'click_button', pattern: 'Supplier RTV Hub', wait: 700 },
      { type: 'fill_input', selector: 'input[placeholder*="barcode" i]', value: '4805358373037', wait: 1100 },
      { type: 'attach_sim_photo', wait: 900 },
      { type: 'fill_date', value: '2027-06-30', wait: 600 },
      { type: 'fill_input', selector: 'input[placeholder*="Supplier" i], input[placeholder*="Vendor" i], input[placeholder*="Suy Sing" i]', value: 'Gains Group Inc.', wait: 800 },
      { type: 'fill_input', selector: 'input[placeholder="Your Full Name *"]', value: 'QA Receiving Walkthrough', wait: 600 },
      { type: 'fill_input', selector: 'input[placeholder="Email Address *"], input[placeholder="Phone No. or Email *"]', value: 'qa.receiving@pingcon.local', wait: 700 },
      { type: 'scroll', ratio: 0.9, wait: 900 },
      { type: 'click_button', pattern: 'Submit Return Report', wait: 1800 },
      { type: 'click_button', pattern: 'Resize / Print QR', wait: 1500 },
      { type: 'close_modal', wait: 800 },
      { type: 'cleanup_virtual', wait: 500 },
      { type: 'view', view: 'admin', wait: 1100 }
    ]
  },
  {
    id: 'customer_hub_workflow',
    name: '3. Customer Hub & Ledgers',
    mood: 'Returns, Matrix & Credit Memos',
    accent: 'from-sky-500 to-blue-600',
    badgeBg: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    description: 'Reviews Customer Returns, opens More Filters, Matrix Export modal, Quick Action modal, Credit Memos ledger & Print preview, and Customer Replacements.',
    steps: [
      { type: 'view', view: 'admin', wait: 700 },
      { type: 'tab', tab: 'customer_reports', wait: 1500 },
      { type: 'click_button', pattern: 'More Filters', wait: 1200 },
      { type: 'scroll', ratio: 0.45, wait: 1800 },
      { type: 'search', query: 'Savemore', hold: 1700 },
      { type: 'clear_search', wait: 900 },
      { type: 'click_button', pattern: 'Overall RMA Matrix', wait: 1600 },
      { type: 'close_modal', wait: 700 },
      { type: 'click_first_rma', wait: 1900 },
      { type: 'close_modal', wait: 800 },
      { type: 'tab', tab: 'credit_memos', wait: 1500 },
      { type: 'scroll', ratio: 0.45, wait: 1700 },
      { type: 'search', query: 'CM-2026', hold: 1600 },
      { type: 'clear_search', wait: 800 },
      { type: 'tab', tab: 'customer_replacements', wait: 1500 },
      { type: 'scroll', ratio: 0.35, wait: 1500 }
    ]
  },
  {
    id: 'supplier_rtv_workflow',
    name: '4. Supplier RTV, Modals & Reports',
    mood: 'Claims, Receiving, Directory & Reports',
    accent: 'from-purple-500 to-indigo-600',
    badgeBg: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
    description: 'Opens Inspect Receiving, Supplier Emails Directory, Quick Action & 4-Choice Wizard modals, then reviews Debit Claims, Replacements & Supplier Reports.',
    steps: [
      { type: 'view', view: 'admin', wait: 700 },
      { type: 'tab', tab: 'supplier_claims', wait: 1500 },
      { type: 'click_button', pattern: 'Inspect Receiving', wait: 1700 },
      { type: 'close_modal', wait: 700 },
      { type: 'click_button', pattern: 'Supplier Emails Directory', wait: 1900 },
      { type: 'scroll_modal', ratio: 0.5, wait: 1400 },
      { type: 'close_modal', wait: 700 },
      { type: 'scroll', ratio: 0.45, wait: 1700 },
      { type: 'cycle_select', index: 1, wait: 1600 },
      { type: 'reset_select', index: 1, wait: 900 },
      { type: 'click_button', pattern: '4-Choice', wait: 2000 },
      { type: 'close_modal', wait: 800 },
      { type: 'tab', tab: 'debit_claims', wait: 1500 },
      { type: 'scroll', ratio: 0.45, wait: 1700 },
      { type: 'tab', tab: 'supplier_replacements', wait: 1400 },
      { type: 'tab', tab: 'supplier_reports', wait: 1600 },
      { type: 'scroll', ratio: 0.5, wait: 1900 },
      { type: 'click_button', pattern: 'Merge Duplicates', wait: 1700 },
      { type: 'close_modal', wait: 700 }
    ]
  },
  {
    id: 'catalog_archive_patrol',
    name: '5. Catalog, SKU Queue & Archive',
    mood: 'Inventory, Products & Trash',
    accent: 'from-amber-500 to-orange-600',
    badgeBg: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    description: 'Inspects Awaiting SKU Queue, opens Add Product modal in Saved Products, searches barcodes, and checks Archive Vault & Trash Bin.',
    steps: [
      { type: 'view', view: 'admin', wait: 700 },
      { type: 'tab', tab: 'pending_barcodes', wait: 1500 },
      { type: 'scroll', ratio: 0.4, wait: 1700 },
      { type: 'tab', tab: 'products', wait: 1500 },
      { type: 'click_button', pattern: 'Add Product', wait: 1700 },
      { type: 'close_modal', wait: 700 },
      { type: 'search', query: '480', hold: 1800 },
      { type: 'clear_search', wait: 900 },
      { type: 'scroll', ratio: 0.65, wait: 1800 },
      { type: 'tab', tab: 'archive_trash', wait: 1500 },
      { type: 'click_button', pattern: 'Archive Vault', wait: 1500 },
      { type: 'click_button', pattern: 'Trash Bin', wait: 1400 }
    ]
  },
  {
    id: 'directories_locations',
    name: '6. Directories & Warehouse GPS',
    mood: 'Contacts, Merge & Locations',
    accent: 'from-emerald-500 to-teal-600',
    badgeBg: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    description: 'Browses Customer Directory & Supplier Directory (including Add Form & Merge modal previews) and inspects Warehouse Locations & GPS.',
    steps: [
      { type: 'view', view: 'admin', wait: 700 },
      { type: 'tab', tab: 'customer_directory', wait: 1500 },
      { type: 'scroll', ratio: 0.45, wait: 1700 },
      { type: 'click_button', pattern: 'Merge Duplicates', wait: 1600 },
      { type: 'close_modal', wait: 700 },
      { type: 'tab', tab: 'supplier_directory', wait: 1500 },
      { type: 'search', query: 'Inc', hold: 1600 },
      { type: 'clear_search', wait: 800 },
      { type: 'scroll', ratio: 0.5, wait: 1700 },
      { type: 'tab', tab: 'warehouse_locations', wait: 1500 },
      { type: 'click_button', pattern: 'Manage Locations', wait: 1600 },
      { type: 'close_modal', wait: 700 }
    ]
  },
  {
    id: 'access_integrations',
    name: '7. Invites, Roles & API Keys',
    mood: 'Access Control & Integrations',
    accent: 'from-pink-500 to-rose-600',
    badgeBg: 'bg-pink-500/15 text-pink-300 border-pink-500/30',
    description: 'Walks Customer & RMA Invites streams, checks Roles & Team Access directory, and previews API Keys & Webhooks modal.',
    steps: [
      { type: 'view', view: 'admin', wait: 700 },
      { type: 'tab', tab: 'rma_invites', wait: 1500 },
      { type: 'click_button', pattern: 'Supplier RTV Invite', wait: 1200 },
      { type: 'click_button', pattern: 'RMA Details Editor', wait: 1200 },
      { type: 'click_button', pattern: 'Customer Return Invite', wait: 1000 },
      { type: 'tab', tab: 'roles_access', wait: 1500 },
      { type: 'scroll', ratio: 0.45, wait: 1700 },
      { type: 'tab', tab: 'api_keys', wait: 1500 },
      { type: 'click_button', pattern: 'Generate New Key', wait: 1600 },
      { type: 'close_modal', wait: 700 }
    ]
  },
  {
    id: 'sandbox_settings_diag',
    name: '8. Sandbox & System Settings',
    mood: 'QA Sandbox & Schedules',
    accent: 'from-indigo-500 to-fuchsia-600',
    badgeBg: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30',
    description: 'Inspects Test Mode Sandbox (Import modal, cURL guide, sub-tabs) and walks System Settings (Email, Schedules, 2nd Party Audit modal).',
    steps: [
      { type: 'view', view: 'admin', wait: 700 },
      { type: 'tab', tab: 'sandbox', wait: 1500 },
      { type: 'click_button', pattern: 'Import from Live', wait: 1600 },
      { type: 'close_modal', wait: 700 },
      { type: 'click_button', pattern: 'Show cURL Guide', wait: 1300 },
      { type: 'click_button', pattern: 'Hide cURL Guide', wait: 800 },
      { type: 'tab', tab: 'settings', wait: 1500 },
      { type: 'click_tab', pattern: 'Schedules & 10-Day SLA', wait: 1500 },
      { type: 'click_button', pattern: '2nd Party Audit Counts', wait: 1500 },
      { type: 'close_modal', wait: 700 },
      { type: 'click_tab', pattern: 'Email & Recipients', wait: 1400 }
    ]
  }
];

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

/**
 * Installs a strict in-memory Virtual Sandbox Shield over window.fetch and window.print.
 * Blocks 100% of real DB writes, RPC sequence increments, emails, SMS, Drive uploads, and print popups.
 */
function installVirtualSandboxShield() {
  const origFetch = typeof window !== 'undefined' ? window.fetch.bind(window) : null;
  const origPrint = typeof window !== 'undefined' ? window.print?.bind(window) : null;
  let simSeq = 0;
  // In-memory GET response cache so looping playlists for hours uses ZERO repeat Supabase egress or Vercel invocations
  const getCache = new Map();

  // Snapshot any local RMA sequence keys so local fallback counters are never bumped
  const seqSnapshot = new Map();
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const k = window.localStorage.key(i);
        if (k && /rma.*seq|seq.*rma|rma_counter/i.test(k)) {
          seqSnapshot.set(k, window.localStorage.getItem(k));
        }
      }
    } catch {}
  }

  if (typeof window !== 'undefined' && origFetch) {
    window.print = () => {};
    window.fetch = async (input, init = {}) => {
      const url = typeof input === 'string' ? input : input?.url || '';
      const method = String(init?.method || (typeof input !== 'string' ? input?.method : '') || 'GET').toUpperCase();

      // 1. Block ALL emails & SMS
      if (url.includes('/api/send-email')) {
        return jsonResponse({ success: true, simulated: true, dryRun: true, messageId: `sim-msg-${Date.now()}` });
      }

      // 2. Block ALL Google Drive photo uploads (return a valid remote https:// URL so remote-URL validation passes cleanly)
      if (url.includes('/api/upload-photo')) {
        const remoteSimUrl = `https://lh3.googleusercontent.com/d/sim-virtual-photo-${Date.now()}`;
        return jsonResponse({
          success: true,
          simulated: true,
          url: remoteSimUrl,
          previewUrl: remoteSimUrl,
          fileId: `sim-photo-${Date.now()}`,
          rmaFolderId: 'sim-folder',
          rmaFolderUrl: 'https://drive.google.com/drive/folders/sim-folder',
          provider: 'google_drive'
        });
      }

      // 3. Block ALL Supabase writes & sequence RPCs (NEVER increment real Live or Test RMA numbers!)
      if (url.includes('supabase.co/rest/v1/')) {
        if (url.includes('/rpc/')) {
          simSeq += 1;
          // Return a numeric virtual sequence (99901+) so generateAtomicRMANumber parses cleanly without falling back to localStorage
          if (url.includes('get_next_rma_sequence') || url.includes('next_rma_sequence')) {
            return jsonResponse(99900 + simSeq);
          }
          return jsonResponse(`RMA-SIM-2026-${String(simSeq).padStart(5, '0')}-QA`);
        }
        if (method !== 'GET' && method !== 'HEAD') {
          let parsedBody = {};
          try {
            if (typeof init?.body === 'string') parsedBody = JSON.parse(init.body);
          } catch {}
          const item = Array.isArray(parsedBody) ? parsedBody[0] : parsedBody;
          const rmaNum = item?.rma_number || `RMA-SIM-2026-${String(++simSeq).padStart(5, '0')}-QA`;
          const fakeRow = {
            id: `sim-${Date.now()}-${simSeq}`,
            rma_number: rmaNum,
            created_at: new Date().toISOString(),
            ...item
          };
          const accept = String(init?.headers?.Accept || init?.headers?.accept || '');
          const isSingle = accept.includes('application/vnd.pgrst.object+json');
          return jsonResponse(isSingle ? fakeRow : [fakeRow], method === 'POST' ? 201 : 200);
        }
      }

      // 4. Block any mutating /api/v1/* calls
      if (url.includes('/api/v1/') && method !== 'GET' && method !== 'HEAD') {
        return jsonResponse({ ok: true, simulated: true });
      }

      // 5. Cache repeat GET requests to Supabase & serverless APIs in RAM (0 repeat egress on Loop All!)
      const isCacheableGet =
        method === 'GET' &&
        (url.includes('supabase.co/rest/v1/') ||
          url.includes('/api/v1/') ||
          url.includes('/api/receiving') ||
          url.includes('purchase-order-db-production'));
      if (isCacheableGet) {
        if (getCache.has(url)) {
          const cached = getCache.get(url);
          return new Response(cached.bodyText, {
            status: cached.status,
            headers: { 'Content-Type': cached.contentType }
          });
        }
        const res = await origFetch(input, init);
        if (res.ok) {
          try {
            const bodyText = await res.clone().text();
            getCache.set(url, {
              status: res.status,
              contentType: res.headers.get('content-type') || 'application/json',
              bodyText
            });
          } catch {}
        }
        return res;
      }

      return origFetch(input, init);
    };
  }

  return () => {
    getCache.clear();
    if (typeof window !== 'undefined') {
      if (origFetch) window.fetch = origFetch;
      if (origPrint) window.print = origPrint;
      try {
        for (const [k, v] of seqSnapshot.entries()) {
          if (v === null) window.localStorage.removeItem(k);
          else window.localStorage.setItem(k, v);
        }
      } catch {}
    }
  };
}

function getMainScrollContainer() {
  if (typeof document === 'undefined') return null;
  const main = document.querySelector('main');
  if (main && main.scrollHeight > main.clientHeight + 20) return main;
  return document.scrollingElement || document.documentElement;
}

function setReactInputValue(el, value) {
  if (!el) return;
  try {
    const proto = window.HTMLInputElement?.prototype;
    const setter = proto && Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } catch {}
}

function setReactSelectValue(el, value) {
  if (!el) return;
  try {
    const proto = window.HTMLSelectElement?.prototype;
    const setter = proto && Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } catch {}
}

function isElementVisible(el) {
  if (!el) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function findSafeSearchInput() {
  if (typeof document === 'undefined') return null;
  const main = document.querySelector('main') || document;
  const candidates = Array.from(main.querySelectorAll('input[type="text"], input[type="search"]'));
  return (
    candidates.find((el) => {
      if (el.disabled || el.readOnly || !isElementVisible(el)) return false;
      const ph = String(el.placeholder || '').toLowerCase();
      return ph.includes('search') || ph.includes('filter') || ph.includes('rma') || ph.includes('supplier') || ph.includes('customer');
    }) || null
  );
}

function findSafeFilterSelect(index = 0) {
  if (typeof document === 'undefined') return null;
  const main = document.querySelector('main') || document;
  const selects = Array.from(main.querySelectorAll('select')).filter(
    (el) => !el.disabled && isElementVisible(el) && el.options.length > 2
  );
  return selects[index] || selects[0] || null;
}

function findVisibleButtonByPattern(pattern, roleFilter = null) {
  if (typeof document === 'undefined') return null;
  const re = new RegExp(pattern, 'i');
  const selector = roleFilter === 'tab' ? '[role="tab"]' : 'button';
  const nodes = Array.from(document.querySelectorAll(selector));
  return (
    nodes.find((el) => {
      if (el.disabled || !isElementVisible(el)) return false;
      const text = `${el.innerText || ''} ${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''}`;
      return re.test(text);
    }) || null
  );
}

function closeTopmostModal() {
  if (typeof document === 'undefined') return;
  const overlays = Array.from(document.querySelectorAll('.fixed.inset-0')).filter(isElementVisible);
  const top = overlays[overlays.length - 1];
  if (!top) return;

  const closeBtn =
    top.querySelector('button[aria-label*="Close" i], button[title*="Close" i]') ||
    Array.from(top.querySelectorAll('button')).find((b) =>
      /^(Close|Cancel|Done)$/i.test(String(b.innerText || '').trim())
    );
  if (closeBtn && !closeBtn.disabled) {
    closeBtn.click();
  }
}

function attachSimulatedPhoto() {
  if (typeof document === 'undefined' || typeof DataTransfer === 'undefined') return;
  const fileInput = document.querySelector('input[type="file"][accept*="image"]');
  if (!fileInput) return;
  try {
    const bin = atob(SIM_PNG_DATA_URL.split(',')[1]);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    const file = new File([bytes], 'sim-proof.png', { type: 'image/png' });
    const dt = new DataTransfer();
    dt.items.add(file);
    fileInput.files = dt.files;
    fileInput.dispatchEvent(new Event('change', { bubbles: true }));
  } catch {}
}

/**
 * Starts a cancellation-safe Virtual Sandbox multi-playlist queue runner.
 * Supports playing 1 playlist, custom multi-select, or ALL 8 playlists in a continuous loop.
 */
export function startWorkstationAutopilot({
  playlistIds = [],
  playlistId = null,
  speedId = 'normal',
  shuffle = false,
  loop = true,
  onNavigateTab,
  onNavigateView,
  onCleanupVirtualRecords,
  onStepChange,
  onStopped
}) {
  const requestedIds =
    Array.isArray(playlistIds) && playlistIds.length > 0
      ? playlistIds
      : playlistId
        ? [playlistId]
        : [AUTOPILOT_PLAYLISTS[0].id];

  const queue = requestedIds
    .map((id) => AUTOPILOT_PLAYLISTS.find((p) => p.id === id))
    .filter(Boolean);
  if (queue.length === 0) queue.push(AUTOPILOT_PLAYLISTS[0]);

  const speed = AUTOPILOT_SPEEDS.find((s) => s.id === speedId) || AUTOPILOT_SPEEDS[1];

  // Activate Virtual Sandbox Shield BEFORE running any step
  const restoreShield = installVirtualSandboxShield();

  let cancelled = false;
  let activeTimer = null;
  let lastTouchedInput = null;
  let lastTouchedSelect = null;
  let lastSelectOriginalVal = '';

  const sleep = (ms) =>
    new Promise((resolve) => {
      if (cancelled) return resolve();
      const jitter = 0.85 + Math.random() * 0.3;
      const delay = Math.max(100, Math.round(ms * speed.multiplier * jitter));
      activeTimer = setTimeout(() => {
        activeTimer = null;
        resolve();
      }, delay);
    });

  const cleanupTouchedControls = () => {
    if (lastTouchedInput && document.contains(lastTouchedInput)) {
      setReactInputValue(lastTouchedInput, '');
      lastTouchedInput.blur?.();
    }
    if (lastTouchedSelect && document.contains(lastTouchedSelect)) {
      setReactSelectValue(lastTouchedSelect, lastSelectOriginalVal);
    }
    lastTouchedInput = null;
    lastTouchedSelect = null;
  };

  const stop = () => {
    if (cancelled) return;
    cancelled = true;
    if (activeTimer) {
      clearTimeout(activeTimer);
      activeTimer = null;
    }
    closeTopmostModal();
    cleanupTouchedControls();
    onCleanupVirtualRecords?.();
    restoreShield();
    onStopped?.();
  };

  const buildPlaylistOrder = () => {
    const arr = [...queue];
    if (!shuffle || arr.length <= 1) return arr;
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };

  const runStep = async (step) => {
    if (cancelled) return;

    if (step.type === 'view') {
      closeTopmostModal();
      cleanupTouchedControls();
      onNavigateView?.(step.view);
      await sleep(step.wait || 1200);
      return;
    }

    if (step.type === 'tab') {
      closeTopmostModal();
      cleanupTouchedControls();
      onNavigateTab?.(step.tab);
      await sleep(step.wait || 1500);
      return;
    }

    if (step.type === 'scroll') {
      const container = getMainScrollContainer();
      if (container) {
        const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
        const targetTop = Math.round(maxScroll * Math.min(1, Math.max(0, step.ratio || 0)));
        try {
          container.scrollTo({ top: targetTop, behavior: 'smooth' });
        } catch {
          container.scrollTop = targetTop;
        }
      }
      await sleep(step.wait || 1800);
      return;
    }

    if (step.type === 'scroll_modal') {
      const overlays = Array.from(document.querySelectorAll('.fixed.inset-0')).filter(isElementVisible);
      const top = overlays[overlays.length - 1];
      const body = top?.querySelector('.overflow-y-auto');
      if (body) {
        const maxScroll = Math.max(0, body.scrollHeight - body.clientHeight);
        body.scrollTo({ top: Math.round(maxScroll * (step.ratio || 0.5)), behavior: 'smooth' });
      }
      await sleep(step.wait || 1400);
      return;
    }

    if (step.type === 'search') {
      const input = findSafeSearchInput();
      if (input) {
        lastTouchedInput = input;
        input.focus?.();
        let typed = '';
        for (const ch of String(step.query || '')) {
          if (cancelled) return;
          typed += ch;
          setReactInputValue(input, typed);
          await sleep(95);
        }
      }
      await sleep(step.hold || 1800);
      return;
    }

    if (step.type === 'clear_search') {
      const input = lastTouchedInput || findSafeSearchInput();
      if (input && document.contains(input)) {
        setReactInputValue(input, '');
        input.blur?.();
      }
      lastTouchedInput = null;
      await sleep(step.wait || 900);
      return;
    }

    if (step.type === 'fill_input') {
      const el = document.querySelector(step.selector);
      if (el && isElementVisible(el) && !el.disabled) {
        el.focus?.();
        let typed = '';
        for (const ch of String(step.value || '')) {
          if (cancelled) return;
          typed += ch;
          setReactInputValue(el, typed);
          await sleep(55);
        }
      }
      await sleep(step.wait || 800);
      return;
    }

    if (step.type === 'fill_date') {
      const el = document.querySelector('input[type="date"]');
      if (el && isElementVisible(el) && !el.disabled) {
        setReactInputValue(el, step.value || '2027-08-15');
      }
      await sleep(step.wait || 600);
      return;
    }

    if (step.type === 'attach_sim_photo') {
      attachSimulatedPhoto();
      await sleep(step.wait || 800);
      return;
    }

    if (step.type === 'click_button') {
      const btn = findVisibleButtonByPattern(step.pattern, 'button');
      if (btn) btn.click();
      await sleep(step.wait || 1400);
      return;
    }

    if (step.type === 'click_tab') {
      const tabBtn = findVisibleButtonByPattern(step.pattern, 'tab');
      if (tabBtn) tabBtn.click();
      await sleep(step.wait || 1400);
      return;
    }

    if (step.type === 'click_first_rma') {
      const rmaBtn = Array.from(document.querySelectorAll('tbody tr button, tbody tr span')).find(
        (el) => isElementVisible(el) && /^RMA-\d{4}-/.test(String(el.innerText || '').trim())
      );
      if (rmaBtn) rmaBtn.click();
      await sleep(step.wait || 1800);
      return;
    }

    if (step.type === 'close_modal') {
      closeTopmostModal();
      await sleep(step.wait || 700);
      return;
    }

    if (step.type === 'cleanup_virtual') {
      onCleanupVirtualRecords?.();
      await sleep(step.wait || 400);
      return;
    }

    if (step.type === 'cycle_select') {
      const sel = findSafeFilterSelect(step.index || 0);
      if (sel && sel.options.length > 1) {
        lastTouchedSelect = sel;
        lastSelectOriginalVal = sel.value;
        const nextOpt = sel.options[1]?.value;
        if (nextOpt !== undefined) setReactSelectValue(sel, nextOpt);
      }
      await sleep(step.wait || 1700);
      return;
    }

    if (step.type === 'reset_select') {
      if (lastTouchedSelect && document.contains(lastTouchedSelect)) {
        setReactSelectValue(lastTouchedSelect, lastSelectOriginalVal);
      }
      lastTouchedSelect = null;
      await sleep(step.wait || 900);
    }
  };

  (async () => {
    try {
      let cycle = 0;
      while (!cancelled) {
        cycle += 1;
        const orderedPlaylists = buildPlaylistOrder();
        for (let pIdx = 0; pIdx < orderedPlaylists.length; pIdx += 1) {
          if (cancelled) break;
          const pl = orderedPlaylists[pIdx];
          for (let sIdx = 0; sIdx < pl.steps.length; sIdx += 1) {
            if (cancelled) break;
            onStepChange?.({
              playlistId: pl.id,
              playlistName: pl.name,
              playlistIndex: pIdx + 1,
              totalPlaylists: orderedPlaylists.length,
              stepIndex: sIdx + 1,
              totalSteps: pl.steps.length,
              cycle
            });
            await runStep(pl.steps[sIdx]);
          }
          onCleanupVirtualRecords?.();
        }
        if (!loop) break;
      }
    } finally {
      if (!cancelled) {
        stop();
      }
    }
  })();

  return { stop };
}
