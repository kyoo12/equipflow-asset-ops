import { Fragment, useMemo, useState } from 'react';
import { AlertTriangle, CalendarRange, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import type { AssetCategory, AssetDto, BookingStatus, BookingSummaryDto, TriageRequestDto } from '../../types/api';
import {
  addDaysIsoDate,
  ASSET_CATEGORY_LABELS,
  ASSET_CATEGORY_ORDER,
  formatEur,
  formatStatusLabel,
  getAssetConditionDotClass,
  SLOT_WINDOW_LABELS,
  todayIsoDate,
} from '../../utils/format';
import { CategorySchematicSvg } from '../common/CategorySchematicSvg';

interface FleetTimelineTabProps {
  assets: AssetDto[];
  bookings: BookingSummaryDto[];
  triageItems: TriageRequestDto[];
  selectedBookingId: string | null;
  onSelectBooking: (bookingId: string) => void;
}

const WINDOW_DAYS = 14;
const SHORT_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface TimelineBookingSpan {
  booking: BookingSummaryDto;
  startCol: number;
  spanCols: number;
  clippedLeft: boolean;
  clippedRight: boolean;
}

interface TimelineGhostSpan {
  triage: TriageRequestDto;
  bookingId: string;
  bookingRef: string;
  label: string;
  tooltip: string;
  conflictFree: boolean;
  startCol: number;
  spanCols: number;
}

function diffDaysUtc(fromIso: string, toIso: string): number {
  return Math.round((new Date(`${toIso}T00:00:00Z`).getTime() - new Date(`${fromIso}T00:00:00Z`).getTime()) / 86_400_000);
}

function clampWindowSpan(rangeStart: string, rangeEnd: string, windowStart: string, windowEnd: string) {
  if (!rangeStart || !rangeEnd || rangeEnd < rangeStart || rangeEnd < windowStart || rangeStart > windowEnd) return null;
  const clippedLeft = rangeStart < windowStart;
  const clippedRight = rangeEnd > windowEnd;
  const startCol = Math.max(0, diffDaysUtc(windowStart, clippedLeft ? windowStart : rangeStart));
  const endCol = Math.min(WINDOW_DAYS - 1, diffDaysUtc(windowStart, clippedRight ? windowEnd : rangeEnd));
  return { startCol, spanCols: Math.max(1, endCol - startCol + 1), clippedLeft, clippedRight };
}

function getBookingBarStyle(status: BookingStatus, isSelected: boolean): string {
  const ring = isSelected ? 'ring-1 ring-[#D99B52]' : '';
  switch (status) {
    case 'ACTIVE_ON_SITE':
    case 'DISPATCHED':
      return `border-emerald-400/40 bg-[#122620] text-emerald-100 hover:border-emerald-300/70 ${ring}`;
    case 'RESERVED':
      return `border-sky-400/40 bg-[#132030] text-sky-100 hover:border-sky-300/70 ${ring}`;
    case 'RETURN_SCHEDULED':
    case 'IN_INSPECTION':
      return `border-[#D99B52]/50 bg-[#271E13] text-[#F6DEC0] hover:border-[#E3AA66] ${ring}`;
    case 'COMPLETED':
      return `border-white/[0.12] bg-[#1A1D24] text-zinc-300 hover:border-white/[0.24] ${ring}`;
    case 'CANCELLED':
      return `border-rose-400/40 bg-rose-950/70 text-rose-200 ${ring}`;
  }
}

export function FleetTimelineTab({ assets, bookings, triageItems, selectedBookingId, onSelectBooking }: FleetTimelineTabProps) {
  const [offsetDays, setOffsetDays] = useState(0);
  const [categoryFilter, setCategoryFilter] = useState<AssetCategory | ''>('');

  const today = todayIsoDate();
  const windowStart = addDaysIsoDate(today, -3 + offsetDays);
  const windowEnd = addDaysIsoDate(windowStart, WINDOW_DAYS - 1);

  const days = useMemo(() => {
    return Array.from({ length: WINDOW_DAYS }, (_, i) => {
      const iso = addDaysIsoDate(windowStart, i);
      const dt = new Date(`${iso}T00:00:00Z`);
      const dow = dt.getUTCDay();
      return {
        iso,
        weekdayLabel: SHORT_WEEKDAYS[dow] ?? '',
        dayNumber: String(dt.getUTCDate()).padStart(2, '0'),
        monthLabel: SHORT_MONTHS[dt.getUTCMonth()] ?? '',
        isToday: iso === today,
        isWeekend: dow === 0 || dow === 6,
      };
    });
  }, [windowStart, today]);

  const todayColIndex = useMemo(() => days.findIndex((d) => d.isToday), [days]);

  const groupedAssets = useMemo(() => {
    const filtered = categoryFilter ? assets.filter((a) => a.category === categoryFilter) : assets;
    return ASSET_CATEGORY_ORDER.map((category) => ({
      category,
      items: filtered.filter((a) => a.category === category).sort((a, b) => a.assetTag.localeCompare(b.assetTag)),
    })).filter((g) => g.items.length > 0);
  }, [assets, categoryFilter]);

  const bookingsById = useMemo(() => new Map(bookings.map((b) => [b.id, b])), [bookings]);
  const assetById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  const spansByAssetTag = useMemo(() => {
    const map = new Map<string, TimelineBookingSpan[]>();
    for (const booking of bookings) {
      if (booking.status === 'CANCELLED') continue;
      const clamped = clampWindowSpan(booking.startDate, booking.endDate, windowStart, windowEnd);
      if (!clamped) continue;
      for (const tag of booking.assetTags) {
        const list = map.get(tag) ?? [];
        list.push({ booking, ...clamped });
        map.set(tag, list);
      }
    }
    for (const list of map.values()) list.sort((a, b) => a.booking.startDate.localeCompare(b.booking.startDate));
    return map;
  }, [bookings, windowStart, windowEnd]);

  const ghostsByAssetTag = useMemo(() => {
    const map = new Map<string, TimelineGhostSpan[]>();
    for (const item of triageItems) {
      if (item.status !== 'AWAITING_APPROVAL' || !item.proposedPatch) continue;
      const parentBooking = bookingsById.get(item.bookingId);
      if (!parentBooking || parentBooking.status === 'CANCELLED') continue;
      const patch = item.proposedPatch;
      const isConflictFree = item.conflictFree !== false;

      if (patch.newEndDate && patch.newEndDate > parentBooking.endDate) {
        const clamped = clampWindowSpan(addDaysIsoDate(parentBooking.endDate, 1), patch.newEndDate, windowStart, windowEnd);
        if (clamped) {
          const extraDays = diffDaysUtc(parentBooking.endDate, patch.newEndDate);
          for (const tag of parentBooking.assetTags) {
            const list = map.get(tag) ?? [];
            list.push({
              triage: item,
              bookingId: parentBooking.id,
              bookingRef: parentBooking.bookingRef,
              label: `${parentBooking.bookingRef} +${extraDays}d${isConflictFree ? '' : ' · OVERLAP'}`,
              tooltip: !isConflictFree && item.conflictDetail
                ? `${parentBooking.bookingRef} Triage Conflict: ${item.conflictDetail}`
                : `${parentBooking.bookingRef} Pending Triage: ${patch.summary}`,
              conflictFree: isConflictFree,
              startCol: clamped.startCol,
              spanCols: clamped.spanCols,
            });
            map.set(tag, list);
          }
        }
      }

      const targetTag = patch.addAssetTag ?? (patch.addAssetId ? assetById.get(patch.addAssetId)?.assetTag : undefined);
      if (targetTag) {
        const targetEnd = patch.newEndDate && patch.newEndDate > parentBooking.endDate ? patch.newEndDate : parentBooking.endDate;
        const clamped = clampWindowSpan(parentBooking.startDate, targetEnd, windowStart, windowEnd);
        if (clamped) {
          const list = map.get(targetTag) ?? [];
          list.push({
            triage: item,
            bookingId: parentBooking.id,
            bookingRef: parentBooking.bookingRef,
            label: `+ADD ${parentBooking.bookingRef}${isConflictFree ? '' : ' · OVERLAP'}`,
            tooltip: !isConflictFree && item.conflictDetail
              ? `${parentBooking.bookingRef} Add-Asset Conflict: ${item.conflictDetail}`
              : `${parentBooking.bookingRef} Pending Gear Addition: ${patch.summary}`,
            conflictFree: isConflictFree,
            startCol: clamped.startCol,
            spanCols: clamped.spanCols,
          });
          map.set(targetTag, list);
        }
      }
    }
    return map;
  }, [triageItems, bookingsById, assetById, windowStart, windowEnd]);

  const { clearGhostCount, overlapGhostCount } = useMemo(() => {
    let clear = 0;
    let overlap = 0;
    for (const list of ghostsByAssetTag.values()) {
      for (const g of list) {
        if (g.conflictFree) clear += 1;
        else overlap += 1;
      }
    }
    return { clearGhostCount: clear, overlapGhostCount: overlap };
  }, [ghostsByAssetTag]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#111317] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-white/[0.08] bg-[#0B0C0E] p-0.5">
            <button
              type="button"
              onClick={() => setOffsetDays((d) => d - 7)}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-mono text-xs text-zinc-300 transition-colors hover:bg-[#17191E] hover:text-zinc-100"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>-7d</span>
            </button>
            <button
              type="button"
              onClick={() => setOffsetDays(0)}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-mono text-xs transition-colors ${
                offsetDays === 0 ? 'bg-[#17191E] font-semibold text-[#E7B574]' : 'text-zinc-300 hover:bg-[#17191E] hover:text-zinc-100'
              }`}
            >
              <RotateCcw className="h-3 w-3" />
              <span>Today</span>
            </button>
            <button
              type="button"
              onClick={() => setOffsetDays((d) => d + 7)}
              className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-mono text-xs text-zinc-300 transition-colors hover:bg-[#17191E] hover:text-zinc-100"
            >
              <span>+7d</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.07] bg-[#17191E] px-2.5 py-1 font-mono text-xs tabular-nums text-zinc-200">
            <CalendarRange className="h-3.5 w-3.5 text-[#D99B52]" />
            <span>{windowStart} → {windowEnd}</span>
          </div>

          <select
            aria-label="Filter timeline by equipment category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as AssetCategory | '')}
            className="rounded-lg border border-white/[0.08] bg-[#0B0C0E] px-2.5 py-1.5 text-xs text-zinc-200 focus:border-[#D99B52]"
          >
            <option value="">All 5 Categories ({assets.length} units)</option>
            {ASSET_CATEGORY_ORDER.map((cat) => (
              <option key={cat} value={cat}>{ASSET_CATEGORY_LABELS[cat]}</option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-300">
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm border border-emerald-400/50 bg-[#122620]" /><span>On-Site / Dispatched</span></span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm border border-sky-400/50 bg-[#132030]" /><span>Reserved</span></span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm border border-dashed border-[#D99B52] bg-[#2A1F12]" /><span>Triage Patch ({clearGhostCount})</span></span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-4 rounded-sm border border-dashed border-rose-400 bg-rose-950" /><span>Triage Overlap ({overlapGhostCount})</span></span>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#111317]">
        <div className="overflow-x-auto">
          <div className="min-w-[1060px]">
            <div className="flex border-b border-white/[0.08] bg-[#14171D]">
              <div className="sticky left-0 z-20 flex w-[148px] shrink-0 items-center justify-between border-r border-white/[0.08] bg-[#14171D] px-2.5 py-2.5 sm:w-[240px] sm:px-3.5">
                <span className="truncate text-[10px] font-semibold uppercase tracking-[0.08em] text-zinc-300">Serialized Unit / Bay</span>
                <span className="hidden font-mono text-[10px] tabular-nums text-zinc-400 sm:inline">14d Window</span>
              </div>
              <div className="grid flex-1 grid-cols-[repeat(14,minmax(0,1fr))] divide-x divide-white/[0.06]">
                {days.map((day) => (
                  <div key={day.iso} className={`px-1.5 py-2 text-center ${day.isToday ? 'bg-[#D99B52]/12' : day.isWeekend ? 'bg-black/20' : ''}`}>
                    <div className={`text-[10px] uppercase tracking-[0.06em] ${day.isToday ? 'font-semibold text-[#E7B574]' : 'text-zinc-400'}`}>
                      {day.isToday ? 'TODAY' : day.weekdayLabel}
                    </div>
                    <div className={`mt-0.5 font-mono text-xs tabular-nums ${day.isToday ? 'font-semibold text-zinc-100' : 'text-zinc-200'}`}>
                      {day.dayNumber} {day.monthLabel}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {groupedAssets.map((group) => (
              <Fragment key={group.category}>
                <div className="flex border-b border-white/[0.07] bg-[#161920]">
                  <div className="sticky left-0 z-20 flex w-[148px] shrink-0 items-center justify-between gap-1 border-r border-white/[0.08] bg-[#161920] px-2.5 py-1.5 sm:w-[240px] sm:px-3.5">
                    <span className="truncate text-[10px] font-semibold uppercase tracking-[0.1em] text-zinc-300">{ASSET_CATEGORY_LABELS[group.category]}</span>
                    <span className="shrink-0 font-mono text-[10px] tabular-nums text-zinc-400">{group.items.length} units</span>
                  </div>
                  <div className="flex-1" />
                </div>

                {group.items.map((asset) => {
                  const isHold = asset.conditionStatus === 'MAINTENANCE_HOLD';
                  const rowBookings = spansByAssetTag.get(asset.assetTag) ?? [];
                  const rowGhosts = ghostsByAssetTag.get(asset.assetTag) ?? [];
                  const dualLane = rowGhosts.length > 0;

                  return (
                    <div
                      key={asset.id}
                      data-testid={`timeline-row-${asset.assetTag}`}
                      className={`group flex border-b border-white/[0.06] last:border-b-0 ${isHold ? 'bg-hold-hatch' : 'hover:bg-white/[0.015]'}`}
                    >
                      <div className="sticky left-0 z-20 flex w-[148px] shrink-0 items-center gap-2.5 border-r border-white/[0.08] bg-[#111317] px-2.5 py-2 sm:w-[240px] sm:px-3">
                        <div className="hidden h-9 w-11 shrink-0 items-center justify-center rounded-md border border-white/[0.07] bg-[#17191E] text-zinc-300 sm:flex">
                          <CategorySchematicSvg category={asset.category} className="h-7 w-10" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tabular-nums text-zinc-100">
                              <span className={`h-1.5 w-1.5 rounded-full ${getAssetConditionDotClass(asset.conditionStatus)}`} />
                              {asset.assetTag}
                            </span>
                            {isHold ? (
                              <span className="rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-rose-200">HOLD</span>
                            ) : (
                              <span className="truncate font-mono text-[10px] text-zinc-400">{asset.warehouseZone}</span>
                            )}
                          </div>
                          <div title={asset.name} className="mt-0.5 truncate text-[11px] text-zinc-300">{asset.name}</div>
                        </div>
                      </div>

                      <div className={`relative flex-1 ${dualLane ? 'h-[60px]' : 'h-[50px]'}`}>
                        <div className="pointer-events-none absolute inset-0 grid grid-cols-[repeat(14,minmax(0,1fr))] divide-x divide-white/[0.05]">
                          {days.map((day) => (
                            <div key={day.iso} className={day.isToday ? 'bg-[#D99B52]/[0.05]' : day.isWeekend ? 'bg-black/15' : ''} />
                          ))}
                        </div>

                        {todayColIndex >= 0 && (
                          <div
                            aria-hidden="true"
                            style={{ left: `${((todayColIndex + 0.5) / WINDOW_DAYS) * 100}%` }}
                            className="pointer-events-none absolute inset-y-0 z-10 w-px bg-[#D99B52]/45"
                          />
                        )}

                        {isHold && rowBookings.length === 0 && (
                          <div className="pointer-events-none absolute inset-x-3 top-1/2 flex -translate-y-1/2 items-center gap-1.5 font-mono text-[10px] text-rose-200">
                            <AlertTriangle className="h-3 w-3 shrink-0 text-rose-400" />
                            <span className="truncate">MAINTENANCE_HOLD — {asset.maintenanceNote ?? 'Bench QC lock'} ({asset.warehouseZone})</span>
                          </div>
                        )}

                        {rowBookings.map((span) => {
                          const leftPct = (span.startCol / WINDOW_DAYS) * 100;
                          const widthPct = (span.spanCols / WINDOW_DAYS) * 100;
                          const isSelected = selectedBookingId === span.booking.id;
                          return (
                            <button
                              key={`${span.booking.id}-${asset.assetTag}`}
                              type="button"
                              onClick={() => onSelectBooking(span.booking.id)}
                              title={`${span.booking.bookingRef} · ${span.booking.customerCompanyName} (${span.booking.startDate} → ${span.booking.endDate} · OUT ${SLOT_WINDOW_LABELS[span.booking.dispatchSlot]} / IN ${SLOT_WINDOW_LABELS[span.booking.returnSlot]} · ${formatStatusLabel(span.booking.status)} · ${formatEur(span.booking.totalAmountEur)})`}
                              style={{ left: `calc(${leftPct}% + 2px)`, width: `calc(${widthPct}% - 4px)` }}
                              className={`absolute z-10 flex items-center gap-1.5 overflow-hidden border px-2 text-left transition-colors ${
                                dualLane ? 'top-1.5 h-6 rounded' : 'top-1/2 h-7 -translate-y-1/2 rounded-md'
                              } ${getBookingBarStyle(span.booking.status, isSelected)}`}
                            >
                              <span className="shrink-0 font-mono text-[10px] font-semibold tabular-nums">
                                {span.clippedLeft ? '◂ ' : ''}{span.booking.bookingRef}
                              </span>
                              <span className="truncate text-[10px] opacity-90">
                                · {span.booking.customerCompanyName}{span.clippedRight ? ' ▸' : ''}
                              </span>
                            </button>
                          );
                        })}

                        {rowGhosts.map((ghost) => {
                          const leftPct = (ghost.startCol / WINDOW_DAYS) * 100;
                          const widthPct = (ghost.spanCols / WINDOW_DAYS) * 100;
                          return (
                            <button
                              key={`ghost-${ghost.triage.id}-${asset.assetTag}`}
                              type="button"
                              data-testid={`triage-ghost-${ghost.bookingRef}`}
                              onClick={() => onSelectBooking(ghost.bookingId)}
                              title={ghost.tooltip}
                              style={{ left: `calc(${leftPct}% + 2px)`, width: `calc(${widthPct}% - 4px)` }}
                              className={`absolute bottom-1.5 z-20 flex h-5 items-center gap-1 overflow-hidden rounded border border-dashed px-1.5 text-left font-mono text-[10px] font-medium transition-colors ${
                                ghost.conflictFree
                                  ? 'border-[#D99B52] bg-[#2B2012]/95 text-[#F6DEC0] hover:bg-[#382916]'
                                  : 'border-rose-400 bg-rose-950/95 text-rose-100 hover:bg-rose-900'
                              }`}
                            >
                              {!ghost.conflictFree && <AlertTriangle className="h-2.5 w-2.5 shrink-0 text-rose-300" />}
                              <span className="truncate tabular-nums">{ghost.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </Fragment>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
