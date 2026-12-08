import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  MessageSquarePlus,
  Send,
  SlidersHorizontal,
  XCircle,
} from 'lucide-react';
import type {
  AssetDto,
  BookingSummaryDto,
  ProposedPatchDto,
  TriageRequestDto,
  TriageSourceChannel,
  TriageStatus,
} from '../../types/api';
import {
  formatDateTimeUtc,
  formatEur,
  formatStatusLabel,
  getTriageIntentBadgeClass,
  getTriageIntentDotClass,
  getTriageStatusBadgeClass,
  getTriageStatusDotClass,
  SLOT_WINDOW_LABELS,
  TRIAGE_CHANNEL_LABELS,
} from '../../utils/format';
import { TriagePatchEditor } from './TriagePatchEditor';

interface TriageQueueTabProps {
  triageItems: TriageRequestDto[];
  bookings: BookingSummaryDto[];
  catalogAssets: AssetDto[];
  statusFilter: TriageStatus | '';
  onStatusFilterChange: (status: TriageStatus | '') => void;
  onDecideTriage: (
    triageId: string,
    decision: 'APPROVE' | 'REJECT',
    overridePatch?: ProposedPatchDto,
  ) => void;
  onSubmitOpsTriage: (
    bookingId: string,
    sourceChannel: TriageSourceChannel,
    rawMessage: string,
  ) => Promise<void>;
  onOpenBooking: (bookingId: string) => void;
  pendingTriageIds: Set<string>;
  pendingBookingIds: Set<string>;
}

const TRIAGE_STATUS_OPTIONS: Array<{ value: TriageStatus | ''; label: string }> = [
  { value: '', label: 'All Triage Requests' },
  { value: 'AWAITING_APPROVAL', label: 'Awaiting Approval' },
  { value: 'QUEUED_FOR_AI', label: 'Queued for AI' },
  { value: 'APPROVED_APPLIED', label: 'Approved & Applied' },
  { value: 'REJECTED', label: 'Rejected' },
];

