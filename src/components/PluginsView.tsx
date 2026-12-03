import React from 'react';
import { CheckCircle2, Lock, Power, ShieldAlert } from 'lucide-react';
import type { SaveFormatPlugin } from '../core/types';

interface PluginsViewProps {
  plugins: SaveFormatPlugin[];
  disabledPluginIds: Set<string>;
  onTogglePlugin: (pluginId: string) => void;
  onOpenDocs: () => void;
}

export const PluginsView: React.FC<PluginsViewProps> = ({
  plugins,
  disabledPluginIds,
  onTogglePlugin,
  onOpenDocs,
}) => {
  return (
    <section className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Format Plugins &amp; Verified Compatibility
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Open Save Studio uses isolated, versioned format plugins. Every game, version, platform, and save format
            must be explicitly added and tested—unknown files are always labeled unsupported.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenDocs}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 whitespace-nowrap"
        >
          View Plugin Author Guide
        </button>
      </div>

      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="mt-0.5 h-4 w-4 text-amber-700 shrink-0" />
          <div>
            <p className="font-semibold">Explicit Scope &amp; Limitations</p>
            <p className="mt-1 text-xs leading-relaxed text-amber-900">
              No save editor can safely modify arbitrary undocumented binary files without format-specific schemas.
              Only the verified sample plugins listed below are bundled in this baseline release. Commercial games and
              console engines require dedicated, tested plugins authored against documented specifications.
            </p>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
            <tr>
              <th className="px-5 py-3">Plugin &amp; Format</th>
              <th className="px-5 py-3">Game / Version</th>
              <th className="px-5 py-3">Platform</th>
              <th className="px-5 py-3">Extensions</th>
              <th className="px-5 py-3">Test Status</th>
              <th className="px-5 py-3 text-right">State</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {plugins.map((plugin) => {
              const { metadata } = plugin;
              const isDisabled = disabledPluginIds.has(metadata.id);
              return (
                <tr key={metadata.id} className={isDisabled ? 'bg-slate-50/70 opacity-75' : ''}>
                  <td className="px-5 py-4 align-top">
                    <div className="flex items-center gap-2 font-semibold text-slate-900">
                      <span>{metadata.name}</span>
                      {metadata.isEncryptedArchive && (
                        <Lock className="h-3.5 w-3.5 text-slate-500" aria-label="Encrypted archive support" />
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">{metadata.formatName}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      Plugin API v{metadata.apiVersion} · ID: <span className="font-mono">{metadata.id}</span>
                    </p>
                  </td>
                  <td className="px-5 py-4 align-top text-xs text-slate-700">
                    <p className="font-medium text-slate-900">{metadata.gameTitle}</p>
                    <p className="mt-0.5 text-slate-600">Version {metadata.gameVersion}</p>
                  </td>
                  <td className="px-5 py-4 align-top text-xs text-slate-700">{metadata.platform}</td>
                  <td className="px-5 py-4 align-top font-mono text-xs text-slate-700">
                    {metadata.extensions.join(', ')}
                  </td>
                  <td className="px-5 py-4 align-top text-xs">
                    <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {metadata.testStatus}
                    </span>
                  </td>
                  <td className="px-5 py-4 align-top text-right">
                    <button
                      type="button"
                      onClick={() => onTogglePlugin(metadata.id)}
                      aria-pressed={!isDisabled}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                        isDisabled
                          ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                          : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                      }`}
                    >
                      <Power className="h-3.5 w-3.5" />
                      {isDisabled ? 'Disabled (Enable)' : 'Enabled (Disable)'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        {plugins.map((plugin) => (
          <div key={plugin.metadata.id} className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-display text-base font-semibold text-slate-900">
              {plugin.metadata.name} Details
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
              {plugin.metadata.documentationSummary}
            </p>
            <h3 className="mt-4 text-xs font-semibold text-slate-800">Documented Limitations</h3>
            <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-slate-600">
              {plugin.metadata.limitations.map((lim, i) => (
                <li key={i}>{lim}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
};
