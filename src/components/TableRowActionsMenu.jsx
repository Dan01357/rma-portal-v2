import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';

const PRIMARY_VARIANTS = {
  indigoSolid: 'bg-indigo-600 hover:bg-indigo-700 text-white border-indigo-600 shadow-2xs',
  indigoSubtle: 'bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/70 text-indigo-800 dark:text-indigo-200 border-indigo-200 dark:border-indigo-700',
  skySolid: 'bg-sky-600 hover:bg-sky-700 text-white border-sky-600 shadow-2xs',
  tealSolid: 'bg-teal-600 hover:bg-teal-700 text-white border-teal-600 shadow-2xs',
  emeraldSolid: 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600 shadow-2xs',
  emeraldSubtle: 'bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/70 dark:hover:bg-emerald-900/70 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700',
  slateSubtle: 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700'
};

const ITEM_TONES = {
  default: 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800',
  primary: 'text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60',
  success: 'text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/60',
  warning: 'text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/60',
  danger: 'text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/60'
};

/**
 * Compact Primary Action + Portal-rendered "⋯ More" menu for desktop table rows.
 * Renders the floating menu into document.body so table overflow containers never clip bottom rows.
 */
export default function TableRowActionsMenu({
  primaryAction = null,
  menuItems = [],
  moreButtonTitle = 'More row actions',
  moreButtonAriaLabel = 'More actions'
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);
  const openedAtRef = useRef(0);

  const visibleItems = (Array.isArray(menuItems) ? menuItems : []).filter(Boolean);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const menuWidth = 212;
    const estimatedHeight = Math.min(340, Math.max(88, visibleItems.length * 34 + 16));
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < estimatedHeight + 12 && rect.top > estimatedHeight + 12;

    const left = Math.min(
      window.innerWidth - menuWidth - 8,
      Math.max(8, rect.right - menuWidth)
    );

    setCoords({
      left,
      top: openUpward ? undefined : rect.bottom + 6,
      bottom: openUpward ? window.innerHeight - rect.top + 6 : undefined,
      openUpward
    });
  };

  useLayoutEffect(() => {
    if (!isOpen) return;
    updatePosition();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, visibleItems.length]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handlePointerDown = (e) => {
      if (triggerRef.current?.contains(e.target)) return;
      if (menuRef.current?.contains(e.target)) return;
      setIsOpen(false);
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    const handleScrollOrResize = (e) => {
      if (menuRef.current?.contains(e.target)) return;
      if (e.type === 'scroll' && performance.now() - openedAtRef.current < 150) return;
      setIsOpen(false);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isOpen]);

  const primaryClass = primaryAction
    ? (primaryAction.className || PRIMARY_VARIANTS[primaryAction.variant] || PRIMARY_VARIANTS.indigoSolid)
    : '';

  return (
    <div
      className="inline-flex items-center justify-end gap-1 whitespace-nowrap"
      onClick={(e) => e.stopPropagation()}
    >
      {primaryAction && (
        <button
          type="button"
          disabled={primaryAction.disabled}
          onClick={(e) => {
            e.stopPropagation();
            primaryAction.onClick?.(e);
          }}
          title={primaryAction.title}
          aria-label={primaryAction.ariaLabel}
          className={`px-2 py-1.5 rounded-lg text-[10px] font-black leading-tight inline-flex items-center justify-center gap-1 border transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap ${primaryClass}`}
        >
          {primaryAction.icon}
          <span>{primaryAction.label}</span>
        </button>
      )}

      {visibleItems.length > 0 && (
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="menu"
          aria-expanded={isOpen}
          aria-label={moreButtonAriaLabel}
          title={moreButtonTitle}
          onClick={(e) => {
            e.stopPropagation();
            setIsOpen((prev) => {
              const next = !prev;
              if (next) openedAtRef.current = performance.now();
              return next;
            });
          }}
          className={`p-1.5 rounded-lg border transition-colors cursor-pointer inline-flex items-center justify-center ${
            isOpen
              ? 'bg-slate-200 dark:bg-slate-700 text-slate-900 dark:text-white border-slate-400 dark:border-slate-500'
              : 'bg-white hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
          }`}
        >
          <MoreHorizontal className="w-4 h-4" />
        </button>
      )}

      {isOpen && coords && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={moreButtonAriaLabel}
          style={{
            position: 'fixed',
            left: `${coords.left}px`,
            ...(coords.top !== undefined ? { top: `${coords.top}px` } : {}),
            ...(coords.bottom !== undefined ? { bottom: `${coords.bottom}px` } : {}),
            width: '212px'
          }}
          className="z-[120] py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl ring-1 ring-slate-950/5 dark:ring-white/10 max-h-[340px] overflow-y-auto"
          onClick={(e) => e.stopPropagation()}
        >
          {visibleItems.map((item, idx) => {
            const toneClass = ITEM_TONES[item.tone] || ITEM_TONES.default;
            return (
              <React.Fragment key={item.key || `${item.label}-${idx}`}>
                {item.dividerBefore && idx > 0 && (
                  <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                )}
                <button
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  title={item.title}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (item.disabled) return;
                    setIsOpen(false);
                    item.onClick?.(e);
                  }}
                  className={`w-full px-3 py-1.5 text-left text-[11px] font-bold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${toneClass}`}
                >
                  {item.icon && <span className="shrink-0 flex items-center">{item.icon}</span>}
                  <span className="truncate">{item.label}</span>
                </button>
              </React.Fragment>
            );
          })}
        </div>,
        document.body
      )}
    </div>
  );
}