export function TriageQueueTab({
  triageItems,
  bookings,
  catalogAssets,
  statusFilter,
  onStatusFilterChange,
  onDecideTriage,
  onSubmitOpsTriage,
  onOpenBooking,
  pendingTriageIds,
  pendingBookingIds,
}: TriageQueueTabProps) {
  const [composerOpen, setComposerOpen] = useState(false);
  const [selectedBookingId, setSelectedBookingId] = useState('');
  const [sourceChannel, setSourceChannel] =
    useState<TriageSourceChannel>('INBOUND_EMAIL_SIM');
  const [rawMessage, setRawMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [editingTriageIds, setEditingTriageIds] = useState<Set<string>>(new Set());

  const bookingsById = useMemo(() => new Map(bookings.map((b) => [b.id, b])), [bookings]);

  function toggleEditor(triageId: string, forceOpen?: boolean) {
    setEditingTriageIds((prev) => {
      const next = new Set(prev);
      const shouldOpen = forceOpen !== undefined ? forceOpen : !next.has(triageId);
      if (shouldOpen) next.add(triageId);
      else next.delete(triageId);
      return next;
    });
  }

  const activeBookings = bookings.filter(
    (b) => b.status !== 'COMPLETED' && b.status !== 'CANCELLED',
  );

  async function handleComposerSubmit(e: React.FormEvent) {
    e.preventDefault();
    const targetBookingId = selectedBookingId || activeBookings[0]?.id || '';
    if (!targetBookingId || !rawMessage.trim()) return;
    setSubmitting(true);
    try {
      await onSubmitOpsTriage(targetBookingId, sourceChannel, rawMessage.trim());
      setRawMessage('');
      setComposerOpen(false);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900 p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {TRIAGE_STATUS_OPTIONS.map((opt) => (
            <button
              key={opt.value || 'ALL_TRIAGE'}
              type="button"
              onClick={() => onStatusFilterChange(opt.value)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                statusFilter === opt.value
                  ? 'border-[#D99B52]/50 bg-zinc-850 text-zinc-100'
                  : 'border-white/[0.07] bg-zinc-950 text-zinc-300 hover:border-white/[0.16] hover:text-zinc-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={activeBookings.length === 0}
          onClick={() => {
            if (!selectedBookingId && activeBookings[0]) {
              setSelectedBookingId(activeBookings[0].id);
            }
            setComposerOpen((prev) => !prev);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:border-amber-500/50 hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <MessageSquarePlus className="h-3.5 w-3.5 text-amber-400" />
          <span>Log Inbound / Ops Request</span>
        </button>
      </div>

      {composerOpen && (
        <form
          onSubmit={handleComposerSubmit}
          className="space-y-3 rounded-xl border border-amber-500/30 bg-zinc-900 p-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-300">
              Queue Exception Message for Celery AI Triage
            </h3>
            <button
              type="button"
              onClick={() => setComposerOpen(false)}
              className="text-xs text-zinc-400 hover:text-zinc-200"
            >
              Cancel
            </button>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <label className="block text-xs">
              <span className="mb-1 block text-zinc-400">Active Booking</span>
              <select
                value={selectedBookingId || activeBookings[0]?.id || ''}
                onChange={(e) => setSelectedBookingId(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              >
                {activeBookings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bookingRef} — {b.customerCompanyName} ({b.startDate} → {b.endDate})
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs">
              <span className="mb-1 block text-zinc-400">Source Channel</span>
              <select
                value={sourceChannel}
                onChange={(e) =>
                  setSourceChannel(e.target.value as TriageSourceChannel)
                }
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              >
                <option value="INBOUND_EMAIL_SIM">Inbound Email</option>
                <option value="OPS_DESK">Ops Desk</option>
                <option value="CLIENT_PORTAL">Client Portal</option>
              </select>
            </label>
          </div>

          <label className="block text-xs">
            <span className="mb-1 block text-zinc-400">Customer / Crew Message</span>
            <textarea
              rows={2}
              required
              value={rawMessage}
              onChange={(e) => setRawMessage(e.target.value)}
              placeholder="e.g. Extend rental by 2 extra days, or add Astera Titan Tube kit EF-LGT-002..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none"
            />
          </label>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting || !rawMessage.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#D99B52] px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-[#E3AA66] disabled:opacity-50"
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>Queue for AI Analysis</span>
            </button>
          </div>
        </form>
      )}

      {triageItems.length === 0 ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 px-6 py-16 text-center">
          <SlidersHorizontal className="mx-auto h-8 w-8 text-zinc-400" />
          <p className="mt-3 text-sm font-medium text-zinc-300">
            Exception Triage Queue is clear
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            Schedule extensions, slot changes, add-on gear requests, and field fault
            reports appear here after Celery worker analysis.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {triageItems.map((item) => {
            const isPending =
              pendingTriageIds.has(item.id) || pendingBookingIds.has(item.bookingId);
            const canDecide = item.status === 'AWAITING_APPROVAL';
            const patch = item.proposedPatch;
            const editorOpen = canDecide && editingTriageIds.has(item.id);

            return (
              <article
                key={item.id}
                data-testid={`triage-card-${item.bookingRef}`}
                className="rounded-xl border border-zinc-800 bg-zinc-900 p-4 transition-colors hover:border-zinc-700"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenBooking(item.bookingId)}
                      className="rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-[#E7B574] hover:border-[#D99B52]"
                    >
                      {item.bookingRef}
                    </button>
                    <span className="text-xs font-medium text-zinc-200">
                      {item.customerCompanyName}
                    </span>
                    <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-[10px] font-medium text-zinc-400">
                      {TRIAGE_CHANNEL_LABELS[item.sourceChannel]}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] font-medium ${getTriageStatusBadgeClass(
                        item.status,
                      )}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${getTriageStatusDotClass(item.status)}`} />
                      {formatStatusLabel(item.status)}
                    </span>
                    {item.parsedIntent && (
                      <span
                        className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] font-medium ${getTriageIntentBadgeClass(
                          item.parsedIntent,
                        )}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${getTriageIntentDotClass(item.parsedIntent)}`} />
                        {formatStatusLabel(item.parsedIntent)}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {item.conflictFree === true && (
                      <span className="inline-flex items-center gap-1.5 rounded border border-white/[0.09] bg-zinc-900 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-200">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                        CONFLICT FREE
                      </span>
                    )}
                    {item.conflictFree === false && (
                      <span className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-rose-200">
                        <AlertTriangle className="h-3 w-3" />
                        OVERLAP DETECTED
                      </span>
                    )}
                    <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                      {formatDateTimeUtc(item.createdAt)}
                    </span>
                  </div>
                </div>

                <div className="mt-3 rounded-lg border border-zinc-800 bg-zinc-950/80 p-3 text-xs text-zinc-200">
                  <span className="mr-2 font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                    Raw Message:
                  </span>
                  <span>“{item.rawMessage}”</span>
                </div>

                {item.conflictDetail && (
                  <div className="mt-2 rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-300">
                    {item.conflictDetail}
                  </div>
                )}

                <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
                  <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 lg:col-span-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                        Proposed Schedule / Gear Patch
                      </span>
                      {item.parserMode && (
                        <span className="font-mono text-[10px] text-zinc-500">
                          {item.parserMode}
                          {item.confidenceScore !== null
                            ? ` · conf ${item.confidenceScore.toFixed(3)}`
                            : ''}
                        </span>
                      )}
                    </div>

                    {patch ? (
                      <div className="mt-2 space-y-2 text-xs">
                        <p className="text-zinc-200">{patch.summary}</p>
                        <div className="flex flex-wrap gap-2 font-mono text-[11px] tabular-nums">
                          {patch.newEndDate && (
                            <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-indigo-300">
                              newEndDate: {patch.newEndDate}
                            </span>
                          )}
                          {patch.newDispatchSlot && (
                            <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-cyan-300">
                              newDispatchSlot: {SLOT_WINDOW_LABELS[patch.newDispatchSlot]}
                            </span>
                          )}
                          {patch.newReturnSlot && (
                            <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-cyan-300">
                              newReturnSlot: {SLOT_WINDOW_LABELS[patch.newReturnSlot]}
                            </span>
                          )}
                          {patch.addAssetTag && (
                            <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-emerald-300">
                              addAsset: {patch.addAssetTag}
                            </span>
                          )}
                          {patch.faultAssetTag && (
                            <span className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-rose-300">
                              faultAsset: {patch.faultAssetTag}
                            </span>
                          )}
                          <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-semibold text-amber-300">
                            deltaAmountEur: +{formatEur(patch.deltaAmountEur)}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <p className="mt-2 font-mono text-xs text-zinc-500">
                        Awaiting Celery worker parsing...
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
                    <div className="text-[11px] text-zinc-400">
                      {canDecide
                        ? 'Human-in-the-loop lock: Approve acquires MySQL FOR UPDATE before mutating booking.'
                        : item.resolvedAt
                          ? `Resolved ${formatDateTimeUtc(item.resolvedAt)}`
                          : 'Waiting for Celery worker completion'}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canDecide && (
                        <button
                          type="button"
                          disabled={isPending}
                          onClick={() => toggleEditor(item.id)}
                          className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors disabled:opacity-40 ${
                            editorOpen
                              ? 'border-[#D99B52] bg-[#D99B52]/15 text-[#F3D2A2]'
                              : 'border-white/[0.10] bg-zinc-900 text-zinc-200 hover:border-white/[0.22]'
                          }`}
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5 text-[#D99B52]" />
                          <span>Modify Patch</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={!canDecide || isPending || item.conflictFree === false || item.parsedIntent === 'MANUAL_REVIEW'}
                        onClick={() => onDecideTriage(item.id, 'APPROVE')}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#D99B52] px-3 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-[#E3AA66] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        <span>Approve</span>
                      </button>

                      <button
                        type="button"
                        disabled={!canDecide || isPending}
                        onClick={() => onDecideTriage(item.id, 'REJECT')}
                        className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-2 text-xs font-medium text-rose-200 transition-colors hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <XCircle className="h-3.5 w-3.5" />
                        )}
                        <span>Reject</span>
                      </button>
                    </div>
                  </div>
                </div>

                {editorOpen && (
                  <TriagePatchEditor
                    triage={item}
                    booking={bookingsById.get(item.bookingId)}
                    allBookings={bookings}
                    catalogAssets={catalogAssets}
                    disabled={isPending}
                    onCancel={() => toggleEditor(item.id, false)}
                    onApproveOverride={(overridePatch) => {
                      toggleEditor(item.id, false);
                      onDecideTriage(item.id, 'APPROVE', overridePatch);
                    }}
                  />
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
