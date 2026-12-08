import { useCallback, useEffect, useRef, useState } from 'react';
import { Boxes, CalendarRange, ClipboardList, SlidersHorizontal } from 'lucide-react';
import {
  createBooking,
  decideTriageRequest,
  fetchAssets,
  fetchBookingDetail,
  fetchBookings,
  fetchHealth,
  fetchTriageRequests,
  isTriageApproveResponse,
  releaseAssetMaintenance,
  resyncBooking,
  submitTriageRequest,
  transitionBooking,
} from '../../api/client';
import type {
  AssetCategory,
  AssetConditionStatus,
  AssetDto,
  BookingDetailDto,
  BookingsMetricsDto,
  BookingStatus,
  BookingSummaryDto,
  CreateBookingPayload,
  CustomerDto,
  HealthResponseDto,
  ItemInspectionInput,
  ProposedPatchDto,
  TriageRequestDto,
  TriageSourceChannel,
  TriageStatus,
} from '../../types/api';
import { AssetFleetTab } from './AssetFleetTab';
import { BookingInspectorDrawer } from './BookingInspectorDrawer';
import { BookingsBoardTab } from './BookingsBoardTab';
import { DispatchManifestModal } from './DispatchManifestModal';
import { FleetTimelineTab } from './FleetTimelineTab';
import { NewBookingModal } from './NewBookingModal';
import { SystemStatusFooter } from './SystemStatusFooter';
import { TelemetryKpiHeader } from './TelemetryKpiHeader';
import { TriageQueueTab } from './TriageQueueTab';

type OpsTab = 'bookings' | 'timeline' | 'fleet' | 'triage';

const EMPTY_METRICS: BookingsMetricsDto = {
  activeDispatchesCount: 0,
  totalFleetCount: 0,
  utilizedFleetCount: 0,
  fleetUtilizationPct: 0,
  pendingTriageCount: 0,
  inspectionOrHoldCount: 0,
  syncHealthyPct: 100,
};

interface OpsControlRoomProps {
  customers: CustomerDto[];
  pendingBookingIds: Set<string>;
  pendingTriageIds: Set<string>;
  pendingAssetIds: Set<number>;
  onBookingPending: (bookingId: string, active: boolean) => void;
  onTriagePending: (triageId: string, active: boolean) => void;
  onAssetPending: (assetId: number, active: boolean) => void;
  onMetricsTriageCountChange: (count: number) => void;
  onBannerError: (message: string | null) => void;
}

