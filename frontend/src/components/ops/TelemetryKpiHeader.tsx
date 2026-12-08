import { CalendarPlus } from 'lucide-react';
import type { BookingsMetricsDto } from '../../types/api';

interface TelemetryKpiHeaderProps {
  metrics: BookingsMetricsDto;
  onOpenNewBooking: () => void;
}

export function TelemetryKpiHeader({
  metrics,
  onOpenNewBooking,
}: TelemetryKpiHeaderProps) {
  const triageNeedsAttention = metrics.pendingTriageCount > 0;
  const syncNeedsAttention = metrics.syncHealthyPct < 99.5;
  const holdNeedsAttention = metrics.inspectionOrHoldCount > 0;

  return (
    <section className="space-y-3">
      {/* Focused Warehouse Dispatch Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base font-semibold text-zinc-100">
            Warehouse Dispatch &amp; Serialized Fleet Operations
          </h1>
          <p className="text-xs text-zinc-400">
            Amsterdam · Berlin · Brussels hubs — serialized custody, bench QC grading &amp;
            human-approved schedule patches
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenNewBooking}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#D99B52] px-3.5 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-[#E3AA66]"
        >
          <CalendarPlus className="h-3.5 w-3.5" />
          <span>+ New Dispatch</span>
        </button>
      </div>

      {/* Single Divided Operational Metrics Ribbon */}
      <div className="grid grid-cols-1 divide-y divide-white/[0.07] overflow-hidden rounded-xl border border-white/[0.08] bg-[#111317] sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-5 lg:divide-x">
        {/* 1. Active Dispatches */}
        <div className="px-4 py-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-medium uppercase tracking-[0.08em] text-zinc-400">
              Active Dispatches
            </span>
            <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold tabular-nums text-zinc-100">
              {metrics.activeDispatchesCount}
            </span>
            <span className="text-[11px] text-zinc-400">
              reserved → inspection
            </span>
          </div>
        </div>

        {/* 2. Fleet Utilization */}
        <div className="px-4 py-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-medium uppercase tracking-[0.08em] text-zinc-400">
              Fleet Utilization
            </span>
            <span className="font-mono text-[11px] tabular-nums text-zinc-300">
              {metrics.utilizedFleetCount}/{metrics.totalFleetCount} units
            </span>
          </div>
          <div className="mt-1.5 flex items-center gap-3">
            <span className="font-mono text-2xl font-semibold tabular-nums text-zinc-100">
              {metrics.fleetUtilizationPct.toFixed(1)}%
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-[#D99B52] transition-all"
                style={{
                  width: `${Math.min(100, Math.max(0, metrics.fleetUtilizationPct))}%`,
                }}
              />
            </div>
          </div>
        </div>

        {/* 3. Exception Triage */}
        <div className="px-4 py-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-medium uppercase tracking-[0.08em] text-zinc-400">
              Pending Triage
            </span>
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                triageNeedsAttention ? 'bg-[#D99B52]' : 'bg-emerald-400'
              }`}
            />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`font-mono text-2xl font-semibold tabular-nums ${
                triageNeedsAttention ? 'text-[#E7B574]' : 'text-zinc-100'
              }`}
            >
              {metrics.pendingTriageCount}
            </span>
            <span className="text-[11px] text-zinc-400">
              {triageNeedsAttention ? 'awaiting operator lock' : 'queue clear'}
            </span>
          </div>
        </div>

        {/* 4. Bench QC / Maintenance Hold */}
        <div className="px-4 py-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-medium uppercase tracking-[0.08em] text-zinc-400">
              QC / Maintenance Hold
            </span>
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                holdNeedsAttention ? 'bg-rose-400' : 'bg-emerald-400'
              }`}
            />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold tabular-nums text-zinc-100">
              {metrics.inspectionOrHoldCount}
            </span>
            <span className="text-[11px] text-zinc-400">
              bench &amp; hold bay
            </span>
          </div>
        </div>

        {/* 5. CRM & ERP Sync Health */}
        <div className="px-4 py-3.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-medium uppercase tracking-[0.08em] text-zinc-400">
              CRM / ERP Sync Rate
            </span>
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                syncNeedsAttention ? 'bg-[#D99B52]' : 'bg-emerald-400'
              }`}
            />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`font-mono text-2xl font-semibold tabular-nums ${
                syncNeedsAttention ? 'text-[#E7B574]' : 'text-zinc-100'
              }`}
            >
              {metrics.syncHealthyPct.toFixed(1)}%
            </span>
            <span className="text-[11px] text-zinc-400">
              HubSpot &amp; billing
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
