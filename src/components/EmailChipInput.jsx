import React, { useState, useMemo } from 'react';
import { Plus, X, Mail, AlertCircle } from 'lucide-react';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseEmailChipList(value) {
  if (Array.isArray(value)) {
    return Array.from(
      new Set(
        value
          .map((e) => String(e || '').trim().toLowerCase())
          .filter(Boolean)
      )
    );
  }
  return Array.from(
    new Set(
      String(value || '')
        .split(/[,;\s]+/)
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    )
  );
}

/**
 * Reusable Chip-Based Email Recipient Input with explicit "+ Add" button.
 * Replaces comma-separated text inputs across both Live and Test modes.
 *
 * Props:
 * - label: Field label
 * - value: comma-separated string (default) OR string[] when valueFormat="array"
 * - onChange: called with comma-separated string (default) OR string[] when valueFormat="array"
 * - valueFormat: 'string' | 'array' (default: 'string')
 * - placeholder: input placeholder
 * - hint: optional helper text
 * - disabled: boolean
 * - accent: 'indigo' | 'blue' | 'amber' | 'emerald' | 'slate' (default: 'indigo')
 * - emptyText: text shown when list is empty
 * - addButtonLabel: label on the Add button (default: 'Add')
 * - testId: optional data-testid prefix
 */
export default function EmailChipInput({
  label = '',
  value = '',
  onChange,
  valueFormat = 'string',
  placeholder = 'name@company.com',
  hint = '',
  disabled = false,
  accent = 'indigo',
  emptyText = 'No email addresses added yet.',
  addButtonLabel = 'Add',
  testId = '',
  className = '',
  chipsBelow = false,
  labelClassName = ''
}) {
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');

  const emails = useMemo(() => parseEmailChipList(value), [value]);

  const emit = (nextList) => {
    if (!onChange) return;
    if (valueFormat === 'array') {
      onChange(nextList);
    } else {
      onChange(nextList.join(', '));
    }
  };

  const handleAdd = ({ fromBlur = false } = {}) => {
    if (disabled) return;
    const raw = String(draft || '').trim();
    if (!raw) return;

    const candidates = raw
      .split(/[,;\s]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    if (candidates.length === 0) return;

    const invalid = candidates.find((c) => !EMAIL_RE.test(c));
    if (invalid) {
      setError(`Invalid email address: "${invalid}"`);
      return;
    }

    const existing = new Set(emails.map((e) => e.toLowerCase()));
    const fresh = candidates.filter((c) => !existing.has(c));

    if (fresh.length === 0) {
      if (fromBlur) {
        setError('');
        setDraft('');
      } else {
        setError('This email is already added.');
      }
      return;
    }

    setError('');
    setDraft('');
    emit([...emails, ...fresh]);
  };

  const handleRemove = (emailToRemove) => {
    if (disabled) return;
    setError('');
    emit(emails.filter((e) => e !== emailToRemove));
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAdd();
    }
  };

  const chipPalette = {
    indigo: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    blue: 'bg-blue-50 text-blue-800 border-blue-200',
    amber: 'bg-amber-50 text-amber-900 border-amber-200',
    emerald: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    slate: 'bg-slate-100 text-slate-800 border-slate-300'
  }[accent] || 'bg-indigo-50 text-indigo-800 border-indigo-200';

  const btnPalette = {
    indigo: 'bg-indigo-600 hover:bg-indigo-700 text-white',
    blue: 'bg-blue-600 hover:bg-blue-700 text-white',
    amber: 'bg-amber-600 hover:bg-amber-700 text-white',
    emerald: 'bg-emerald-600 hover:bg-emerald-700 text-white',
    slate: 'bg-slate-800 hover:bg-slate-900 text-white'
  }[accent] || 'bg-indigo-600 hover:bg-indigo-700 text-white';

  const chipsBlock = (
    <div className={`flex flex-wrap gap-1.5 ${chipsBelow ? 'mt-2' : 'mb-2'} min-h-[24px] items-center`}>
      {emails.length > 0 ? (
        emails.map((email) => (
          <span
            key={email}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${chipPalette}`}
          >
            <Mail className="w-3 h-3 shrink-0 opacity-70" />
            <span className="break-all">{email}</span>
            {!disabled && (
              <button
                type="button"
                onClick={() => handleRemove(email)}
                className="p-0.5 rounded-full hover:bg-black/10 transition-colors"
                aria-label={`Remove ${email}`}
                title={`Remove ${email}`}
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </span>
        ))
      ) : (
        <span className="text-[11px] text-slate-400 italic">{emptyText}</span>
      )}
    </div>
  );

  return (
    <div className={className} data-testid={testId || undefined}>
      {label && (
        <label className={labelClassName || 'block text-xs font-bold text-slate-700 mb-1.5'}>
          {label}
        </label>
      )}

      {/* Existing email chips (above input by default) */}
      {!chipsBelow && chipsBlock}

      {/* Input + explicit Add button */}
      {!disabled && (
        <div className="flex gap-2">
          <input
            type="email"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (error) setError('');
            }}
            onKeyDown={handleKeyDown}
            onBlur={() => handleAdd({ fromBlur: true })}
            placeholder={placeholder}
            data-testid={testId ? `${testId}-input` : undefined}
            className="flex-1 min-w-0 px-3 py-2 text-xs sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
          />
          <button
            type="button"
            onClick={handleAdd}
            data-testid={testId ? `${testId}-add` : undefined}
            className={`inline-flex items-center gap-1 px-3.5 py-2 rounded-xl text-xs font-bold shadow-xs transition-colors shrink-0 ${btnPalette}`}
          >
            <Plus className="w-3.5 h-3.5" />
            {addButtonLabel}
          </button>
        </div>
      )}

      {/* Existing email chips (below input when chipsBelow=true) */}
      {chipsBelow && chipsBlock}

      {error && (
        <p className="mt-1.5 flex items-center gap-1 text-[11px] font-semibold text-rose-600">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}

      {hint && !error && (
        <p className="mt-1 text-[11px] text-slate-500">{hint}</p>
      )}
    </div>
  );
}