export function OpsControlRoom({
  customers,
  pendingBookingIds,
  pendingTriageIds,
  pendingAssetIds,
  onBookingPending,
  onTriagePending,
  onAssetPending,
  onMetricsTriageCountChange,
  onBannerError,
}: OpsControlRoomProps) {
  const [activeTab, setActiveTab] = useState<OpsTab>('bookings');
  const [livePolling, setLivePolling] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [health, setHealth] = useState<HealthResponseDto | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<BookingsMetricsDto>(EMPTY_METRICS);
  const [bookings, setBookings] = useState<BookingSummaryDto[]>([]);
  const [allBookings, setAllBookings] = useState<BookingSummaryDto[]>([]);
  const [assets, setAssets] = useState<AssetDto[]>([]);
  const [allAssets, setAllAssets] = useState<AssetDto[]>([]);
  const [triageItems, setTriageItems] = useState<TriageRequestDto[]>([]);
  const [allTriageItems, setAllTriageItems] = useState<TriageRequestDto[]>([]);

  // Filters
  const [bookingStatusFilter, setBookingStatusFilter] = useState<BookingStatus | ''>('');
  const [bookingCustomerFilter, setBookingCustomerFilter] = useState<number | ''>('');
  const [bookingSearch, setBookingSearch] = useState('');
  const [assetCategoryFilter, setAssetCategoryFilter] = useState<AssetCategory | ''>('');
  const [assetConditionFilter, setAssetConditionFilter] = useState<
    AssetConditionStatus | ''
  >('');
  const [triageStatusFilter, setTriageStatusFilter] = useState<TriageStatus | ''>('');

  // Inspector & Modal
  const [selectedBookingId, setSelectedBookingId] = useState<string | null>(null);
  const [selectedBookingDetail, setSelectedBookingDetail] =
    useState<BookingDetailDto | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [newBookingOpen, setNewBookingOpen] = useState(false);
  const [manifestOpen, setManifestOpen] = useState(false);
  const selectedBookingIdRef = useRef<string | null>(null);
  const detailReqSeqRef = useRef<number>(0);

  const refreshAll = useCallback(
    async (silent = false) => {
      if (!silent) setIsRefreshing(true);
      try {
        const hasBookingFilter =
          bookingStatusFilter !== '' ||
          bookingCustomerFilter !== '' ||
          bookingSearch.trim() !== '';
        const hasAssetFilter =
          assetCategoryFilter !== '' || assetConditionFilter !== '';
        const hasTriageFilter = triageStatusFilter !== '';

        const [
          healthRes,
          bookingsRes,
          unfilteredBookingsRes,
          assetsRes,
          unfilteredAssetsRes,
          triageRes,
          unfilteredTriageRes,
        ] = await Promise.all([
          fetchHealth().catch((err: unknown) => {
            setHealthError(
              err instanceof Error ? err.message : 'Health check unreachable',
            );
            return null;
          }),
          fetchBookings({
            status: bookingStatusFilter,
            customerId:
              bookingCustomerFilter === '' ? undefined : bookingCustomerFilter,
            search: bookingSearch,
          }),
          hasBookingFilter ? fetchBookings({}) : Promise.resolve(null),
          fetchAssets({
            category: assetCategoryFilter,
            conditionStatus: assetConditionFilter,
          }),
          hasAssetFilter ? fetchAssets({}) : Promise.resolve(null),
          fetchTriageRequests(triageStatusFilter),
          hasTriageFilter ? fetchTriageRequests('') : Promise.resolve(null),
        ]);

        if (healthRes) {
          setHealth(healthRes);
          setHealthError(null);
        }
        setBookings(bookingsRes.items);
        setAllBookings(unfilteredBookingsRes ? unfilteredBookingsRes.items : bookingsRes.items);
        setMetrics(bookingsRes.metrics);
        onMetricsTriageCountChange(bookingsRes.metrics.pendingTriageCount);
        setAssets(assetsRes.items);
        setAllAssets(unfilteredAssetsRes ? unfilteredAssetsRes.items : assetsRes.items);
        setTriageItems(triageRes.items);
        setAllTriageItems(unfilteredTriageRes ? unfilteredTriageRes.items : triageRes.items);

        const targetBookingId = selectedBookingIdRef.current;
        if (targetBookingId) {
          const detail = await fetchBookingDetail(targetBookingId);
          if (selectedBookingIdRef.current === targetBookingId) {
            setSelectedBookingDetail(detail);
          }
        }
      } catch (err: unknown) {
        if (!silent) {
          onBannerError(
            err instanceof Error ? err.message : 'Failed to refresh operations data',
          );
        }
      } finally {
        if (!silent) setIsRefreshing(false);
      }
    },
    [
      bookingStatusFilter,
      bookingCustomerFilter,
      bookingSearch,
      assetCategoryFilter,
      assetConditionFilter,
      triageStatusFilter,
      selectedBookingId,
      onMetricsTriageCountChange,
      onBannerError,
    ],
  );

  useEffect(() => {
    void refreshAll(false);
  }, [refreshAll]);

  useEffect(() => {
    if (!livePolling) return;
    const timer = window.setInterval(() => {
      void refreshAll(true);
    }, 3000);
    return () => {
      window.clearInterval(timer);
    };
  }, [livePolling, refreshAll]);

  function handleCloseInspector() {
    selectedBookingIdRef.current = null;
    detailReqSeqRef.current += 1;
    setSelectedBookingId(null);
    setSelectedBookingDetail(null);
    setManifestOpen(false);
    setLoadingDetail(false);
  }

  async function handleOpenBooking(bookingId: string) {
    selectedBookingIdRef.current = bookingId;
    const reqSeq = ++detailReqSeqRef.current;
    setSelectedBookingId(bookingId);
    if (selectedBookingDetail?.id !== bookingId) {
      setSelectedBookingDetail(null);
    }
    setLoadingDetail(true);
    onBannerError(null);
    try {
      const detail = await fetchBookingDetail(bookingId);
      if (
        selectedBookingIdRef.current === bookingId &&
        detailReqSeqRef.current === reqSeq
      ) {
        setSelectedBookingDetail(detail);
      }
    } catch (err: unknown) {
      if (selectedBookingIdRef.current === bookingId) {
        onBannerError(
          err instanceof Error ? err.message : 'Failed to load booking detail',
        );
      }
    } finally {
      if (
        selectedBookingIdRef.current === bookingId &&
        detailReqSeqRef.current === reqSeq
      ) {
        setLoadingDetail(false);
      }
    }
  }

  async function handleCreateBooking(payload: CreateBookingPayload) {
    const created = await createBooking(payload);
    selectedBookingIdRef.current = created.id;
    detailReqSeqRef.current += 1;
    setSelectedBookingId(created.id);
    setSelectedBookingDetail(created);
    setLoadingDetail(false);
    await refreshAll(true);
    return created;
  }

  async function handleTransitionBooking(
    bookingId: string,
    targetStatus: BookingStatus,
    itemInspections?: ItemInspectionInput[],
  ) {
    onBookingPending(bookingId, true);
    onBannerError(null);
    try {
      const updated = await transitionBooking(bookingId, {
        targetStatus,
        itemInspections,
      });
      if (selectedBookingIdRef.current === bookingId) {
        setSelectedBookingDetail(updated);
      }
      await refreshAll(true);
    } catch (err: unknown) {
      onBannerError(
        err instanceof Error ? err.message : 'Failed to transition booking status',
      );
    } finally {
      onBookingPending(bookingId, false);
    }
  }

  async function handleResyncBooking(bookingId: string, simulateFailure: boolean) {
    onBookingPending(bookingId, true);
    onBannerError(null);
    try {
      const updated = await resyncBooking(bookingId, simulateFailure);
      if (selectedBookingIdRef.current === bookingId) {
        setSelectedBookingDetail(updated);
      }
      await refreshAll(true);
    } catch (err: unknown) {
      onBannerError(
        err instanceof Error ? err.message : 'Failed to queue booking resync',
      );
    } finally {
      onBookingPending(bookingId, false);
    }
  }

  async function handleReleaseHold(assetId: number) {
    onAssetPending(assetId, true);
    onBannerError(null);
    try {
      await releaseAssetMaintenance(assetId, 'Cleared by Ops QC bench');
      await refreshAll(true);
    } catch (err: unknown) {
      onBannerError(
        err instanceof Error ? err.message : 'Failed to release maintenance hold',
      );
    } finally {
      onAssetPending(assetId, false);
    }
  }

  async function handleDecideTriage(
    triageId: string,
    decision: 'APPROVE' | 'REJECT',
    overridePatch?: ProposedPatchDto,
  ) {
    const targetBookingId =
      allTriageItems.find((t) => t.id === triageId)?.bookingId ??
      triageItems.find((t) => t.id === triageId)?.bookingId ??
      selectedBookingDetail?.triageRequests.find((t) => t.id === triageId)
        ?.bookingId ??
      null;

    onTriagePending(triageId, true);
    if (targetBookingId) {
      onBookingPending(targetBookingId, true);
    }
    onBannerError(null);
    try {
      const res = await decideTriageRequest(triageId, {
        decision,
        ...(overridePatch ? { overridePatch } : {}),
      });
      if (
        isTriageApproveResponse(res) &&
        selectedBookingIdRef.current === res.booking.id
      ) {
        setSelectedBookingDetail(res.booking);
      }
      await refreshAll(true);
    } catch (err: unknown) {
      onBannerError(
        err instanceof Error ? err.message : 'Failed to process triage decision',
      );
    } finally {
      onTriagePending(triageId, false);
      if (targetBookingId) {
        onBookingPending(targetBookingId, false);
      }
    }
  }

  async function handleSubmitOpsTriage(
    bookingId: string,
    sourceChannel: TriageSourceChannel,
    rawMessage: string,
  ) {
    onBannerError(null);
    try {
      await submitTriageRequest({ bookingId, sourceChannel, rawMessage });
      await refreshAll(true);
    } catch (err: unknown) {
      onBannerError(
        err instanceof Error ? err.message : 'Failed to submit triage request',
      );
      throw err;
    }
  }

  return (
    <>
      <div className="print-hide-when-manifest space-y-5">
        <TelemetryKpiHeader
          metrics={metrics}
          onOpenNewBooking={() => setNewBookingOpen(true)}
        />

      {/* Primary Workspace Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-white/[0.08] pb-2.5">
        <button
          type="button"
          onClick={() => setActiveTab('bookings')}
          className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
            activeTab === 'bookings'
              ? 'border-[#D99B52]/50 bg-zinc-850 text-zinc-100'
              : 'border-white/[0.07] bg-zinc-900 text-zinc-300 hover:border-white/[0.15] hover:text-zinc-100'
          }`}
        >
          <ClipboardList className={`h-4 w-4 ${activeTab === 'bookings' ? 'text-[#D99B52]' : 'text-zinc-400'}`} />
          <span>Dispatch Ledger</span>
          <span className="rounded border border-white/[0.07] bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-zinc-300">
            {bookings.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('timeline')}
          className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
            activeTab === 'timeline'
              ? 'border-[#D99B52]/50 bg-zinc-850 text-zinc-100'
              : 'border-white/[0.07] bg-zinc-900 text-zinc-300 hover:border-white/[0.15] hover:text-zinc-100'
          }`}
        >
          <CalendarRange className={`h-4 w-4 ${activeTab === 'timeline' ? 'text-[#D99B52]' : 'text-zinc-400'}`} />
          <span>Fleet Timeline</span>
          <span className="rounded border border-white/[0.07] bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-zinc-300">
            14d
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('fleet')}
          className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
            activeTab === 'fleet'
              ? 'border-[#D99B52]/50 bg-zinc-850 text-zinc-100'
              : 'border-white/[0.07] bg-zinc-900 text-zinc-300 hover:border-white/[0.15] hover:text-zinc-100'
          }`}
        >
          <Boxes className={`h-4 w-4 ${activeTab === 'fleet' ? 'text-[#D99B52]' : 'text-zinc-400'}`} />
          <span>Fleet Matrix</span>
          <span className="rounded border border-white/[0.07] bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-zinc-300">
            {assets.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('triage')}
          className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-medium transition-colors ${
            activeTab === 'triage'
              ? 'border-[#D99B52]/50 bg-zinc-850 text-zinc-100'
              : 'border-white/[0.07] bg-zinc-900 text-zinc-300 hover:border-white/[0.15] hover:text-zinc-100'
          }`}
        >
          <SlidersHorizontal className={`h-4 w-4 ${activeTab === 'triage' ? 'text-[#D99B52]' : 'text-zinc-400'}`} />
          <span>Exception Triage</span>
          <span
            className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
              metrics.pendingTriageCount > 0
                ? 'border-[#D99B52]/40 bg-[#D99B52]/15 text-[#F3D2A2]'
                : 'border-white/[0.07] bg-zinc-950 text-zinc-300'
            }`}
          >
            {metrics.pendingTriageCount}
          </span>
        </button>
      </div>

      {activeTab === 'bookings' && (
        <BookingsBoardTab
          bookings={bookings}
          customers={customers}
          statusFilter={bookingStatusFilter}
          customerFilter={bookingCustomerFilter}
          searchQuery={bookingSearch}
          onStatusFilterChange={setBookingStatusFilter}
          onCustomerFilterChange={setBookingCustomerFilter}
          onSearchQueryChange={setBookingSearch}
          selectedBookingId={selectedBookingId}
          onSelectBooking={(id) => void handleOpenBooking(id)}
          onQuickTransition={(id, target) => void handleTransitionBooking(id, target)}
          pendingBookingIds={pendingBookingIds}
        />
      )}

      {activeTab === 'timeline' && (
        <FleetTimelineTab
          assets={allAssets}
          bookings={allBookings}
          triageItems={allTriageItems}
          selectedBookingId={selectedBookingId}
          onSelectBooking={(id) => void handleOpenBooking(id)}
        />
      )}

      {activeTab === 'fleet' && (
        <AssetFleetTab
          assets={assets}
          categoryFilter={assetCategoryFilter}
          conditionFilter={assetConditionFilter}
          onCategoryFilterChange={setAssetCategoryFilter}
          onConditionFilterChange={setAssetConditionFilter}
          onReleaseHold={(id) => void handleReleaseHold(id)}
          pendingAssetIds={pendingAssetIds}
        />
      )}

      {activeTab === 'triage' && (
        <TriageQueueTab
          triageItems={triageItems}
          bookings={allBookings}
          catalogAssets={allAssets}
          statusFilter={triageStatusFilter}
          onStatusFilterChange={setTriageStatusFilter}
          onDecideTriage={(id, dec, overridePatch) => void handleDecideTriage(id, dec, overridePatch)}
          onSubmitOpsTriage={handleSubmitOpsTriage}
          onOpenBooking={(id) => void handleOpenBooking(id)}
          pendingTriageIds={pendingTriageIds}
          pendingBookingIds={pendingBookingIds}
        />
      )}
      </div>

      <SystemStatusFooter
        health={health}
        healthError={healthError}
        livePolling={livePolling}
        isRefreshing={isRefreshing}
        onTogglePolling={() => setLivePolling((prev) => !prev)}
        onManualRefresh={() => void refreshAll(false)}
      />

      <BookingInspectorDrawer
        isOpen={selectedBookingId !== null}
        booking={selectedBookingId ? selectedBookingDetail : null}
        allBookings={allBookings}
        catalogAssets={allAssets}
        loading={loadingDetail}
        onClose={handleCloseInspector}
        onOpenManifest={() => setManifestOpen(true)}
        onTransition={handleTransitionBooking}
        onResync={handleResyncBooking}
        onDecideTriage={handleDecideTriage}
        pendingBookingIds={pendingBookingIds}
        pendingTriageIds={pendingTriageIds}
      />

      <NewBookingModal
        open={newBookingOpen}
        customers={customers}
        onClose={() => setNewBookingOpen(false)}
        onCreateBooking={handleCreateBooking}
      />

      <DispatchManifestModal
        open={manifestOpen && selectedBookingDetail !== null}
        booking={selectedBookingDetail}
        assets={allAssets}
        onClose={() => setManifestOpen(false)}
      />
    </>
  );
}
