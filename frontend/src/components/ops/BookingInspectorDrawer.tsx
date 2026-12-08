import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  FileText,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AssetDto,
  BookingDetailDto,
  BookingStatus,
  BookingSummaryDto,
  InspectionGrade,
  ItemInspectionInput,
  ProposedPatchDto,
} from '../../types/api';
import {
  BOOKING_LIFECYCLE_STEPS,
  BOOKING_TRANSITION_ACTION_LABELS,
  formatDateTimeUtc,
  formatEur,
  formatStatusLabel,
  getBookingStatusBadgeClass,
  getBookingStatusDotClass,
  getInspectionGradeBadgeClass,
  getInspectionGradeDotClass,
  getInvoiceStatusBadgeClass,
  getInvoiceStatusDotClass,
  getSyncStatusBadgeClass,
  getSyncStatusDotClass,
  getTriageIntentBadgeClass,
  getTriageIntentDotClass,
  getTriageStatusBadgeClass,
  getTriageStatusDotClass,
  NEXT_BOOKING_TRANSITIONS,
  SLOT_WINDOW_LABELS,
  TARGET_SYSTEM_LABELS,
} from '../../utils/format';
import { TriagePatchEditor } from './TriagePatchEditor';

interface BookingInspectorDrawerProps {
  isOpen: boolean;
  booking: BookingDetailDto | null;
  allBookings: BookingSummaryDto[];
  catalogAssets: AssetDto[];
  loading: boolean;
  onClose: () => void;
  onOpenManifest: () => void;
  onTransition: (
    bookingId: string,
    targetStatus: BookingStatus,
    itemInspections?: ItemInspectionInput[],
  ) => Promise<void>;
  onResync: (bookingId: string, simulateFailure: boolean) => Promise<void>;
  onDecideTriage: (
    triageId: string,
    decision: 'APPROVE' | 'REJECT',
    overridePatch?: ProposedPatchDto,
  ) => Promise<void>;
  pendingBookingIds: Set<string>;
  pendingTriageIds: Set<string>;
}

interface InspectionDraft {
  grade: InspectionGrade;
  notes: string;
}

