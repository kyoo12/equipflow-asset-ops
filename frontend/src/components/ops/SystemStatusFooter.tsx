import { useState } from 'react';
import { ChevronUp, Pause, RefreshCw } from 'lucide-react';
import type { HealthResponseDto } from '../../types/api';
import { formatDateTimeUtc } from '../../utils/format';

interface SystemStatusFooterProps {
  health: HealthResponseDto | null;
  healthError: string | null;
  livePolling: boolean;
  isRefreshing: boolean;
  onTogglePolling: () => void;
  onManualRefresh: () => void;
}

export function SystemStatusFooter({
  health,
  healthError,
  livePolling,
  isRefreshing,
  onTogglePolling,
  onManualRefresh,
}: SystemStatusFooterProps) {
  const [popoverPinned, setPopoverPinned] = useState(false);
  const [popoverHover, setPopoverHover] = useState(false);

  const mysqlOk = health?.mysql ?? false;
  const redisOk = health?.redis ?? false;
  const workers = health?.celeryWorkers ?? 0;
  const parserMode = health?.aiParserMode ?? 'deterministic-rule-parser';
  const nominal = !healthError && health?.status === 'ok' && mysqlOk && redisOk && workers >= 1;
  const engineLabel = parserMode === 'gemini-structured' ? 'Gemini-LLM' : 'Rule-NLP';
  const showPopover = popoverPinned || popoverHover;

  return (
    <footer
      aria-label="System Infrastructure Status Bar"
      className="no-print print-hide-when-manifest fixed inset-x-0 bottom-0 z-30 h-7 border-t border-white/[0.08] bg-[#0D0F13]/95 backdrop-blur-md"
    >
      <div className="relative mx-auto flex h-full max-w-[1600px] items-center justify-between gap-2 px-3 font-mono text-[11px] text-zinc-300 sm:gap-4 sm:px-6">
        <div
          className="flex items-center gap-3 whitespace-nowrap"
          onMouseEnter={() => setPopoverHover(true)}
          onMouseLeave={() => setPopoverHover(false)}
        >
          <button
            type="button"
            onClick={() => setPopoverPinned((prev) => !prev)}
            aria-expanded={showPopover}
            className="inline-flex shrink-0 items-center gap-1.5 text-zinc-200 transition-colors hover:text-white"
          >
            <span className={`h-1.5 w-1.5 rounded-full ${nominal ? 'bg-emerald-400' : healthError ? 'bg-rose-400' : 'bg-[#D99B52]'}`} />
            <span className="font-medium">{nominal ? 'Systems Nominal' : healthError ? 'Telemetry Degraded' : 'Checking Stack'}</span>
            <ChevronUp className={`h-3 w-3 text-zinc-400 transition-transform ${showPopover ? 'rotate-180 text-[#D99B52]' : ''}`} />
          </button>

          <span className="hidden text-white/15 sm:inline">|</span>
          <span className="hidden tabular-nums text-zinc-300 sm:inline">
            Worker Pool: <span className={workers >= 1 ? 'text-zinc-100' : 'text-[#E7B574]'}>{workers >= 1 ? `Active (${workers})` : 'Standby (0)'}</span>
          </span>
          <span className="hidden text-white/15 sm:inline">|</span>
          <span className="hidden text-zinc-300 sm:inline">Triage Engine: <span className="text-zinc-100">{engineLabel}</span></span>

          {showPopover && (
            <div
              role="region"
              aria-label="Infrastructure Health Diagnostics"
              className="fixed bottom-8 left-2 right-2 z-40 rounded-xl border border-white/[0.10] bg-[#14171D] p-3.5 text-xs shadow-2xl sm:left-6 sm:right-auto sm:w-96"
            >
              <div className="flex items-center justify-between border-b border-white/[0.07] pb-2">
                <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-zinc-300">Stack Diagnostics (/api/v1/health)</span>
                <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] ${nominal ? 'border-white/[0.08] bg-zinc-900 text-zinc-200' : 'border-rose-500/40 bg-rose-500/15 text-rose-200'}`}>
                  <span className={`h-1.5 w-1.5 rounded-full ${nominal ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                  {nominal ? 'OK' : 'DEGRADED'}
                </span>
              </div>

              <div className="mt-2.5 space-y-1.5 text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">MySQL 8.0 (InnoDB)</span>
                  <span className="inline-flex items-center gap-1.5 text-zinc-200">
                    <span className={`h-1.5 w-1.5 rounded-full ${mysqlOk ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                    {mysqlOk ? 'CONNECTED' : 'DOWN'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Redis 7 Broker</span>
                  <span className="inline-flex items-center gap-1.5 text-zinc-200">
                    <span className={`h-1.5 w-1.5 rounded-full ${redisOk ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                    {redisOk ? 'CONNECTED' : 'DOWN'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-zinc-400">Celery 5 Worker Pool</span>
                  <span className="tabular-nums text-zinc-200">{workers} online</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-zinc-400">Triage Parser Mode</span>
                  <span className="text-zinc-200">{parserMode}</span>
                </div>
                <div className="flex items-center justify-between border-t border-white/[0.07] pt-1.5">
                  <span className="text-zinc-400">Heartbeat</span>
                  <span className="tabular-nums text-zinc-300">{formatDateTimeUtc(health?.timestamp ?? null)}</span>
                </div>
              </div>

              {healthError && (
                <div className="mt-2 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-[10px] text-rose-200">{healthError}</div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 whitespace-nowrap sm:gap-3">
          <button type="button" onClick={onTogglePolling} className="inline-flex items-center gap-1.5 text-zinc-300 transition-colors hover:text-zinc-100">
            {livePolling ? <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> : <Pause className="h-3 w-3 text-zinc-400" />}
            <span className="tabular-nums"><span className="hidden sm:inline">3s </span>{livePolling ? 'Sync: Live' : 'Sync: Paused'}</span>
          </button>
          <span className="text-white/15">|</span>
          <button
            type="button"
            onClick={onManualRefresh}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1 text-zinc-300 transition-colors hover:text-zinc-100 disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${isRefreshing ? 'animate-spin text-[#D99B52]' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>
    </footer>
  );
}
