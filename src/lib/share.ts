import { DOC_TYPE_LABEL, FOOD_NOTE_LABEL, MEDICINE_FORM_LABEL } from './constants';
import { getOfflineFileBlobUrl } from './offlineCache';
import { formatDocDate, sanitizeSlug } from './search';
import { getSignedFileUrl } from './storage';
import { supabase } from './supabase';
import type { DocFile, DocumentRecord, LabValue, MedicineRecord, Member } from './types';

function inferExtFromFile(file: DocFile): string {
  const fromName = file.original_name.split('.').pop()?.toLowerCase();
  if (fromName && /^[a-z0-9]{2,5}$/.test(fromName)) return fromName;
  if (file.mime_type === 'application/pdf') return 'pdf';
  if (file.mime_type === 'image/webp') return 'webp';
  if (file.mime_type === 'image/png') return 'png';
  return 'jpg';
}

export function buildReadableDownloadName(
  doc: Pick<DocumentRecord, 'doc_date' | 'doc_type'>,
  memberName: string,
  file: DocFile,
  pageIndex: number,
): string {
  const datePart = doc.doc_date || 'undated';
  const memberSlug = sanitizeSlug(memberName || 'family', 'family').slice(0, 24);
  const ext = inferExtFromFile(file);
  return `${datePart}_${memberSlug}_${doc.doc_type}_p${pageIndex + 1}.${ext}`;
}

export async function fetchDocumentFilesAsBlobs(
  docs: DocumentRecord[],
  memberNameById: Map<string, string>,
): Promise<File[]> {
  const output: File[] = [];

  for (const doc of docs) {
    const memberName = memberNameById.get(doc.member_id) ?? 'family';
    const files = doc.files ?? [];
    for (let i = 0; i < files.length; i += 1) {
      const f = files[i]!;
      const readableName = buildReadableDownloadName(doc, memberName, f, i);

      let blob: Blob | null = null;
      const offlineUrl = await getOfflineFileBlobUrl(f.path);
      if (offlineUrl) {
        try {
          const res = await fetch(offlineUrl);
          blob = await res.blob();
        } finally {
          URL.revokeObjectURL(offlineUrl);
        }
      } else {
        const signedUrl = await getSignedFileUrl(f.path);
        const res = await fetch(signedUrl);
        if (!res.ok) throw new Error(`Could not fetch "${f.original_name}" (${res.status})`);
        blob = await res.blob();
      }

      output.push(
        new File([blob], readableName, {
          type: f.mime_type || blob.type || 'application/octet-stream',
        }),
      );
    }
  }

  return output;
}

export function canNativeShareFiles(files: File[]): boolean {
  if (typeof navigator === 'undefined') return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    return files.length > 0 && navigator.canShare({ files });
  } catch {
    return false;
  }
}

export interface ExpiringShareLink {
  label: string;
  url: string;
}

export async function createExpiringShareLinks(
  docs: DocumentRecord[],
  memberNameById: Map<string, string>,
  ttlSeconds: number,
): Promise<ExpiringShareLink[]> {
  const links: ExpiringShareLink[] = [];

  for (const doc of docs) {
    const memberName = memberNameById.get(doc.member_id) ?? 'Family';
    const files = doc.files ?? [];
    for (let i = 0; i < files.length; i += 1) {
      const f = files[i]!;
      const { data, error } = await supabase.storage
        .from('medical-docs')
        .createSignedUrl(f.path, ttlSeconds);
      if (error || !data?.signedUrl) {
        throw error ?? new Error(`Could not create link for "${f.original_name}"`);
      }
      const pageSuffix = files.length > 1 ? ` (P${i + 1})` : '';
      links.push({
        label: `${memberName} · ${DOC_TYPE_LABEL[doc.doc_type]} · ${formatDocDate(doc.doc_date)}${pageSuffix}`,
        url: data.signedUrl,
      });
    }
  }

  return links;
}

function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Downloads files directly to the user's device storage.
 * Bundles into a single clean ZIP automatically when downloading more than 3 files.
 */
