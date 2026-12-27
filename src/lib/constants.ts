import type { DocType, Readability } from './types';

export const STORAGE_BUCKET = 'medical-docs';

/** Supabase Free tier storage limit: 1 GB */
export const FREE_STORAGE_LIMIT_BYTES = 1024 * 1024 * 1024;

/** Signed URL TTL in seconds (10 minutes) */
export const SIGNED_URL_TTL_SECONDS = 600;

export const DEFAULT_CONDITION_CHIPS: readonly string[] = [
  'Diabetes',
  'BP',
  'Eyes',
  'Retina',
  'Cataract',
  'Ortho',
  'Fracture',
  'General',
];

export const COMMON_TEST_TAGS: readonly string[] = [
  'HbA1c',
  'FBS',
  'PPBS',
  'RBS',
  'Creatinine',
  'Lipid Profile',
  'CBC',
  'TSH',
  'Vitamin D',
  'Vitamin B12',
  'Urine Routine',
  'ECG',
  'X-Ray',
  'MRI',
  'CT Scan',
  'OCT',
  'IOP',
  'Visual Acuity',
  'Fundus',
];

export const DOC_TYPES: ReadonlyArray<{ value: DocType; label: string; shortLabel: string }> = [
  { value: 'lab', label: 'Lab Test', shortLabel: 'Lab' },
  { value: 'prescription', label: 'Prescription', shortLabel: 'Rx' },
  { value: 'discharge', label: 'Hospital Discharge', shortLabel: 'Discharge' },
  { value: 'scan', label: 'Scan / X-Ray', shortLabel: 'Scan' },
  { value: 'bill', label: 'Bill / Receipt', shortLabel: 'Bill' },
  { value: 'photo', label: 'Photo', shortLabel: 'Photo' },
  { value: 'other', label: 'Other', shortLabel: 'Other' },
];

export const READABILITY_OPTIONS: ReadonlyArray<{
  value: Readability;
  label: string;
  description: string;
}> = [
  { value: 'full', label: 'Clear & Printed', description: 'Easy to read' },
  {
    value: 'partial_handwriting',
    label: 'Some Handwriting',
    description: 'Mix of printed and handwritten',
  },
  {
    value: 'metadata_only',
    label: 'Hard to Read',
    description: 'Mostly handwriting — check the photo',
  },
];

export const ACCEPTED_UPLOAD_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
];

export const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

export const DOC_TYPE_LABEL: Record<DocType, string> = DOC_TYPES.reduce(
  (acc, item) => {
    acc[item.value] = item.label;
    return acc;
  },
  {} as Record<DocType, string>,
);

export const DOC_TYPE_SHORT: Record<DocType, string> = DOC_TYPES.reduce(
  (acc, item) => {
    acc[item.value] = item.shortLabel;
    return acc;
  },
  {} as Record<DocType, string>,
);

/* ---------- Phase 2: Medicines & AI Extraction Constants ---------- */

export const MEDICINE_FORMS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'tablet', label: 'Tablet' },
  { value: 'capsule', label: 'Capsule' },
  { value: 'eye_drop', label: 'Eye Drops' },
  { value: 'injection', label: 'Injection' },
  { value: 'syrup', label: 'Syrup' },
  { value: 'other', label: 'Other' },
];

export const MEDICINE_FORM_LABEL: Record<string, string> = MEDICINE_FORMS.reduce(
  (acc, item) => {
    acc[item.value] = item.label;
    return acc;
  },
  {} as Record<string, string>,
);

export const MEDICINE_TIMINGS: ReadonlyArray<{ value: 'morning' | 'afternoon' | 'night'; label: string }> = [
  { value: 'morning', label: 'Morning' },
  { value: 'afternoon', label: 'Afternoon' },
  { value: 'night', label: 'Night' },
];

export const FOOD_NOTES: ReadonlyArray<{
  value: 'before_food' | 'after_food' | 'any' | 'none';
  label: string;
}> = [
  { value: 'none', label: 'Not set' },
  { value: 'before_food', label: 'Before food' },
  { value: 'after_food', label: 'After food' },
  { value: 'any', label: 'Any time' },
];

export const FOOD_NOTE_LABEL: Record<string, string> = FOOD_NOTES.reduce(
  (acc, item) => {
    acc[item.value] = item.label;
    return acc;
  },
  {} as Record<string, string>,
);

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

