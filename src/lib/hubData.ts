import { formatDocDate } from './search';
import type { SearchDocumentRow } from './types';

export interface VisitGroup {
  key: string;
  memberId: string;
  memberName: string;
  date: string | null;
  dateLabel: string;
  headline: string;
  clinicName: string | null;
  doctorName: string | null;
  docs: SearchDocumentRow[];
}

export function getDocTitle(doc: SearchDocumentRow): string {
  return (
    doc.clinic_name ||
    doc.doctor_name ||
    doc.test_tags[0] ||
    doc.condition_tags[0] ||
    'Medical Record'
  );
}

/**
 * Automatically groups documents from the same family member & visit date
 * (and matching clinic/doctor when present) so a prescription, lab report,
 * discharge summary, and bill from one appointment appear together cleanly.
 */
export function groupDocsIntoVisits(docs: SearchDocumentRow[]): VisitGroup[] {
  const sorted = [...docs].sort((a, b) => {
    const ad = a.doc_date ?? a.created_at.slice(0, 10);
    const bd = b.doc_date ?? b.created_at.slice(0, 10);
    if (bd !== ad) return bd.localeCompare(ad);
    return b.created_at.localeCompare(a.created_at);
  });

  const groups = new Map<string, VisitGroup>();
  for (const doc of sorted) {
    const dateKey = doc.doc_date ?? doc.created_at.slice(0, 10);
    const placeKey = (doc.clinic_name || doc.doctor_name || '').trim().toLowerCase();
    const key = placeKey
      ? `${doc.member_id}::${dateKey}::${placeKey}`
      : `${doc.member_id}::${dateKey}`;

    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        memberId: doc.member_id,
        memberName: doc.member_name,
        date: doc.doc_date,
        dateLabel: formatDocDate(doc.doc_date),
        headline: doc.clinic_name || doc.doctor_name || doc.condition_tags[0] || 'Medical Visit',
        clinicName: doc.clinic_name,
        doctorName: doc.doctor_name,
        docs: [],
      };
      groups.set(key, group);
    } else if (!group.clinicName && doc.clinic_name) {
      group.clinicName = doc.clinic_name;
      group.headline = doc.clinic_name;
    } else if (!group.doctorName && doc.doctor_name) {
      group.doctorName = doc.doctor_name;
    }
    group.docs.push(doc);
  }

  return Array.from(groups.values());
}

/**
 * Formats a compact date divider label (e.g., "19 DEC 2026").
 */
export function formatDateDivider(isoDate: string | null): string {
  if (!isoDate) return 'UNDATED';
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return 'UNDATED';
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt
    .toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    })
    .toUpperCase();
}
