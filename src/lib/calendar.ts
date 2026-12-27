export interface FollowUpEventInput {
  title: string;
  date: string; // YYYY-MM-DD
  description?: string;
  location?: string;
  uid?: string;
}

function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function addOneDay(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  const y = parts[0] ?? 2026;
  const m = (parts[1] ?? 1) - 1;
  const d = parts[2] ?? 1;
  const next = new Date(Date.UTC(y, m, d + 1));
  const ny = next.getUTCFullYear();
  const nm = String(next.getUTCMonth() + 1).padStart(2, '0');
  const nd = String(next.getUTCDate()).padStart(2, '0');
  return `${ny}${nm}${nd}`;
}

function toCompactDate(isoDate: string): string {
  return isoDate.replace(/-/g, '');
}

/**
 * Generates an RFC 5545 compliant all-day .ics calendar event with a morning reminder.
 */
export function buildFollowUpIcs(input: FollowUpEventInput): string {
  const dtStart = toCompactDate(input.date);
  const dtEnd = addOneDay(input.date);
  const nowStamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const uid = input.uid || `vaultmed-${dtStart}-${Math.random().toString(36).slice(2, 8)}@vaultmed.app`;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//VaultMed//Family Medical Vault//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${nowStamp}`,
    `DTSTART;VALUE=DATE:${dtStart}`,
    `DTEND;VALUE=DATE:${dtEnd}`,
    `SUMMARY:${escapeIcsText(input.title)}`,
  ];

  if (input.description) {
    lines.push(`DESCRIPTION:${escapeIcsText(input.description)}`);
  }
  if (input.location) {
    lines.push(`LOCATION:${escapeIcsText(input.location)}`);
  }

  lines.push(
    'BEGIN:VALARM',
    'TRIGGER:PT9H',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeIcsText(input.title)}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  );

  return lines.join('\r\n');
}

export function downloadFollowUpIcs(input: FollowUpEventInput): void {
  const ics = buildFollowUpIcs(input);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `vaultmed-followup-${input.date}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
