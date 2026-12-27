import type { Member } from './types';

const HONORIFICS = new Set([
  'mr',
  'mrs',
  'ms',
  'miss',
  'dr',
  'prof',
  'sri',
  'shri',
  'smt',
  'kumari',
  'master',
  'baby',
  'late',
]);

/**
 * Strips honorifics, parenthetical age/sex annotations (e.g. "(62Y/M)"), and punctuation.
 */
export function normalizePersonName(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b\d{1,3}\s*(?:y|yr|yrs|years?)?\s*\/\s*(?:m|f|male|female|o)\b/gi, ' ')
    .replace(/\b\d{1,3}\s*(?:y|yr|yrs|years?)\b/gi, ' ')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';

  const tokens = cleaned
    .split(' ')
    .filter((tok) => tok.length > 0 && !HONORIFICS.has(tok));

  return tokens.join(' ');
}

function getTokens(name: string): string[] {
  return normalizePersonName(name)
    .split(' ')
    .filter((t) => t.length >= 2);
}

/**
 * Fuzzy-matches a raw name printed on a lab report/prescription (e.g. "MR. ROHAN SHARMA (62/M)")
 * against family members' full names and aliases. Returns null if ambiguous or no match.
 */
export function matchMemberFromName(rawName: string | null | undefined, members: Member[]): Member | null {
  if (!rawName || members.length === 0) return null;
  const normalizedRaw = normalizePersonName(rawName);
  if (!normalizedRaw) return null;

  // 1. Exact normalized match on full_name or alias
  const exactMatches = members.filter((member) => {
    if (normalizePersonName(member.full_name) === normalizedRaw) return true;
    return (member.aliases ?? []).some((a) => normalizePersonName(a) === normalizedRaw);
  });
  if (exactMatches.length === 1) return exactMatches[0]!;

  // 2. Token-overlap scoring (first name or alias token strongly weighted)
  const rawTokens = new Set(getTokens(rawName));
  if (rawTokens.size === 0) return null;

  let bestMember: Member | null = null;
  let bestScore = 0;
  let tied = false;

  for (const member of members) {
    let memberScore = 0;

    const candidates = [member.full_name, ...(member.aliases ?? [])];
    for (const candidate of candidates) {
      const cTokens = getTokens(candidate);
      if (cTokens.length === 0) continue;

      let hits = 0;
      for (const tok of cTokens) {
        if (rawTokens.has(tok)) hits += 1;
      }

      if (hits > 0) {
        // Weight exact coverage + number of matched tokens
        const score = hits * 10 + (hits / cTokens.length) * 5 + (hits === cTokens.length ? 3 : 0);
        if (score > memberScore) memberScore = score;
      }
    }

    if (memberScore > bestScore) {
      bestScore = memberScore;
      bestMember = member;
      tied = false;
    } else if (memberScore > 0 && memberScore === bestScore) {
      tied = true;
    }
  }

  // Require at least 1 full token match (score >= 12) and an unambiguous winner
  return !tied && bestScore >= 12 ? bestMember : null;
}
