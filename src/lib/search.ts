import { supabase } from './supabase';
import type { SearchDocumentRow, SearchFilters } from './types';

const SEARCH_STOPWORDS = new Set([
  'of',
  'for',
  'the',
  'in',
  'by',
  'on',
  'to',
  'and',
  'at',
  'with',
  'from',
  'a',
  'an',
]);

/**
 * Splits a natural query like "HbA1c of Rohan" into deterministic tokens:
 * ["hba1c", "rohan"]. Pure function used by UI hints and unit tests.
 */
export function tokenizeSearchQuery(query: string): string[] {
  const rawTokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/i)
    .filter(Boolean);
  const filtered = rawTokens.filter((t) => !SEARCH_STOPWORDS.has(t));
  return filtered.length > 0 ? filtered : rawTokens;
}

export async function searchDocuments(
  filters: SearchFilters,
  options: { limit?: number; offset?: number } = {},
): Promise<SearchDocumentRow[]> {
  const { data, error } = await supabase.rpc('search_documents', {
    q: filters.query.trim() || null,
    p_member_id: filters.memberId || null,
    p_doc_type: filters.docType || null,
    p_condition: filters.condition || null,
    p_test: filters.testTag || null,
    p_date_from: filters.dateFrom || null,
    p_date_to: filters.dateTo || null,
    p_limit: options.limit ?? 50,
    p_offset: options.offset ?? 0,
  });

  if (error) {
    throw error;
  }

  return (data ?? []) as SearchDocumentRow[];
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDocDate(isoDate: string | null): string {
  if (!isoDate) return 'No date';
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function sanitizeSlug(input: string, fallback = 'item'): string {
  const slug = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug || fallback;
}

export function sanitizeFilename(name: string): string {
  const dotIdx = name.lastIndexOf('.');
  const base = dotIdx > 0 ? name.slice(0, dotIdx) : name;
  const rawExt = dotIdx > 0 && dotIdx < name.length - 1 ? name.slice(dotIdx + 1).toLowerCase() : '';
  const cleanExt = rawExt.replace(/[^a-z0-9]/g, '');
  const cleanBase = sanitizeSlug(base, 'file');
  return cleanExt ? `${cleanBase}.${cleanExt}` : cleanBase;
}

export interface DocumentMonthGroup {
  key: string;
  label: string;
  docs: SearchDocumentRow[];
}

export function groupDocumentsByMonth(docs: SearchDocumentRow[]): DocumentMonthGroup[] {
  const groups = new Map<string, DocumentMonthGroup>();

  for (const doc of docs) {
    let key = 'undated';
    let label = 'No Date';

    if (doc.doc_date && /^\d{4}-\d{2}/.test(doc.doc_date)) {
      const parsed = new Date(`${doc.doc_date}T00:00:00`);
      if (!Number.isNaN(parsed.getTime())) {
        key = doc.doc_date.slice(0, 7);
        label = parsed.toLocaleDateString('en-IN', {
          month: 'long',
          year: 'numeric',
        });
      }
    }

    const existing = groups.get(key);
    if (existing) {
      existing.docs.push(doc);
    } else {
      groups.set(key, { key, label, docs: [doc] });
    }
  }

  return Array.from(groups.values());
}
