export type DocType =
  | 'lab'
  | 'prescription'
  | 'discharge'
  | 'scan'
  | 'bill'
  | 'photo'
  | 'other';

export type DocVisibility = 'public' | 'space' | 'private';

export type Readability = 'full' | 'partial_handwriting' | 'metadata_only';

export type MedicineTagSource = 'printed' | 'handwritten';

export interface MedicineTag {
  name: string;
  source: MedicineTagSource;
}

export type LabFlag = 'high' | 'low' | 'normal';

export interface LabValue {
  test: string;
  value: string;
  unit?: string | null;
  ref_range?: string | null;
  flag?: LabFlag | null;
}

export interface DocFile {
  path: string;
  mime_type: string;
  original_name: string;
  size_bytes: number;
  page_order: number;
  width?: number;
  height?: number;
}

export interface Member {
  id: string;
  full_name: string;
  aliases: string[];
  conditions: string[];
  notes: string | null;
  created_by: string | null;
  space_id?: string | null;
  linked_user_id?: string | null;
  link_requested_by?: string | null;
  link_requested_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface DocumentRecord {
  id: string;
  member_id: string;
  doc_type: DocType;
  doc_date: string | null;
  patient_name_raw: string | null;
  doctor_name: string | null;
  clinic_name: string | null;
  location: string | null;
  condition_tags: string[];
  test_tags: string[];
  medicine_tags: MedicineTag[];
  readability: Readability;
  note: string | null;
  files: DocFile[];
  /* Phase 3 optional enrichment columns */
  lab_values?: LabValue[];
  follow_up_date?: string | null;
  ai_summary?: string | null;
  file_hashes?: string[];
  /* Phase 4 soft-delete trash */
  deleted_at?: string | null;
  /* Phase 8/11 private spaces & 3-mode visibility */
  visibility?: DocVisibility;
  space_id?: string | null;
  shared_with_emails?: string[] | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface SearchDocumentRow extends DocumentRecord {
  member_name: string;
  member_aliases: string[];
}

export interface SearchFilters {
  query: string;
  memberId: string | null;
  docType: DocType | null;
  condition: string | null;
  testTag: string | null;
  dateFrom: string | null;
  dateTo: string | null;
}

export interface StagedUploadFile {
  id: string;
  file: File;
  originalFileName: string;
  originalSizeBytes: number;
  mimeType: string;
  previewUrl: string;
  isImage: boolean;
  width?: number;
  height?: number;
  compressed: boolean;
  existingDocFile?: DocFile;
}

/* ---------- Phase 2: Medicines & Pluggable AI Extraction ---------- */

export type MedicineForm =
  | 'tablet'
  | 'capsule'
  | 'eye_drop'
  | 'injection'
  | 'syrup'
  | 'other';

export type MedicineTiming = 'morning' | 'afternoon' | 'night';

export type FoodNote = 'before_food' | 'after_food' | 'any' | 'none';

export interface MedicineRecord {
  id: string;
  member_id: string;
  brand_name: string;
  generic_salt: string | null;
  strength: string | null;
  form: MedicineForm;
  condition_tag: string | null;
  timing: MedicineTiming[];
  food_note: FoodNote;
  active: boolean;
  strip_photo_path: string | null;
  strip_photo_size_bytes?: number | null;
  source_doc_id: string | null;
  notes: string | null;
  deleted_at?: string | null;
  space_id?: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export type AllowedEmailRole = 'admin' | 'member';

export interface AllowedEmailEntry {
  email: string;
  label: string | null;
  role: AllowedEmailRole;
  can_create_space?: boolean;
  created_at: string;
}

export interface SpaceRecord {
  id: string;
  name: string;
  owner_id: string | null;
  owner_email: string;
  is_default: boolean;
  created_at: string;
  updated_at: string;
}

export interface SpaceMemberRecord {
  space_id: string;
  email: string;
  role: 'owner' | 'editor' | 'viewer';
  added_by: string | null;
  created_at: string;
}

export interface FamilyDirectoryEntry {
  email: string;
  label: string | null;
}

export type AccessRequestStatus = 'pending' | 'approved' | 'declined';

export interface AccessRequestRow {
  email: string;
  user_id: string | null;
  requester_name: string | null;
  note: string | null;
  status: AccessRequestStatus;
  created_at: string;
  updated_at: string;
  last_notified_at: string | null;
}

export type AiProviderId = 'manual' | 'gemini';

export interface AiSettings {
  provider: AiProviderId;
  geminiApiKey: string;
  geminiModel: string;
}

export interface ExtractedDocMetadata {
  doc_type?: DocType;
  doc_date?: string | null;
  patient_name_raw?: string | null;
  doctor_name?: string | null;
  clinic_name?: string | null;
  location?: string | null;
  condition_tags?: string[];
  test_tags?: string[];
  medicine_tags?: MedicineTag[];
  readability?: Readability;
  /* Phase 3 enrichment fields */
  lab_values?: LabValue[];
  follow_up_date?: string | null;
  ai_summary?: string | null;
}

export interface ExtractedMedicineStrip {
  brand_name?: string | null;
  generic_salt?: string | null;
  strength?: string | null;
  form?: MedicineForm;
}
