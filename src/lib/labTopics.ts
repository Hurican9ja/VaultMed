import { canonicalizeLabTestName, extractLabTrends, type LabTrendSeries } from './queryEngine';
import type { LabFlag, SearchDocumentRow } from './types';

export type LabTopicId =
  | 'diabetes'
  | 'heart'
  | 'thyroid'
  | 'kidney'
  | 'liver'
  | 'blood'
  | 'vitamins'
  | 'eyes'
  | 'other';

export interface LabTopicDef {
  id: LabTopicId;
  label: string;
  shortLabel: string;
  keywords: string[];
}

export const LAB_TOPIC_DEFS: LabTopicDef[] = [
  {
    id: 'diabetes',
    label: 'Diabetes & Sugar',
    shortLabel: 'Diabetes',
    keywords: ['hba1c', 'a1c', 'glucose', 'fbs', 'ppbs', 'rbs', 'sugar', 'fasting blood', 'post prandial', 'insulin', 'c-peptide', 'c peptide', 'diabetes', 'glyco'],
  },
  {
    id: 'heart',
    label: 'Heart & Cholesterol',
    shortLabel: 'Heart',
    keywords: ['cholesterol', 'ldl', 'hdl', 'triglyceride', 'vldl', 'lipid', 'apob', 'blood pressure', 'ecg', 'echo', 'troponin', 'bnp', 'cardiac', 'cardio', 'heart', 'bp'],
  },
  {
    id: 'thyroid',
    label: 'Thyroid',
    shortLabel: 'Thyroid',
    keywords: ['tsh', 'ft3', 'ft4', 'free t3', 'free t4', 'thyroid', 'thyroxine', 'anti-tpo', 'tpo', 'total t3', 'total t4'],
  },
  {
    id: 'kidney',
    label: 'Kidney & Renal',
    shortLabel: 'Kidney',
    keywords: ['creatinine', 'urea', 'bun', 'egfr', 'uric acid', 'renal', 'kidney', 'microalbumin', 'urine', 'sodium', 'potassium', 'chloride', 'electrolyte'],
  },
  {
    id: 'liver',
    label: 'Liver (LFT)',
    shortLabel: 'Liver',
    keywords: ['sgot', 'sgpt', 'ast', 'alt', 'bilirubin', 'alkaline phosphatase', 'alp', 'ggt', 'albumin', 'globulin', 'total protein', 'liver', 'lft'],
  },
  {
    id: 'blood',
    label: 'Blood & CBC',
    shortLabel: 'CBC',
    keywords: ['hemoglobin', 'haemoglobin', 'rbc', 'wbc', 'tlc', 'platelet', 'plt', 'pcv', 'hematocrit', 'haematocrit', 'mcv', 'mch', 'mchc', 'esr', 'crp', 'cbc', 'neutrophil', 'lymphocyte', 'eosinophil', 'monocyte', 'basophil'],
  },
  {
    id: 'vitamins',
    label: 'Vitamins & Minerals',
    shortLabel: 'Vitamins',
    keywords: ['vitamin', 'vit d', 'vit b12', 'b12', '25-oh', 'folate', 'folic', 'iron', 'ferritin', 'tibc', 'calcium', 'magnesium', 'zinc', 'phosphorus'],
  },
  {
    id: 'eyes',
    label: 'Eyes & Vision',
    shortLabel: 'Eyes',
    keywords: ['eye', 'retina', 'cataract', 'oct', 'vision', 'iop', 'glaucoma', 'fundus', 'ophthalm', 'alcon', 'biometry'],
  },
];

