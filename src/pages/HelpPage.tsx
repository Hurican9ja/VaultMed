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
    steps: [
      'Tap Add Report (+ button at bottom on phone, or top-left on computer).',
      'Tap Take Photo or Choose Files to pick your PDF or photo.',
      'Choose who the report is for and tap Save Report.',
    ],
  },
  {
    title: 'Add a Medicine & Pick Times',
    icon: Pill,
    steps: [
      'Open Meds / Medicines and tap + Add Medicine.',
      'Take a photo of the pack or type the Medicine Name.',
      'Tap Morning, Afternoon, or Night yourself — VaultMed never guesses timing.',
    ],
  },
  {
    title: 'Find Any Old Report Quickly',
    icon: Search,
    steps: [
      'Go to Home and type simple words like "Papa sugar" or "eye drops".',
      'Tap a family member pill below the search bar to see only their reports.',
      'Tap the small arrow (↗) on a name to open their full Health Card.',
    ],
  },
  {
    title: 'Send a Report to a Doctor on WhatsApp',
    icon: Share2,
    steps: [
      'Open any report (or tap Share on its card).',
      'Tap Send via WhatsApp / Email / Apps — or tap Copy Temporary Link.',
      'Temporary links stop working automatically after the time you pick.',
    ],
  },
  {
    title: 'Save a Report for Offline Hospital Visits',
    icon: WifiOff,
    steps: [
      'Open an important report while you have internet.',
      'Tap Offline at the top — it changes to Saved Offline.',
      'You can now open that PDF or photo even with zero signal.',
    ],
  },
  {
    title: 'Recover Something Deleted by Mistake',
    icon: Trash2,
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
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
          <HelpCircle className="w-5 h-5" aria-hidden="true" />
        </div>
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Help &amp; Simple Guide</h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Short, easy steps for using VaultMed on your phone or computer.
          </p>
        </div>
      </div>

      {/* Quick Comfort Card */}
      <section className="bg-white rounded-2xl border border-teal-200 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
            <Type className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Text looking too small?</h2>
            <p className="text-xs text-slate-500">
              Make everything easier to read on this phone or computer.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={toggleTextSize}
          className="min-h-11 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold cursor-pointer"
        >
          {textSize === 'large' ? 'Switch to Normal Text' : 'Turn On Large Text (A+)'}
        </button>
      </section>

      {/* 6 How-To Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {GUIDE_CARDS.map(({ title, icon: Icon, steps }) => (
          <section
            key={title}
            className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
                <Icon className="w-4 h-4" aria-hidden="true" />
              </div>
              <h2 className="text-sm font-semibold text-slate-900 leading-snug">{title}</h2>
            </div>
            <ol className="space-y-1.5 text-xs sm:text-sm text-slate-700 list-decimal list-inside leading-relaxed">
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
