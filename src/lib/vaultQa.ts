import { getAiSettings, isAiExtractorConfigured } from './aiSettings';
import { DEFAULT_GEMINI_MODEL } from './constants';
import type { AiSettings, MedicineRecord, Member, SearchDocumentRow } from './types';

export interface VaultCitation {
  type: 'document' | 'medicine';
  id: string;
  label: string;
}

export interface VaultQaAnswer {
  answer: string;
  citations: VaultCitation[];
}

export function parseVaultQaJson(
  rawText: string,
  allowedDocIds: Set<string>,
  allowedMedIds: Set<string>,
): VaultQaAnswer {
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1]?.trim() ?? trimmed;

  let obj: unknown;
  try {
    obj = JSON.parse(candidate);
  } catch {
    const first = candidate.indexOf('{');
    const last = candidate.lastIndexOf('}');
    if (first >= 0 && last > first) {
      obj = JSON.parse(candidate.slice(first, last + 1));
    } else {
      return { answer: trimmed.slice(0, 600), citations: [] };
    }
  }

  if (!obj || typeof obj !== 'object') {
    throw new Error('Could not parse AI answer.');
  }

  const rec = obj as Record<string, unknown>;
  const answer =
    typeof rec.answer === 'string' && rec.answer.trim()
      ? rec.answer.trim()
      : 'No matching information was found in these records.';

  const citations: VaultCitation[] = [];
  const seen = new Set<string>();

  if (Array.isArray(rec.citations)) {
    for (const item of rec.citations) {
      if (!item || typeof item !== 'object') continue;
      const c = item as Record<string, unknown>;
      const type = c.type === 'medicine' ? 'medicine' : 'document';
      const id = typeof c.id === 'string' ? c.id.trim() : '';
      const label = typeof c.label === 'string' ? c.label.trim().slice(0, 80) : '';
      if (!id || !label) continue;

      const isAllowed =
        (type === 'document' && allowedDocIds.has(id)) ||
        (type === 'medicine' && allowedMedIds.has(id));
      if (!isAllowed) continue;

      const key = `${type}:${id}`;
      if (!seen.has(key)) {
        seen.add(key);
        citations.push({ type, id, label });
      }
      if (citations.length >= 6) break;
    }
  }

  return { answer, citations };
}

export async function askVaultAi(
  question: string,
  context: {
    members: Member[];
    documents: SearchDocumentRow[];
    medicines: MedicineRecord[];
  },
  settings: AiSettings = getAiSettings(),
): Promise<VaultQaAnswer> {
  if (!isAiExtractorConfigured(settings)) {
    throw new Error('Add a Gemini API key in Settings to use Ask VaultMed AI.');
  }

  const topDocs = context.documents.slice(0, 20);
  const topMeds = context.medicines.slice(0, 25);
  const allowedDocIds = new Set(topDocs.map((d) => d.id));
  const allowedMedIds = new Set(topMeds.map((m) => m.id));

  const compactContext = {
    members: context.members.map((m) => ({
      id: m.id,
      name: m.full_name,
      aliases: m.aliases,
      conditions: m.conditions,
    })),
    active_and_matched_medicines: topMeds.map((med) => ({
      id: med.id,
      member_id: med.member_id,
      brand_name: med.brand_name,
      generic_salt: med.generic_salt,
      strength: med.strength,
      form: med.form,
      active: med.active,
      timing: med.timing,
      food_note: med.food_note,
      condition_tag: med.condition_tag,
    })),
    matched_documents: topDocs.map((d) => ({
      id: d.id,
      member: d.member_name,
      type: d.doc_type,
      date: d.doc_date,
      doctor: d.doctor_name,
      clinic: d.clinic_name,
      location: d.location,
      conditions: d.condition_tags,
      tests: d.test_tags,
      medicines_listed: d.medicine_tags,
      lab_values: d.lab_values ?? [],
      follow_up_date: d.follow_up_date ?? null,
      summary: d.ai_summary ?? null,
      note: d.note,
    })),
  };

  const prompt = [
    'You are VaultMed, a careful family medical filing assistant.',
    'Answer the user question ONLY using the JSON records provided below. Do NOT invent dates, values, or diagnoses, and do NOT give medical advice or dosage recommendations.',
    'If the records do not contain the answer, clearly state that it is not recorded in the matching documents.',
    'Return ONLY a JSON object:',
    '{',
    '  "answer": "clear, concise answer (2-4 sentences max)",',
    '  "citations": [{ "type": "document" | "medicine", "id": "exact id from provided JSON", "label": "short label e.g. HbA1c Lab · 20 Dec 2026" }]',
    '}',
    '',
    `Question: ${question}`,
    `Records JSON: ${JSON.stringify(compactContext)}`,
  ].join('\n');

  const model = encodeURIComponent(settings.geminiModel || DEFAULT_GEMINI_MODEL);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
    settings.geminiApiKey,
  )}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new Error(`Gemini API error (${res.status}): ${bodyText.slice(0, 180) || res.statusText}`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Gemini returned an empty answer.');
  }

  return parseVaultQaJson(text, allowedDocIds, allowedMedIds);
}
