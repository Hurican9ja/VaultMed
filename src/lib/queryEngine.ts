import { searchDocuments } from './search';
import { supabase } from './supabase';
import { isMissingDeletedAtError } from './trash';
import type {
  LabFlag,
  MedicineRecord,
  Member,
  SearchDocumentRow,
  SearchFilters,
} from './types';

const FILLER_WORDS = new Set([
  'a', 'an', 'the', 'of', 'for', 'in', 'by', 'on', 'to', 'and', 'at', 'with', 'from',
  'what', 'when', 'where', 'who', 'which', 'how', 'show', 'find', 'get', 'give', 'tell',
  'me', 'my', 'our', 'all', 'did', 'does', 'do', 'is', 'are', 'was', 'were', 'we', 'have',
  'has', 'had', 'any', 'last', 'latest', 'recent', 'newest', 'current', 'currently',
  'taking', 'take', 'using', 'use', 'used', 'visit', 'visited', 'see', 'saw', 'went',
  'report', 'reports', 'test', 'tests', 'result', 'results', 'check', 'checkup',
  'medicine', 'medicines', 'med', 'meds', 'medication', 'medications', 'tablet', 'tablets',
  'capsule', 'capsules', 'drop', 'drops', 'pill', 'pills', 'syrup', 'please', 'about',
  'history', 'trend', 'trends', 'list', 'doctor', 'dr', 'his', 'her', 'their', 's',
  'this', 'that', 'year', 'month', 'day', 'time', 'ago',
]);

const LATEST_KEYWORDS = new Set(['last', 'latest', 'recent', 'newest', 'current', 'currently']);
const MEDICINE_KEYWORDS = new Set([
  'medicine', 'medicines', 'med', 'meds', 'medication', 'medications',
  'tablet', 'tablets', 'capsule', 'capsules', 'drop', 'drops', 'pill', 'pills',
  'syrup', 'taking', 'take', 'using', 'prescribed', 'eye_drop',
]);

const FOLLOW_UP_KEYWORDS = new Set(['follow-up', 'followup', 'followups', 'appointment', 'appointments']);

const SYNONYM_GROUPS: ReadonlyArray<ReadonlyArray<string>> = [
  ['sugar', 'glucose', 'diabetes', 'diabetic', 'hba1c', 'fbs', 'ppbs', 'rbs', 'glycemic'],
  ['bp', 'pressure', 'hypertension', 'bloodpressure'],
  ['eye', 'eyes', 'vision', 'retina', 'cataract', 'oct', 'iop', 'fundus', 'ophthalmology', 'ophthalmologist', 'eye_drop'],
  ['kidney', 'kidneys', 'renal', 'creatinine', 'egfr', 'urea', 'kft', 'urine'],
  ['liver', 'hepatic', 'lft', 'sgot', 'sgpt', 'bilirubin'],
  ['heart', 'cardiac', 'ecg', 'echo', 'lipid', 'cholesterol', 'triglyceride', 'hdl', 'ldl'],
  ['thyroid', 'tsh', 't3', 't4'],
  ['bone', 'bones', 'joint', 'joints', 'knee', 'back', 'ortho', 'orthopedic', 'fracture', 'xray', 'x-ray', 'mri'],
  ['blood', 'cbc', 'hemoglobin', 'haemoglobin', 'hb', 'platelet'],
  ['vitamin', 'vit', 'b12', 'd3'],
  ['followup', 'follow-up', 'appointment', 'review', 'next'],
];

const SYNONYM_LOOKUP = new Map<string, string[]>();
for (const group of SYNONYM_GROUPS) {
  for (const term of group) {
    SYNONYM_LOOKUP.set(term, [...group]);
  }
}

export interface ParsedNaturalQuery {
  queryGroups: string[];
  displayTokens: string[];
  inferredMemberId: string | null;
  inferredMemberName: string | null;
  wantsLatest: boolean;
  wantsMedicines: boolean;
  wantsFollowUps: boolean;
  isNaturalQuestion: boolean;
}

export interface UnifiedSearchResult {
  documents: SearchDocumentRow[];
  medicines: MedicineRecord[];
  parsed: ParsedNaturalQuery;
  usedOfflineFallback: boolean;
}

