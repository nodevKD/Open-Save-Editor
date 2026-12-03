import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';

const PLUGIN_TEMPLATE_CODE = `import {
  PLUGIN_API_VERSION,
  type SaveFormatPlugin,
} from '../core/types';

export const myFormatPlugin: SaveFormatPlugin = {
  metadata: {
    id: 'my-game-format-v1',
    apiVersion: PLUGIN_API_VERSION,
    name: 'My Game Save Plugin',
    gameTitle: 'Documented Game Title',
    gameVersion: '1.0',
    platform: 'PC / Cross-Platform',
    formatName: 'Documented Format (.sav)',
    extensions: ['.sav'],
    isFictionalSample: false,
    testStatus: 'Template',
    documentationSummary: 'Describe documented headers, encoding, and checksums.',
    limitations: [
      'Must be verified with round-trip tests before marking Verified.',
    ],
  },

  detect(fileName, bytes) {
    // Check documented extension and magic header bytes safely
    return {
      matched: false,
      confidence: 'Unsupported',
      indicators: [],
      reason: 'Implement documented header checks.',
    };
  },

  async parse(fileName, bytes) {
    return { ok: false, error: 'Not implemented yet.' };
  },

  validateField(field, nextValue) {
    return [];
  },

  validateAll(fields) {
    return [];
  },

  async serialize(parsed, updatedFields) {
    return { ok: false, error: 'Not implemented yet.' };
  },

  async verifyIntegrity(bytes) {
    return { valid: false, summary: 'Not implemented yet.', details: [] };
  },
};`;

const DEPENDENCIES_LIST = [
  { name: 'react / react-dom', license: 'MIT', purpose: 'Declarative accessible UI rendering' },
  { name: 'lucide-react', license: 'ISC', purpose: 'Functional interface icons' },
  { name: 'tailwindcss / @tailwindcss/vite', license: 'MIT', purpose: 'Utility-first styling system' },
  { name: 'express', license: 'MIT', purpose: 'Local server & opt-in AI proxy endpoints' },
  { name: '@google/genai', license: 'Apache-2.0', purpose: 'Optional opt-in Gemini Search Grounding & format research' },
  { name: 'vite / tsx / typescript', license: 'MIT / Apache-2.0', purpose: 'Build toolchain & fast Node test execution' },
  { name: 'dotenv', license: 'BSD-2-Clause', purpose: 'Server environment variable loading' },
];

export const DocsView: React.FC = () => {
  const [copied, setCopied] = useState(false);

  const handleCopyTemplate = async () => {
    try {
      await navigator.clipboard.writeText(PLUGIN_TEMPLATE_CODE);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API may be blocked in some contexts
    }
  };

  return (
    <section className="mx-auto max-w-5xl space-y-8 px-4 py-8 sm:px-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
          Documentation, Architecture &amp; Test Guide
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Setup instructions, plugin authoring contract, verified formats, limitations, and reproducible test steps.
        </p>
      </div>

      <article className="space-y-3 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="font-display text-lg font-semibold text-slate-900">
          01. Architecture &amp; Honest Scope
        </h2>
        <p className="text-sm leading-relaxed text-slate-600">
          Open Save Studio separates a <strong>stable local core</strong> (file intake, 10 MB size guards, SHA-256
          backups, undo/redo, edit logs, and staged round-trip verification) from <strong>isolated format plugins</strong>.
          Plugins declare a versioned API (<code className="font-mono text-xs">1.0.0</code>), cannot access the network
          or unrelated files, and can be disabled individually in the Plugins tab.
        </p>
        <p className="text-sm leading-relaxed text-slate-600">
          <strong>Limitations:</strong> Support is added and tested format by format. Open Save Studio does not claim
          compatibility with arbitrary commercial games or undocumented proprietary encryption. Unknown formats remain
          read-only with a safe 256-byte hex preview.
        </p>
      </article>

      <article className="space-y-3 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="font-display text-lg font-semibold text-slate-900">
          02. Sample Format Test Procedure (Fictional Fixtures)
        </h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">
          <li>
            In the <strong>Inspector</strong> tab, click <strong>Aethervale Chronicle (Valid .avsav)</strong>. Confirm
            the header shows High confidence and starts in Read-Only Inspection mode.
          </li>
          <li>
            Click <strong>Confirm &amp; Enable Editing</strong>. Verify an automatic SHA-256 backup appears in{' '}
            <strong>Backups (1)</strong>.
          </li>
          <li>
            Search for <code className="font-mono text-xs">gold</code> and test validation: enter <code className="font-mono text-xs">-5</code>{' '}
            (blocked with plain-language error), then <code className="font-mono text-xs">1500000</code> (non-blocking warning), then{' '}
            <code className="font-mono text-xs">2500</code>. Verify <code className="font-mono text-xs">unknown_telemetry_flag</code> stays locked.
          </li>
          <li>
            Click <strong>Preview &amp; Save Changes</strong>, inspect the before/after diff, click{' '}
            <strong>Run Integrity Check</strong>, and click <strong>Save as New File</strong> to download{' '}
            <code className="font-mono text-xs">aethervale_hero_slot1.edited.avsav</code>.
          </li>
          <li>
            Test encrypted archives by loading <strong>Aethervale Encrypted Vault (.avvault)</strong> and unlocking
            locally with <code className="font-mono text-xs">aethervale-demo-key</code>.
          </li>
          <li>
            Test failure resilience by loading <strong>Malformed / Corrupted Save</strong> and{' '}
            <strong>Unsupported Binary Format</strong>—confirm clear error reporting and zero crashes.
          </li>
        </ol>
      </article>

      <article className="space-y-3 rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-display text-lg font-semibold text-slate-900">
            03. Plugin Author Template (API v1.0.0)
          </h2>
          <button
            type="button"
            onClick={handleCopyTemplate}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied Template' : 'Copy Template'}
          </button>
        </div>
        <p className="text-xs text-slate-600">
          See <code className="font-mono">docs/PLUGIN_AUTHOR_GUIDE.md</code> for complete round-trip and validation guidelines.
        </p>
        <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100">
          <code>{PLUGIN_TEMPLATE_CODE}</code>
        </pre>
      </article>

      <article className="space-y-3 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="font-display text-lg font-semibold text-slate-900">
          04. Setup, Build &amp; Automated Tests
        </h2>
        <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800">
{`npm install          # Install dependencies
npm test             # Run unit, round-trip, backup & malformed-input tests
npm run lint         # TypeScript static typecheck
npm run build        # Production client bundle (dist/)
npm run dev          # Start local studio server on http://localhost:3000`}
        </pre>
      </article>

      <article className="space-y-3 rounded-xl border border-slate-200 bg-white p-6">
        <h2 className="font-display text-lg font-semibold text-slate-900">
          05. Dependencies &amp; Open-Source Licenses
        </h2>
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-2.5">Package</th>
                <th className="px-4 py-2.5">License</th>
                <th className="px-4 py-2.5">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {DEPENDENCIES_LIST.map((dep) => (
                <tr key={dep.name}>
                  <td className="px-4 py-2.5 font-mono font-medium text-slate-900">{dep.name}</td>
                  <td className="px-4 py-2.5 text-slate-700">{dep.license}</td>
                  <td className="px-4 py-2.5 text-slate-600">{dep.purpose}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  );
};