export async function downloadFilesToDevice(
  docs: DocumentRecord[],
  memberNameById: Map<string, string>,
): Promise<{ count: number; zipped: boolean }> {
  const files = await fetchDocumentFilesAsBlobs(docs, memberNameById);
  if (files.length === 0) return { count: 0, zipped: false };

  if (files.length > 3) {
    const { default: JSZip } = await import('jszip');
    const zip = new JSZip();
    for (const file of files) {
      zip.file(file.name, await file.arrayBuffer());
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    const stamp = new Date().toISOString().slice(0, 10);
    triggerBrowserDownload(zipBlob, `vaultmed-records-${stamp}.zip`);
    return { count: files.length, zipped: true };
  }

  for (const file of files) {
    triggerBrowserDownload(file, file.name);
  }
  return { count: files.length, zipped: false };
}

export function buildDocumentShareText(
  docs: DocumentRecord[],
  memberNameById: Map<string, string>,
): string {
  const sections = docs.map((doc) => {
    const member = memberNameById.get(doc.member_id) ?? 'Family';
    const lines: string[] = [
      `*${member} — ${DOC_TYPE_LABEL[doc.doc_type]} (${formatDocDate(doc.doc_date)})*`,
    ];
    if (doc.clinic_name || doc.doctor_name) {
      lines.push([doc.clinic_name, doc.doctor_name].filter(Boolean).join(' · '));
    }
    if (doc.ai_summary) {
      lines.push(doc.ai_summary);
    }
    if (doc.lab_values?.length) {
      const vals = doc.lab_values
        .map((lv) => `${lv.test}: ${lv.value}${lv.unit ? ` ${lv.unit}` : ''}${lv.flag === 'high' ? ' (High)' : lv.flag === 'low' ? ' (Low)' : ''}`)
        .join(', ');
      lines.push(`Labs: ${vals}`);
    }
    if (doc.medicine_tags?.length) {
      lines.push(`Medicines listed: ${doc.medicine_tags.map((m) => m.name).join(', ')}`);
    }
    if (doc.follow_up_date) {
      lines.push(`Follow-up: ${formatDocDate(doc.follow_up_date)}`);
    }
    if (doc.note) {
      lines.push(`Note: ${doc.note}`);
    }
    return lines.join('\n');
  });

  return `${sections.join('\n\n')}\n\n— Shared from VaultMed (verify against original files)`;
}

export function buildDoctorSummaryText(
  member: Member,
  activeMeds: MedicineRecord[],
  latestLabs: Array<LabValue & { date: string | null }>,
  followUps: Array<{ follow_up_date?: string | null; doctor_name: string | null; clinic_name: string | null }>,
): string {
  const lines: string[] = [`*Health Summary — ${member.full_name}*`];
  if (member.conditions?.length) {
    lines.push(`Conditions: ${member.conditions.join(', ')}`);
  }
  if (member.notes) {
    lines.push(`Notes: ${member.notes}`);
  }

  lines.push('');
  lines.push(`*Active Medicines (${activeMeds.length}):*`);
  if (activeMeds.length === 0) {
    lines.push('- None recorded');
  } else {
    for (const med of activeMeds) {
      const parts = [
        `${med.brand_name}${med.strength ? ` ${med.strength}` : ''}`,
        MEDICINE_FORM_LABEL[med.form] ?? med.form,
        med.timing.length ? med.timing.join('/') : '',
        med.food_note !== 'none' ? FOOD_NOTE_LABEL[med.food_note] : '',
      ].filter(Boolean);
      lines.push(`- ${parts.join(' · ')}`);
    }
  }

  if (latestLabs.length > 0) {
    lines.push('');
    lines.push('*Latest Lab Results:*');
    for (const lv of latestLabs.slice(0, 12)) {
      const flag = lv.flag === 'high' ? ' (High)' : lv.flag === 'low' ? ' (Low)' : '';
      lines.push(
        `- ${lv.test}: ${lv.value}${lv.unit ? ` ${lv.unit}` : ''}${flag} (${formatDocDate(lv.date)})`,
      );
    }
  }

  if (followUps.length > 0) {
    lines.push('');
    lines.push('*Upcoming Follow-ups:*');
    for (const f of followUps) {
      lines.push(
        `- ${formatDocDate(f.follow_up_date ?? null)}: ${[f.doctor_name, f.clinic_name].filter(Boolean).join(' · ') || 'Follow-up'}`,
      );
    }
  }

  lines.push('');
  lines.push('— Shared from VaultMed (verify values against original documents)');
  return lines.join('\n');
}
