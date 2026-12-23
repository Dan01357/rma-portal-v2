/**
 * Super-Admin-Only Read-Only Workstation Autopilot Engine
 *
 * Plays distinct "Spotify-style" UI choreography playlists across the RMA Portal:
 * tab switching, smooth human-like scrolling, controlled search typing & clearing,
 * and read-only filter/sub-tab browsing.
 *
 * STRICT SAFETY GUARANTEE:
 * - 100% read-only: NEVER clicks Save, Submit, Delete, Void, Archive, Send Email, or SMS buttons.
 * - Zero extra Supabase writes or external API mutations.
 * - Instant stop on Escape key, Ctrl+Shift+., or Stop button.
 */

export const AUTOPILOT_SPEEDS = [
  { id: 'chill', label: 'Chill', multiplier: 1.55, desc: 'Relaxed reading pace' },
  { id: 'normal', label: 'Normal', multiplier: 1.0, desc: 'Natural human rhythm' },
  { id: 'busy', label: 'Busy', multiplier: 0.6, desc: 'Fast multitasking pace' }
];

export const AUTOPILOT_PLAYLISTS = [
  {
    id: 'finance_audit_mix',
    name: 'Finance Audit Mix',
    mood: 'Ledgers & Reconciliation',
    accent: 'from-emerald-500 to-teal-600',
    badgeBg: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    description: 'Cross-checks Credit Memos, Debit Claims, Supplier Reports & Replacements with search lookups and slow table scans.',
    steps: [
      { type: 'tab', tab: 'credit_memos', wait: 1600 },
      { type: 'scroll', ratio: 0.45, wait: 2200 },
      { type: 'search', query: 'CM-2026', hold: 2400 },
      { type: 'clear_search', wait: 1200 },
      { type: 'scroll', ratio: 0.0, wait: 1400 },
      { type: 'tab', tab: 'debit_claims', wait: 1600 },
      { type: 'scroll', ratio: 0.55, wait: 2400 },
      { type: 'search', query: 'RTV-2026', hold: 2200 },
      { type: 'clear_search', wait: 1100 },
      { type: 'tab', tab: 'supplier_reports', wait: 1800 },
      { type: 'scroll', ratio: 0.4, wait: 2600 },
      { type: 'scroll', ratio: 0.85, wait: 2200 },
      { type: 'scroll', ratio: 0.0, wait: 1500 },
      { type: 'tab', tab: 'supplier_replacements', wait: 1800 },
      { type: 'scroll', ratio: 0.35, wait: 2000 }
    ]
  },
  {
    id: 'supplier_rtv_deep_dive',
    name: 'Supplier RTV Deep Dive',
    mood: 'Vendor Claims & SLA',
    accent: 'from-purple-500 to-indigo-600',
    badgeBg: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
    description: 'Reviews Supplier Claims queue, cycles status filters, browses Supplier Directory & scans weekly reports.',
    steps: [
      { type: 'tab', tab: 'supplier_claims', wait: 1700 },
      { type: 'scroll', ratio: 0.35, wait: 2100 },
      { type: 'scroll', ratio: 0.72, wait: 2400 },
      { type: 'search', query: 'RMA-2026', hold: 2200 },
      { type: 'clear_search', wait: 1200 },
      { type: 'cycle_select', index: 1, wait: 2200 },
      { type: 'reset_select', index: 1, wait: 1200 },
      { type: 'scroll', ratio: 0.0, wait: 1400 },
      { type: 'tab', tab: 'supplier_directory', wait: 1700 },
      { type: 'scroll', ratio: 0.5, wait: 2300 },
      { type: 'search', query: 'Corp', hold: 2000 },
      { type: 'clear_search', wait: 1100 },
      { type: 'scroll', ratio: 0.0, wait: 1300 },
      { type: 'tab', tab: 'debit_claims', wait: 1600 },
      { type: 'scroll', ratio: 0.4, wait: 2000 }
    ]
  },
  {
    id: 'customer_hub_triage',
    name: 'Customer Hub Triage',
    mood: 'Inbound Returns & Branches',
    accent: 'from-sky-500 to-blue-600',
    badgeBg: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    description: 'Scans Customer Returns, searches store branches, inspects Customer Directory & reviews Customer Replacements.',
    steps: [
      { type: 'tab', tab: 'customer_reports', wait: 1700 },
      { type: 'scroll', ratio: 0.4, wait: 2200 },
      { type: 'search', query: 'Savemore', hold: 2100 },
      { type: 'clear_search', wait: 1100 },
      { type: 'search', query: 'Puregold', hold: 2000 },
      { type: 'clear_search', wait: 1000 },
      { type: 'scroll', ratio: 0.75, wait: 2200 },
      { type: 'scroll', ratio: 0.0, wait: 1300 },
      { type: 'tab', tab: 'customer_directory', wait: 1700 },
      { type: 'scroll', ratio: 0.5, wait: 2400 },
      { type: 'search', query: 'Market', hold: 1900 },
      { type: 'clear_search', wait: 1000 },
      { type: 'tab', tab: 'customer_replacements', wait: 1800 },
      { type: 'scroll', ratio: 0.3, wait: 1900 }
    ]
  },
  {
    id: 'catalog_sku_cleanup',
    name: 'Catalog & SKU Cleanup',
    mood: 'Inventory & Archive Patrol',
    accent: 'from-amber-500 to-orange-600',
    badgeBg: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    description: 'Walks Awaiting SKU Queue, audits Saved Products by barcode/name, and inspects Archive Vault & Trash records.',
    steps: [
      { type: 'tab', tab: 'pending_barcodes', wait: 1700 },
      { type: 'scroll', ratio: 0.45, wait: 2300 },
      { type: 'scroll', ratio: 0.0, wait: 1200 },
      { type: 'tab', tab: 'products', wait: 1700 },
      { type: 'scroll', ratio: 0.35, wait: 2100 },
      { type: 'search', query: '480', hold: 2300 },
      { type: 'clear_search', wait: 1100 },
      { type: 'scroll', ratio: 0.75, wait: 2200 },
      { type: 'scroll', ratio: 0.0, wait: 1300 },
      { type: 'tab', tab: 'archive_trash', wait: 1700 },
      { type: 'scroll', ratio: 0.4, wait: 2100 },
      { type: 'scroll', ratio: 0.0, wait: 1200 }
    ]
  },
  {
    id: 'full_ops_shuffle',
    name: 'Full Operations Shuffle',
    mood: 'All-Tabs Executive Patrol',
    accent: 'from-rose-500 to-fuchsia-600',
    badgeBg: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    description: 'Continuously rotates across every operational hub with organic pauses, smooth scrolling, and quick lookups.',
    steps: [
      { type: 'tab', tab: 'supplier_claims', wait: 1700 },
      { type: 'scroll', ratio: 0.5, wait: 2200 },
      { type: 'scroll', ratio: 0.0, wait: 1300 },
      { type: 'tab', tab: 'customer_reports', wait: 1700 },
      { type: 'scroll', ratio: 0.45, wait: 2100 },
      { type: 'tab', tab: 'supplier_reports', wait: 1800 },
      { type: 'scroll', ratio: 0.6, wait: 2400 },
      { type: 'tab', tab: 'products', wait: 1700 },
      { type: 'search', query: '480', hold: 1900 },
      { type: 'clear_search', wait: 1000 },
      { type: 'tab', tab: 'debit_claims', wait: 1600 },
      { type: 'scroll', ratio: 0.35, wait: 2000 },
      { type: 'tab', tab: 'credit_memos', wait: 1600 },
      { type: 'scroll', ratio: 0.35, wait: 2000 },
      { type: 'tab', tab: 'supplier_directory', wait: 1600 },
      { type: 'scroll', ratio: 0.4, wait: 2000 }
    ]
  }
];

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
    if (setter) {
      setter.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } catch {}
}

