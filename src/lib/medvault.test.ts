import { describe, expect, it } from 'vitest';
import { buildWhatsAppRequestUrl } from './accessRequests';
import {
  deriveSupabaseAuthStorageKey,
  isAuthCallbackUrl,
  isPermanentAuthRejection,
  isRetryableAuthError,
  parseStoredSupabaseSession,
} from './authBoot';
import { isEncryptedPayload, isValidPinFormat } from './offlineCrypto';
import { isNetworkUploadFailure } from './offlineUploadQueue';
import { getMedicalTermExplanation } from './medicalGlossary';
import {
  canMoveFolderTo,
  createFolderInState,
  deleteFolderInState,
  getFolderBreadcrumbs,
  moveDocsInState,
  renameDocInState,
} from './explorerPreview';
import { getMemberAvatarTone, getMemberInitials } from './memberColors';
import { isDocPinnedOnHome, isMemberPinnedOnHome, sanitizeHomePins } from './pins';
import { getProfileDisplayName, matchesProfileSearch } from './profiles';
import {
  formatVisibilityLabel,
  inferDocVisibility,
  isMissingSpacesError,
  isMissingThreeModeError,
} from './spaces';
import {
  detectDeviceLabel,
  isMissingPushTableError,
  urlBase64ToUint8Array,
} from './pushNotifications';
import { parseExtractedDocumentJson, parseExtractedStripJson } from './aiExtractor';
import { GEMINI_FREE_DAILY_LIMIT, getAiUsageSnapshot } from './aiUsage';
import { buildBackupFilePath, buildBackupManifest } from './backup';
import { buildFollowUpIcs } from './calendar';
import { buildGoogleFontCssUrl, sanitizeFontFamily } from './fonts';
import { sanitizeFrontendMode } from './frontendMode';
import { toFriendlyErrorMessage } from './friendlyErrors';
import { formatDateDivider, getDocTitle, groupDocsIntoVisits } from './hubData';
import {
  compareTwoLabDocs,
  computeLabStatusSummary,
  computeMonthlyActivity,
  computeOrganCounts,
  parseRefRange,
} from './stats';
import { computeScaledDimensions } from './imageCompress';
import { matchMemberFromName, normalizePersonName } from './memberMatch';
import { extractLabTrends, canonicalizeLabTestName, parseNaturalQuery } from './queryEngine';
import {
  formatBytes,
  groupDocumentsByMonth,
  sanitizeFilename,
  sanitizeSlug,
  tokenizeSearchQuery,
} from './search';
import { buildDocumentShareText, buildDoctorSummaryText, buildReadableDownloadName } from './share';
import { extractErrorMessage, generateUuid, inferCanonicalMimeType } from './storage';
import {
  DEFAULT_DARK_THEME_ID,
  DEFAULT_LIGHT_THEME_ID,
  THEME_PRESETS,
  getThemePresetById,
} from './themePalettes';
import { getTrashDaysLeft } from './trash';
import type { DocumentRecord, Member, SearchDocumentRow } from './types';
import { parseVaultQaJson } from './vaultQa';
import {
  dedupeTagsCaseInsensitive,
  documentFormSchema,
  medicineFormSchema,
  medicineTagSchema,
  memberFormSchema,
} from './validation';

describe('tokenizeSearchQuery', () => {
  it('strips connector stopwords from natural medical queries', () => {
    expect(tokenizeSearchQuery('HbA1c of Rohan')).toEqual(['hba1c', 'rohan']);
    expect(tokenizeSearchQuery('Prescription for Papa by Dr Verma')).toEqual([
      'prescription',
      'papa',
      'dr',
      'verma',
    ]);
  });

  it('falls back to raw tokens if query contains only stopwords', () => {
    expect(tokenizeSearchQuery('of the')).toEqual(['of', 'the']);
  });
});

describe('sanitization & formatting', () => {
  it('creates clean URL/path slugs and preserves file extensions', () => {
    expect(sanitizeSlug('Rohan Sharma!')).toBe('rohan-sharma');
    expect(sanitizeFilename('Lab Report (HbA1c) #1.PDF')).toBe('lab-report-hba1c-1.pdf');
    expect(sanitizeFilename('...')).toBe('file');
  });

  it('formats byte sizes cleanly', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.00 MB');
  });
});

