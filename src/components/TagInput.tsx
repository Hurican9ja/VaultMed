import { useState, type KeyboardEvent } from 'react';
import { Plus, X } from 'lucide-react';
import type { MedicineTag, MedicineTagSource } from '../lib/types';
import { dedupeTagsCaseInsensitive, normalizeTag } from '../lib/validation';

interface StringTagInputProps {
  label: string;
  placeholder: string;
  values: string[];
  suggestions?: readonly string[];
  onChange: (next: string[]) => void;
  helperText?: string;
}

export function StringTagInput({
  label,
  placeholder,
  values,
  suggestions = [],
  onChange,
  helperText,
}: StringTagInputProps) {
  const [draft, setDraft] = useState('');

  const addValue = (raw: string) => {
    const clean = normalizeTag(raw);
    if (!clean) return;
    onChange(dedupeTagsCaseInsensitive([...values, clean]));
    setDraft('');
  };

  const toggleSuggestion = (chip: string) => {
    const exists = values.some((v) => v.toLowerCase() === chip.toLowerCase());
    if (exists) {
      onChange(values.filter((v) => v.toLowerCase() !== chip.toLowerCase()));
    } else {
      onChange([...values, chip]);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addValue(draft);
    }
  };

  const lowerSelected = new Set(values.map((v) => v.toLowerCase()));
  const unselectedSuggestions = suggestions.filter((s) => !lowerSelected.has(s.toLowerCase()));

  return (
    <div className="space-y-2">
      <label className="block text-sm font-medium text-slate-800">{label}</label>
      {helperText && <p className="text-xs text-slate-500">{helperText}</p>}

      {values.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {values.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full bg-teal-50 border border-teal-200 text-teal-900 text-xs font-medium"
            >
              {tag}
              <button
                type="button"
                onClick={() => onChange(values.filter((v) => v !== tag))}
                className="w-5 h-5 rounded-full hover:bg-teal-200/70 inline-flex items-center justify-center cursor-pointer"
                aria-label={`Remove ${tag}`}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="flex gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="flex-1 min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
        />
        <button
          type="button"
          onClick={() => addValue(draft)}
          className="min-h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-sm font-medium inline-flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Add
        </button>
      </div>

      {unselectedSuggestions.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {unselectedSuggestions.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => toggleSuggestion(chip)}
              className="px-2.5 py-1 rounded-full border border-slate-200 bg-slate-50 hover:bg-teal-50 hover:border-teal-200 text-slate-600 text-xs cursor-pointer transition-colors"
            >
              + {chip}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface MedicineTagInputProps {
  values: MedicineTag[];
  onChange: (next: MedicineTag[]) => void;
}

export function MedicineTagInput({ values, onChange }: MedicineTagInputProps) {
  const [draft, setDraft] = useState('');
  const [source, setSource] = useState<MedicineTagSource>('printed');

  const addMedicine = () => {
    const clean = normalizeTag(draft);
    if (!clean) return;
    const exists = values.some(
      (m) => m.name.toLowerCase() === clean.toLowerCase() && m.source === source,
    );
    if (!exists) {
      onChange([...values, { name: clean, source }]);
    }
    setDraft('');
  };

  const toggleSource = (idx: number) => {
    onChange(
      values.map((m, i) =>
        i === idx
          ? { ...m, source: m.source === 'printed' ? 'handwritten' : 'printed' }
          : m,
      ),
    );
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="block text-sm font-medium text-slate-800">
          Medicines Written on Report
        </label>
      </div>
      <p className="text-xs text-slate-500">
        Only medicine names — always check the original paper for how much to take. Tap a medicine tag to switch Printed / Handwritten.
      </p>

      {values.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {values.map((med, idx) => (
            <span
              key={`${med.name}-${idx}`}
              className={`inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full text-xs font-medium ${
                med.source === 'handwritten'
                  ? 'border border-dashed border-amber-500 bg-amber-50 text-amber-900'
                  : 'border border-solid border-slate-300 bg-white text-slate-800'
              }`}
            >
              <button
                type="button"
                onClick={() => toggleSource(idx)}
                className="cursor-pointer"
                title="Tap to toggle printed / handwritten"
              >
                {med.name}
              </button>
              <button
                type="button"
                onClick={() => onChange(values.filter((_, i) => i !== idx))}
                className="w-5 h-5 rounded-full hover:bg-black/10 inline-flex items-center justify-center cursor-pointer"
                aria-label={`Remove ${med.name}`}
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addMedicine();
            }
          }}
          placeholder="e.g. Metformin, Refresh Tears"
          className="flex-1 min-h-11 rounded-xl border border-slate-200 bg-white px-3 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600/30 focus:border-teal-600"
        />
        <div className="flex gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 min-h-11">
            <button
              type="button"
              onClick={() => setSource('printed')}
              className={`px-2.5 rounded-lg text-xs font-medium cursor-pointer ${
                source === 'printed' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Printed
            </button>
            <button
              type="button"
              onClick={() => setSource('handwritten')}
              className={`px-2.5 rounded-lg text-xs font-medium cursor-pointer ${
                source === 'handwritten' ? 'bg-amber-100 text-amber-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              Handwritten
            </button>
          </div>
          <button
            type="button"
            onClick={addMedicine}
            className="min-h-11 px-3.5 rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 text-sm font-medium inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add
          </button>
        </div>
      </div>
    </div>
  );
}
