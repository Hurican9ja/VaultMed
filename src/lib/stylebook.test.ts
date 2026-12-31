import { describe, expect, it } from 'vitest';

const LOCKED_UI_SOURCES = import.meta.glob<string>(
  [
    '../components/ui/*.tsx',
    '../components/DocumentCard.tsx',
    '../components/HomeBentoHub.tsx',
    '../components/VisualReportTile.tsx',
  ],
  { query: '?raw', import: 'default', eager: true },
);

const GLYPH_GUARD_SOURCES = import.meta.glob<string>(
  [
    '../components/DocumentCard.tsx',
    '../pages/DocumentDetailPage.tsx',
    '../pages/MemberDetailPage.tsx',
    '../pages/VisitModePage.tsx',
  ],
  { query: '?raw', import: 'default', eager: true },
);

describe('STYLEBOOK.md visual drift guards', () => {
  it('loads all locked UI files for inspection', () => {
    expect(Object.keys(LOCKED_UI_SOURCES).length).toBeGreaterThanOrEqual(6);
    expect(Object.keys(GLYPH_GUARD_SOURCES).length).toBe(4);
  });

  it('keeps locked UI primitives and DocumentCard free of sub-12px micro-text and transition-all', () => {
    for (const [rel, content] of Object.entries(LOCKED_UI_SOURCES)) {
      expect(content, `${rel} must not use text-[10px]`).not.toMatch(/\btext-\[10px\]/);
      expect(content, `${rel} must not use text-[11px]`).not.toMatch(/\btext-\[11px\]/);
      expect(content, `${rel} must not use transition-all`).not.toMatch(/\btransition-all\b/);
    }
  });

  it('uses Lucide outline icons instead of raw checkmark/arrow glyphs for lab flags', () => {
    for (const [rel, content] of Object.entries(GLYPH_GUARD_SOURCES)) {
      expect(content, `${rel} must not contain raw checkmark glyph`).not.toContain('✓');
      expect(content, `${rel} must not contain raw up arrow glyph`).not.toContain('↑');
      expect(content, `${rel} must not contain raw down arrow glyph`).not.toContain('↓');
    }
  });
});
