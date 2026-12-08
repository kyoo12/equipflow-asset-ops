import { Building2, Cpu, ShieldCheck } from 'lucide-react';

export type AppSurfaceMode = 'ops' | 'portal';

interface TopModeHeaderProps {
  mode: AppSurfaceMode;
  onModeChange: (mode: AppSurfaceMode) => void;
  pendingTriageCount: number;
}

export function TopModeHeader({
  mode,
  onModeChange,
  pendingTriageCount,
}: TopModeHeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-zinc-800 bg-zinc-950/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400">
            <Cpu className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-base font-semibold tracking-tight text-zinc-100">
                EquipFlow
              </span>
              <span className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                EU-OPS v1
              </span>
            </div>
            <p className="text-xs text-zinc-400">
              Serialized Fleet Dispatch, CRM/ERP Sync &amp; AI Triage
            </p>
          </div>
        </div>

        <nav
          aria-label="Workspace Mode Switcher"
          className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 p-1"
        >
          <button
            type="button"
            onClick={() => onModeChange('ops')}
            className={`flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
              mode === 'ops'
                ? 'bg-zinc-800 text-zinc-100 shadow-sm ring-1 ring-zinc-700'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
            <span>Ops Control Room</span>
            {pendingTriageCount > 0 && (
              <span className="rounded-full bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-amber-300">
                {pendingTriageCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onModeChange('portal')}
            className={`flex items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors ${
              mode === 'portal'
                ? 'bg-zinc-800 text-zinc-100 shadow-sm ring-1 ring-zinc-700'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Building2 className="h-3.5 w-3.5 text-sky-400" />
            <span>Client Self-Service Portal</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
