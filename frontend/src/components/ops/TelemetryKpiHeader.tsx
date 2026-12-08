import {
  Activity,
  Bot,
  CalendarPlus,
  Database,
  Layers,
  PauseCircle,
  RefreshCw,
  Server,
  Wrench,
} from 'lucide-react';
import type { BookingsMetricsDto, HealthResponseDto } from '../../types/api';

interface TelemetryKpiHeaderProps {
  health: HealthResponseDto | null;
  healthError: string | null;
  metrics: BookingsMetricsDto;
  livePolling: boolean;
  onTogglePolling: () => void;
  onManualRefresh: () => void;
  isRefreshing: boolean;
  onOpenNewBooking: () => void;
}

export function TelemetryKpiHeader({
  health,
  healthError,
  metrics,
  livePolling,
  onTogglePolling,
  onManualRefresh,
  isRefreshing,
  onOpenNewBooking,
}: TelemetryKpiHeaderProps) {
  const mysqlOk = health?.mysql ?? false;
  const redisOk = health?.redis ?? false;
  const workers = health?.celeryWorkers ?? 0;
  const parserMode = health?.aiParserMode ?? 'deterministic-rule-parser';

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/90 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-medium uppercase tracking-wider text-zinc-500">
            Stack Telemetry
          </span>

          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs ${
              mysqlOk
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            <span>MySQL 8.0</span>
            <span className="font-semibold">{mysqlOk ? 'OK' : 'DOWN'}</span>
          </span>

          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs ${
              redisOk
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
            }`}
          >
            <Server className="h-3.5 w-3.5" />
            <span>Redis 7</span>
            <span className="font-semibold">{redisOk ? 'OK' : 'DOWN'}</span>
          </span>

          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs tabular-nums ${
              workers >= 1
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span>Celery Workers:</span>
            <span className="font-semibold">{workers}</span>
          </span>

          <span className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800/80 px-2.5 py-1 font-mono text-xs text-zinc-200">
            <Bot className="h-3.5 w-3.5 text-amber-400" />
            <span>AI Parser:</span>
            <span className="text-amber-300">{parserMode}</span>
          </span>

          {healthError && (
            <span className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-xs text-rose-300">
              {healthError}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onTogglePolling}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              livePolling
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20'
                : 'border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            {livePolling ? (
              <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
            ) : (
              <PauseCircle className="h-3.5 w-3.5 text-zinc-400" />
            )}
            <span className="font-mono tabular-nums">
              {livePolling ? 'Live 3s Poll: ON' : 'Live 3s Poll: PAUSED'}
            </span>
          </button>

          <button
            type="button"
            onClick={onManualRefresh}
            disabled={isRefreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-700 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={onOpenNewBooking}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-amber-400"
          >
            <CalendarPlus className="h-3.5 w-3.5" />
            <span>+ New Booking</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
            <span>Active Bookings</span>
            <Layers className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-zinc-100">
            {metrics.activeDispatchesCount}
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">
            Reserved through inspection stages
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
            <span>Fleet Utilization</span>
            <Activity className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold tabular-nums text-zinc-100">
              {metrics.fleetUtilizationPct.toFixed(1)}%
            </span>
            <span className="font-mono text-xs tabular-nums text-zinc-400">
              {metrics.utilizedFleetCount}/{metrics.totalFleetCount} units
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{ width: `${Math.min(100, Math.max(0, metrics.fleetUtilizationPct))}%` }}
            />
          </div>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
            <span>Pending Triage</span>
            <Bot className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-amber-300">
            {metrics.pendingTriageCount}
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">
            Queued or awaiting dispatcher approval
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
            <span>Inspection / Hold</span>
            <Wrench className="h-4 w-4 text-orange-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-zinc-100">
            {metrics.inspectionOrHoldCount}
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">
            Units in QC bench or maintenance hold
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
          <div className="flex items-center justify-between text-xs font-medium text-zinc-400">
            <span>Sync Health</span>
            <RefreshCw className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-emerald-300">
            {metrics.syncHealthyPct.toFixed(1)}%
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">
            HubSpot, ERP &amp; Dispatch log rate
          </p>
        </div>
      </div>
    </section>
  );
}