function setReactSelectValue(el, value) {
  if (!el) return;
  try {
    const proto = window.HTMLSelectElement?.prototype;
    const setter = proto && Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) {
      setter.call(el, value);
    } else {
      el.value = value;
    }
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } catch {}
}

function findSafeSearchInput() {
  if (typeof document === 'undefined') return null;
  const main = document.querySelector('main') || document;
  const candidates = Array.from(main.querySelectorAll('input[type="text"], input[type="search"]'));
  return (
    candidates.find((el) => {
      if (el.disabled || el.readOnly) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return false;
      const ph = String(el.placeholder || '').toLowerCase();
      return ph.includes('search') || ph.includes('filter') || ph.includes('rma') || ph.includes('supplier') || ph.includes('customer');
    }) || null
  );
}

function findSafeFilterSelect(index = 0) {
  if (typeof document === 'undefined') return null;
  const main = document.querySelector('main') || document;
  const selects = Array.from(main.querySelectorAll('select')).filter((el) => {
    if (el.disabled) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && el.options.length > 2;
  });
  return selects[index] || selects[0] || null;
}

/**
 * Starts a cancellation-safe read-only autopilot playlist loop.
 * Returns a `stop()` function that immediately halts all timers and clears any typed search text.
 */
export function startWorkstationAutopilot({
  playlistId,
  speedId = 'normal',
  shuffle = false,
  loop = true,
  onNavigateTab,
  onStepChange,
  onStopped
}) {
  const playlist = AUTOPILOT_PLAYLISTS.find((p) => p.id === playlistId) || AUTOPILOT_PLAYLISTS[0];
  const speed = AUTOPILOT_SPEEDS.find((s) => s.id === speedId) || AUTOPILOT_SPEEDS[1];

  let cancelled = false;
  let activeTimer = null;
  let lastTouchedInput = null;
  let lastTouchedSelect = null;
  let lastSelectOriginalVal = '';

  const sleep = (ms) =>
    new Promise((resolve) => {
      if (cancelled) return resolve();
      const jitter = 0.85 + Math.random() * 0.3;
      const delay = Math.max(120, Math.round(ms * speed.multiplier * jitter));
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
    cleanupTouchedControls();
    onStopped?.();
  };

  const buildRunOrder = () => {
    const base = [...playlist.steps];
    if (!shuffle) return base;
    // Shuffle tab-grouped chunks so movements stay coherent while order feels fresh
    const chunks = [];
    let current = [];
    for (const step of base) {
      if (step.type === 'tab' && current.length > 0) {
        chunks.push(current);
        current = [step];
      } else {
        current.push(step);
      }
    }
    if (current.length > 0) chunks.push(current);
    for (let i = chunks.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [chunks[i], chunks[j]] = [chunks[j], chunks[i]];
    }
    return chunks.flat();
  };

  const runStep = async (step) => {
    if (cancelled) return;

    if (step.type === 'tab') {
      cleanupTouchedControls();
      onNavigateTab?.(step.tab);
      await sleep(step.wait || 1600);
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
      await sleep(step.wait || 2000);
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
          await sleep(110);
        }
      }
      await sleep(step.hold || 2000);
      return;
    }

    if (step.type === 'clear_search') {
      const input = lastTouchedInput || findSafeSearchInput();
      if (input && document.contains(input)) {
        setReactInputValue(input, '');
        input.blur?.();
      }
      lastTouchedInput = null;
      await sleep(step.wait || 1000);
      return;
    }

    if (step.type === 'cycle_select') {
      const sel = findSafeFilterSelect(step.index || 0);
      if (sel && sel.options.length > 1) {
        lastTouchedSelect = sel;
        lastSelectOriginalVal = sel.value;
        const nextOpt = sel.options[1]?.value;
        if (nextOpt !== undefined) {
          setReactSelectValue(sel, nextOpt);
        }
      }
      await sleep(step.wait || 2000);
      return;
    }

    if (step.type === 'reset_select') {
      if (lastTouchedSelect && document.contains(lastTouchedSelect)) {
        setReactSelectValue(lastTouchedSelect, lastSelectOriginalVal);
      }
      lastTouchedSelect = null;
      await sleep(step.wait || 1000);
    }
  };

  (async () => {
    try {
      let cycle = 0;
      while (!cancelled) {
        cycle += 1;
        const steps = buildRunOrder();
        for (let idx = 0; idx < steps.length; idx += 1) {
          if (cancelled) break;
          onStepChange?.({
            playlistId: playlist.id,
            playlistName: playlist.name,
            stepIndex: idx + 1,
            totalSteps: steps.length,
            cycle
          });
          await runStep(steps[idx]);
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
