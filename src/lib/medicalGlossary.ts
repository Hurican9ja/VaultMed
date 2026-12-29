/**
 * Local, offline plain-English dictionary for common medical tests and terms.
 * Instant, zero AI quota, and designed to reduce anxiety for non-medical family members.
 */

const GLOSSARY_ENTRIES: Array<{ match: RegExp; explanation: string }> = [
  { match: /\bhba1c\b|glycosylated\s+h/i, explanation: '3-month average blood sugar level' },
  { match: /\bfbs\b|fasting\s+(blood\s+)?sugar|fasting\s+glucose/i, explanation: 'Blood sugar after overnight fasting' },
  { match: /\bppbs\b|post\s*prandial|pp\s*sugar/i, explanation: 'Blood sugar measured 2 hours after eating' },
  { match: /\brbs\b|random\s+(blood\s+)?sugar/i, explanation: 'Blood sugar checked at any time of day' },
  { match: /\bcreatinine\b/i, explanation: 'Checks how well the kidneys are filtering waste' },
  { match: /\begfr\b/i, explanation: 'Estimated kidney filtering speed (higher is better)' },
  { match: /\burea\b|\bbun\b/i, explanation: 'Kidney waste marker measured in blood' },
  { match: /\buric\s+acid\b/i, explanation: 'Waste mineral linked to joint pain or gout' },
  { match: /\btsh\b/i, explanation: 'Main signal hormone that checks thyroid balance' },
  { match: /\b(free\s*)?t3\b|\b(free\s*)?t4\b/i, explanation: 'Thyroid hormone controlling body energy' },
  { match: /\bhemoglobin\b|\bhb\b/i, explanation: 'Oxygen-carrying protein in red blood cells' },
  { match: /\bplatelet/i, explanation: 'Blood cells that help stop bleeding' },
  { match: /\bwbc\b|leucocyte|tlc\b/i, explanation: 'White blood cells that help fight infection' },
  { match: /\bcbc\b/i, explanation: 'Full count of red cells, white cells & platelets' },
  { match: /\besr\b|\bcrp\b/i, explanation: 'Shows swelling or infection inside the body' },
  { match: /\bldl\b/i, explanation: '"Bad" cholesterol that can narrow blood vessels' },
  { match: /\bhdl\b/i, explanation: '"Good" cholesterol that helps protect the heart' },
  { match: /\btriglyceride/i, explanation: 'Type of fat circulating in the blood' },
  { match: /\bcholesterol\b|lipid/i, explanation: 'Measures fats in blood for heart health' },
  { match: /\bvitamin\s*d|25[- ]?oh/i, explanation: 'Key vitamin for strong bones and immunity' },
  { match: /\bvitamin\s*b[- ]?12|\bb12\b/i, explanation: 'Vitamin needed for nerves and energy' },
  { match: /\bsgpt\b|\balt\b/i, explanation: 'Liver enzyme checked for liver health' },
  { match: /\bsgot\b|\bast\b/i, explanation: 'Liver & muscle enzyme checked for liver health' },
  { match: /\bbilirubin\b/i, explanation: 'Yellow pigment that checks liver function' },
  { match: /\balkaline\s+phosphatase|\balp\b/i, explanation: 'Enzyme linked to liver and bone health' },
  { match: /\balbumin\b/i, explanation: 'Important blood protein made by the liver' },
  { match: /\bsodium\b|\bna\+?\b/i, explanation: 'Body salt important for nerves and fluid balance' },
  { match: /\bpotassium\b|\bk\+?\b/i, explanation: 'Mineral important for heart rhythm and muscles' },
  { match: /\bcalcium\b/i, explanation: 'Mineral for strong bones, teeth, and nerves' },
  { match: /\bferritin\b|\biron\b/i, explanation: 'Shows how much iron is stored in your body' },
  { match: /\boct\b/i, explanation: 'Light scan taking cross-section images of the back of the eye' },
  { match: /\biop\b/i, explanation: 'Pressure inside the eye (checked for glaucoma)' },
  { match: /\becg\b|\bekg\b/i, explanation: 'Simple recording of the heart rhythm' },
  { match: /\bbp\b|blood\s+pressure/i, explanation: 'Force of blood pushing against vessel walls' },
  { match: /\bspo2\b|oxygen/i, explanation: 'Percentage of oxygen carried in the blood' },
];

/**
 * Returns a gentle plain-English 1-line explanation for recognized lab tests,
 * or null when no confident match exists.
 */
export function getMedicalTermExplanation(term: string | null | undefined): string | null {
  if (!term) return null;
  const clean = term.trim();
  if (!clean) return null;
  for (const entry of GLOSSARY_ENTRIES) {
    if (entry.match.test(clean)) return entry.explanation;
  }
  return null;
}
