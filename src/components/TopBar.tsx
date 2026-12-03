import React from 'react';

export type AppView = 'inspector' | 'plugins' | 'ai' | 'docs';

interface TopBarProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  onOpenFilePicker: () => void;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'inspector', label: 'Inspector' },
  { id: 'plugins', label: 'Plugins' },
  { id: 'ai', label: 'AI Research' },
  { id: 'docs', label: 'Docs' },
];

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  onNavigate,
  onOpenFilePicker,
}) => {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 md:gap-8">
        <button
          type="button"
          onClick={() => onNavigate('inspector')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          Open Save Studio
        </button>

        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-6 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`border-b-2 py-1 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                  isActive
                    ? 'border-blue-600 text-slate-900 font-semibold'
                    : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={onOpenFilePicker}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            Open Save File
          </button>
        </div>
      </div>

      <nav
        aria-label="Mobile primary navigation"
        className="flex md:hidden items-center justify-around border-t border-slate-100 px-2 py-1.5 text-xs font-medium"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`border-b-2 px-2 py-1 whitespace-nowrap shrink-0 transition-colors ${
                isActive
                  ? 'border-blue-600 text-slate-900 font-semibold'
                  : 'border-transparent text-slate-600'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
};
