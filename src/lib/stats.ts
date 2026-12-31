import { canonicalizeLabTestName, extractLabTrends, type LabTrendSeries } from './queryEngine';
import type { MedicineRecord, SearchDocumentRow } from './types';

export interface ParsedRefRange {
  low: number | null;
  high: number | null;
}

export function parseRefRange(raw?: string | null): ParsedRefRange | null {
  if (!raw) return null;
  const cleaned = raw.replace(/,/g, '').trim();
  if (!cleaned) return null;

  // Match "4.0 - 5.6", "4.0–5.6", "70 to 110"
  const between = cleaned.match(/(-?\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(-?\d+(?:\.\d+)?)/i);
  if (between) {
    const low = Number(between[1]);
    const high = Number(between[2]);
    if (Number.isFinite(low) && Number.isFinite(high) && high > low) {
      return { low, high };
    }
  }

  // Match "< 200", "<= 150", "upto 5.6"
  const upper = cleaned.match(/(?:<=?|up\s*to)\s*(-?\d+(?:\.\d+)?)/i);
  if (upper) {
    const high = Number(upper[1]);
    if (Number.isFinite(high)) return { low: null, high };
  }

  // Match "> 40", ">= 60"
  const lower = cleaned.match(/>=?\s*(-?\d+(?:\.\d+)?)/i);
  if (lower) {
    const low = Number(lower[1]);
    if (Number.isFinite(low)) return { low, high: null };
  }

  return null;
}

export interface LabStatusSummary {
  normal: number;
  high: number;
  low: number;
  unknown: number;
  total: number;
}

/**
 * Counts the latest known flag status per canonical lab test across the given docs.
 */
export function computeLabStatusSummary(docs: SearchDocumentRow[]): LabStatusSummary {
  const sorted = [...docs].sort((a, b) => {
    const ad = a.doc_date ?? a.created_at.slice(0, 10);
    const bd = b.doc_date ?? b.created_at.slice(0, 10);
    return bd.localeCompare(ad);
  });

  const latestByKey = new Map<string, 'normal' | 'high' | 'low' | 'unknown'>();
  for (const doc of sorted) {
    for (const lv of doc.lab_values ?? []) {
      const { key } = canonicalizeLabTestName(lv.test);
      const mapKey = `${doc.member_id}::${key}`;
      if (latestByKey.has(mapKey)) continue;
      if (lv.flag === 'normal' || lv.flag === 'high' || lv.flag === 'low') {
        latestByKey.set(mapKey, lv.flag);
      } else {
        latestByKey.set(mapKey, 'unknown');
      }
    }
  }

  const summary: LabStatusSummary = { normal: 0, high: 0, low: 0, unknown: 0, total: 0 };
  for (const status of latestByKey.values()) {
    summary[status] += 1;
    summary.total += 1;
  }
  return summary;
}

export interface MonthlyActivityPoint {
  key: string; // YYYY-MM
  label: string; // e.g. "Dec"
  count: number;
  labs: number;
  rx: number;
  other: number;
}

export function computeMonthlyActivity(
  docs: SearchDocumentRow[],
  maxMonths = 12,
): MonthlyActivityPoint[] {
  const buckets = new Map<string, MonthlyActivityPoint>();
  for (const doc of docs) {
    const iso = doc.doc_date ?? doc.created_at.slice(0, 10);
    const match = iso.match(/^(\d{4})-(\d{2})/);
    if (!match) continue;
    const key = `${match[1]}-${match[2]}`;
    let entry = buckets.get(key);
    if (!entry) {
      const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
      entry = {
        key,
        label: dt.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' }),
        count: 0,
        labs: 0,
        rx: 0,
        other: 0,
      };
      buckets.set(key, entry);
    }
    entry.count += 1;
    if (doc.doc_type === 'lab') entry.labs += 1;
    else if (doc.doc_type === 'prescription') entry.rx += 1;
    else entry.other += 1;
  }

  return Array.from(buckets.values())
    .sort((a, b) => a.key.localeCompare(b.key))
    .slice(-maxMonths);
}

export interface LabComparisonRow {
  key: string;
  label: string;
  unit: string;
  prevValue: string | null;
  nextValue: string | null;
  prevNum: number | null;
  nextNum: number | null;
  delta: number | null;
  flagPrev: 'normal' | 'high' | 'low' | null;
  flagNext: 'normal' | 'high' | 'low' | null;
  direction: 'up' | 'down' | 'same' | 'new' | 'missing';
}

function toNum(v: string | null | undefined): number | null {
  if (!v) return null;
  const m = v.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

export function compareTwoLabDocs(
  older: SearchDocumentRow,
  newer: SearchDocumentRow,
): LabComparisonRow[] {
  const prevMap = new Map<string, { label: string; value: string; unit: string; flag: 'normal' | 'high' | 'low' | null }>();
  for (const lv of older.lab_values ?? []) {
    const { key, label } = canonicalizeLabTestName(lv.test);
    prevMap.set(key, { label, value: lv.value, unit: lv.unit ?? '', flag: lv.flag ?? null });
  }

  const nextMap = new Map<string, { label: string; value: string; unit: string; flag: 'normal' | 'high' | 'low' | null }>();
  for (const lv of newer.lab_values ?? []) {
    const { key, label } = canonicalizeLabTestName(lv.test);
    nextMap.set(key, { label, value: lv.value, unit: lv.unit ?? '', flag: lv.flag ?? null });
  }

  const allKeys = new Set([...prevMap.keys(), ...nextMap.keys()]);
  const rows: LabComparisonRow[] = [];

  for (const key of allKeys) {
    const prev = prevMap.get(key);
    const next = nextMap.get(key);
    const prevNum = toNum(prev?.value);
    const nextNum = toNum(next?.value);
    const delta = prevNum !== null && nextNum !== null ? Number((nextNum - prevNum).toFixed(2)) : null;

    let direction: LabComparisonRow['direction'] = 'same';
    if (!prev && next) direction = 'new';
    else if (prev && !next) direction = 'missing';
    else if (delta !== null && Math.abs(delta) >= 0.01) direction = delta > 0 ? 'up' : 'down';

    rows.push({
      key,
      label: next?.label ?? prev?.label ?? key,
      unit: next?.unit || prev?.unit || '',
      prevValue: prev?.value ?? null,
      nextValue: next?.value ?? null,
      prevNum,
      nextNum,
      delta,
      flagPrev: prev?.flag ?? null,
      flagNext: next?.flag ?? null,
      direction,
    });
  }

  // Prioritize shared numeric changes first
  return rows.sort((a, b) => {
    const score = (r: LabComparisonRow) =>
      r.direction === 'up' || r.direction === 'down'
        ? 0
        : r.direction === 'same'
          ? 1
          : 2;
    return score(a) - score(b) || a.label.localeCompare(b.label);
  });
}

export interface OrganBucket {
  id: 'sugar' | 'heart' | 'kidney' | 'thyroid' | 'eyes' | 'vitamins';
  label: string;
  query: string;
  docCount: number;
  medCount: number;
  keywords: string[];
}

const ORGAN_DEFS: Array<Omit<OrganBucket, 'docCount' | 'medCount'>> = [
  {
    id: 'sugar',
    label: 'Sugar & Diabetes',
    query: 'diabetes',
    keywords: ['diabetes', 'sugar', 'glucose', 'hba1c', 'fbs', 'ppbs', 'insulin', 'metformin', 'glycomet'],
  },
  {
    id: 'heart',
    label: 'Heart & BP',
    query: 'heart',
    keywords: ['heart', 'bp', 'blood pressure', 'cholesterol', 'lipid', 'ldl', 'hdl', 'ecg', 'echo', 'cardio', 'telmisartan', 'amlodipine'],
  },
  {
    id: 'kidney',
    label: 'Kidney',
    query: 'kidney',
    keywords: ['kidney', 'renal', 'creatinine', 'urea', 'egfr', 'uric acid', 'bun', 'urine'],
  },
  {
    id: 'thyroid',
    label: 'Thyroid',
    query: 'thyroid',
    keywords: ['thyroid', 'tsh', 't3', 't4', 'thyroxine', 'eltroxin'],
  },
  {
    id: 'eyes',
    label: 'Eyes',
    query: 'eye',
    keywords: ['eye', 'retina', 'cataract', 'oct', 'vision', 'ophthalm', 'drop', 'tears'],
  },
  {
    id: 'vitamins',
    label: 'Vitamins & Blood',
    query: 'vitamin',
    keywords: ['vitamin', 'vit d', 'b12', 'iron', 'ferritin', 'hemoglobin', 'cbc', 'calcium'],
  },
];

export function computeOrganCounts(
  docs: SearchDocumentRow[],
  meds: MedicineRecord[],
): OrganBucket[] {
  return ORGAN_DEFS.map((def) => {
    const docCount = docs.filter((d) => {
      const hay = [
        d.clinic_name,
        d.doctor_name,
        d.note,
        d.ai_summary,
        ...d.condition_tags,
        ...d.test_tags,
        ...(d.lab_values ?? []).map((lv) => lv.test),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return def.keywords.some((kw) => hay.includes(kw));
    }).length;

    const medCount = meds.filter((m) => {
      if (!m.active) return false;
      const hay = [m.brand_name, m.generic_salt, m.condition_tag, m.notes]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return def.keywords.some((kw) => hay.includes(kw));
    }).length;

    return { ...def, docCount, medCount };
  });
}

/**
 * Matches real extracted lab trends against a natural-language query so users
 * can request grounded visual charts with zero hallucinated numbers.
 */
export function matchTrendsForQuery(
  query: string,
  docs: SearchDocumentRow[],
): LabTrendSeries[] {
  const allTrends = extractLabTrends(docs);
  const q = query.trim().toLowerCase();
  if (!q) return allTrends.slice(0, 4);

  const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
  const matched = allTrends.filter((s) => {
    const hay = `${s.testLabel} ${s.testKey}`.toLowerCase();
    if (tokens.some((t) => hay.includes(t))) return true;
    if (q.includes('sugar') || q.includes('diabetes')) {
      return ['hba1c', 'fbs', 'ppbs', 'glucose'].some((k) => hay.includes(k));
    }
    if (q.includes('kidney') || q.includes('renal')) {
      return ['creatinine', 'urea', 'egfr', 'uric'].some((k) => hay.includes(k));
    }
    if (q.includes('heart') || q.includes('cholesterol') || q.includes('lipid')) {
      return ['cholesterol', 'ldl', 'hdl', 'triglyceride'].some((k) => hay.includes(k));
    }
    if (q.includes('vitamin')) {
      return ['vitamin', 'b12', 'd3', 'calcium', 'iron', 'ferritin'].some((k) => hay.includes(k));
    }
    return false;
  });

  return matched.length > 0 ? matched : allTrends.slice(0, 4);
}
