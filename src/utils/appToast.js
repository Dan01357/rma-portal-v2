/**
 * Lightweight global toast event bridge so utility modules (e.g. exportCsv.js)
 * and deeply nested modals can trigger App.jsx's in-app toast banner without
 * native window.alert() popups or prop drilling.
 */
export function emitAppToast(text, type = 'info') {
  if (!text || typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent('rma-toast', {
      detail: { text: String(text), type }
    }));
  } catch {
    // No-op in non-browser environments
  }
}
