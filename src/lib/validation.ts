import { z } from 'zod';

export const docTypeSchema = z.enum([
  'lab',
  'prescription',
  'discharge',
  'scan',
  'bill',
  'photo',
  'other',
]);

export const readabilitySchema = z.enum(['full', 'partial_handwriting', 'metadata_only']);

export const medicineTagSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Medicine name cannot be empty')
    .max(80, 'Keep medicine names concise (names only, no dosage)'),
  source: z.enum(['printed', 'handwritten']),
});

export const labValueSchema = z.object({
  test: z.string().trim().min(1).max(50),
  value: z.string().trim().min(1).max(30),
  unit: z.string().trim().max(25).nullable().optional(),
  ref_range: z.string().trim().max(40).nullable().optional(),
  flag: z.enum(['high', 'low', 'normal']).nullable().optional(),
});

export const memberFormSchema = z.object({
  full_name: z.string().trim().min(1, 'Full name is required').max(100),
  aliases: z.array(z.string().trim().min(1).max(60)).max(20),
  conditions: z.array(z.string().trim().min(1).max(40)).max(30),
  notes: z.string().trim().max(500).nullable().optional(),
});

export const documentFormSchema = z.object({
  member_id: z.string().uuid('Please choose a family member'),
  doc_type: docTypeSchema,
  doc_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format')
    .nullable()
    .optional(),
  patient_name_raw: z.string().trim().max(120).nullable().optional(),
  doctor_name: z.string().trim().max(120).nullable().optional(),
  clinic_name: z.string().trim().max(160).nullable().optional(),
  location: z.string().trim().max(120).nullable().optional(),
  condition_tags: z.array(z.string().trim().min(1).max(40)).max(30),
  test_tags: z.array(z.string().trim().min(1).max(60)).max(50),
  medicine_tags: z.array(medicineTagSchema).max(60),
  readability: readabilitySchema,
  note: z.string().trim().max(400).nullable().optional(),
  lab_values: z.array(labValueSchema).max(20).optional(),
  follow_up_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format')
    .nullable()
    .optional(),
  ai_summary: z.string().trim().max(260).nullable().optional(),
});

export function normalizeTag(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function dedupeTagsCaseInsensitive(tags: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of tags) {
    const clean = normalizeTag(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  }
  return result;
}

/* ---------- Phase 2: Medicines Schemas ---------- */

export const medicineFormTypeSchema = z.enum([
  'tablet',
  'capsule',
  'eye_drop',
  'injection',
  'syrup',
  'other',
]);

export const medicineTimingSchema = z.enum(['morning', 'afternoon', 'night']);

export const foodNoteSchema = z.enum(['before_food', 'after_food', 'any', 'none']);

export const medicineFormSchema = z.object({
  member_id: z.string().uuid('Please choose a family member'),
  brand_name: z.string().trim().min(1, 'Brand name is required').max(120),
  generic_salt: z.string().trim().max(180).nullable().optional(),
  strength: z.string().trim().max(60).nullable().optional(),
  form: medicineFormTypeSchema,
  condition_tag: z.string().trim().max(40).nullable().optional(),
  timing: z.array(medicineTimingSchema).max(3),
  food_note: foodNoteSchema,
  active: z.boolean(),
  source_doc_id: z.string().uuid().nullable().optional(),
  notes: z.string().trim().max(400).nullable().optional(),
});
