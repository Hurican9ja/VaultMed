import { getAiSettings, isAiExtractorConfigured, saveAiSettings } from './aiSettings';
import { COMMON_TEST_TAGS, DEFAULT_CONDITION_CHIPS, DEFAULT_GEMINI_MODEL } from './constants';
import type {
  AiSettings,
  DocType,
  ExtractedDocMetadata,
  ExtractedMedicineStrip,
  LabFlag,
  LabValue,
  MedicineForm,
  MedicineTag,
  Readability,
} from './types';
import { dedupeTagsCaseInsensitive, docTypeSchema, medicineFormTypeSchema, readabilitySchema } from './validation';

export { getAiSettings, isAiExtractorConfigured, saveAiSettings };

function extractJsonObject(rawText: string): unknown {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf('{');
    const lastBrace = candidate.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('AI returned unreadable JSON output.');
  }
}

function cleanString(value: unknown, maxLen = 160): string | null {
  if (typeof value !== 'string') return null;
  const clean = value.trim().replace(/\s+/g, ' ');
  return clean ? clean.slice(0, maxLen) : null;
}

function cleanIsoDate(value: unknown): string | null {
  const str = cleanString(value, 20);
  if (!str) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  return null;
}

export function parseExtractedDocumentJson(rawText: string): ExtractedDocMetadata {
  const obj = extractJsonObject(rawText);
  if (!obj || typeof obj !== 'object') {
    throw new Error('AI output was not an object.');
  }
  const rec = obj as Record<string, unknown>;

  const docTypeParsed = docTypeSchema.safeParse(rec.doc_type);
  const readabilityParsed = readabilitySchema.safeParse(rec.readability);

  const conditionTags = Array.isArray(rec.condition_tags)
    ? dedupeTagsCaseInsensitive(
        rec.condition_tags
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim().slice(0, 40))
          .slice(0, 12),
      )
    : undefined;

  const testTags = Array.isArray(rec.test_tags)
    ? dedupeTagsCaseInsensitive(
        rec.test_tags
          .filter((x): x is string => typeof x === 'string')
          .map((x) => x.trim().slice(0, 60))
          .slice(0, 20),
      )
    : undefined;

  let medicineTags: MedicineTag[] | undefined;
  if (Array.isArray(rec.medicine_tags)) {
    const seen = new Set<string>();
    const parsedMeds: MedicineTag[] = [];
    for (const item of rec.medicine_tags) {
      if (!item || typeof item !== 'object') continue;
      const m = item as Record<string, unknown>;
      const name = cleanString(m.name, 80);
      if (!name) continue;
      const source = m.source === 'handwritten' ? 'handwritten' : 'printed';
      const key = `${name.toLowerCase()}::${source}`;
      if (!seen.has(key)) {
        seen.add(key);
        parsedMeds.push({ name, source });
      }
      if (parsedMeds.length >= 25) break;
    }
    medicineTags = parsedMeds;
  }

  let labValues: LabValue[] | undefined;
  if (Array.isArray(rec.lab_values)) {
    const parsedLabs: LabValue[] = [];
    const seenLabs = new Set<string>();
    for (const item of rec.lab_values) {
      if (!item || typeof item !== 'object') continue;
      const lv = item as Record<string, unknown>;
      const test = cleanString(lv.test, 50);
      const value = cleanString(lv.value, 30);
      if (!test || !value) continue;
      const key = test.toLowerCase();
      if (seenLabs.has(key)) continue;
      seenLabs.add(key);

      const unit = cleanString(lv.unit, 25);
      const refRange = cleanString(lv.ref_range, 40);
      const flagRaw = typeof lv.flag === 'string' ? lv.flag.trim().toLowerCase() : '';
      const flag: LabFlag | null =
        flagRaw === 'high' || flagRaw === 'low' || flagRaw === 'normal' ? flagRaw : null;

      parsedLabs.push({
        test,
        value,
        ...(unit ? { unit } : {}),
        ...(refRange ? { ref_range: refRange } : {}),
        ...(flag ? { flag } : {}),
      });
      if (parsedLabs.length >= 15) break;
    }
    labValues = parsedLabs;
  }

  const result: ExtractedDocMetadata = {};
  if (docTypeParsed.success) result.doc_type = docTypeParsed.data as DocType;
  const date = cleanIsoDate(rec.doc_date);
  if (date) result.doc_date = date;
  const patient = cleanString(rec.patient_name_raw, 120);
  if (patient) result.patient_name_raw = patient;
  const doctor = cleanString(rec.doctor_name, 120);
  if (doctor) result.doctor_name = doctor;
  const clinic = cleanString(rec.clinic_name, 160);
  if (clinic) result.clinic_name = clinic;
  const location = cleanString(rec.location, 120);
  if (location) result.location = location;
  if (conditionTags && conditionTags.length > 0) result.condition_tags = conditionTags;
  if (testTags && testTags.length > 0) result.test_tags = testTags;
  if (medicineTags && medicineTags.length > 0) result.medicine_tags = medicineTags;
  if (readabilityParsed.success) result.readability = readabilityParsed.data as Readability;
  if (labValues && labValues.length > 0) result.lab_values = labValues;
  const followUp = cleanIsoDate(rec.follow_up_date);
  if (followUp) result.follow_up_date = followUp;
  const summary = cleanString(rec.ai_summary, 220);
  if (summary) result.ai_summary = summary;

  return result;
}

