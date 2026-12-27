import { sanitizeFilename, sanitizeSlug } from './search';
import { getSignedFileUrl } from './storage';
import { supabase } from './supabase';
import type { DocumentRecord, MedicineRecord, Member } from './types';

export interface BackupManifest {
  app: 'VaultMed';
  schema_version: 3;
  exported_at: string;
  counts: {
    members: number;
    documents: number;
    medicines: number;
    files: number;
  };
  members: Member[];
  documents: DocumentRecord[];
  medicines: MedicineRecord[];
}

export interface BackupProgress {
  phase: 'metadata' | 'files' | 'zipping' | 'done';
  completed: number;
  total: number;
  currentFile?: string;
}

export interface ZipBackupResult {
  filename: string;
  downloadedFiles: number;
  failedFiles: string[];
}

export function buildBackupManifest(
  members: Member[],
  documents: DocumentRecord[],
  exportedAt = new Date().toISOString(),
  medicines: MedicineRecord[] = [],
): BackupManifest {
  const docFileCount = documents.reduce((acc, doc) => acc + (doc.files?.length ?? 0), 0);
  const medPhotoCount = medicines.filter((m) => Boolean(m.strip_photo_path)).length;
  return {
    app: 'VaultMed',
    schema_version: 3,
    exported_at: exportedAt,
    counts: {
      members: members.length,
      documents: documents.length,
      medicines: medicines.length,
      files: docFileCount + medPhotoCount,
    },
    members,
    documents,
    medicines,
  };
}

export function buildBackupFilePath(
  memberName: string,
  doc: Pick<DocumentRecord, 'id' | 'doc_date' | 'doc_type'>,
  pageOrder: number,
  originalName: string,
): string {
  const memberSlug = sanitizeSlug(memberName, 'member');
  const datePart = doc.doc_date || 'undated';
  const shortId = doc.id.slice(0, 8);
  const cleanName = sanitizeFilename(originalName || `page-${pageOrder + 1}`);
  return `files/${memberSlug}/${datePart}_${doc.doc_type}_${shortId}/${String(pageOrder + 1).padStart(2, '0')}_${cleanName}`;
}

export async function fetchAllVaultData(): Promise<{
  members: Member[];
  documents: DocumentRecord[];
  medicines: MedicineRecord[];
}> {
  const [membersRes, docsRes, medsRes] = await Promise.all([
    supabase.from('members').select('*').order('full_name', { ascending: true }),
    supabase
      .from('documents')
      .select('*')
      .order('doc_date', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false }),
    supabase.from('medicines').select('*').order('updated_at', { ascending: false }),
  ]);

  if (membersRes.error) throw membersRes.error;
  if (docsRes.error) throw docsRes.error;

  // Strip generated Postgres tsvector column and exclude trashed items before exporting JSON
  const documents = (docsRes.data ?? [])
    .filter((row) => !(row as { deleted_at?: string | null }).deleted_at)
    .map((row) => {
      const clean = { ...(row as Record<string, unknown>) };
      delete clean.search_tsv;
      return clean as unknown as DocumentRecord;
    });

  // Gracefully allow backups before 0002_phase2_medicines.sql is applied
  const medicines = medsRes.error
    ? []
    : ((medsRes.data ?? []) as MedicineRecord[]).filter((m) => !m.deleted_at);

  return {
    members: (membersRes.data ?? []) as Member[],
    documents,
    medicines,
  };
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function exportJsonBackup(): Promise<string> {
  const { members, documents, medicines } = await fetchAllVaultData();
  const manifest = buildBackupManifest(members, documents, new Date().toISOString(), medicines);
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `vaultmed-metadata-${dateStamp}.json`;
  const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
  triggerDownload(blob, filename);
  return filename;
}

export async function exportFullZipBackup(
  onProgress?: (progress: BackupProgress) => void,
): Promise<ZipBackupResult> {
  onProgress?.({ phase: 'metadata', completed: 0, total: 1 });
  const [{ default: JSZip }, { members, documents, medicines }] = await Promise.all([
    import('jszip'),
    fetchAllVaultData(),
  ]);
  const memberById = new Map(members.map((m) => [m.id, m.full_name]));
  const manifest = buildBackupManifest(members, documents, new Date().toISOString(), medicines);

  const zip = new JSZip();
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('members.json', JSON.stringify(members, null, 2));
  zip.file('documents.json', JSON.stringify(documents, null, 2));
  zip.file('medicines.json', JSON.stringify(medicines, null, 2));

  const allFiles: Array<{ path: string; zipPath: string; label: string }> = [];
  for (const doc of documents) {
    const memberName = memberById.get(doc.member_id) ?? 'member';
    for (const f of doc.files ?? []) {
      const name = f.original_name || 'file';
      allFiles.push({
        path: f.path,
        zipPath: buildBackupFilePath(memberName, doc, f.page_order ?? 0, name),
        label: `${doc.doc_date ?? 'undated'}/${name}`,
      });
    }
  }

  // Also include medicine strip photos in full backup
  for (const med of medicines) {
    if (!med.strip_photo_path) continue;
    const memberSlug = sanitizeSlug(memberById.get(med.member_id) ?? 'member', 'member');
    const brandSlug = sanitizeSlug(med.brand_name, 'medicine');
    const ext = med.strip_photo_path.split('.').pop()?.toLowerCase() || 'webp';
    allFiles.push({
      path: med.strip_photo_path,
      zipPath: `files/${memberSlug}/medicines/${brandSlug}_${med.id.slice(0, 8)}.${ext}`,
      label: `medicines/${med.brand_name}.${ext}`,
    });
  }

  let downloadedFiles = 0;
  const failedFiles: string[] = [];

  for (let i = 0; i < allFiles.length; i += 1) {
    const entry = allFiles[i]!;
    onProgress?.({
      phase: 'files',
      completed: i,
      total: allFiles.length,
      currentFile: entry.label,
    });
    try {
      const signedUrl = await getSignedFileUrl(entry.path);
      const res = await fetch(signedUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buffer = await res.arrayBuffer();
      zip.file(entry.zipPath, buffer);
      downloadedFiles += 1;
    } catch {
      failedFiles.push(entry.label);
    }
  }

  if (failedFiles.length > 0) {
    zip.file('failed_files.txt', failedFiles.join('\n'));
  }

  onProgress?.({ phase: 'zipping', completed: allFiles.length, total: allFiles.length });
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const dateStamp = new Date().toISOString().slice(0, 10);
  const filename = `vaultmed-backup-${dateStamp}.zip`;
  triggerDownload(zipBlob, filename);

  onProgress?.({ phase: 'done', completed: allFiles.length, total: allFiles.length });
  return { filename, downloadedFiles, failedFiles };
}
