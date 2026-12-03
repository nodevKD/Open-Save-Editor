import React, { useState } from 'react';
import { ExternalLink, Globe, Lock, Search, ShieldCheck, Wrench } from 'lucide-react';
import { formatHexPreview } from '../core/safety';

interface AiResearchViewProps {
  currentFileName: string | null;
  currentFileBytes: Uint8Array | null;
}

interface ResearchSource {
  title: string;
  url: string;
}

export const AiResearchView: React.FC<AiResearchViewProps> = ({
  currentFileName,
  currentFileBytes,
}) => {
  const [aiOptInEnabled, setAiOptInEnabled] = useState(false);
  const [activeTab, setActiveTab] = useState<'search' | 'decode'>('search');

  const [query, setQuery] = useState('');
  const [platform, setPlatform] = useState('All Platforms');
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchAnswer, setSearchAnswer] = useState<string | null>(null);
  const [searchSources, setSearchSources] = useState<ResearchSource[]>([]);

  const [snippet, setSnippet] = useState('');
  const [fileExt, setFileExt] = useState('');
  const [goal, setGoal] = useState('Identify header magic, compression/encryption, and generate a plugin template');
  const [decodeLoading, setDecodeLoading] = useState(false);
  const [decodeError, setDecodeError] = useState<string | null>(null);
  const [decodeResult, setDecodeResult] = useState<string | null>(null);

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSearchError(null);
    setSearchLoading(true);
    try {
      const res = await fetch('/api/ai/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, platform }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSearchError(data.error || 'Research request failed.');
      } else {
        setSearchAnswer(data.answer);
        setSearchSources(Array.isArray(data.sources) ? data.sources : []);
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Network error during research request.');
    } finally {
      setSearchLoading(false);
    }
  };

  const handleAnalyzeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDecodeError(null);
    setDecodeLoading(true);
    try {
      const res = await fetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          snippet,
          fileExtension: fileExt,
          goal,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDecodeError(data.error || 'Analysis request failed.');
      } else {
        setDecodeResult(data.analysis);
      }
    } catch (err) {
      setDecodeError(err instanceof Error ? err.message : 'Network error during analysis request.');
    } finally {
      setDecodeLoading(false);
    }
  };

  const handleInsertRedactedHex = () => {
    if (!currentFileBytes) return;
    const rows = formatHexPreview(currentFileBytes, 128);
    const text = rows.map((r) => `${r.offset}  ${r.hex}  |${r.ascii}|`).join('\n');
    setSnippet(text);
    if (currentFileName) {
      const dot = currentFileName.lastIndexOf('.');
      if (dot >= 0) setFileExt(currentFileName.slice(dot));
    }
  };

  return (
    <section className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
          Optional AI Format Decoder &amp; Save-Tool Research
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          Research documented community save editors, cross-platform converters, and encrypted archive standards, or
          analyze redacted header bytes to scaffold a new Open Save Studio plugin.
        </p>
      </div>

      {!aiOptInEnabled ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-5 w-5 text-blue-600 shrink-0" />
            <div className="space-y-3">
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Offline Privacy Gate — Network AI is Disabled by Default
              </h2>
              <p className="max-w-2xl text-sm leading-relaxed text-slate-600">
                Open Save Studio never uploads save files or runs background network requests. All file parsing,
                AES-GCM decryption, validation, and backups happen strictly in your browser.
              </p>
              <ul className="list-disc space-y-1 pl-5 text-xs text-slate-600">
                <li>
                  If you opt in below, only the search query or redacted header snippet you explicitly submit is sent to
                  the server-side Gemini model.
                </li>
                <li>Full save files are never transmitted automatically.</li>
                <li>You can disable this feature at any time to return to strict offline-only mode.</li>
              </ul>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setAiOptInEnabled(true)}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-blue-600"
                >
                  Enable Optional AI Assistant
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
            <div className="flex items-center gap-2 text-xs font-medium text-emerald-900">
              <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
              <span>Opt-in AI Research enabled. Only text you submit below is sent to the server.</span>
            </div>
            <button
              type="button"
              onClick={() => setAiOptInEnabled(false)}
              className="rounded-md border border-emerald-300 bg-white px-3 py-1 text-xs font-medium text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
            >
              Return to Offline Mode
            </button>
          </div>

          <div className="flex items-center gap-2 border-b border-slate-200">
            <button
              type="button"
              onClick={() => setActiveTab('search')}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap ${
                activeTab === 'search'
                  ? 'border-blue-600 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Globe className="h-4 w-4" />
              Cross-Platform Save Tool Search
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('decode')}
              className={`inline-flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap ${
                activeTab === 'decode'
                  ? 'border-blue-600 text-slate-900'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Wrench className="h-4 w-4" />
              Format Decoder &amp; Plugin Generator
            </button>
          </div>

          {activeTab === 'search' ? (
            <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-6">
              <form onSubmit={handleSearchSubmit} className="space-y-4">
                <div className="grid gap-4 md:grid-cols-4">
                  <div className="md:col-span-3">
                    <label htmlFor="ai-research-query" className="block text-xs font-semibold text-slate-700">
                      Search Save Formats, Community Tools &amp; Cross-Platform Converters
                    </label>
                    <input
                      id="ai-research-query"
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="e.g., Unreal Engine GVAS save format open source parser or Switch to PC save converter tools"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="ai-platform-select" className="block text-xs font-semibold text-slate-700">
                      Platform Scope
                    </label>
                    <select
                      id="ai-platform-select"
                      value={platform}
                      onChange={(e) => setPlatform(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                    >
                      <option>All Platforms</option>
                      <option>PC / Steam</option>
                      <option>Nintendo Switch</option>
                      <option>PlayStation</option>
                      <option>Xbox / UWP</option>
                      <option>Mobile (iOS / Android)</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setQuery('Open-source Unreal GVAS and Unity save format parsers')}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-700 hover:bg-slate-100"
                    >
                      Unreal GVAS &amp; Unity parsers
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuery('Cross-platform Steam to Switch save archive tools')}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-slate-700 hover:bg-slate-100"
                    >
                      PC / Switch converters
                    </button>
                  </div>
                  <button
                    type="submit"
                    disabled={searchLoading || query.trim().length < 3}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Search className="h-3.5 w-3.5" />
                    {searchLoading ? 'Searching Web...' : 'Run Deep Tool Search'}
                  </button>
                </div>
              </form>

              {searchError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                  {searchError}
                </div>
              )}

              {searchAnswer && (
                <div className="space-y-4 border-t border-slate-200 pt-5">
                  <h3 className="font-display text-base font-semibold text-slate-900">Research Findings</h3>
                  <div className="whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-800">
                    {searchAnswer}
                  </div>
                  {searchSources.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold text-slate-700">
                        Cited Web Sources ({searchSources.length})
                      </h4>
                      <ul className="mt-2 space-y-1.5 text-xs">
                        {searchSources.map((src) => (
                          <li key={src.url}>
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-blue-700 hover:underline"
                            >
                              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                              <span>{src.title}</span>
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-6">
              <form onSubmit={handleAnalyzeSubmit} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="ai-decode-snippet" className="text-xs font-semibold text-slate-700">
                    Redacted Header / Hex / Text Structure Snippet
                  </label>
                  {currentFileBytes && (
                    <button
                      type="button"
                      onClick={handleInsertRedactedHex}
                      className="text-xs font-medium text-blue-700 hover:underline"
                    >
                      Insert first 128 bytes of {currentFileName} (hex preview)
                    </button>
                  )}
                </div>
                <textarea
                  id="ai-decode-snippet"
                  rows={7}
                  value={snippet}
                  onChange={(e) => setSnippet(e.target.value)}
                  placeholder="Paste a redacted hex dump (e.g. 00000000  47 56 41 53 ...) or sample header lines here..."
                  className="w-full rounded-lg border border-slate-300 bg-white p-3 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                />

                <div className="grid gap-4 md:grid-cols-3">
                  <div>
                    <label htmlFor="ai-file-ext" className="block text-xs font-semibold text-slate-700">
                      File Extension
                    </label>
                    <input
                      id="ai-file-ext"
                      type="text"
                      value={fileExt}
                      onChange={(e) => setFileExt(e.target.value)}
                      placeholder=".sav / .avvault / .dat"
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                  <div className="md:col-span-2">
                    <label htmlFor="ai-decode-goal" className="block text-xs font-semibold text-slate-700">
                      Analysis Goal
                    </label>
                    <input
                      id="ai-decode-goal"
                      type="text"
                      value={goal}
                      onChange={(e) => setGoal(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={decodeLoading || snippet.trim().length < 4}
                    className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    {decodeLoading ? 'Analyzing Structure...' : 'Analyze Format & Draft Plugin Template'}
                  </button>
                </div>
              </form>

              {decodeError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                  {decodeError}
                </div>
              )}

              {decodeResult && (
                <div className="border-t border-slate-200 pt-5">
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Structure Analysis &amp; Draft Plugin Scaffold
                  </h3>
                  <div className="mt-3 whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-4 font-mono text-xs leading-relaxed text-slate-800">
                    {decodeResult}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