describe('computeScaledDimensions', () => {
  it('does not upscale smaller images', () => {
    expect(computeScaledDimensions(1000, 800, 1600)).toEqual({ width: 1000, height: 800 });
  });

  it('scales landscape and portrait images proportionally to maxDimension', () => {
    expect(computeScaledDimensions(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(computeScaledDimensions(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
  });
});

describe('validation schemas', () => {
  it('deduplicates tags case-insensitively while preserving first casing', () => {
    expect(dedupeTagsCaseInsensitive(['HbA1c', ' hba1c ', 'FBS', 'fbs'])).toEqual(['HbA1c', 'FBS']);
  });

  it('validates member form and medicine tags', () => {
    expect(
      memberFormSchema.safeParse({
        full_name: 'Rohan Sharma',
        aliases: ['Papa', 'Dad'],
        conditions: ['Diabetes', 'BP'],
        notes: null,
      }).success,
    ).toBe(true);

    expect(medicineTagSchema.safeParse({ name: 'Metformin', source: 'printed' }).success).toBe(true);
    expect(medicineTagSchema.safeParse({ name: '', source: 'handwritten' }).success).toBe(false);
    expect(medicineTagSchema.safeParse({ name: 'Drop', source: 'guessed' }).success).toBe(false);
  });

  it('validates document form payload', () => {
    const valid = documentFormSchema.safeParse({
      member_id: '550e8400-e29b-41d4-a716-446655440000',
      doc_type: 'lab',
      doc_date: '2026-12-27',
      condition_tags: ['Diabetes'],
      test_tags: ['HbA1c'],
      medicine_tags: [{ name: 'Glimepiride', source: 'handwritten' }],
      readability: 'partial_handwriting',
      note: 'Quarterly blood work',
    });
    expect(valid.success).toBe(true);

    const invalidDate = documentFormSchema.safeParse({
      member_id: '550e8400-e29b-41d4-a716-446655440000',
      doc_type: 'lab',
      doc_date: '27-12-2026',
      condition_tags: [],
      test_tags: [],
      medicine_tags: [],
      readability: 'full',
    });
    expect(invalidDate.success).toBe(false);
  });
});

describe('backup builders', () => {
  const member: Member = {
    id: 'm1',
    full_name: 'Rohan Sharma',
    aliases: ['Papa'],
    conditions: ['Diabetes'],
    notes: null,
    created_by: null,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  };

  const doc: DocumentRecord = {
    id: '12345678-abcd-efgh-ijkl-1234567890ab',
    member_id: 'm1',
    doc_type: 'lab',
    doc_date: '2026-12-20',
    patient_name_raw: null,
    doctor_name: 'Dr. A. Verma',
    clinic_name: 'Apollo Diagnostics',
    location: 'Mumbai',
    condition_tags: ['Diabetes'],
    test_tags: ['HbA1c'],
    medicine_tags: [],
    readability: 'full',
    note: null,
    files: [
      {
        path: 'm1/doc/01_abc.pdf',
        mime_type: 'application/pdf',
        original_name: 'HbA1c Report.pdf',
        size_bytes: 120000,
        page_order: 0,
      },
    ],
    created_at: '2026-12-20T00:00:00Z',
    updated_at: '2026-12-20T00:00:00Z',
  };

  it('builds manifest counts accurately', () => {
    const manifest = buildBackupManifest([member], [doc], '2026-12-27T00:00:00Z');
    expect(manifest.counts).toEqual({ members: 1, documents: 1, medicines: 0, files: 1 });
    expect(manifest.schema_version).toBe(3);
    expect(manifest.exported_at).toBe('2026-12-27T00:00:00Z');
  });

  it('builds organized ZIP archive paths', () => {
    expect(buildBackupFilePath('Rohan Sharma', doc, 0, 'HbA1c Report.pdf')).toBe(
      'files/rohan-sharma/2026-12-20_lab_12345678/01_hba1c-report.pdf',
    );
  });
});

describe('Phase 2: AI extraction parsers & medicine schema', () => {
  it('parses fenced Gemini document metadata safely and normalizes tags', () => {
    const raw = [
      '```json',
      JSON.stringify({
        doc_type: 'prescription',
        doc_date: '2026-12-15',
        doctor_name: 'Dr. A. Verma',
        clinic_name: 'Eye Care Clinic',
        condition_tags: ['Eyes', 'eyes', 'Retina'],
        test_tags: ['OCT'],
        medicine_tags: [
          { name: 'Refresh Tears', source: 'printed' },
          { name: 'Moxiflox', source: 'handwritten' },
          { name: '', source: 'printed' },
        ],
        readability: 'partial_handwriting',
      }),
      '```',
    ].join('\n');

    const parsed = parseExtractedDocumentJson(raw);
    expect(parsed.doc_type).toBe('prescription');
    expect(parsed.doc_date).toBe('2026-12-15');
    expect(parsed.condition_tags).toEqual(['Eyes', 'Retina']);
    expect(parsed.medicine_tags).toEqual([
      { name: 'Refresh Tears', source: 'printed' },
      { name: 'Moxiflox', source: 'handwritten' },
    ]);
  });

  it('parses printed medicine strip metadata without timing or food guesses', () => {
    const parsed = parseExtractedStripJson(
      JSON.stringify({
        brand_name: 'Glycomet-GP 1',
        generic_salt: 'Glimepiride + Metformin',
        strength: '1mg/500mg',
        form: 'tablet',
        timing: ['morning'], // should be ignored
      }),
    );
    expect(parsed).toEqual({
      brand_name: 'Glycomet-GP 1',
      generic_salt: 'Glimepiride + Metformin',
      strength: '1mg/500mg',
      form: 'tablet',
    });
  });

  it('validates medicineFormSchema', () => {
    expect(
      medicineFormSchema.safeParse({
        member_id: '550e8400-e29b-41d4-a716-446655440000',
        brand_name: 'Refresh Tears',
        generic_salt: 'Carboxymethylcellulose',
        strength: '0.5%',
        form: 'eye_drop',
        condition_tag: 'Eyes',
        timing: ['morning', 'night'],
        food_note: 'none',
        active: true,
        source_doc_id: null,
        notes: 'Both eyes',
      }).success,
    ).toBe(true);

    expect(
      medicineFormSchema.safeParse({
        member_id: '550e8400-e29b-41d4-a716-446655440000',
        brand_name: '',
        form: 'tablet',
        timing: [],
        food_note: 'none',
        active: true,
      }).success,
    ).toBe(false);
  });

  it('clamps overly long AI-extracted condition_tags and test_tags', () => {
    const longCondition = 'c'.repeat(60);
    const longTest = 't'.repeat(80);
    const parsed = parseExtractedDocumentJson(
      JSON.stringify({
        condition_tags: [longCondition],
        test_tags: [longTest],
      }),
    );
    expect(parsed.condition_tags?.[0]?.length).toBe(40);
    expect(parsed.test_tags?.[0]?.length).toBe(60);
  });
});

describe('storage helpers', () => {
  it('normalizes and infers canonical MIME types for Supabase Storage', () => {
    expect(inferCanonicalMimeType({ name: 'scan.jpg', type: 'image/jpg' })).toBe('image/jpeg');
    expect(inferCanonicalMimeType({ name: 'report.PDF', type: '' })).toBe('application/pdf');
    expect(inferCanonicalMimeType({ name: 'rx.webp', type: '' })).toBe('image/webp');
    expect(inferCanonicalMimeType({ name: 'photo.png', type: 'application/octet-stream' })).toBe(
      'image/png',
    );
  });

  it('extracts readable messages from Errors and Supabase-style objects', () => {
    expect(extractErrorMessage(new Error('Network down'), 'fallback')).toBe('Network down');
    expect(
      extractErrorMessage(
        { message: 'new row violates row-level security policy', details: 'table documents' },
        'fallback',
      ),
    ).toBe('new row violates row-level security policy (table documents)');
    expect(extractErrorMessage({}, 'fallback')).toBe('fallback');
  });

  it('generates valid UUID v4 values', () => {
    const id = generateUuid();
    expect(id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
  });
});

describe('Phase 3+: fuzzy member match, query engine, trends, calendar & grounded QA', () => {
  const family: Member[] = [
    {
      id: 'm-papa',
      full_name: 'Rohan Sharma',
      aliases: ['Papa', 'Dad'],
      conditions: ['Diabetes', 'Eyes'],
      notes: null,
      created_by: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
    {
      id: 'm-mom',
      full_name: 'Meera Sharma',
      aliases: ['Mom', 'Maa'],
      conditions: ['BP'],
      notes: null,
      created_by: null,
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    },
  ];

  it('normalizes honorifics/age markers and fuzzy-matches family members', () => {
    expect(normalizePersonName('MR. ROHAN SHARMA (62Y/M)')).toBe('rohan sharma');
    expect(matchMemberFromName('MR. ROHAN SHARMA (62/M)', family)?.id).toBe('m-papa');
    expect(matchMemberFromName('Smt. Meera Sharma', family)?.id).toBe('m-mom');
    expect(matchMemberFromName('Papa', family)?.id).toBe('m-papa');
    // Ambiguous surname-only should return null
    expect(matchMemberFromName('Sharma', family)).toBeNull();
  });

  it('expands indirect natural queries into synonym groups & intents', () => {
    const sugarQ = parseNaturalQuery("Papa's latest sugar report", family);
    expect(sugarQ.inferredMemberId).toBe('m-papa');
    expect(sugarQ.wantsLatest).toBe(true);
    expect(sugarQ.queryGroups.some((g) => g.includes('hba1c') && g.includes('diabetes'))).toBe(true);

    const eyeQ = parseNaturalQuery('what eye drops is Mom using?', family);
    expect(eyeQ.inferredMemberId).toBe('m-mom');
    expect(eyeQ.wantsMedicines).toBe(true);
    expect(eyeQ.isNaturalQuestion).toBe(true);
    expect(eyeQ.queryGroups.some((g) => g.includes('oct') && g.includes('retina'))).toBe(true);

    const followUpQ = parseNaturalQuery('follow-up', family);
    expect(followUpQ.wantsFollowUps).toBe(true);
  });

  it('parses Phase 3 lab_values, follow_up_date, and ai_summary', () => {
    const parsed = parseExtractedDocumentJson(
      JSON.stringify({
        doc_type: 'lab',
        doc_date: '2026-12-20',
        follow_up_date: '2027-03-20',
        ai_summary: 'Printed diabetes lab panel showing HbA1c and FBS.',
        lab_values: [
          { test: 'HbA1c', value: '7.1', unit: '%', ref_range: '4.0-5.6', flag: 'high' },
          { test: 'FBS', value: '112', unit: 'mg/dL', flag: 'normal' },
        ],
      }),
    );
    expect(parsed.follow_up_date).toBe('2027-03-20');
    expect(parsed.ai_summary).toContain('diabetes lab panel');
    expect(parsed.lab_values).toHaveLength(2);
    expect(parsed.lab_values?.[0]?.flag).toBe('high');
  });

  it('extracts multi-point numeric lab trends sorted oldest to newest', () => {
    const base: SearchDocumentRow = {
      id: 'd1',
      member_id: 'm-papa',
      member_name: 'Rohan Sharma',
      member_aliases: ['Papa'],
      doc_type: 'lab',
      doc_date: '2026-09-01',
      patient_name_raw: null,
      doctor_name: null,
      clinic_name: 'Apollo',
      location: null,
      condition_tags: ['Diabetes'],
      test_tags: ['HbA1c'],
      medicine_tags: [],
      readability: 'full',
      note: null,
      files: [],
      lab_values: [{ test: 'HbA1c', value: '7.4', unit: '%', flag: 'high' }],
      created_at: '2026-09-01T00:00:00Z',
      updated_at: '2026-09-01T00:00:00Z',
    };
    const newer: SearchDocumentRow = {
      ...base,
      id: 'd2',
      doc_date: '2026-12-20',
      lab_values: [{ test: 'HbA1c', value: '6.8', unit: '%', flag: 'high' }],
    };
    const trends = extractLabTrends([newer, base]);
    expect(trends).toHaveLength(1);
    expect(trends[0]?.points.map((p) => p.valueNum)).toEqual([7.4, 6.8]);
  });

  it('generates RFC 5545 follow-up .ics event with next-day DTEND', () => {
    const ics = buildFollowUpIcs({
      title: 'Papa — Eye Follow-up',
      date: '2027-03-31',
      location: 'Eye Care Clinic',
      uid: 'test-uid',
    });
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('DTSTART;VALUE=DATE:20270331');
    expect(ics).toContain('DTEND;VALUE=DATE:20270401');
    expect(ics).toContain('SUMMARY:Papa — Eye Follow-up');
  });

  it('strips hallucinated citations in parseVaultQaJson', () => {
    const qa = parseVaultQaJson(
      JSON.stringify({
        answer: 'Latest HbA1c was 6.8% on 20 Dec 2026.',
        citations: [
          { type: 'document', id: 'real-doc', label: 'HbA1c · 20 Dec 2026' },
          { type: 'document', id: 'fake-doc', label: 'Invented Doc' },
        ],
      }),
      new Set(['real-doc']),
      new Set(),
    );
    expect(qa.citations).toEqual([
      { type: 'document', id: 'real-doc', label: 'HbA1c · 20 Dec 2026' },
    ]);
  });

  it('canonicalizes varied Indian lab test names for trend merging', () => {
    expect(canonicalizeLabTestName('Glycosylated Hemoglobin (HbA1C - HPLC)').key).toBe('hba1c');
    expect(canonicalizeLabTestName('Fasting Blood Sugar').key).toBe('fbs');
    expect(canonicalizeLabTestName('Serum Creatinine').key).toBe('creatinine');
    expect(canonicalizeLabTestName('25-OH Vitamin D3').key).toBe('vitamin_d');
    expect(canonicalizeLabTestName('Custom Panel X').label).toBe('Custom Panel X');
  });

  it('builds readable share download names and WhatsApp-ready summaries', () => {
    const name = buildReadableDownloadName(
      { doc_date: '2026-12-20', doc_type: 'lab' },
      'Rohan Sharma',
      {
        path: 'p',
        mime_type: 'application/pdf',
        original_name: 'IMG_991.PDF',
        size_bytes: 1000,
        page_order: 0,
      },
      0,
    );
    expect(name).toBe('2026-12-20_rohan-sharma_lab_p1.pdf');

    const docSummary = buildDocumentShareText(
      [
        {
          id: 'd1',
          member_id: 'm-papa',
          doc_type: 'lab',
          doc_date: '2026-12-20',
          patient_name_raw: null,
          doctor_name: 'Dr. Sahu',
          clinic_name: 'Apollo',
          location: null,
          condition_tags: ['Diabetes'],
          test_tags: ['HbA1c'],
          medicine_tags: [],
          readability: 'full',
          note: null,
          files: [],
          lab_values: [{ test: 'HbA1c', value: '6.8', unit: '%', flag: 'high' }],
          created_at: '2026-12-20T00:00:00Z',
          updated_at: '2026-12-20T00:00:00Z',
        },
      ],
      new Map([['m-papa', 'Rohan']]),
    );
    expect(docSummary).toContain('HbA1c: 6.8 % (High)');
    expect(docSummary).toContain('Apollo');

    const doctorSummary = buildDoctorSummaryText(
      family[0]!,
      [],
      [{ test: 'HbA1c', value: '6.8', unit: '%', flag: 'high', date: '2026-12-20' }],
      [],
    );
    expect(doctorSummary).toContain('Health Summary — Rohan Sharma');
    expect(doctorSummary).toContain('HbA1c: 6.8 % (High)');
  });
});

describe('Phase 4: month grouping and 30-day trash retention', () => {
  it('groups documents by month/year with undated bucket', () => {
    const base: SearchDocumentRow = {
      id: 'd1',
      member_id: 'm1',
      member_name: 'Papa',
      member_aliases: [],
      doc_type: 'lab',
      doc_date: '2026-12-20',
      patient_name_raw: null,
      doctor_name: null,
      clinic_name: null,
      location: null,
      condition_tags: [],
      test_tags: [],
      medicine_tags: [],
      readability: 'full',
      note: null,
      files: [],
      created_at: '2026-12-20T00:00:00Z',
      updated_at: '2026-12-20T00:00:00Z',
    };
    const grouped = groupDocumentsByMonth([
      base,
      { ...base, id: 'd2', doc_date: '2026-12-05' },
      { ...base, id: 'd3', doc_date: '2026-11-18' },
      { ...base, id: 'd4', doc_date: null },
    ]);
    expect(grouped.map((g) => g.key)).toEqual(['2026-12', '2026-11', 'undated']);
    expect(grouped[0]?.docs).toHaveLength(2);
    expect(grouped[2]?.label).toBe('No Date');
  });

  it('calculates remaining days before 30-day trash purge', () => {
    const now = new Date('2026-12-30T12:00:00Z');
    expect(getTrashDaysLeft('2026-12-30T12:00:00Z', now)).toBe(30);
    expect(getTrashDaysLeft('2026-12-20T12:00:00Z', now)).toBe(20);
    expect(getTrashDaysLeft('2026-11-29T12:00:00Z', now)).toBe(0);
  });
});

describe('Phase 5: friendly errors and WhatsApp request links', () => {
  it('translates technical errors into plain everyday English', () => {
    expect(toFriendlyErrorMessage(new Error('Failed to fetch'))).toContain('internet');
    expect(toFriendlyErrorMessage(new Error('429 RESOURCE_EXHAUSTED'))).toContain('rate limit');
    expect(toFriendlyErrorMessage(new Error('Gemini API error (400): API key not valid'))).toContain(
      'invalid',
    );
    expect(toFriendlyErrorMessage(new Error('Gemini API error (403): key was reported as leaked'))).toContain(
      'blocked',
    );
    expect(toFriendlyErrorMessage(new Error('Gemini API error (404): model not found'))).toContain(
      'gemini-3.5-flash-lite',
    );
    expect(toFriendlyErrorMessage(new Error('413 Payload Too Large'))).toContain('15 MB');
    expect(
      toFriendlyErrorMessage({ message: 'new row violates row-level security policy' }),
    ).toContain('permission');
    expect(toFriendlyErrorMessage(new Error('JWT expired'))).toContain('signed out');
    expect(toFriendlyErrorMessage(new Error('Token has expired or is invalid'))).toContain('code');
    expect(toFriendlyErrorMessage(new Error('duplicate key value violates unique'))).toBe(
      'This is already saved.',
    );
    expect(toFriendlyErrorMessage(new Error('Please choose a date.'))).toBe(
      'Please choose a date.',
    );
  });

  it('builds a WhatsApp-ready access request link', () => {
    const url = buildWhatsAppRequestUrl('papa@gmail.com', 'Papa');
    expect(url.startsWith('https://wa.me/?text=')).toBe(true);
    expect(decodeURIComponent(url)).toContain('Papa (papa@gmail.com)');
  });
});

describe('Phase 6: 43 theme palettes and Google Fonts helpers', () => {
  it('loads 43 unique valid palettes excluding Frosted Glass', () => {
    expect(THEME_PRESETS).toHaveLength(43);
    expect(THEME_PRESETS.some((p) => p.name.toLowerCase().includes('frosted'))).toBe(false);
    const ids = new Set(THEME_PRESETS.map((p) => p.id));
    expect(ids.size).toBe(43);
    const hexRe = /^#[0-9a-f]{6}$/i;
    for (const p of THEME_PRESETS) {
      expect(p.background).toMatch(hexRe);
      expect(p.surface).toMatch(hexRe);
      expect(p.border).toMatch(hexRe);
      expect(p.text).toMatch(hexRe);
      expect(p.muted).toMatch(hexRe);
      expect(p.accent).toMatch(hexRe);
      expect(p.onAccent).toMatch(hexRe);
    }
    expect(getThemePresetById(DEFAULT_LIGHT_THEME_ID)?.mode).toBe('light');
    expect(getThemePresetById(DEFAULT_DARK_THEME_ID)?.mode).toBe('dark');
  });

  it('sanitizes Google Font names and builds stylesheet URLs safely', () => {
    expect(sanitizeFontFamily('Atkinson Hyperlegible; color:red')).toBe(
      'Atkinson Hyperlegible colorred',
    );
    expect(buildGoogleFontCssUrl('DM Sans')).toBe(
      'https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&display=swap',
    );
    expect(buildGoogleFontCssUrl('Lora', 'HbA1c 6.8%')).toContain('&text=HbA1c%206.8%25');
  });
});

describe('authBoot helpers', () => {
  it('derives the Supabase auth storage key from valid URLs only', () => {
    expect(deriveSupabaseAuthStorageKey('https://abc123xyz.supabase.co')).toBe(
      'sb-abc123xyz-auth-token',
    );
    expect(deriveSupabaseAuthStorageKey(undefined)).toBeNull();
    expect(deriveSupabaseAuthStorageKey('not-a-url')).toBeNull();
  });

  it('detects OAuth and magic-link callback URLs without false positives', () => {
    expect(isAuthCallbackUrl('?code=abc123', '')).toBe(true);
    expect(isAuthCallbackUrl('?token_hash=xyz', '')).toBe(true);
    expect(isAuthCallbackUrl('', '#access_token=abc&refresh_token=def')).toBe(true);
    expect(isAuthCallbackUrl('', '#error=access_denied')).toBe(true);
    expect(isAuthCallbackUrl('?from=share', '')).toBe(false);
    expect(isAuthCallbackUrl('', '')).toBe(false);
  });

  it('parses valid stored sessions and rejects incomplete or corrupt JSON', () => {
    const validRaw = JSON.stringify({
      access_token: 'tok-access',
      refresh_token: 'tok-refresh',
      user: { id: 'user-1', email: 'family@example.com' },
    });
    expect(parseStoredSupabaseSession(validRaw)?.user.id).toBe('user-1');

    const wrappedRaw = JSON.stringify({
      currentSession: {
        access_token: 'tok-access-2',
        refresh_token: 'tok-refresh-2',
        user: { id: 'user-2', email: 'member@example.com' },
      },
    });
    expect(parseStoredSupabaseSession(wrappedRaw)?.user.email).toBe('member@example.com');

    expect(parseStoredSupabaseSession(null)).toBeNull();
    expect(parseStoredSupabaseSession('{bad json')).toBeNull();
    expect(
      parseStoredSupabaseSession(
        JSON.stringify({ access_token: 'only-access', user: { id: 'u1', email: 'a@b.com' } }),
      ),
    ).toBeNull();
    expect(
      parseStoredSupabaseSession(
        JSON.stringify({ access_token: 'a', refresh_token: 'r', user: { email: 'a@b.com' } }),
      ),
    ).toBeNull();
  });

  it('distinguishes retryable network errors from real auth rejections', () => {
    expect(isRetryableAuthError({ name: 'AuthRetryableFetchError', status: 0 })).toBe(true);
    expect(isRetryableAuthError(new Error('Failed to fetch'))).toBe(true);
    expect(isRetryableAuthError({ status: 0, message: 'offline' })).toBe(true);
    expect(isRetryableAuthError({ status: 400, message: 'invalid_grant' })).toBe(false);
    expect(isRetryableAuthError(null)).toBe(false);
  });
});

describe('pushNotifications helpers', () => {
  it('converts URL-safe base64 VAPID keys to a Uint8Array', () => {
    const bytes = urlBase64ToUint8Array('SGVsbG8');
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes)).toEqual([72, 101, 108, 108, 111]);
  });

  it('detects friendly device labels from user agent strings', () => {
    expect(detectDeviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)')).toBe(
      'iPhone',
    );
    expect(detectDeviceLabel('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)')).toBe('iPad');
    expect(detectDeviceLabel('Mozilla/5.0 (Linux; Android 14; Pixel 8)')).toBe('Android Phone');
    expect(detectDeviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Windows PC');
    expect(detectDeviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)')).toBe('Mac');
    expect(detectDeviceLabel('Mozilla/5.0 (X11; Linux x86_64)')).toBe('Linux PC');
    expect(detectDeviceLabel('')).toBe('This device');
  });

  it('detects missing admin_push_subscriptions table errors gracefully', () => {
    expect(isMissingPushTableError({ code: '42P01' })).toBe(true);
    expect(isMissingPushTableError({ code: 'PGRST205' })).toBe(true);
    expect(
      isMissingPushTableError({ message: 'relation "public.admin_push_subscriptions" missing' }),
    ).toBe(true);
    expect(isMissingPushTableError({ code: '42501', message: 'permission denied' })).toBe(false);
  });
});

describe('aiUsage helpers', () => {
  it('returns clean default quota snapshot safely without browser storage', () => {
    const snap = getAiUsageSnapshot();
    expect(snap.dailyLimit).toBe(GEMINI_FREE_DAILY_LIMIT);
    expect(snap.usedToday).toBe(0);
    expect(snap.remainingEstimate).toBe(GEMINI_FREE_DAILY_LIMIT);
    expect(snap.hitRateLimitToday).toBe(false);
  });
});

describe('persistent auth, offline crypto & private spaces helpers', () => {
  it('detects only permanent auth rejections so transient glitches keep users signed in', () => {
    expect(isPermanentAuthRejection({ code: 'refresh_token_not_found' })).toBe(true);
    expect(isPermanentAuthRejection({ code: 'invalid_grant' })).toBe(true);
    expect(isPermanentAuthRejection({ status: 401, message: 'unauthorized' })).toBe(true);
    expect(isPermanentAuthRejection({ status: 403, message: 'forbidden' })).toBe(true);
    expect(isPermanentAuthRejection({ message: 'Invalid Refresh Token: Already Used' })).toBe(true);
    expect(isPermanentAuthRejection({ name: 'AuthRetryableFetchError', status: 0 })).toBe(false);
    expect(isPermanentAuthRejection({ status: 500, message: 'timeout' })).toBe(false);
    expect(isPermanentAuthRejection(new Error('Failed to fetch'))).toBe(false);
    expect(isPermanentAuthRejection(null)).toBe(false);
  });

  it('validates 4-6 digit numeric App Lock PIN formats', () => {
    expect(isValidPinFormat('1234')).toBe(true);
    expect(isValidPinFormat('987654')).toBe(true);
    expect(isValidPinFormat('123')).toBe(false);
    expect(isValidPinFormat('1234567')).toBe(false);
    expect(isValidPinFormat('12ab')).toBe(false);
    expect(isValidPinFormat('')).toBe(false);
  });

  it('detects VME1 AES-GCM encrypted payload magic header and length', () => {
    const valid = new Uint8Array(4 + 12 + 16);
    valid.set([0x56, 0x4d, 0x45, 0x31], 0);
    expect(isEncryptedPayload(valid)).toBe(true);
    expect(isEncryptedPayload(new Uint8Array([0x56, 0x4d, 0x45, 0x31, 0, 1]))).toBe(false);
    expect(isEncryptedPayload(new Uint8Array(32))).toBe(false);
  });

  it('detects missing spaces migration errors without masking RLS errors', () => {
    expect(isMissingSpacesError({ code: '42P01' })).toBe(true);
    expect(isMissingSpacesError({ code: '42703' })).toBe(true);
    expect(isMissingSpacesError({ code: 'PGRST205' })).toBe(true);
    expect(isMissingSpacesError({ message: 'column "space_id" does not exist' })).toBe(true);
    expect(isMissingSpacesError({ message: 'could not find column can_create_space' })).toBe(true);
    expect(isMissingSpacesError({ code: '42501', message: 'permission denied' })).toBe(false);
    expect(
      isMissingSpacesError({
        message: 'new row violates row-level security policy for table "spaces"',
      }),
    ).toBe(false);
    expect(
      isMissingSpacesError({
        code: '23514',
        message: 'new row for relation "spaces" violates check constraint',
      }),
    ).toBe(false);
  });
});

describe('UX Masterplan helpers: medical glossary & consistent member identity', () => {
  it('explains common lab tests in plain English offline', () => {
    expect(getMedicalTermExplanation('HbA1c')).toContain('blood sugar');
    expect(getMedicalTermExplanation('Serum Creatinine')).toContain('kidney');
    expect(getMedicalTermExplanation('TSH')).toContain('thyroid');
    expect(getMedicalTermExplanation('OCT Macula')).toContain('eye');
    expect(getMedicalTermExplanation('Unknown Panel XYZ')).toBeNull();
    expect(getMedicalTermExplanation('')).toBeNull();
  });

  it('assigns deterministic avatar tones and clean initials per family member', () => {
    const toneA = getMemberAvatarTone('member-uuid-1');
    const toneB = getMemberAvatarTone('member-uuid-1');
    expect(toneA).toBe(toneB);
    expect(getMemberInitials('Rohan Sharma')).toBe('RS');
    expect(getMemberInitials('Papa')).toBe('PA');
    expect(getMemberInitials('')).toBe('?');
  });

  it('detects transient offline/network upload failures so reports queue safely', () => {
    expect(isNetworkUploadFailure(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkUploadFailure({ status: 0, message: 'offline' })).toBe(true);
    expect(isNetworkUploadFailure(new Error('Network request failed'))).toBe(true);
    expect(isNetworkUploadFailure({ status: 403, message: 'permission denied' })).toBe(false);
    expect(isNetworkUploadFailure({ status: 413, message: 'file too large' })).toBe(false);
  });

  it('formats and searches account profiles cleanly', () => {
    const p = {
      display_name: 'Rohan Sharma',
      email: 'papa@example.com',
      bio: 'Mumbai',
    };
    expect(getProfileDisplayName(p)).toBe('Rohan Sharma');
    expect(getProfileDisplayName({ display_name: 'Family', email: 'mom@example.com' })).toBe(
      'mom@example.com',
    );
    expect(matchesProfileSearch(p, 'rohan')).toBe(true);
    expect(matchesProfileSearch(p, 'mumbai')).toBe(true);
    expect(matchesProfileSearch(p, 'papa@')).toBe(true);
    expect(matchesProfileSearch(p, 'nobody')).toBe(false);
  });

  it('formats and infers 3-mode visibility and guards RLS errors', () => {
    expect(formatVisibilityLabel('public')).toBe('Public');
    expect(formatVisibilityLabel('private')).toBe('Private');
    expect(formatVisibilityLabel('space')).toBe('Space');
    expect(formatVisibilityLabel('space', 3)).toBe('Space (3)');

    expect(inferDocVisibility({ visibility: 'private' })).toBe('private');
    expect(inferDocVisibility({ visibility: 'space', shared_with_emails: null })).toBe('space');
    expect(inferDocVisibility({ shared_with_emails: [] })).toBe('private');
    expect(inferDocVisibility({ shared_with_emails: ['a@example.com'] })).toBe('space');
    expect(inferDocVisibility({ shared_with_emails: null })).toBe('public');

    expect(isMissingThreeModeError({ code: 'PGRST202', message: 'set_my_upload_mode' })).toBe(true);
    expect(isMissingThreeModeError({ code: '42883' })).toBe(true);
    expect(isMissingThreeModeError({ message: 'column "default_visibility" does not exist' })).toBe(
      true,
    );
    expect(isMissingThreeModeError({ code: '42501', message: 'permission denied' })).toBe(false);
    expect(
      isMissingThreeModeError({
        message: 'new row violates row-level security policy for table "documents"',
      }),
    ).toBe(false);
  });

  it('sanitizes and checks Home pinned members and documents cleanly', () => {
    const pins = sanitizeHomePins({
      memberIds: ['m1', 'm1', ' m2 ', 42, ''],
      docIds: ['d1', 'd2', 'd1'],
    });
    expect(pins).toEqual({ memberIds: ['m1', 'm2'], docIds: ['d1', 'd2'] });
    expect(isMemberPinnedOnHome(pins, 'm1')).toBe(true);
    expect(isMemberPinnedOnHome(pins, 'm9')).toBe(false);
    expect(isDocPinnedOnHome(pins, 'd2')).toBe(true);
    expect(isDocPinnedOnHome(pins, 'd9')).toBe(false);
    expect(sanitizeHomePins(null)).toEqual({ memberIds: [], docIds: [] });
  });

  it('manages File Explorer preview folders safely with cycle protection', () => {
    const base = { version: 1 as const, folders: [], docFolderMap: {}, docTitles: {} };
    const r1 = createFolderInState(base, { name: 'Papa', parentId: null, color: 'blue' });
    const r2 = createFolderInState(r1.state, {
      name: 'Lab Tests',
      parentId: r1.folder.id,
      color: 'emerald',
    });
    const r3 = createFolderInState(r2.state, { name: 'Bills', parentId: null, color: 'amber' });

    expect(getFolderBreadcrumbs(r3.state.folders, r2.folder.id).map((f) => f.name)).toEqual([
      'Papa',
      'Lab Tests',
    ]);
    // Cycle protection: cannot move parent into itself or its child
    expect(canMoveFolderTo(r3.state.folders, r1.folder.id, r1.folder.id)).toBe(false);
    expect(canMoveFolderTo(r3.state.folders, r1.folder.id, r2.folder.id)).toBe(false);
    expect(canMoveFolderTo(r3.state.folders, r2.folder.id, r3.folder.id)).toBe(true);

    // Move doc, rename doc, delete parent folder safely promotes child & doc
    let s = moveDocsInState(r3.state, ['doc-1'], r2.folder.id);
    s = renameDocInState(s, 'doc-1', 'Annual Blood Panel');
    expect(s.docFolderMap['doc-1']).toBe(r2.folder.id);
    expect(s.docTitles['doc-1']).toBe('Annual Blood Panel');

    s = deleteFolderInState(s, r2.folder.id);
    expect(s.docFolderMap['doc-1']).toBe(r1.folder.id);
  });

  it('groups documents into visits and formats date dividers cleanly', () => {
    const base: SearchDocumentRow = {
      id: 'v1',
      member_id: 'm1',
      member_name: 'Rohan Sharma',
      member_aliases: ['Papa'],
      doc_type: 'prescription',
      doc_date: '2026-12-19',
      patient_name_raw: null,
      doctor_name: 'Dr. Verma',
      clinic_name: 'City Clinic',
      location: null,
      condition_tags: ['Fever'],
      test_tags: ['CBC'],
      medicine_tags: [],
      readability: 'full',
      note: null,
      files: [],
      created_at: '2026-12-19T10:00:00Z',
      updated_at: '2026-12-19T10:00:00Z',
    };

    const visits = groupDocsIntoVisits([
      base,
      { ...base, id: 'v2', doc_type: 'lab', created_at: '2026-12-19T11:00:00Z' },
      { ...base, id: 'v3', doc_date: '2026-12-10', created_at: '2026-12-10T09:00:00Z' },
      { ...base, id: 'v4', member_id: 'm2', member_name: 'Meera Sharma', doc_date: '2026-12-19' },
    ]);

    expect(visits).toHaveLength(3);
    expect(visits[0]?.docs.map((d) => d.id)).toEqual(['v2', 'v1']);
    expect(visits[0]?.headline).toBe('City Clinic');
    expect(visits[1]?.memberId).toBe('m2');
    expect(visits[2]?.date).toBe('2026-12-10');

    expect(getDocTitle(base)).toBe('City Clinic');
    expect(
      getDocTitle({ ...base, clinic_name: null, doctor_name: null, test_tags: ['HbA1c'] }),
    ).toBe('HbA1c');
    expect(formatDateDivider('2026-12-19')).toBe('19 DEC 2026');
    expect(formatDateDivider(null)).toBe('UNDATED');
  });

  it('sanitizes saved frontend mode safely', () => {
    expect(sanitizeFrontendMode('default')).toBe('default');
    expect(sanitizeFrontendMode('chat')).toBe('chat');
    expect(sanitizeFrontendMode('binder')).toBe('binder');
    expect(sanitizeFrontendMode('unknown')).toBe('default');
    expect(sanitizeFrontendMode(null)).toBe('default');
  });

  it('parses lab reference ranges and computes stats summaries cleanly', () => {
    expect(parseRefRange('4.0-5.6')).toEqual({ low: 4, high: 5.6 });
    expect(parseRefRange('< 200 mg/dL')).toEqual({ low: null, high: 200 });
    expect(parseRefRange('> 40')).toEqual({ low: 40, high: null });
    expect(parseRefRange('invalid')).toBeNull();

    const dOld: SearchDocumentRow = {
      id: 's1',
      member_id: 'm1',
      member_name: 'Rohan Sharma',
      member_aliases: [],
      doc_type: 'lab',
      doc_date: '2026-09-01',
      patient_name_raw: null,
      doctor_name: null,
      clinic_name: 'City Lab',
      location: null,
      condition_tags: ['Diabetes'],
      test_tags: ['HbA1c'],
      medicine_tags: [],
      readability: 'full',
      note: null,
      files: [],
      lab_values: [
        { test: 'HbA1c', value: '7.4', unit: '%', ref_range: '4.0-5.6', flag: 'high' },
        { test: 'FBS', value: '104', unit: 'mg/dL', flag: 'normal' },
      ],
      created_at: '2026-09-01T00:00:00Z',
      updated_at: '2026-09-01T00:00:00Z',
    };
    const dNew: SearchDocumentRow = {
      ...dOld,
      id: 's2',
      doc_date: '2026-12-19',
      lab_values: [
        { test: 'HbA1c', value: '6.8', unit: '%', ref_range: '4.0-5.6', flag: 'high' },
        { test: 'FBS', value: '98', unit: 'mg/dL', flag: 'normal' },
        { test: 'Vitamin D', value: '19', unit: 'ng/mL', flag: 'low' },
      ],
      created_at: '2026-12-19T00:00:00Z',
      updated_at: '2026-12-19T00:00:00Z',
    };

    expect(computeLabStatusSummary([dOld, dNew])).toEqual({
      normal: 1,
      high: 1,
      low: 1,
      unknown: 0,
      total: 3,
    });

    const monthly = computeMonthlyActivity([dOld, dNew]);
    expect(monthly.map((m) => m.key)).toEqual(['2026-09', '2026-12']);

    const diff = compareTwoLabDocs(dOld, dNew);
    const hba1c = diff.find((r) => r.key === 'hba1c');
    expect(hba1c?.delta).toBe(-0.6);
    expect(hba1c?.direction).toBe('down');
    expect(diff.find((r) => r.key === 'vitamin_d')?.direction).toBe('new');

    const organs = computeOrganCounts([dNew], []);
    expect(organs.find((o) => o.id === 'sugar')?.docCount).toBe(1);
    expect(organs.find((o) => o.id === 'vitamins')?.docCount).toBe(1);
  });
});