export interface LabTrendPoint {
  docId: string;
  date: string;
  valueNum: number;
  valueRaw: string;
  unit: string | null;
  refRange: string | null;
  flag: LabFlag | null;
  clinic: string | null;
  memberName: string;
}

export interface LabTrendSeries {
  testKey: string;
  testLabel: string;
  unit: string | null;
  points: LabTrendPoint[];
}

function tokenizeBasic(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/['’]s\b/g, '')
    .split(/[^a-z0-9-]+/i)
    .map((t) => t.replace(/^-+|-+$/g, ''))
    .filter(Boolean);
}

/**
 * Normalizes a direct or indirect natural query (e.g. "Papa's latest sugar report" or
 * "what eye drops is Mom using?") into structured synonym groups and intents.
 */
export function parseNaturalQuery(rawQuery: string, members: Member[]): ParsedNaturalQuery {
  const trimmed = rawQuery.trim();
  const isNaturalQuestion =
    trimmed.includes('?') || /\b(what|when|where|who|which|how|show|tell|find)\b/i.test(trimmed);

  const tokens = tokenizeBasic(trimmed);
  let wantsLatest = false;
  let wantsMedicines = false;
  let wantsFollowUps = false;
  let inferredMemberId: string | null = null;
  let inferredMemberName: string | null = null;

  for (const tok of tokens) {
    if (LATEST_KEYWORDS.has(tok)) wantsLatest = true;
    if (MEDICINE_KEYWORDS.has(tok)) wantsMedicines = true;
    if (FOLLOW_UP_KEYWORDS.has(tok)) wantsFollowUps = true;
  }

  // Detect member mention by full_name token or alias
  const consumedMemberTokens = new Set<string>();
  const matchedMembers: Member[] = [];

  for (const member of members) {
    const aliasTokens = (member.aliases ?? []).flatMap((a) => tokenizeBasic(a));
    const nameTokens = tokenizeBasic(member.full_name).filter((t) => t.length >= 3);
    const allMemberTokens = [...new Set([...aliasTokens, ...nameTokens])];

    const hits = tokens.filter((t) => allMemberTokens.includes(t));
    if (hits.length > 0) {
      matchedMembers.push(member);
      for (const h of hits) consumedMemberTokens.add(h);
    }
  }

  if (matchedMembers.length === 1) {
    inferredMemberId = matchedMembers[0]!.id;
    inferredMemberName = matchedMembers[0]!.full_name;
  }

  const meaningfulTokens = tokens.filter(
    (t) =>
      t.length >= 2 &&
      !FILLER_WORDS.has(t) &&
      !(inferredMemberId && consumedMemberTokens.has(t)),
  );

  // Dedupe synonym groups
  const groupKeys = new Set<string>();
  const queryGroups: string[] = [];
  const displayTokens: string[] = [];

  for (const tok of meaningfulTokens) {
    const synonyms = SYNONYM_LOOKUP.get(tok);
    const group = synonyms ? synonyms.join('|') : tok;
    if (!groupKeys.has(group)) {
      groupKeys.add(group);
      queryGroups.push(group);
      displayTokens.push(tok);
    }
  }

  return {
    queryGroups,
    displayTokens,
    inferredMemberId,
    inferredMemberName,
    wantsLatest,
    wantsMedicines,
    wantsFollowUps,
    isNaturalQuestion,
  };
}

function docMatchesLocally(
  doc: SearchDocumentRow,
  filters: SearchFilters,
  parsed: ParsedNaturalQuery,
): boolean {
  if (doc.deleted_at) return false;
  const effectiveMemberId = filters.memberId ?? parsed.inferredMemberId;
  if (effectiveMemberId && doc.member_id !== effectiveMemberId) return false;
  if (filters.docType && doc.doc_type !== filters.docType) return false;
  if (
    filters.condition &&
    !(doc.condition_tags ?? []).some((c) => c.toLowerCase() === filters.condition!.toLowerCase())
  ) {
    return false;
  }
  if (
    filters.testTag &&
    !(doc.test_tags ?? []).some((t) => t.toLowerCase() === filters.testTag!.toLowerCase())
  ) {
    return false;
  }
  if (filters.dateFrom && (!doc.doc_date || doc.doc_date < filters.dateFrom)) return false;
  if (filters.dateTo && (!doc.doc_date || doc.doc_date > filters.dateTo)) return false;

  if (parsed.wantsFollowUps) {
    const otherGroups = parsed.queryGroups.filter(
      (grp) => !grp.split('|').some((alt) => FOLLOW_UP_KEYWORDS.has(alt)),
    );
    if (otherGroups.length === 0) {
      if (doc.follow_up_date) return true;
      const followText = `${doc.ai_summary ?? ''} ${doc.note ?? ''}`.toLowerCase();
      return followText.includes('follow-up') || followText.includes('follow up') || followText.includes('appointment');
    }
  }

  if (parsed.queryGroups.length === 0) return true;

  const haystack = [
    doc.member_name,
    ...(doc.member_aliases ?? []),
    doc.doc_type,
    doc.doc_date ?? '',
    doc.patient_name_raw ?? '',
    doc.doctor_name ?? '',
    doc.clinic_name ?? '',
    doc.location ?? '',
    ...(doc.condition_tags ?? []),
    ...(doc.test_tags ?? []),
    ...(doc.medicine_tags ?? []).map((m) => m.name),
    ...(doc.lab_values ?? []).map((l) => l.test),
    doc.ai_summary ?? '',
    doc.note ?? '',
  ]
    .join(' ')
    .toLowerCase();

  return parsed.queryGroups.every((grp) =>
    grp.split('|').some((alt) => haystack.includes(alt.toLowerCase())),
  );
}

function medicineMatchesLocally(
  med: MedicineRecord,
  memberById: Map<string, Member>,
  effectiveMemberId: string | null,
  condition: string | null,
  parsed: ParsedNaturalQuery,
): boolean {
  if (med.deleted_at) return false;
  if (effectiveMemberId && med.member_id !== effectiveMemberId) return false;
  if (effectiveMemberId && med.member_id !== effectiveMemberId) return false;
  if (
    condition &&
    (!med.condition_tag || med.condition_tag.toLowerCase() !== condition.toLowerCase())
  ) {
    return false;
  }

  // Only surface medicines automatically if the user has a query, medicine intent, or member/condition filter
  if (
    parsed.queryGroups.length === 0 &&
    !parsed.wantsMedicines &&
    !effectiveMemberId &&
    !condition
  ) {
    return false;
  }

  if (parsed.queryGroups.length === 0) {
    return med.active;
  }

  const member = memberById.get(med.member_id);
  const haystack = [
    med.brand_name,
    med.generic_salt ?? '',
    med.strength ?? '',
    med.form,
    med.condition_tag ?? '',
    med.notes ?? '',
    member?.full_name ?? '',
    ...(member?.aliases ?? []),
  ]
    .join(' ')
    .toLowerCase();

  return parsed.queryGroups.every((grp) =>
    grp.split('|').some((alt) => haystack.includes(alt.toLowerCase())),
  );
}

export async function runUnifiedSearch(
  filters: SearchFilters,
  members: Member[],
  cachedDocs: SearchDocumentRow[],
  cachedMedicines: MedicineRecord[],
  isOffline: boolean,
): Promise<UnifiedSearchResult> {
  const parsed = parseNaturalQuery(filters.query, members);
  const effectiveMemberId = filters.memberId ?? parsed.inferredMemberId;
  const memberById = new Map(members.map((m) => [m.id, m]));

  const hasTextOrFilter = Boolean(
    filters.query.trim() || effectiveMemberId || filters.condition || parsed.wantsMedicines,
  );
  const matchingMedicines = hasTextOrFilter
    ? cachedMedicines.filter((med) =>
        medicineMatchesLocally(med, memberById, effectiveMemberId, filters.condition, parsed),
      )
    : [];

  const isPureFollowUpQuery =
    parsed.wantsFollowUps &&
    parsed.queryGroups.every((grp) => grp.split('|').some((alt) => FOLLOW_UP_KEYWORDS.has(alt)));

  const sortFollowUps = (rows: SearchDocumentRow[]): SearchDocumentRow[] => {
    const today = new Date().toISOString().slice(0, 10);
    return [...rows].sort((a, b) => {
      const aDate = a.follow_up_date;
      const bDate = b.follow_up_date;
      const aUpcoming = Boolean(aDate && aDate >= today);
      const bUpcoming = Boolean(bDate && bDate >= today);
      if (aUpcoming !== bUpcoming) return aUpcoming ? -1 : 1;
      if (aDate && bDate) return aUpcoming ? aDate.localeCompare(bDate) : bDate.localeCompare(aDate);
      if (aDate) return -1;
      if (bDate) return 1;
      return (b.doc_date ?? '').localeCompare(a.doc_date ?? '');
    });
  };

  if (isOffline) {
    const filtered = cachedDocs.filter((doc) => docMatchesLocally(doc, filters, parsed));
    return {
      documents: isPureFollowUpQuery ? sortFollowUps(filtered) : filtered,
      medicines: matchingMedicines,
      parsed,
      usedOfflineFallback: true,
    };
  }

  // Handle pure "follow-up" / "upcoming follow-ups" queries directly against follow_up_date
  if (isPureFollowUpQuery) {
    try {
      let query = supabase
        .from('documents')
        .select('*, members!inner(full_name, aliases)')
        .is('deleted_at', null)
        .not('follow_up_date', 'is', null)
        .order('follow_up_date', { ascending: true })
        .limit(50);

      if (effectiveMemberId) query = query.eq('member_id', effectiveMemberId);
      if (filters.docType) query = query.eq('doc_type', filters.docType);
      if (filters.dateFrom) query = query.gte('doc_date', filters.dateFrom);
      if (filters.dateTo) query = query.lte('doc_date', filters.dateTo);

      let res = await query;
      if (res.error && isMissingDeletedAtError(res.error)) {
        let fallbackQuery = supabase
          .from('documents')
          .select('*, members!inner(full_name, aliases)')
          .not('follow_up_date', 'is', null)
          .order('follow_up_date', { ascending: true })
          .limit(50);
        if (effectiveMemberId) fallbackQuery = fallbackQuery.eq('member_id', effectiveMemberId);
        if (filters.docType) fallbackQuery = fallbackQuery.eq('doc_type', filters.docType);
        if (filters.dateFrom) fallbackQuery = fallbackQuery.gte('doc_date', filters.dateFrom);
        if (filters.dateTo) fallbackQuery = fallbackQuery.lte('doc_date', filters.dateTo);
        res = await fallbackQuery;
      }
      const { data, error } = res;
      if (!error && data) {
        const mapped = (data as Array<SearchDocumentRow & { members?: { full_name: string; aliases: string[] } }>).map(
          ({ members: mem, ...rest }) => ({
            ...rest,
            member_name: mem?.full_name ?? rest.member_name ?? 'Family',
            member_aliases: mem?.aliases ?? rest.member_aliases ?? [],
          }),
        );
        return {
          documents: sortFollowUps(mapped),
          medicines: matchingMedicines,
          parsed,
          usedOfflineFallback: false,
        };
      }
    } catch {
      // Fall through to standard search below if column doesn't exist yet
    }
  }

  // Prefer search_documents_v2 (supports OR synonym groups + lab_values/ai_summary/follow_up_date)
  try {
    const { data, error } = await supabase.rpc('search_documents_v2', {
      p_query_groups: parsed.queryGroups.length > 0 ? parsed.queryGroups : null,
      p_member_id: effectiveMemberId || null,
      p_doc_type: filters.docType || null,
      p_condition: filters.condition || null,
      p_test: filters.testTag || null,
      p_date_from: filters.dateFrom || null,
      p_date_to: filters.dateTo || null,
      p_limit: 50,
      p_offset: 0,
    });

    if (error) {
      // Gracefully fall back to Phase 1 search_documents RPC if migration 0003 isn't applied yet
      const fallbackDocs = await searchDocuments({
        ...filters,
        memberId: effectiveMemberId,
        query: parsed.displayTokens.join(' '),
      });
      return {
        documents: fallbackDocs,
        medicines: matchingMedicines,
        parsed,
        usedOfflineFallback: false,
      };
    }

    return {
      documents: (data ?? []) as SearchDocumentRow[],
      medicines: matchingMedicines,
      parsed,
      usedOfflineFallback: false,
    };
  } catch {
    return {
      documents: cachedDocs.filter((doc) => docMatchesLocally(doc, filters, parsed)),
      medicines: matchingMedicines,
      parsed,
      usedOfflineFallback: true,
    };
  }
}

const CANONICAL_LAB_PATTERNS: ReadonlyArray<{
  key: string;
  label: string;
  match: RegExp;
}> = [
  { key: 'hba1c', label: 'HbA1c', match: /\b(hba1c|hb a1c|glycosylated h(?:ae)?moglobin|glycated h(?:ae)?moglobin|a1c)\b/i },
  { key: 'fbs', label: 'FBS', match: /\b(fbs|fasting blood sugar|fasting plasma glucose|fasting glucose|glucose fasting)\b/i },
  { key: 'ppbs', label: 'PPBS', match: /\b(ppbs|pp sugar|post prandial|postprandial|pp glucose|glucose pp)\b/i },
  { key: 'rbs', label: 'RBS', match: /\b(rbs|random blood sugar|random glucose)\b/i },
  { key: 'creatinine', label: 'Creatinine', match: /\b(creatinine|serum creat)\b/i },
  { key: 'egfr', label: 'eGFR', match: /\begfr\b/i },
  { key: 'tsh', label: 'TSH', match: /\b(tsh|thyroid stimulating hormone)\b/i },
  { key: 'hemoglobin', label: 'Hemoglobin', match: /\b(h(?:ae)?moglobin|hb(?:\s*\(blood\))?)\b/i },
  { key: 'vitamin_d', label: 'Vitamin D', match: /\b(25[- ]?oh.*vit(?:amin)?\s*d|vit(?:amin)?\s*d3?)\b/i },
  { key: 'vitamin_b12', label: 'Vitamin B12', match: /\b(vit(?:amin)?\s*b[- ]?12|cobalamin)\b/i },
  { key: 'sgpt', label: 'SGPT (ALT)', match: /\b(sgpt|alt\b)\b/i },
  { key: 'sgot', label: 'SGOT (AST)', match: /\b(sgot|ast\b)\b/i },
  { key: 'ldl', label: 'LDL Cholesterol', match: /\bldl\b/i },
  { key: 'hdl', label: 'HDL Cholesterol', match: /\bhdl\b/i },
  { key: 'triglycerides', label: 'Triglycerides', match: /\btriglyceride/i },
  { key: 'iop', label: 'IOP', match: /\b(iop|intraocular pressure)\b/i },
];

/**
 * Normalizes varied lab report test labels (e.g. "Glycosylated Hemoglobin (HbA1C - HPLC)")
 * into a canonical key/label so readings from different labs merge into one trend line.
 */
export function canonicalizeLabTestName(raw: string): { key: string; label: string } {
  const clean = raw.trim().replace(/\s+/g, ' ');
  for (const rule of CANONICAL_LAB_PATTERNS) {
    if (rule.match.test(clean)) {
      return { key: rule.key, label: rule.label };
    }
  }
  return { key: clean.toLowerCase(), label: clean };
}

/**
 * Extracts multi-point numeric lab trends (tests appearing in >= 2 dated documents).
 */
export function extractLabTrends(docs: SearchDocumentRow[]): LabTrendSeries[] {
  const buckets = new Map<string, LabTrendSeries>();

  for (const doc of docs) {
    if (!doc.doc_date || !doc.lab_values?.length) continue;

    for (const lv of doc.lab_values) {
      const numMatch = lv.value.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
      if (!numMatch) continue;
      const valueNum = Number(numMatch[0]);
      if (!Number.isFinite(valueNum)) continue;

      const { key: testKey, label: testLabel } = canonicalizeLabTestName(lv.test);
      if (!buckets.has(testKey)) {
        buckets.set(testKey, {
          testKey,
          testLabel,
          unit: lv.unit ?? null,
          points: [],
        });
      }
      const series = buckets.get(testKey)!;
      if (!series.unit && lv.unit) series.unit = lv.unit;
      series.points.push({
        docId: doc.id,
        date: doc.doc_date,
        valueNum,
        valueRaw: lv.value,
        unit: lv.unit ?? null,
        refRange: lv.ref_range ?? null,
        flag: lv.flag ?? null,
        clinic: doc.clinic_name,
        memberName: doc.member_name,
      });
    }
  }

  return Array.from(buckets.values())
    .filter((s) => s.points.length >= 2)
    .map((s) => ({
      ...s,
      points: s.points.sort((a, b) => a.date.localeCompare(b.date)),
    }))
    .sort((a, b) => b.points.length - a.points.length)
    .slice(0, 3);
}