export function BookingInspectorDrawer({
  isOpen,
  booking,
  allBookings,
  catalogAssets,
  loading,
  onClose,
  onOpenManifest,
  onTransition,
  onResync,
  onDecideTriage,
  pendingBookingIds,
  pendingTriageIds,
}: BookingInspectorDrawerProps) {
  const [inspectionDrafts, setInspectionDrafts] = useState<
    Record<number, InspectionDraft>
  >({});
  const [simulate503, setSimulate503] = useState(false);
  const [expandedLogIds, setExpandedLogIds] = useState<Set<number>>(new Set());
  const [editingTriageIds, setEditingTriageIds] = useState<Set<string>>(new Set());
  const prevBookingScopeRef = useRef<string>('');

  function togglePatchEditor(triageId: string, forceOpen?: boolean) {
    setEditingTriageIds((prev) => {
      const next = new Set(prev);
      const shouldOpen = forceOpen !== undefined ? forceOpen : !next.has(triageId);
      if (shouldOpen) next.add(triageId);
      else next.delete(triageId);
      return next;
    });
  }

  useEffect(() => {
    if (!booking) {
      prevBookingScopeRef.current = '';
      setInspectionDrafts({});
      return;
    }

    const scopeKey = `${booking.id}:${booking.status}`;
    const scopeChanged = prevBookingScopeRef.current !== scopeKey;
    prevBookingScopeRef.current = scopeKey;

    if (scopeChanged) {
      const resetDrafts: Record<number, InspectionDraft> = {};
      for (const item of booking.items) {
        resetDrafts[item.assetId] = {
          grade: item.inspectionGrade === 'PENDING' ? 'PASS_CLEAN' : item.inspectionGrade,
          notes: item.inspectionNotes ?? '',
        };
      }
      setInspectionDrafts(resetDrafts);
      return;
    }

    setInspectionDrafts((prev) => {
      let changed = false;
      const next: Record<number, InspectionDraft> = {};
      const activeIds = new Set<number>();

      for (const item of booking.items) {
        activeIds.add(item.assetId);
        const existing = prev[item.assetId];
        if (existing) {
          next[item.assetId] = existing;
        } else {
          changed = true;
          next[item.assetId] = {
            grade: item.inspectionGrade === 'PENDING' ? 'PASS_CLEAN' : item.inspectionGrade,
            notes: item.inspectionNotes ?? '',
          };
        }
      }

      if (!changed) {
        for (const key of Object.keys(prev)) {
          if (!activeIds.has(Number(key))) {
            changed = true;
            break;
          }
        }
      }

      return changed ? next : prev;
    });
  }, [booking]);

  if (!isOpen) return null;

  const isBookingPending = booking ? pendingBookingIds.has(booking.id) : false;
  const nextTargets = booking ? NEXT_BOOKING_TRANSITIONS[booking.status] : [];
  const inInspection = booking?.status === 'IN_INSPECTION';

  const allInspectionGradesSelected =
    booking?.items.every((item) => {
      const draft = inspectionDrafts[item.assetId];
      return draft !== undefined && draft.grade !== 'PENDING';
    }) ?? false;

  function toggleLogExpand(logId: number) {
    setExpandedLogIds((prev) => {
      const next = new Set(prev);
      if (next.has(logId)) next.delete(logId);
      else next.add(logId);
      return next;
    });
  }

  async function handleTransitionClick(targetStatus: BookingStatus) {
    if (!booking) return;
    if (targetStatus === 'COMPLETED') {
      const payload: ItemInspectionInput[] = booking.items.map((item) => {
        const draft = inspectionDrafts[item.assetId];
        const grade =
          draft && draft.grade !== 'PENDING' ? draft.grade : 'PASS_CLEAN';
        return {
          assetId: item.assetId,
          inspectionGrade: grade,
          inspectionNotes: draft?.notes.trim() || undefined,
        };
      });
      await onTransition(booking.id, targetStatus, payload);
      return;
    }
    await onTransition(booking.id, targetStatus);
  }

  return (
    <div className="no-print print-hide-when-manifest fixed inset-0 z-40 flex justify-end bg-black/60 backdrop-blur-[2px]">
      <div
        className="fixed inset-0"
        aria-hidden="true"
        onClick={onClose}
      />

      <aside
        aria-label="Booking and Integration Sync Inspector"
        className="relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-zinc-800 bg-zinc-900 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-zinc-800 px-6 py-4">
          {booking ? (
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-base font-semibold tabular-nums text-zinc-100">
                  {booking.bookingRef}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] font-medium ${getBookingStatusBadgeClass(
                    booking.status,
                  )}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${getBookingStatusDotClass(booking.status)}`} />
                  {formatStatusLabel(booking.status)}
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] ${getInvoiceStatusBadgeClass(
                    booking.invoiceStatus,
                  )}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${getInvoiceStatusDotClass(booking.invoiceStatus)}`} />
                  {formatStatusLabel(booking.invoiceStatus)}
                </span>
              </div>
              <p className="mt-1 text-xs text-zinc-400">
                {booking.customer.companyName} · VAT{' '}
                <span className="font-mono text-zinc-300">
                  {booking.customer.vatNumber}
                </span>{' '}
                · HubSpot Deal{' '}
                <span className="font-mono text-zinc-300">
                  {booking.hubspotDealId ?? 'N/A'}
                </span>
              </p>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>
                {loading ? 'Loading booking detail...' : 'Preparing inspector...'}
              </span>
            </div>
          )}

          <div className="flex shrink-0 items-center gap-2">
            {booking && (
              <button
                type="button"
                onClick={onOpenManifest}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-zinc-850 px-3 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:border-[#D99B52]/60 hover:bg-zinc-800"
              >
                <FileText className="h-3.5 w-3.5 text-[#D99B52]" />
                <span>Dispatch Manifest</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspector"
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {booking && (
          <div className="flex-1 space-y-6 overflow-y-auto p-6">
            {/* Lifecycle Stepper & Actions */}
            <section className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Dispatch Lifecycle
                </h3>
                <span className="font-mono text-sm font-semibold tabular-nums text-zinc-100">
                  {formatEur(booking.totalAmountEur)}
                </span>
              </div>

              {booking.status === 'CANCELLED' ? (
                <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 font-mono text-xs text-rose-300">
                  Booking Cancelled — terminal state.
                </div>
              ) : (
                <div className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                  {BOOKING_LIFECYCLE_STEPS.map((step, index) => {
                    const currentIdx = BOOKING_LIFECYCLE_STEPS.indexOf(booking.status);
                    const isDone = index < currentIdx || booking.status === 'COMPLETED';
                    const isCurrent = step === booking.status;

                    return (
                      <div
                        key={step}
                        className={`rounded-lg border px-2 py-1.5 text-center font-mono text-[10px] ${
                          isCurrent
                            ? 'border-amber-500/60 bg-amber-500/15 font-semibold text-amber-200'
                            : isDone
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : 'border-zinc-800 bg-zinc-900 text-zinc-500'
                        }`}
                      >
                        {step.replace(/_/g, ' ')}
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-3 text-xs">
                <div className="font-mono text-[11px] tabular-nums text-zinc-400">
                  <span>
                    {booking.startDate} → {booking.endDate}
                  </span>
                  <span className="mx-2 text-zinc-400">|</span>
                  <span>OUT {SLOT_WINDOW_LABELS[booking.dispatchSlot]}</span>
                  <span className="mx-1 text-zinc-400">/</span>
                  <span>IN {SLOT_WINDOW_LABELS[booking.returnSlot]}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {nextTargets.map((target) => {
                    const isCancel = target === 'CANCELLED';
                    const disabled =
                      isBookingPending ||
                      (target === 'COMPLETED' && !allInspectionGradesSelected);

                    return (
                      <button
                        key={target}
                        type="button"
                        disabled={disabled}
                        onClick={() => handleTransitionClick(target)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                          isCancel
                            ? 'border border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25'
                            : 'bg-[#D99B52] text-zinc-950 hover:bg-[#E3AA66]'
                        }`}
                      >
                        {isBookingPending && (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        )}
                        <span>{BOOKING_TRANSITION_ACTION_LABELS[target]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Equipment Items & Post-Return Inspection Grading Form */}
            <section className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ClipboardCheck className="h-4 w-4 text-amber-400" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Serialized Equipment ({booking.items.length})
                  </h3>
                </div>
                {inInspection && (
                  <span className="rounded border border-orange-500/30 bg-orange-500/10 px-2 py-0.5 text-[10px] font-medium text-orange-300">
                    Grade every item before completing booking
                  </span>
                )}
              </div>

              <div className="mt-3 space-y-2.5">
                {booking.items.map((item) => {
                  const draft = inspectionDrafts[item.assetId] ?? {
                    grade: 'PASS_CLEAN' as InspectionGrade,
                    notes: '',
                  };

                  return (
                    <div
                      key={item.id}
                      className="rounded-lg border border-zinc-800 bg-zinc-900 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-amber-300">
                              {item.assetTag}
                            </span>
                            <span className="text-xs font-medium text-zinc-100">
                              {item.assetName}
                            </span>
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-zinc-500">
                            SN: {item.serialNumber} · {formatEur(item.quotedDailyRateEur)}/day
                          </div>
                        </div>

                        <span
                          className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] ${getInspectionGradeBadgeClass(
                            item.inspectionGrade,
                          )}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${getInspectionGradeDotClass(item.inspectionGrade)}`} />
                          {formatStatusLabel(item.inspectionGrade)}
                        </span>
                      </div>

                      {inInspection && (
                        <div className="mt-3 grid grid-cols-1 gap-2 border-t border-zinc-800 pt-3 sm:grid-cols-3">
                          <select
                            aria-label={`Inspection grade for ${item.assetTag}`}
                            value={draft.grade}
                            disabled={isBookingPending}
                            onChange={(e) =>
                              setInspectionDrafts((prev) => ({
                                ...prev,
                                [item.assetId]: {
                                  ...draft,
                                  grade: e.target.value as InspectionGrade,
                                },
                              }))
                            }
                            className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
                          >
                            <option value="PASS_CLEAN">PASS_CLEAN</option>
                            <option value="MINOR_WEAR">MINOR_WEAR</option>
                            <option value="DAMAGE_HOLD">DAMAGE_HOLD</option>
                          </select>

                          <input
                            type="text"
                            value={draft.notes}
                            disabled={isBookingPending}
                            onChange={(e) =>
                              setInspectionDrafts((prev) => ({
                                ...prev,
                                [item.assetId]: {
                                  ...draft,
                                  notes: e.target.value,
                                },
                              }))
                            }
                            placeholder={
                              draft.grade === 'DAMAGE_HOLD'
                                ? 'Required fault / maintenance hold details...'
                                : 'QC bench notes (optional)'
                            }
                            className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none sm:col-span-2"
                          />
                        </div>
                      )}

                      {!inInspection && item.inspectionNotes && (
                        <p className="mt-2 text-[11px] text-zinc-400">
                          Inspection note: {item.inspectionNotes}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Booking-Scoped Triage Requests */}
            {booking.triageRequests.length > 0 && (
              <section className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Booking Triage Requests ({booking.triageRequests.length})
                </h3>
                <div className="mt-3 space-y-2.5">
                  {booking.triageRequests.map((tr) => {
                    const isTriagePending = pendingTriageIds.has(tr.id) || isBookingPending;
                    const canDecide = tr.status === 'AWAITING_APPROVAL';
                    const editorOpen = canDecide && editingTriageIds.has(tr.id);
                    return (
                      <div
                        key={tr.id}
                        className="rounded-lg border border-zinc-800 bg-zinc-900 p-3 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[10px] ${getTriageStatusBadgeClass(
                                tr.status,
                              )}`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${getTriageStatusDotClass(tr.status)}`} />
                              {formatStatusLabel(tr.status)}
                            </span>
                            {tr.parsedIntent && (
                              <span
                                className={`inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[10px] ${getTriageIntentBadgeClass(
                                  tr.parsedIntent,
                                )}`}
                              >
                                <span className={`h-1.5 w-1.5 rounded-full ${getTriageIntentDotClass(tr.parsedIntent)}`} />
                                {formatStatusLabel(tr.parsedIntent)}
                              </span>
                            )}
                          </div>
                          {tr.proposedPatch && (
                            <span className="font-mono text-[11px] text-[#E7B574]">
                              +{formatEur(tr.proposedPatch.deltaAmountEur)}
                            </span>
                          )}
                        </div>
                        <p className="mt-2 text-zinc-300">“{tr.rawMessage}”</p>
                        {tr.proposedPatch && (
                          <p className="mt-1 text-[11px] text-zinc-400">
                            Patch: {tr.proposedPatch.summary}
                          </p>
                        )}
                        {tr.conflictDetail && (
                          <p className="mt-1 flex items-center gap-1 text-[11px] text-rose-300">
                            <AlertTriangle className="h-3 w-3" />
                            {tr.conflictDetail}
                          </p>
                        )}
                        {canDecide && (
                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={isTriagePending}
                              onClick={() => togglePatchEditor(tr.id)}
                              className={`inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                                editorOpen
                                  ? 'border-[#D99B52] bg-[#D99B52]/15 text-[#F3D2A2]'
                                  : 'border-white/[0.10] bg-zinc-900 text-zinc-200 hover:border-white/[0.22]'
                              }`}
                            >
                              <SlidersHorizontal className="h-3 w-3 text-[#D99B52]" />
                              <span>Modify Patch</span>
                            </button>
                            <button
                              type="button"
                              disabled={
                                isTriagePending ||
                                tr.conflictFree === false ||
                                tr.parsedIntent === 'MANUAL_REVIEW'
                              }
                              onClick={() => void onDecideTriage(tr.id, 'APPROVE')}
                              className="inline-flex items-center gap-1 rounded bg-[#D99B52] px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-[#E3AA66] disabled:opacity-40"
                            >
                              {isTriagePending ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-3 w-3" />
                              )}
                              <span>Approve &amp; Apply</span>
                            </button>
                            <button
                              type="button"
                              disabled={isTriagePending}
                              onClick={() => void onDecideTriage(tr.id, 'REJECT')}
                              className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/25 disabled:opacity-40"
                            >
                              <XCircle className="h-3 w-3" />
                              <span>Reject</span>
                            </button>
                          </div>
                        )}
                        {editorOpen && (
                          <TriagePatchEditor
                            triage={tr}
                            booking={booking}
                            allBookings={allBookings}
                            catalogAssets={catalogAssets}
                            disabled={isTriagePending}
                            compact
                            onCancel={() => togglePatchEditor(tr.id, false)}
                            onApproveOverride={(overridePatch) => {
                              togglePatchEditor(tr.id, false);
                              void onDecideTriage(tr.id, 'APPROVE', overridePatch);
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* HubSpot / ERP Integration Audit Trail */}
            <section className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    HubSpot / ERP Integration Audit Trail
                  </h3>
                  <p className="mt-0.5 font-mono text-[11px] text-zinc-500">
                    HubSpot: {booking.hubspotSyncStatus} · Invoice Ref:{' '}
                    {booking.externalInvoiceRef ?? 'Pending'}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-400">
                    <input
                      type="checkbox"
                      checked={simulate503}
                      onChange={(e) => setSimulate503(e.target.checked)}
                      className="rounded border-zinc-700 bg-zinc-900 text-amber-500 focus:ring-0"
                    />
                    <span>Simulate 503 Retry</span>
                  </label>

                  <button
                    type="button"
                    disabled={isBookingPending}
                    onClick={() => onResync(booking.id, simulate503)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:border-amber-500/50 hover:bg-zinc-700 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${isBookingPending ? 'animate-spin' : ''}`}
                    />
                    <span>Resync</span>
                  </button>
                </div>
              </div>

              {booking.syncLogs.length === 0 ? (
                <p className="mt-3 font-mono text-xs text-zinc-500">
                  No integration sync events logged yet.
                </p>
              ) : (
                <div className="mt-3 space-y-2">
                  {booking.syncLogs.map((log) => {
                    const expanded = expandedLogIds.has(log.id);
                    return (
                      <div
                        key={log.id}
                        className="rounded-lg border border-zinc-800 bg-zinc-900 p-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => toggleLogExpand(log.id)}
                              className="text-zinc-400 hover:text-zinc-200"
                              aria-label="Toggle payload details"
                            >
                              {expanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <span className="font-mono text-[11px] font-semibold text-zinc-200">
                              {TARGET_SYSTEM_LABELS[log.targetSystem]}
                            </span>
                            <span className="font-mono text-[11px] text-zinc-400">
                              {log.operation}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[10px] ${getSyncStatusBadgeClass(
                                log.status,
                              )}`}
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${getSyncStatusDotClass(log.status)}`} />
                              {log.status}
                            </span>
                          </div>

                          <div className="font-mono text-[10px] tabular-nums text-zinc-500">
                            {log.latencyMs}ms · {formatDateTimeUtc(log.createdAt)}
                          </div>
                        </div>

                        {log.errorMessage && (
                          <div className="mt-1.5 rounded border border-rose-500/30 bg-rose-500/10 px-2 py-1 font-mono text-[11px] text-rose-300">
                            {log.errorMessage}
                          </div>
                        )}

                        {expanded && (
                          <div className="mt-2 grid grid-cols-1 gap-2 border-t border-zinc-800 pt-2 font-mono text-[10px] text-zinc-300">
                            {log.celeryTaskId && (
                              <div className="text-zinc-500">
                                Celery Task: {log.celeryTaskId}
                              </div>
                            )}
                            <div>
                              <span className="text-zinc-500">Payload Sent:</span>
                              <pre className="mt-1 overflow-x-auto rounded bg-zinc-950 p-2 text-[10px] text-zinc-300">
                                {JSON.stringify(log.payloadSent, null, 2)}
                              </pre>
                            </div>
                            {log.responseReceived && (
                              <div>
                                <span className="text-zinc-500">Response:</span>
                                <pre className="mt-1 overflow-x-auto rounded bg-zinc-950 p-2 text-[10px] text-emerald-300">
                                  {JSON.stringify(log.responseReceived, null, 2)}
                                </pre>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}
      </aside>
    </div>
  );
}
