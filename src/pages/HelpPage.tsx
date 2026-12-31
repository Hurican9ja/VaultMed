import { useState } from 'react';
import {
  Camera,
  HelpCircle,
  MessageCircle,
  Pill,
  Search,
  Share2,
  Trash2,
  Type,
  WifiOff,
} from 'lucide-react';
import { buildWhatsAppHelpUrl } from '../lib/accessRequests';
import { getSavedTextSize, setTextSize, type TextSizeMode } from '../lib/theme';

const GUIDE_CARDS = [
  {
    title: 'Save a Lab Report or Prescription',
    icon: Camera,
    iconBox: 'bg-[var(--vm-sky-bg)] border-[var(--vm-sky-border)] text-[var(--vm-sky-fg)]',
    steps: [
      'Tap Add Report (+ button at bottom on phone, or top-left on computer).',
      'Tap Take Photo or Choose Files to pick your PDF or photo.',
      'Choose who the report is for and tap Save Report.',
    ],
  },
  {
    title: 'Add a Medicine & Pick Times',
    icon: Pill,
    iconBox: 'bg-[var(--vm-emerald-bg)] border-[var(--vm-emerald-border)] text-[var(--vm-emerald-fg)]',
    steps: [
      'Open Meds / Medicines and tap + Add Medicine.',
      'Take a photo of the pack or type the Medicine Name.',
      'Tap Morning, Afternoon, or Night yourself — VaultMed never guesses timing.',
    ],
  },
  {
    title: 'Find Any Old Report Quickly',
    icon: Search,
    iconBox: 'bg-[var(--vm-accent-soft)] border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)]',
    steps: [
      'Go to Home and type simple words like "Papa sugar" or "eye drops".',
      'Tap any colorful Category or Family card to filter in 1 tap.',
      'Switch between Cards and Gallery views whenever you like.',
    ],
  },
  {
    title: 'Send a Report to a Doctor on WhatsApp',
    icon: Share2,
    iconBox: 'bg-[var(--vm-amber-bg)] border-[var(--vm-amber-border)] text-[var(--vm-amber-fg)]',
    steps: [
      'Open any report (or tap Share on its card).',
      'Tap Send via WhatsApp / Email / Apps — or tap Copy Temporary Link.',
      'Temporary links stop working automatically after the time you pick.',
    ],
  },
  {
    title: 'Save a Report for Offline Hospital Visits',
    icon: WifiOff,
    iconBox: 'bg-[var(--vm-rose-bg)] border-[var(--vm-rose-border)] text-[var(--vm-rose-fg)]',
    steps: [
      'Open an important report while you have internet.',
      'Tap Offline at the top — it changes to Saved Offline.',
      'You can now open that PDF or photo even with zero signal.',
    ],
  },
  {
    title: 'Recover Something Deleted by Mistake',
    icon: Trash2,
    iconBox: 'bg-[var(--vm-subtle)] border-[var(--vm-border-strong)] text-[var(--vm-text-secondary)]',
    steps: [
      'When you delete a report or medicine, it goes to Recently Deleted for 30 days.',
      'Open Settings → Storage & Backups → Recently Deleted (or the sidebar link on computer).',
      'Tap Restore to bring it right back.',
    ],
  },
];

export function HelpPage() {
  const [textSize, setTextSizeState] = useState<TextSizeMode>(() => getSavedTextSize());

  const toggleTextSize = () => {
    const next: TextSizeMode = textSize === 'large' ? 'standard' : 'large';
    setTextSize(next);
    setTextSizeState(next);
  };

  return (
    <div className="space-y-5">
      <header className="rounded-3xl border border-[var(--vm-accent-border)] bg-[var(--vm-accent-soft)] p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4 shadow-[var(--vm-card-shadow)]">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-[var(--vm-surface)] border border-[var(--vm-accent-border)] text-[var(--vm-accent-fg)] flex items-center justify-center shrink-0 shadow-xs">
            <HelpCircle className="w-6 h-6" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--vm-text)] leading-tight">
              Help &amp; Simple Guide
            </h1>
            <p className="text-xs sm:text-sm text-[var(--vm-text-secondary)] mt-0.5">
              Short, easy steps for using VaultMed on your phone or computer.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={toggleTextSize}
          className="min-h-11 px-4 rounded-xl bg-[var(--vm-accent)] hover:bg-[var(--vm-accent-hover)] text-[var(--vm-on-accent)] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer shadow-xs whitespace-nowrap"
        >
          <Type className="w-4 h-4 shrink-0" aria-hidden="true" />
          {textSize === 'large' ? 'Normal Text' : 'Large Text (A+)'}
        </button>
      </header>

      {/* 6 How-To Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {GUIDE_CARDS.map(({ title, icon: Icon, iconBox, steps }) => (
          <section
            key={title}
            className="bg-[var(--vm-surface)] rounded-2xl border border-[var(--vm-border)] shadow-[var(--vm-card-shadow)] p-5 space-y-3"
          >
            <div className="flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${iconBox}`}>
                <Icon className="w-5 h-5" aria-hidden="true" />
              </div>
              <h2 className="text-sm sm:text-base font-semibold text-[var(--vm-text)] leading-snug">{title}</h2>
            </div>
            <ol className="space-y-2 text-xs sm:text-sm text-[var(--vm-text-secondary)] list-decimal list-inside leading-relaxed">
              {steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </section>
        ))}
      </div>

      {/* Common Problems & Fixes */}
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">Common Problems &amp; Fixes</h2>
        <div className="divide-y divide-slate-100">
          <details className="py-2.5 group">
            <summary className="cursor-pointer text-sm font-medium text-slate-800">
              A photo or PDF won&apos;t upload
            </summary>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              Check that you have Wi-Fi or mobile data, and that the file is smaller than 15 MB.
              If a PDF is very large, take clear photos of each page instead.
            </p>
          </details>
          <details className="py-2.5 group">
            <summary className="cursor-pointer text-sm font-medium text-slate-800">
              I can&apos;t scroll all pages of a PDF on my phone
            </summary>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              On iPhone and some Android phones, tap the <strong>Open</strong> button right above
              the PDF viewer. It opens cleanly in full-screen so you can zoom and scroll every page.
            </p>
          </details>
          <details className="py-2.5 group">
            <summary className="cursor-pointer text-sm font-medium text-slate-800">
              A new family member can&apos;t sign in
            </summary>
            <p className="mt-2 text-xs text-slate-600 leading-relaxed">
              Ask them to tap <strong>Continue with Google</strong> on the login screen and then tap{' '}
              <strong>Request Access</strong>. The family admin will see a waiting banner on Home
              and in <strong>Settings → Spaces &amp; Family → Members</strong> to approve them in one tap.
            </p>
          </details>
        </div>
      </section>

      {/* Ask Family Admin */}
      <section className="bg-slate-100/70 rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Still stuck?</h2>
          <p className="text-xs text-slate-600">
            Send a quick message to the family admin on WhatsApp and they can help you.
          </p>
        </div>
        <a
          href={buildWhatsAppHelpUrl()}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-11 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2"
        >
          <MessageCircle className="w-4 h-4" aria-hidden="true" />
          Message Admin on WhatsApp
        </a>
      </section>
    </div>
  );
}