export function parseExtractedStripJson(rawText: string): ExtractedMedicineStrip {
  const obj = extractJsonObject(rawText);
  if (!obj || typeof obj !== 'object') {
    throw new Error('AI output was not an object.');
  }
  const rec = obj as Record<string, unknown>;
  const formParsed = medicineFormTypeSchema.safeParse(rec.form);

  const result: ExtractedMedicineStrip = {};
  const brand = cleanString(rec.brand_name, 120);
  if (brand) result.brand_name = brand;
  const salt = cleanString(rec.generic_salt, 180);
  if (salt) result.generic_salt = salt;
  const strength = cleanString(rec.strength, 60);
  if (strength) result.strength = strength;
  if (formParsed.success) result.form = formParsed.data as MedicineForm;

  return result;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Could not read file: ${file.name}`));
    reader.readAsDataURL(file);
  });
}

async function callGemini(
  files: File[],
  prompt: string,
  settings: AiSettings,
): Promise<string> {
  if (!isAiExtractorConfigured(settings)) {
    throw new Error('AI extraction is not configured. Add your Gemini API key in Settings.');
  }

  // Send at most 4 pages per extraction call to keep payload fast and small
  const selected = files.slice(0, 4);
  const inlineParts = await Promise.all(
    selected.map(async (file) => ({
      inline_data: {
        mime_type: file.type || 'image/jpeg',
        data: await fileToBase64(file),
      },
    })),
  );

  const modelName = (settings.geminiModel || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const apiKey = settings.geminiApiKey.trim();
  const model = encodeURIComponent(modelName);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
    apiKey,
  )}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [{ text: prompt }, ...inlineParts],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    let parsedMessage = '';
    try {
      const parsedErr = JSON.parse(bodyText) as { error?: { message?: unknown; status?: unknown } };
      if (typeof parsedErr?.error?.message === 'string') {
        parsedMessage = parsedErr.error.message.trim();
      } else if (typeof parsedErr?.error?.status === 'string') {
        parsedMessage = parsedErr.error.status.trim();
      }
    } catch {
      parsedMessage = bodyText.trim();
    }
    const detail = (parsedMessage || res.statusText || 'Request failed').slice(0, 160);
    throw new Error(`Gemini API error (${res.status}): ${detail}`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Gemini returned an empty response.');
  }
  return text;
}

export async function extractDocumentMetadata(
  files: File[],
  settings: AiSettings = getAiSettings(),
): Promise<ExtractedDocMetadata> {
  if (files.length === 0) {
    throw new Error('Attach at least one image or PDF first.');
  }

  const prompt = [
    'You are a careful medical filing assistant. Extract clearly visible metadata from the attached medical document pages.',
    'Do NOT give diagnoses beyond broad condition tags, do NOT guess dosages/frequencies, and do NOT give clinical advice.',
    'Return ONLY a single JSON object with these optional keys:',
    '{',
    '  "doc_type": "lab" | "prescription" | "discharge" | "scan" | "bill" | "photo" | "other",',
    '  "doc_date": "YYYY-MM-DD or null",',
    '  "patient_name_raw": "string or null",',
    '  "doctor_name": "string or null",',
    '  "clinic_name": "string or null",',
    '  "location": "city/area string or null",',
    `  "condition_tags": array of broad tags (prefer: ${DEFAULT_CONDITION_CHIPS.join(', ')}),`,
    `  "test_tags": array of normalized test names (e.g. ${COMMON_TEST_TAGS.slice(0, 14).join(', ')}),`,
    '  "medicine_tags": array of { "name": "medicine name only, NO dosage/strength", "source": "printed" | "handwritten" },',
    '  "readability": "full" | "partial_handwriting" | "metadata_only",',
    '  "lab_values": ONLY for clearly PRINTED lab reports (not handwritten): up to 15 key results as { "test": "short normalized name e.g. HbA1c", "value": "numeric/result string", "unit": "e.g. % or mg/dL or null", "ref_range": "printed range or null", "flag": "high" | "low" | "normal" | null },',
    '  "follow_up_date": "YYYY-MM-DD ONLY if an explicit next visit/review date is printed, else null",',
    '  "ai_summary": "1 concise neutral filing sentence (max 180 chars) describing what this document is, e.g. Printed quarterly diabetes lab panel from Apollo Diagnostics showing HbA1c and FBS. No medical advice."',
    '}',
    'Mark any cursive/handwritten medicine guess with "source": "handwritten". Leave lab_values empty if handwritten or not a lab report. If unsure, omit the field or use null.',
  ].join('\n');

  const rawText = await callGemini(files, prompt, settings);
  return parseExtractedDocumentJson(rawText);
}

export async function extractMedicineStrip(
  photoFile: File,
  settings: AiSettings = getAiSettings(),
): Promise<ExtractedMedicineStrip> {
  const prompt = [
    'You are reading a printed medicine strip, bottle, eye drop box, or carton photo.',
    'Extract ONLY the printed product identity. Do NOT guess timing (morning/afternoon/night), food instructions, or clinical usage.',
    'Return ONLY a single JSON object:',
    '{',
    '  "brand_name": "printed brand name or null",',
    '  "generic_salt": "printed active ingredient / composition or null",',
    '  "strength": "e.g. 500 mg, 0.5% w/v, or null",',
    '  "form": "tablet" | "capsule" | "eye_drop" | "injection" | "syrup" | "other"',
    '}',
  ].join('\n');

  const rawText = await callGemini([photoFile], prompt, settings);
  return parseExtractedStripJson(rawText);
}