function matchesKeyword(haystack: string, keyword: string): boolean {
  if (keyword.length <= 3 && !keyword.includes(' ')) {
    const re = new RegExp(`\\b${keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    return re.test(haystack);
  }
  return haystack.includes(keyword);
}

export function classifyTestToTopic(text: string): LabTopicId {
  const lower = text.toLowerCase();
  for (const def of LAB_TOPIC_DEFS) {
    if (def.keywords.some((kw) => matchesKeyword(lower, kw))) {
      return def.id;
    }
  }
  return 'other';
}

export function getTopicDef(id: LabTopicId): LabTopicDef {
  return (
    LAB_TOPIC_DEFS.find((d) => d.id === id) ?? {
      id: 'other',
      label: 'Other Tests',
      shortLabel: 'Other',
      keywords: [],
    }
  );
}

export interface InferredReadingRow {
  docId: string;
  docTitle: string;
  date: string;
  testKey: string;
  testLabel: string;
  value: string;
  unit: string | null;
  refRange: string | null;
  flag: LabFlag | null;
}

export interface InferredTopicSummary {
  id: LabTopicId;
  label: string;
  shortLabel: string;
  markerLabels: string[];
  series: LabTrendSeries[];
  readings: InferredReadingRow[];
  relatedDocs: SearchDocumentRow[];
  readingCount: number;
  docCount: number;
  flaggedCount: number;
  latestDate: string | null;
  oldestDate: string | null;
  primarySparkValues: number[];
  primaryFlag: LabFlag | null;
}

function docTitle(doc: SearchDocumentRow): string {
  if (doc.clinic_name && doc.doc_type === 'discharge') return `${doc.clinic_name} Discharge`;
  if (doc.test_tags?.length) return doc.test_tags.slice(0, 2).join(' · ');
  if (doc.doctor_name) return `Dr. ${doc.doctor_name.replace(/^Dr\.?\s*/i, '')}`;
  if (doc.clinic_name) return doc.clinic_name;
  if (doc.note) return doc.note.slice(0, 48);
  return doc.doc_type === 'lab' ? 'Lab Report' : doc.doc_type;
}

/**
 * Infers all real Topics & Individual Lab Tests for a single profile
 * from lab_values, test_tags, condition_tags, and document notes/summaries.
 */
export function buildProfileLabTopics(docs: SearchDocumentRow[]): {
  topics: InferredTopicSummary[];
  allTrends: LabTrendSeries[];
} {
  const allTrends = extractLabTrends(docs);
  const topicBuckets = new Map<
    LabTopicId,
    {
      series: LabTrendSeries[];
      readings: InferredReadingRow[];
      docMap: Map<string, SearchDocumentRow>;
      markerSet: Set<string>;
    }
  >();

  const ensureBucket = (id: LabTopicId) => {
    let b = topicBuckets.get(id);
    if (!b) {
      b = { series: [], readings: [], docMap: new Map(), markerSet: new Set() };
      topicBuckets.set(id, b);
    }
    return b;
  };

  // 1. Place extracted numeric trend series into their clinical topic
  for (const s of allTrends) {
    const topicId = classifyTestToTopic(`${s.testLabel} ${s.testKey}`);
    const bucket = ensureBucket(topicId);
    bucket.series.push(s);
    bucket.markerSet.add(s.testLabel);
  }

  // 2. Place every raw reading row (including non-numeric values like "Negative" / "Trace")
  for (const doc of docs) {
    const date = doc.doc_date ?? doc.created_at.slice(0, 10);
    const title = docTitle(doc);
    let docMatchedAnyTopic = false;

    for (const lv of doc.lab_values ?? []) {
      const name = lv.test.trim();
      if (!name) continue;
      const { key, label } = canonicalizeLabTestName(name);
      const topicId = classifyTestToTopic(`${label} ${name}`);
      const bucket = ensureBucket(topicId);
      bucket.docMap.set(doc.id, doc);
      bucket.markerSet.add(label);
      bucket.readings.push({
        docId: doc.id,
        docTitle: title,
        date,
        testKey: key,
        testLabel: label,
        value: lv.value,
        unit: lv.unit ?? null,
        refRange: lv.ref_range ?? null,
        flag: lv.flag ?? null,
      });
      docMatchedAnyTopic = true;
    }

    // 3. Infer topics from test_tags & condition_tags even if numeric lab_values weren't extracted yet
    const tagHay = [...(doc.test_tags ?? []), ...(doc.condition_tags ?? [])].join(' ');
    if (tagHay.trim()) {
      for (const def of LAB_TOPIC_DEFS) {
        if (def.keywords.some((kw) => matchesKeyword(tagHay.toLowerCase(), kw))) {
          const bucket = ensureBucket(def.id);
          bucket.docMap.set(doc.id, doc);
          docMatchedAnyTopic = true;
        }
      }
      if (!docMatchedAnyTopic && (doc.test_tags?.length ?? 0) > 0) {
        const bucket = ensureBucket('other');
        bucket.docMap.set(doc.id, doc);
        doc.test_tags.forEach((t) => bucket.markerSet.add(t));
      }
    } else if (!docMatchedAnyTopic && doc.doc_type === 'lab') {
      const bucket = ensureBucket('other');
      bucket.docMap.set(doc.id, doc);
    }
  }

  const orderedIds: LabTopicId[] = [...LAB_TOPIC_DEFS.map((d) => d.id), 'other'];
  const topics: InferredTopicSummary[] = [];

  for (const id of orderedIds) {
    const bucket = topicBuckets.get(id);
    if (!bucket) continue;
    const def = getTopicDef(id);
    const relatedDocs = Array.from(bucket.docMap.values()).sort((a, b) =>
      (b.doc_date ?? b.created_at).localeCompare(a.doc_date ?? a.created_at),
    );
    const readings = bucket.readings.sort((a, b) => b.date.localeCompare(a.date));
    const allDates = [
      ...readings.map((r) => r.date),
      ...relatedDocs.map((d) => d.doc_date ?? d.created_at.slice(0, 10)),
    ]
      .filter(Boolean)
      .sort();

    const flaggedCount = bucket.series.filter((s) => {
      const flag = s.points[s.points.length - 1]?.flag;
      return flag === 'high' || flag === 'low';
    }).length;

    const primarySeries =
      bucket.series.find((s) => s.points.length >= 2) ?? bucket.series[0] ?? null;

    topics.push({
      id,
      label: def.label,
      shortLabel: def.shortLabel,
      markerLabels: Array.from(bucket.markerSet).slice(0, 6),
      series: bucket.series,
      readings,
      relatedDocs,
      readingCount: readings.length,
      docCount: relatedDocs.length,
      flaggedCount,
      latestDate: allDates.length ? allDates[allDates.length - 1]! : null,
      oldestDate: allDates.length ? allDates[0]! : null,
      primarySparkValues: primarySeries ? primarySeries.points.map((p) => p.valueNum) : [],
      primaryFlag: primarySeries ? primarySeries.points[primarySeries.points.length - 1]?.flag ?? null : null,
    });
  }

  return {
    topics: topics.sort(
      (a, b) =>
        b.flaggedCount - a.flaggedCount ||
        b.readingCount - a.readingCount ||
        b.docCount - a.docCount,
    ),
    allTrends,
  };
}
