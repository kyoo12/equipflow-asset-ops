import { useEffect, useState } from 'react';
import { Calendar, Check, Loader2, X } from 'lucide-react';
import { fetchAssets } from '../../api/client';
import type {
  AssetDto,
  BookingDetailDto,
  CreateBookingPayload,
  CustomerDto,
  SlotWindow,
} from '../../types/api';
import {
  addDaysIsoDate,
  computeRentalDays,
  formatEur,
  getAssetConditionBadgeClass,
  getAssetConditionDotClass,
  SLOT_WINDOW_OPTIONS,
  todayIsoDate,
} from '../../utils/format';
import { CategorySchematicSvg } from '../common/CategorySchematicSvg';

interface NewBookingModalProps {
  open: boolean;
  customers: CustomerDto[];
  onClose: () => void;
  onCreateBooking: (payload: CreateBookingPayload) => Promise<BookingDetailDto>;
}

export function NewBookingModal({
  open,
  customers,
  onClose,
  onCreateBooking,
}: NewBookingModalProps) {
  const defaultStart = addDaysIsoDate(todayIsoDate(), 1);
  const defaultEnd = addDaysIsoDate(todayIsoDate(), 3);

  const [customerId, setCustomerId] = useState<number>(customers[0]?.id ?? 1);
  const [startDate, setStartDate] = useState(defaultStart);
  const [endDate, setEndDate] = useState(defaultEnd);
  const [dispatchSlot, setDispatchSlot] = useState<SlotWindow>('MORNING_08_12');
  const [returnSlot, setReturnSlot] = useState<SlotWindow>('EVENING_16_20');
  const [siteCity, setSiteCity] = useState('Amsterdam');
  const [sitePostcode, setSitePostcode] = useState('1017 SG');
  const [notes, setNotes] = useState('');
  const [selectedAssetIds, setSelectedAssetIds] = useState<Set<number>>(new Set());

  const [assets, setAssets] = useState<AssetDto[]>([]);
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (customers.length > 0 && !customers.some((c) => c.id === customerId)) {
      setCustomerId(customers[0].id);
    }
  }, [customers, customerId]);

  useEffect(() => {
    if (!open) return;
    if (!startDate || !endDate || endDate < startDate) {
      setAssets([]);
      return;
    }

    let cancelled = false;
    setLoadingAssets(true);
    setErrorMessage(null);

    fetchAssets({ availableFrom: startDate, availableTo: endDate })
      .then((res) => {
        if (cancelled) return;
        setAssets(res.items);
        setSelectedAssetIds((prev) => {
          const availableSet = new Set(
            res.items.filter((a) => a.isAvailableForRange !== false).map((a) => a.id),
          );
          const next = new Set<number>();
          prev.forEach((id) => {
            if (availableSet.has(id)) next.add(id);
          });
          return next;
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setErrorMessage(
            err instanceof Error ? err.message : 'Failed to load fleet availability',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingAssets(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, startDate, endDate]);

  if (!open) return null;

  const rentalDays = computeRentalDays(startDate, endDate);
  const dailySubtotal = assets
    .filter((a) => selectedAssetIds.has(a.id))
    .reduce((sum, a) => sum + a.dailyRateEur, 0);
  const estimatedTotal = dailySubtotal * rentalDays;

  function toggleAsset(assetId: number) {
    setSelectedAssetIds((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (selectedAssetIds.size === 0) {
      setErrorMessage('Select at least one available equipment unit.');
      return;
    }
    if (rentalDays <= 0) {
      setErrorMessage('End date must be on or after start date.');
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await onCreateBooking({
        customerId,
        assetIds: Array.from(selectedAssetIds),
        startDate,
        endDate,
        dispatchSlot,
        returnSlot,
        siteCity: siteCity.trim(),
        sitePostcode: sitePostcode.trim(),
        notes: notes.trim() || undefined,
      });
      setSelectedAssetIds(new Set());
      setNotes('');
      onClose();
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Failed to create booking',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="no-print print-hide-when-manifest fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/[0.10] bg-zinc-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Calendar className="h-5 w-5 text-[#D99B52]" />
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                Create Dispatch Booking
              </h2>
              <p className="text-xs text-zinc-400">
                Locks serialized assets in MySQL and queues HubSpot &amp; Dispatch sync
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-6">
          {errorMessage && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
              {errorMessage}
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-xs sm:col-span-2">
              <span className="mb-1 block font-medium text-zinc-300">
                EU Studio Account
              </span>
              <select
                value={customerId}
                onChange={(e) => setCustomerId(Number(e.target.value))}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    [{c.countryCode}] {c.companyName} — {c.contactName} ({c.vatNumber})
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium text-zinc-300">Start Date</span>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              />
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium text-zinc-300">End Date</span>
              <input
                type="date"
                required
                min={startDate}
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              />
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium text-zinc-300">
                Dispatch Window
              </span>
              <select
                value={dispatchSlot}
                onChange={(e) => setDispatchSlot(e.target.value as SlotWindow)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              >
                {SLOT_WINDOW_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium text-zinc-300">
                Return Window
              </span>
              <select
                value={returnSlot}
                onChange={(e) => setReturnSlot(e.target.value as SlotWindow)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              >
                {SLOT_WINDOW_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium text-zinc-300">Site City</span>
              <input
                type="text"
                required
                value={siteCity}
                onChange={(e) => setSiteCity(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              />
            </label>

            <label className="block text-xs">
              <span className="mb-1 block font-medium text-zinc-300">
                Site Postcode
              </span>
              <input
                type="text"
                required
                value={sitePostcode}
                onChange={(e) => setSitePostcode(e.target.value)}
                className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-amber-500/60 focus:outline-none"
              />
            </label>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-300">
                Serialized Equipment Availability ({startDate} → {endDate})
              </span>
              {loadingAssets && (
                <span className="inline-flex items-center gap-1 text-xs text-zinc-400">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Checking overlap...
                </span>
              )}
            </div>

            <div className="grid max-h-60 grid-cols-1 gap-2 overflow-y-auto rounded-xl border border-zinc-800 bg-zinc-950 p-3 sm:grid-cols-2">
              {assets.map((asset) => {
                const available = asset.isAvailableForRange !== false;
                const checked = selectedAssetIds.has(asset.id);

                return (
                  <button
                    key={asset.id}
                    type="button"
                    disabled={!available}
                    onClick={() => toggleAsset(asset.id)}
                    className={`flex items-start justify-between gap-2.5 rounded-lg border p-2.5 text-left transition-colors ${
                      !available
                        ? 'cursor-not-allowed border-zinc-800/70 bg-zinc-900/40 opacity-50'
                        : checked
                          ? 'border-[#D99B52]/65 bg-[#D99B52]/10'
                          : 'border-zinc-800 bg-zinc-900 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex h-10 w-12 shrink-0 items-center justify-center rounded border border-white/[0.07] bg-zinc-850 text-zinc-300">
                      <CategorySchematicSvg category={asset.category} className="h-8 w-11" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-[11px] font-semibold text-zinc-100">
                          {asset.assetTag}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px] ${
                            available
                              ? getAssetConditionBadgeClass(asset.conditionStatus)
                              : 'border-zinc-700 bg-zinc-800 text-zinc-400'
                          }`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${available ? getAssetConditionDotClass(asset.conditionStatus) : 'bg-zinc-400'}`} />
                          {available ? 'AVAILABLE' : 'BOOKED / HOLD'}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-xs font-medium text-zinc-200">
                        {asset.name}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] tabular-nums text-zinc-400">
                        {formatEur(asset.dailyRateEur)} / day
                      </div>
                    </div>

                    <div
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                        checked
                          ? 'border-[#D99B52] bg-[#D99B52] text-zinc-950'
                          : 'border-zinc-700 bg-zinc-950'
                      }`}
                    >
                      {checked && <Check className="h-3.5 w-3.5" />}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block text-xs">
            <span className="mb-1 block font-medium text-zinc-300">
              Dispatch Notes (optional)
            </span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Loading dock instructions, flight-case seal notes..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 pt-4">
            <div className="font-mono text-xs tabular-nums text-zinc-300">
              <span>{selectedAssetIds.size} unit(s)</span>
              <span className="mx-2 text-zinc-400">×</span>
              <span>{rentalDays} day(s)</span>
              <span className="mx-2 text-zinc-400">=</span>
              <span className="text-sm font-semibold text-[#E7B574]">
                {formatEur(estimatedTotal)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || selectedAssetIds.size === 0 || rentalDays <= 0}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#D99B52] px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-[#E3AA66] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Confirm &amp; Lock Assets</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
