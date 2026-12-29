import type { Member, SearchDocumentRow } from './types';

export type FolderColorKey = 'accent' | 'blue' | 'emerald' | 'amber' | 'sky' | 'rose' | 'slate';

export const FOLDER_COLORS: ReadonlyArray<{
  key: FolderColorKey;
  label: string;
  dotClass: string;
  tabClass: string;
  iconBgClass: string;
}> = [
  {
    key: 'accent',
    label: 'Theme',
    dotClass: 'bg-teal-700',
    tabClass: 'bg-teal-700/18 border-teal-300',
    iconBgClass: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  {
    key: 'blue',
    label: 'Blue',
    dotClass: 'bg-blue-600',
    tabClass: 'bg-blue-500/15 border-blue-300',
    iconBgClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  {
    key: 'emerald',
    label: 'Green',
    dotClass: 'bg-emerald-600',
    tabClass: 'bg-emerald-500/15 border-emerald-300',
    iconBgClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    key: 'amber',
    label: 'Amber',
    dotClass: 'bg-amber-600',
    tabClass: 'bg-amber-500/15 border-amber-300',
    iconBgClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  {
    key: 'sky',
    label: 'Sky',
    dotClass: 'bg-sky-600',
    tabClass: 'bg-sky-500/15 border-sky-300',
    iconBgClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  {
    key: 'rose',
    label: 'Rose',
    dotClass: 'bg-rose-600',
    tabClass: 'bg-rose-500/15 border-rose-300',
    iconBgClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  {
    key: 'slate',
    label: 'Slate',
    dotClass: 'bg-slate-500',
    tabClass: 'bg-slate-500/15 border-slate-300',
    iconBgClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
];

export function getFolderColorMeta(key: FolderColorKey | undefined) {
  return FOLDER_COLORS.find((c) => c.key === key) ?? FOLDER_COLORS[0]!;
}

export interface ExplorerFolder {
  id: string;
  parentId: string | null;
  name: string;
  color: FolderColorKey;
  memberId?: string | null;
  createdAt: string;
}

export interface ExplorerPreviewState {
  version: 1;
  folders: ExplorerFolder[];
  /** Maps documentId -> folderId (null / missing = unfiled at root) */
  docFolderMap: Record<string, string | null>;
  /** Optional local display title override per documentId (preview only) */
  docTitles: Record<string, string>;
}

const STORAGE_PREFIX = 'vaultmed_explorer_preview_v1:';
export const MAX_FOLDER_DEPTH = 5;

function makeId(): string {
  return `fld_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function keyFor(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

export function buildSeedExplorerState(
  members: Member[],
  docs: SearchDocumentRow[],
): ExplorerPreviewState {
  const now = new Date().toISOString();
  const palette: FolderColorKey[] = ['blue', 'emerald', 'amber', 'sky', 'rose'];
  const folders: ExplorerFolder[] = [];
  const memberFolderById = new Map<string, string>();
  const memberSubfolders = new Map<string, { lab: string; rx: string }>();

  members.forEach((m, idx) => {
    const id = `fld_member_${m.id}`;
    const color = palette[idx % palette.length]!;
    folders.push({
      id,
      parentId: null,
      name: m.full_name,
      color,
      memberId: m.id,
      createdAt: now,
    });
    memberFolderById.set(m.id, id);

    // Seed lightweight Lab Tests / Prescriptions subfolders only when member has those docs
    const hasLab = docs.some((d) => d.member_id === m.id && d.doc_type === 'lab');
    const hasRx = docs.some((d) => d.member_id === m.id && d.doc_type === 'prescription');
    const sub: { lab: string; rx: string } = { lab: id, rx: id };
    if (hasLab) {
      const labId = `fld_member_${m.id}_lab`;
      folders.push({
        id: labId,
        parentId: id,
        name: 'Lab Tests',
        color: 'blue',
        memberId: m.id,
        createdAt: now,
      });
      sub.lab = labId;
    }
    if (hasRx) {
      const rxId = `fld_member_${m.id}_rx`;
      folders.push({
        id: rxId,
        parentId: id,
        name: 'Prescriptions',
        color: 'emerald',
        memberId: m.id,
        createdAt: now,
      });
      sub.rx = rxId;
    }
    memberSubfolders.set(m.id, sub);
  });

  const hasBills = docs.some((d) => d.doc_type === 'bill');
  const billsFolderId = 'fld_bills_insurance';
  if (hasBills || members.length > 0) {
    folders.push({
      id: billsFolderId,
      parentId: null,
      name: 'Bills & Insurance',
      color: 'amber',
      memberId: null,
      createdAt: now,
    });
  }

  const docFolderMap: Record<string, string | null> = {};
  for (const d of docs) {
    if (d.doc_type === 'bill' && hasBills) {
      docFolderMap[d.id] = billsFolderId;
      continue;
    }
    const sub = memberSubfolders.get(d.member_id);
    if (d.doc_type === 'lab' && sub) {
      docFolderMap[d.id] = sub.lab;
    } else if (d.doc_type === 'prescription' && sub) {
      docFolderMap[d.id] = sub.rx;
    } else {
      docFolderMap[d.id] = memberFolderById.get(d.member_id) ?? null;
    }
  }

  return {
    version: 1,
    folders,
    docFolderMap,
    docTitles: {},
  };
}

export function loadExplorerPreviewState(
  userId: string | null | undefined,
  members: Member[],
  docs: SearchDocumentRow[],
): ExplorerPreviewState {
  if (!userId || typeof localStorage === 'undefined') {
    return buildSeedExplorerState(members, docs);
  }
  try {
    const raw = localStorage.getItem(keyFor(userId));
    if (!raw) {
      const seeded = buildSeedExplorerState(members, docs);
      if (members.length > 0 || docs.length > 0) {
        localStorage.setItem(keyFor(userId), JSON.stringify(seeded));
      }
      return seeded;
    }
    const parsed = JSON.parse(raw) as Partial<ExplorerPreviewState>;
    if (!Array.isArray(parsed.folders)) {
      return buildSeedExplorerState(members, docs);
    }
    return {
      version: 1,
      folders: parsed.folders,
      docFolderMap: parsed.docFolderMap && typeof parsed.docFolderMap === 'object' ? parsed.docFolderMap : {},
      docTitles: parsed.docTitles && typeof parsed.docTitles === 'object' ? parsed.docTitles : {},
    };
  } catch {
    return buildSeedExplorerState(members, docs);
  }
}

export function saveExplorerPreviewState(
  userId: string | null | undefined,
  state: ExplorerPreviewState,
): void {
  if (!userId || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(keyFor(userId), JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function getFolderDepth(folders: ExplorerFolder[], folderId: string | null): number {
  let depth = 0;
  let current = folderId;
  const visited = new Set<string>();
  while (current) {
    if (visited.has(current)) break;
    visited.add(current);
    const f = folders.find((x) => x.id === current);
    if (!f) break;
    depth += 1;
    current = f.parentId;
  }
  return depth;
}

export function getFolderBreadcrumbs(
  folders: ExplorerFolder[],
  folderId: string | null,
): ExplorerFolder[] {
  const path: ExplorerFolder[] = [];
  let current = folderId;
  const visited = new Set<string>();
  while (current) {
    if (visited.has(current)) break;
    visited.add(current);
    const f = folders.find((x) => x.id === current);
    if (!f) break;
    path.unshift(f);
    current = f.parentId;
  }
  return path;
}

export function getDescendantFolderIds(
  folders: ExplorerFolder[],
  folderId: string,
): Set<string> {
  const ids = new Set<string>([folderId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const f of folders) {
      if (f.parentId && ids.has(f.parentId) && !ids.has(f.id)) {
        ids.add(f.id);
        changed = true;
      }
    }
  }
  return ids;
}

export function canMoveFolderTo(
  folders: ExplorerFolder[],
  folderId: string,
  targetParentId: string | null,
): boolean {
  if (targetParentId === folderId) return false;
  if (targetParentId === null) return true;
  const descendants = getDescendantFolderIds(folders, folderId);
  if (descendants.has(targetParentId)) return false;
  const targetDepth = getFolderDepth(folders, targetParentId);
  // Compute subtree height
  let maxSub = 0;
  for (const id of descendants) {
    if (id === folderId) continue;
    const rel = getFolderDepth(folders, id) - getFolderDepth(folders, folderId);
    if (rel > maxSub) maxSub = rel;
  }
  return targetDepth + 1 + maxSub <= MAX_FOLDER_DEPTH;
}

export function createFolderInState(
  state: ExplorerPreviewState,
  params: {
    name: string;
    parentId: string | null;
    color?: FolderColorKey;
    memberId?: string | null;
  },
): { state: ExplorerPreviewState; folder: ExplorerFolder } {
  const cleanName = params.name.trim().slice(0, 60);
  if (!cleanName) throw new Error('Enter a folder name.');
  if (getFolderDepth(state.folders, params.parentId) >= MAX_FOLDER_DEPTH) {
    throw new Error(`Folders can be nested up to ${MAX_FOLDER_DEPTH} levels deep.`);
  }
  const folder: ExplorerFolder = {
    id: makeId(),
    parentId: params.parentId,
    name: cleanName,
    color: params.color ?? 'accent',
    memberId: params.memberId ?? null,
    createdAt: new Date().toISOString(),
  };
  return {
    folder,
    state: {
      ...state,
      folders: [...state.folders, folder],
    },
  };
}

export function renameFolderInState(
  state: ExplorerPreviewState,
  folderId: string,
  name: string,
): ExplorerPreviewState {
  const cleanName = name.trim().slice(0, 60);
  if (!cleanName) return state;
  return {
    ...state,
    folders: state.folders.map((f) => (f.id === folderId ? { ...f, name: cleanName } : f)),
  };
}

export function recolorFolderInState(
  state: ExplorerPreviewState,
  folderId: string,
  color: FolderColorKey,
): ExplorerPreviewState {
  return {
    ...state,
    folders: state.folders.map((f) => (f.id === folderId ? { ...f, color } : f)),
  };
}

export function moveFolderInState(
  state: ExplorerPreviewState,
  folderId: string,
  targetParentId: string | null,
): ExplorerPreviewState {
  if (!canMoveFolderTo(state.folders, folderId, targetParentId)) return state;
  return {
    ...state,
    folders: state.folders.map((f) =>
      f.id === folderId ? { ...f, parentId: targetParentId } : f,
    ),
  };
}

export function deleteFolderInState(
  state: ExplorerPreviewState,
  folderId: string,
): ExplorerPreviewState {
  const target = state.folders.find((f) => f.id === folderId);
  if (!target) return state;
  const fallbackParent = target.parentId;
  const nextFolders = state.folders
    .filter((f) => f.id !== folderId)
    .map((f) => (f.parentId === folderId ? { ...f, parentId: fallbackParent } : f));
  const nextMap: Record<string, string | null> = { ...state.docFolderMap };
  for (const [docId, fId] of Object.entries(nextMap)) {
    if (fId === folderId) {
      nextMap[docId] = fallbackParent;
    }
  }
  return {
    ...state,
    folders: nextFolders,
    docFolderMap: nextMap,
  };
}

export function moveDocsInState(
  state: ExplorerPreviewState,
  docIds: string[],
  targetFolderId: string | null,
): ExplorerPreviewState {
  if (docIds.length === 0) return state;
  const nextMap = { ...state.docFolderMap };
  for (const id of docIds) {
    nextMap[id] = targetFolderId;
  }
  return { ...state, docFolderMap: nextMap };
}

export function renameDocInState(
  state: ExplorerPreviewState,
  docId: string,
  title: string,
): ExplorerPreviewState {
  const clean = title.trim().slice(0, 120);
  const nextTitles = { ...state.docTitles };
  if (!clean) {
    delete nextTitles[docId];
  } else {
    nextTitles[docId] = clean;
  }
  return { ...state, docTitles: nextTitles };
}

export function getDocDisplayTitle(
  doc: SearchDocumentRow,
  docTitles: Record<string, string>,
): string {
  const custom = docTitles[doc.id]?.trim();
  if (custom) return custom;
  return (
    doc.clinic_name ||
    doc.doctor_name ||
    doc.test_tags[0] ||
    doc.condition_tags[0] ||
    'Medical Record'
  );
}

export function getDocTotalBytes(doc: SearchDocumentRow): number {
  return (doc.files ?? []).reduce((sum, f) => sum + (f.size_bytes ?? 0), 0);
}
