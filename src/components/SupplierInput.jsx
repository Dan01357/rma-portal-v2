import React, { useState, useEffect, useRef, useId } from 'react';
import { Building2, Check, Sparkles } from 'lucide-react';
import { catalogService } from '../services/catalogService';
import { supplierDirectoryService, SUPPLIER_DIRECTORY_EVENT } from '../services/supplierDirectoryService';

const DEFAULT_SUPPLIER_INPUT_CLASS =
  'w-full px-3.5 py-2.5 bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 rounded-2xl text-xs font-bold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-500/20 shadow-2xs transition-all';

/**
 * Modern Autocomplete Input for Supplier Names
 * - Automatically loads existing suppliers from catalog and RMA returns
 * - Shows instantaneous match suggestions (e.g. typing "Save" suggests "Savemore")
 * - Prevents discrepancies like Savemore vs Save More vs savemore
 */
export default function SupplierInput({
  value = '',
  onChange,
  placeholder = 'e.g. Savemore, Walter Mart, Mondelez',
  className = DEFAULT_SUPPLIER_INPUT_CLASS,
  id = 'supplier-name-input',
  name = 'supplierName',
  required = false,
  isTestMode = false
}) {
  const [knownSuppliers, setKnownSuppliers] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const wrapperRef = useRef(null);
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const datalistId = `${id || 'supplier'}-${isTestMode ? 'test' : 'live'}-${reactId}-datalist`;

  useEffect(() => {
    let mounted = true;
    let latestCatalogSuppliers = [];

    const mergeUniqueSuppliers = (dirList = [], catalogList = []) => {
      const seen = new Set();
      const merged = [];
      const pushName = (raw) => {
        const clean = String(raw || '').trim();
        if (!clean) return;
        const key = clean.toLowerCase();
        if (seen.has(key)) return;
        seen.add(key);
        merged.push(clean);
      };
      (Array.isArray(dirList) ? dirList : []).forEach((c) => pushName(c?.supplier_name || c?.supplierName || c));
      (Array.isArray(catalogList) ? catalogList : []).forEach((s) => pushName(s));
      return merged;
    };

    const modeFlag = Boolean(isTestMode);
    const cachedDir = supplierDirectoryService.getCachedDirectory({ isTestMode: modeFlag });
    if (cachedDir.length > 0) {
      setKnownSuppliers(mergeUniqueSuppliers(cachedDir, latestCatalogSuppliers));
    }

    const loadAll = async () => {
      const [dirList, catalogList] = await Promise.all([
        supplierDirectoryService.loadDirectory({ isTestMode: modeFlag }).catch(() => []),
        catalogService.getUniqueSuppliers({ isTestMode: modeFlag }).catch(() => [])
      ]);
      if (mounted) {
        latestCatalogSuppliers = Array.isArray(catalogList) ? catalogList : [];
        setKnownSuppliers(mergeUniqueSuppliers(dirList, latestCatalogSuppliers));
      }
    };
    loadAll();

    // Never re-fetch from Supabase inside this listener: loadDirectory() dispatches
    // SUPPLIER_DIRECTORY_EVENT when updating local cache, so calling loadAll() here
    // would create an exponential infinite request storm. Read local cache / event detail only.
    const onDirChange = (e) => {
      const detail = e?.detail;
      if (detail && typeof detail === 'object' && !Array.isArray(detail) && Boolean(detail.isTestMode) !== modeFlag) {
        return;
      }
      const nextDir = Array.isArray(detail?.list)
        ? detail.list
        : supplierDirectoryService.getCachedDirectory({ isTestMode: modeFlag });
      if (mounted) {
        setKnownSuppliers(mergeUniqueSuppliers(nextDir, latestCatalogSuppliers));
      }
    };
    window.addEventListener(SUPPLIER_DIRECTORY_EVENT, onDirChange);
    return () => {
      mounted = false;
      window.removeEventListener(SUPPLIER_DIRECTORY_EVENT, onDirChange);
    };
  }, [isTestMode]);

  // Close on outside click
  useEffect(() => {
    function handleClickOutside(event) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const cleanValue = String(value || '').trim();
  const cleanLower = cleanValue.toLowerCase();
  const isSyntheticSupplierLabel = (label) =>
    /^(multiple\s+suppliers|pending\s+assignment|unknown|unassigned)/i.test(String(label || '').trim());

  // Find real supplier matches (never suggest synthetic labels like "Multiple Suppliers (...)")
  const matchingSuppliers = knownSuppliers.filter((s) => {
    if (isSyntheticSupplierLabel(s)) return false;
    if (!cleanLower) return true;
    return s.toLowerCase().includes(cleanLower);
  });

  // Check if there is a primary suggestion that doesn't exactly match what was typed
  const topSuggestion = cleanValue && !isSyntheticSupplierLabel(cleanValue)
    ? (matchingSuppliers.find(
        s => s.toLowerCase() !== cleanLower && s.toLowerCase().startsWith(cleanLower)
      ) || matchingSuppliers.find(s => s.toLowerCase() !== cleanLower))
    : null;

  const handleSelect = (supplier) => {
    onChange(supplier);
    setIsOpen(false);
    setHighlightedIndex(-1);
  };

  const handleKeyDown = (e) => {
    if (!isOpen || matchingSuppliers.length === 0) {
      if (e.key === 'ArrowDown') {
        setIsOpen(true);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex(prev => (prev < matchingSuppliers.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex(prev => (prev > 0 ? prev - 1 : matchingSuppliers.length - 1));
    } else if (e.key === 'Enter') {
      if (highlightedIndex >= 0 && matchingSuppliers[highlightedIndex]) {
        e.preventDefault();
        handleSelect(matchingSuppliers[highlightedIndex]);
      } else if (topSuggestion) {
        e.preventDefault();
        handleSelect(topSuggestion);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    }
  };

  return (
    <div className="relative w-full" ref={wrapperRef}>
      <div className="relative">
        <input
          id={id}
          name={name}
          type="text"
          autoComplete="off"
          list={datalistId}
          value={value}
          required={required}
          onChange={(e) => {
            onChange(e.target.value);
            setIsOpen(true);
            setHighlightedIndex(-1);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className={(className && /\bborder\b|\bborder-/.test(className))
            ? className
            : `${DEFAULT_SUPPLIER_INPUT_CLASS} ${className || ''}`.trim()}
        />

        <datalist id={datalistId}>
          {knownSuppliers.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </div>

      {/* Quick Suggestion Pill when typing (e.g. typing "Save" suggests "Savemore") */}
      {cleanValue && topSuggestion && cleanLower !== topSuggestion.toLowerCase() && (
        <div className="mt-1 flex items-center gap-1.5 text-[11px] animate-in fade-in">
          <span className="text-slate-500 dark:text-slate-400 font-medium">Suggestion:</span>
          <button
            type="button"
            onClick={() => handleSelect(topSuggestion)}
            className="px-2 py-0.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/70 dark:hover:bg-indigo-900 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 rounded-lg font-bold flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
            title={`Auto-fill "${topSuggestion}" to prevent discrepancy`}
          >
            <Sparkles className="w-3 h-3 text-indigo-500" />
            <span>Use "{topSuggestion}"</span>
          </button>
        </div>
      )}

      {/* Floating Dropdown of Matching Suppliers */}
      {isOpen && matchingSuppliers.length > 0 && cleanValue && (
        <div className="absolute left-0 right-0 top-full mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl z-50 overflow-hidden max-h-56 overflow-y-auto animate-in fade-in zoom-in-95 duration-150">
          <div className="p-1.5">
            <div className="px-2.5 py-1 text-[10px] font-black tracking-wider uppercase text-slate-400 dark:text-slate-500 border-b border-slate-100 dark:border-slate-800 mb-1 flex items-center justify-between">
              <span>Recorded Suppliers</span>
              <span>{matchingSuppliers.length} match{matchingSuppliers.length > 1 ? 'es' : ''}</span>
            </div>
            {matchingSuppliers.slice(0, 8).map((supplier, idx) => {
              const isSelected = supplier.toLowerCase() === cleanLower;
              const isHighlighted = idx === highlightedIndex;

              return (
                <button
                  key={supplier}
                  type="button"
                  onClick={() => handleSelect(supplier)}
                  className={`w-full text-left px-3 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                    isHighlighted || isSelected
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 font-bold'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Building2 className={`w-3.5 h-3.5 ${isSelected ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400'}`} />
                    <span>{supplier}</span>
                  </div>
                  {isSelected && (
                    <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
