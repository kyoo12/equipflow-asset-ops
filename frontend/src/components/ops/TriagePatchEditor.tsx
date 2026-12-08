import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, SlidersHorizontal } from 'lucide-react';
import { fetchAssets } from '../../api/client';
import type { AssetDto, BookingSummaryDto, ProposedPatchDto, SlotWindow, TriageRequestDto } from '../../types/api';
import { addDaysIsoDate, computeRentalDays, formatEur, SLOT_WINDOW_LABELS, SLOT_WINDOW_OPTIONS } from '../../utils/format';

interface TriagePatchEditorProps {
  triage: TriageRequestDto;
  booking: BookingSummaryDto | undefined;
  allBookings: BookingSummaryDto[];
  catalogAssets: AssetDto[];
  disabled: boolean;
  compact?: boolean;
  onApproveOverride: (overridePatch: ProposedPatchDto) => void;
  onCancel: () => void;
}

export function TriagePatchEditor({
  triage,
  booking,
  allBookings,
  catalogAssets,
  disabled,
  compact = false,
  onApproveOverride,
  onCancel,
}: TriagePatchEditorProps) {
  const initialPatch = triage.proposedPatch;
  const [draftEndDate, setDraftEndDate] = useState<string>(initialPatch?.newEndDate ?? booking?.endDate ?? '');
  const [draftDispatchSlot, setDraftDispatchSlot] = useState<SlotWindow | ''>(initialPatch?.newDispatchSlot ?? '');
  const [draftReturnSlot, setDraftReturnSlot] = useState<SlotWindow | ''>(initialPatch?.newReturnSlot ?? '');
  const [draftAddAssetId, setDraftAddAssetId] = useState<number | ''>(initialPatch?.addAssetId ?? '');

  const [checkingRemote, setCheckingRemote] = useState(false);
  const [extensionAssetsMap, setExtensionAssetsMap] = useState<Map<string, boolean>>(new Map());
  const [fullRangeAssetsMap, setFullRangeAssetsMap] = useState<Map<number, boolean>>(new Map());

  const effectiveEndDate = draftEndDate || booking?.endDate || '';

  useEffect(() => {
    if (!booking || !effectiveEndDate || effectiveEndDate < booking.startDate) return;
    let cancelled = false;
    setCheckingRemote(true);

    const extPromise = effectiveEndDate > booking.endDate
      ? fetchAssets({ availableFrom: addDaysIsoDate(booking.endDate, 1), availableTo: effectiveEndDate })
      : Promise.resolve(null);
    const fullPromise = fetchAssets({ availableFrom: booking.startDate, availableTo: effectiveEndDate });

    Promise.all([extPromise, fullPromise])
      .then(([extRes, fullRes]) => {
        if (cancelled) return;
        setExtensionAssetsMap(new Map((extRes?.items ?? []).map((a) => [a.assetTag, a.isAvailableForRange !== false])));
        setFullRangeAssetsMap(new Map(fullRes.items.map((a) => [a.id, a.isAvailableForRange !== false])));
      })
      .catch(() => {
        if (!cancelled) {
          setExtensionAssetsMap(new Map());
          setFullRangeAssetsMap(new Map());
        }
      })
      .finally(() => {
        if (!cancelled) setCheckingRemote(false);
      });

    return () => { cancelled = true; };
  }, [booking, effectiveEndDate]);

  const candidateAddAssets = useMemo(() => {
    const existingTags = new Set(booking?.assetTags ?? []);
    return catalogAssets.filter((a) => !existingTags.has(a.assetTag));
  }, [catalogAssets, booking?.assetTags]);

  const evaluation = useMemo(() => {
    if (!booking) {
      return { valid: false, conflictFree: false, conflictReasons: ['Parent booking metadata unavailable.'], deltaAmountEur: initialPatch?.deltaAmountEur ?? 0, overridePatch: null as ProposedPatchDto | null };
    }
    const reasons: string[] = [];
    if (!effectiveEndDate || effectiveEndDate < booking.startDate) {
      reasons.push(`End date (${effectiveEndDate || 'unset'}) cannot precede start date (${booking.startDate}).`);
    }

    const activeOther = allBookings.filter((b) => b.id !== booking.id && b.status !== 'COMPLETED' && b.status !== 'CANCELLED');

    if (effectiveEndDate > booking.endDate) {
      for (const tag of booking.assetTags) {
        const unit = catalogAssets.find((a) => a.assetTag === tag);
        if (unit?.conditionStatus === 'MAINTENANCE_HOLD') {
          reasons.push(`${tag} is currently locked in MAINTENANCE_HOLD.`);
          continue;
        }
        const overlap = activeOther.find((o) => o.assetTags.includes(tag) && o.startDate <= effectiveEndDate && o.endDate >= booking.startDate);
        if (overlap) {
          reasons.push(`${tag} overlaps ${overlap.bookingRef} (${overlap.startDate} → ${overlap.endDate}).`);
        } else if (extensionAssetsMap.get(tag) === false) {
          reasons.push(`${tag} unavailable across ${addDaysIsoDate(booking.endDate, 1)} → ${effectiveEndDate}.`);
        }
      }
    }

    const addedAsset = draftAddAssetId !== '' ? catalogAssets.find((a) => a.id === draftAddAssetId) : undefined;
    if (addedAsset) {
      if (booking.assetTags.includes(addedAsset.assetTag)) {
        reasons.push(`${addedAsset.assetTag} is already attached to ${booking.bookingRef}.`);
      } else if (addedAsset.conditionStatus === 'MAINTENANCE_HOLD') {
        reasons.push(`${addedAsset.assetTag} is locked in MAINTENANCE_HOLD.`);
      } else {
        const overlap = activeOther.find((o) => o.assetTags.includes(addedAsset.assetTag) && o.startDate <= effectiveEndDate && o.endDate >= booking.startDate);
        if (overlap) {
          reasons.push(`${addedAsset.assetTag} overlaps ${overlap.bookingRef} (${overlap.startDate} → ${overlap.endDate}).`);
        } else if (fullRangeAssetsMap.get(addedAsset.id) === false) {
          reasons.push(`${addedAsset.assetTag} unavailable for ${booking.startDate} → ${effectiveEndDate}.`);
        }
      }
    }

    const origDays = Math.max(1, computeRentalDays(booking.startDate, booking.endDate));
    const catalogFallback = booking.assetTags.reduce((acc, tag) => acc + (catalogAssets.find((a) => a.assetTag === tag)?.dailyRateEur ?? 0), 0);
    const baseDailyRate = booking.totalAmountEur > 0 ? booking.totalAmountEur / origDays : catalogFallback;
    const nextDays = effectiveEndDate >= booking.startDate ? computeRentalDays(booking.startDate, effectiveEndDate) : origDays;
    const deltaAmountEur = Number((nextDays * (baseDailyRate + (addedAsset?.dailyRateEur ?? 0)) - booking.totalAmountEur).toFixed(2));

    const summaryParts: string[] = [];
    const includeEndDate = effectiveEndDate !== booking.endDate || initialPatch?.newEndDate !== undefined;
    if (effectiveEndDate !== booking.endDate) {
      const diff = nextDays - origDays;
      summaryParts.push(`set end date to ${effectiveEndDate} (${diff >= 0 ? `+${diff}d` : `${diff}d`})`);
    }
    if (draftDispatchSlot) summaryParts.push(`dispatch slot ${SLOT_WINDOW_LABELS[draftDispatchSlot]}`);
    if (draftReturnSlot) summaryParts.push(`return slot ${SLOT_WINDOW_LABELS[draftReturnSlot]}`);
    if (addedAsset) summaryParts.push(`add ${addedAsset.assetTag} (${addedAsset.name})`);
    if (initialPatch?.faultAssetTag) summaryParts.push(`log fault on ${initialPatch.faultAssetTag}`);

    const hasMutation = effectiveEndDate !== booking.endDate || draftDispatchSlot !== '' || draftReturnSlot !== '' || addedAsset !== undefined || Boolean(initialPatch?.faultAssetTag);
    const summary = summaryParts.length > 0 ? `Operator-modified patch: ${summaryParts.join(', ')}.` : initialPatch?.summary ?? 'Operator-verified schedule patch.';

    const overridePatch: ProposedPatchDto = {
      ...(includeEndDate ? { newEndDate: effectiveEndDate } : {}),
      ...(draftDispatchSlot ? { newDispatchSlot: draftDispatchSlot } : {}),
      ...(draftReturnSlot ? { newReturnSlot: draftReturnSlot } : {}),
      ...(addedAsset ? { addAssetId: addedAsset.id, addAssetTag: addedAsset.assetTag } : {}),
      ...(initialPatch?.faultAssetTag ? { faultAssetTag: initialPatch.faultAssetTag } : {}),
      deltaAmountEur,
      summary,
    };

    const conflictFree = reasons.length === 0;
    return { valid: conflictFree && hasMutation && Boolean(effectiveEndDate) && effectiveEndDate >= booking.startDate, conflictFree, conflictReasons: reasons, deltaAmountEur, overridePatch };
  }, [booking, effectiveEndDate, allBookings, catalogAssets, extensionAssetsMap, fullRangeAssetsMap, draftAddAssetId, draftDispatchSlot, draftReturnSlot, initialPatch]);

  return (
    <div data-testid={`patch-editor-${triage.bookingRef}`} className="mt-3 rounded-lg border border-[#D99B52]/35 bg-[#13161C] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-2.5">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#D99B52]" />
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-zinc-200">Operator Override Patch Editor</span>
          {booking && <span className="font-mono text-[10px] tabular-nums text-zinc-400">Base: {booking.startDate} → {booking.endDate}</span>}
        </div>

        <div className="flex items-center gap-2">
          {checkingRemote && (
            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-zinc-400">
              <Loader2 className="h-3 w-3 animate-spin text-[#D99B52]" />
              Checking fleet...
            </span>
          )}
          {evaluation.conflictFree ? (
            <span data-testid={`patch-live-status-${triage.bookingRef}`} className="inline-flex items-center gap-1.5 rounded border border-white/[0.10] bg-zinc-900 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-100">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              CONFLICT FREE
            </span>
          ) : (
            <span data-testid={`patch-live-status-${triage.bookingRef}`} className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-200">
              <AlertTriangle className="h-3 w-3" />
              OVERLAP DETECTED
            </span>
          )}
        </div>
      </div>

      <div className={`mt-3 grid grid-cols-1 gap-2.5 ${compact ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-4'}`}>
        <div className="text-xs">
          <div className="mb-1 flex items-center justify-between">
            <label htmlFor={`patch-end-date-${triage.id}`} className="text-[11px] font-medium text-zinc-300">Adjusted End Date</label>
            {booking && (
              <div className="inline-flex items-center gap-1">
                {[1, 2, 3].map((plusDays) => {
                  const targetIso = addDaysIsoDate(booking.endDate, plusDays);
                  return (
                    <button
                      key={plusDays}
                      type="button"
                      onClick={() => setDraftEndDate(targetIso)}
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] tabular-nums transition-colors ${
                        draftEndDate === targetIso
                          ? 'border-[#D99B52] bg-[#D99B52]/20 text-[#F3D2A2]'
                          : 'border-white/[0.08] bg-[#0B0C0E] text-zinc-300 hover:border-white/[0.18]'
                      }`}
                    >
                      +{plusDays}d
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <input
            id={`patch-end-date-${triage.id}`}
            type="date"
            min={booking?.startDate}
            value={draftEndDate}
            disabled={disabled}
            onChange={(e) => setDraftEndDate(e.target.value)}
            className="w-full rounded-lg border border-white/[0.10] bg-[#0B0C0E] px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:border-[#D99B52]"
          />
        </div>

        <label className="block text-xs">
          <span className="mb-1 block text-[11px] font-medium text-zinc-300">Dispatch Slot Override</span>
          <select
            value={draftDispatchSlot}
            disabled={disabled}
            onChange={(e) => setDraftDispatchSlot(e.target.value as SlotWindow | '')}
            className="w-full rounded-lg border border-white/[0.10] bg-[#0B0C0E] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-[#D99B52]"
          >
            <option value="">Keep Current ({booking ? SLOT_WINDOW_LABELS[booking.dispatchSlot] : 'Unchanged'})</option>
            {SLOT_WINDOW_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
          </select>
        </label>

        <label className="block text-xs">
          <span className="mb-1 block text-[11px] font-medium text-zinc-300">Return Slot Override</span>
          <select
            value={draftReturnSlot}
            disabled={disabled}
            onChange={(e) => setDraftReturnSlot(e.target.value as SlotWindow | '')}
            className="w-full rounded-lg border border-white/[0.10] bg-[#0B0C0E] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-[#D99B52]"
          >
            <option value="">Keep Current ({booking ? SLOT_WINDOW_LABELS[booking.returnSlot] : 'Unchanged'})</option>
            {SLOT_WINDOW_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
          </select>
        </label>

        <label className="block text-xs">
          <span className="mb-1 block text-[11px] font-medium text-zinc-300">Add Serialized Unit</span>
          <select
            value={draftAddAssetId}
            disabled={disabled}
            onChange={(e) => setDraftAddAssetId(e.target.value ? Number(e.target.value) : '')}
            className="w-full rounded-lg border border-white/[0.10] bg-[#0B0C0E] px-2.5 py-1.5 text-xs text-zinc-100 focus:border-[#D99B52]"
          >
            <option value="">None (No extra gear)</option>
            {candidateAddAssets.map((unit) => {
              const unitFree = unit.conditionStatus !== 'MAINTENANCE_HOLD' && fullRangeAssetsMap.get(unit.id) !== false;
              return (
                <option key={unit.id} value={unit.id}>
                  {unit.assetTag} — {unit.name} ({formatEur(unit.dailyRateEur)}/d){unitFree ? '' : ' [UNAVAILABLE]'}
                </option>
              );
            })}
          </select>
        </label>
      </div>

      {!evaluation.conflictFree && evaluation.conflictReasons.length > 0 && (
        <div className="mt-2.5 rounded-md border border-rose-500/35 bg-rose-500/10 px-3 py-2 font-mono text-[11px] text-rose-200">
          {evaluation.conflictReasons.join(' ')}
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-2.5">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
          <span className="text-zinc-400">Recalculated Delta:</span>
          <span className="rounded border border-white/[0.10] bg-zinc-900 px-2 py-0.5 font-semibold text-[#E7B574]">
            {evaluation.deltaAmountEur >= 0 ? '+' : ''}{formatEur(evaluation.deltaAmountEur)}
          </span>
          {evaluation.overridePatch && <span className="text-zinc-300">{evaluation.overridePatch.summary}</span>}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={onCancel}
            className="rounded-lg border border-white/[0.10] bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-800 disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={disabled || checkingRemote || !evaluation.valid}
            onClick={() => { if (evaluation.overridePatch) onApproveOverride(evaluation.overridePatch); }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#D99B52] px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-[#E3AA66] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {disabled ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
            <span>Approve Modified Patch</span>
          </button>
        </div>
      </div>
    </div>
  );
}
