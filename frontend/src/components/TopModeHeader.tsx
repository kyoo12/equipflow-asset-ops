import { Boxes, Building2, RotateCcw, ShieldCheck } from 'lucide-react';
import { IS_DEMO_SANDBOX } from '../api/client';

export type AppSurfaceMode = 'ops' | 'portal';

interface TopModeHeaderProps {
  mode: AppSurfaceMode;
  onModeChange: (mode: AppSurfaceMode) => void;
  pendingTriageCount: number;
  onResetDemoData?: () => void;
}

export function TopModeHeader({
  mode,
  onModeChange,
  pendingTriageCount,
  onResetDemoData,
}: TopModeHeaderProps) {
  const isPortal = mode === 'portal';

  return (
    <header
      className={`no-print print-hide-when-manifest sm:sticky sm:top-0 z-30 border-b backdrop-blur-md transition-colors ${
        isPortal
          ? 'border-[#E2E0D8] bg-[#FAF9F6]/95 text-[#141413]'
          : 'border-white/[0.07] bg-[#0B0C0E]/95 text-zinc-100'
      }`}
    >
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-8 w-8 items-center justify-center rounded-lg border ${
              isPortal
                ? 'border-[#D5D2C8] bg-[#EAE8E1] text-[#141413]'
                : 'border-[#D99B52]/35 bg-[#17191E] text-[#D99B52]'
            }`}
          >
            <Boxes className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span
                className={`text-sm font-semibold tracking-tight ${
                  isPortal ? 'text-[#141413]' : 'text-zinc-100'
                }`}
              >
                EquipFlow
              </span>
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] ${
                  isPortal
                    ? 'border-[#D5D2C8] bg-[#EAE8E1] text-[#45433E]'
                    : 'border-white/[0.08] bg-[#14171D] text-zinc-300'
                }`}
              >
                {isPortal ? 'EU-STUDIO B2B' : 'EU-DISPATCH OPS'}
              </span>
            </div>
            <p
              className={`text-[11px] ${
                isPortal ? 'text-[#57554F]' : 'text-zinc-400'
              }`}
            >
              {isPortal
                ? 'European Studio Equipment Reservations, Folios & Schedule Amendments'
                : 'Serialized Physical-Asset Operations, Warehouse QC & Exception Control'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {IS_DEMO_SANDBOX && onResetDemoData && (
            <button
              type="button"
              onClick={onResetDemoData}
              data-testid="reset-demo-sandbox"
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] font-medium transition-colors ${
                isPortal
                  ? 'border-[#D5D2C8] bg-[#FAF9F6] text-[#141413] hover:bg-[#EAE8E1]'
                  : 'border-[#D99B52]/35 bg-[#14171D] text-zinc-200 hover:border-[#D99B52]/65 hover:bg-[#1A1E26]'
              }`}
            >
              <RotateCcw
                className={`h-3 w-3 ${isPortal ? 'text-[#8A5314]' : 'text-[#D99B52]'}`}
              />
              <span>Interactive Demo · Reset Data</span>
            </button>
          )}

          <nav
            aria-label="Workspace Mode Switcher"
            className={`flex items-center gap-1 rounded-lg border p-1 ${
              isPortal
                ? 'border-[#DCD9CF] bg-[#EAE8E1]'
                : 'border-white/[0.08] bg-[#111317]'
            }`}
          >
            <button
              type="button"
              onClick={() => onModeChange('ops')}
              className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === 'ops'
                  ? 'bg-[#1A1D24] text-zinc-100 shadow-sm ring-1 ring-white/[0.10]'
                  : 'text-[#4A4843] hover:text-[#141413]'
              }`}
            >
              <ShieldCheck
                className={`h-3.5 w-3.5 ${
                  mode === 'ops' ? 'text-[#D99B52]' : 'text-[#57554F]'
                }`}
              />
              <span>Ops Control Room</span>
              {pendingTriageCount > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                    mode === 'ops'
                      ? 'bg-[#D99B52]/20 text-[#F3D2A2]'
                      : 'bg-[#141413] text-[#FAF9F6]'
                  }`}
                >
                  {pendingTriageCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onModeChange('portal')}
              className={`flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                mode === 'portal'
                  ? 'bg-white text-[#141413] shadow-sm ring-1 ring-[#D5D2C8]'
                  : 'text-zinc-300 hover:text-zinc-100'
              }`}
            >
              <Building2
                className={`h-3.5 w-3.5 ${
                  mode === 'portal' ? 'text-[#8A5314]' : 'text-zinc-400'
                }`}
              />
              <span>Client Self-Service Portal</span>
            </button>
          </nav>
        </div>
      </div>
    </header>
  );
}
