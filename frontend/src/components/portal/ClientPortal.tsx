import { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  CalendarPlus,
  Check,
  KeyRound,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  createPortalBooking,
  fetchAssets,
  fetchPortalOverview,
  submitPortalTriage,
} from '../../api/client';
import type {
  AssetDto,
  CustomerDto,
  PortalOverviewDto,
  SlotWindow,
} from '../../types/api';
import {
  addDaysIsoDate,
  computeRentalDays,
  formatDateTimeUtc,
  formatEur,
  getBookingStatusBadgeClass,
  getInvoiceStatusBadgeClass,
  getSyncStatusBadgeClass,
  getTriageIntentBadgeClass,
  getTriageStatusBadgeClass,
  SLOT_WINDOW_LABELS,
  SLOT_WINDOW_OPTIONS,
  todayIsoDate,
} from '../../utils/format';

interface ClientPortalProps {
  customers: CustomerDto[];
  onBannerError: (message: string | null) => void;
}

const PRESET_PROMPTS: Array<{ label: string; text: string }> = [
  {
    label: 'Extend +2 Days',
    text: 'Please extend our active booking by 2 extra days due to studio shoot overrun.',
  },
  {
    label: 'Reschedule Return Slot',
    text: 'Can we reschedule the return pickup window to afternoon 12:00-16:00?',
  },
  {
    label: 'Add Lighting Kit',
    text: 'Please add an Astera Titan Tube 8-Light Kit EF-LGT-002 to this booking.',
  },
  {
    label: 'Report Field Fault',
    text: 'Reporting a flickering power unit fault on EcoFlow EF-PWR-001 during location test.',
  },
];

export function ClientPortal({ customers, onBannerError }: ClientPortalProps) {
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(
    customers[0]?.id ?? null,
  );
  const [overview, setOverview] = useState<PortalOverviewDto | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);

  // Availability & New Booking Wizard
  const [wizardOpen, setWizardOpen] = useState(false);
  const [startDate, setStartDate] = useState(addDaysIsoDate(todayIsoDate(), 1));
  const [endDate, setEndDate] = useState(addDaysIsoDate(todayIsoDate(), 3));
  const [dispatchSlot, setDispatchSlot] = useState<SlotWindow>('MORNING_08_12');
  const [returnSlot, setReturnSlot] = useState<SlotWindow>('EVENING_16_20');
  const [siteCity, setSiteCity] = useState('Amsterdam');
  const [sitePostcode, setSitePostcode] = useState('1017 SG');
  const [bookingNotes, setBookingNotes] = useState('');
  const [availableAssets, setAvailableAssets] = useState<AssetDto[]>([]);
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [selectedAssetIds, setSelectedAssetIds] = useState<Set<number>>(new Set());
  const [submittingBooking, setSubmittingBooking] = useState(false);
  const [wizardError, setWizardError] = useState<string | null>(null);

  // Change / Triage Composer
  const [triageBookingId, setTriageBookingId] = useState('');
  const [triageMessage, setTriageMessage] = useState('');
  const [submittingTriage, setSubmittingTriage] = useState(false);
  const [triageFeedback, setTriageFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (customers.length > 0 && selectedCustomerId === null) {
      setSelectedCustomerId(customers[0].id);
    }
  }, [customers, selectedCustomerId]);

  const activeCustomer =
    customers.find((c) => c.id === selectedCustomerId) ?? customers[0] ?? null;
  const portalToken = activeCustomer?.portalAccessToken ?? '';

  const loadOverview = useCallback(
    async (silent = false) => {
      if (!portalToken) return;
      if (!silent) setLoadingOverview(true);
      try {
        const data = await fetchPortalOverview(portalToken);
        setOverview(data);
        setTriageBookingId((prev) => {
          const valid = data.bookings.some(
            (b) =>
              b.id === prev &&
              b.status !== 'COMPLETED' &&
              b.status !== 'CANCELLED',
          );
          if (valid) return prev;
          const firstActive = data.bookings.find(
            (b) => b.status !== 'COMPLETED' && b.status !== 'CANCELLED',
          );
          return firstActive?.id ?? '';
        });
      } catch (err: unknown) {
        if (!silent) {
          onBannerError(
            err instanceof Error ? err.message : 'Failed to load portal account overview',
          );
        }
      } finally {
        if (!silent) setLoadingOverview(false);
      }
    },
    [portalToken, onBannerError],
  );

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  useEffect(() => {
    if (!portalToken) return;
    const timer = window.setInterval(() => {
      void loadOverview(true);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [portalToken, loadOverview]);

  useEffect(() => {
    if (!wizardOpen) return;
    if (!startDate || !endDate || endDate < startDate) {
      setAvailableAssets([]);
      return;
    }
    let cancelled = false;
    setLoadingAssets(true);
    setWizardError(null);
    fetchAssets({ availableFrom: startDate, availableTo: endDate, onlyAvailable: true })
      .then((res) => {
        if (cancelled) return;
        setAvailableAssets(res.items);
        setSelectedAssetIds((prev) => {
          const validIds = new Set(res.items.map((a) => a.id));
          const next = new Set<number>();
          prev.forEach((id) => {
            if (validIds.has(id)) next.add(id);
          });
          return next;
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setWizardError(
            err instanceof Error ? err.message : 'Failed to query date availability',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingAssets(false);
      });

    return () => {
      cancelled = true;
    };
  }, [wizardOpen, startDate, endDate]);

  // Pre-fill city based on studio country when switching studios
  useEffect(() => {
    if (!activeCustomer) return;
    if (activeCustomer.countryCode === 'NL') {
      setSiteCity('Amsterdam');
      setSitePostcode('1017 SG');
    } else if (activeCustomer.countryCode === 'DE') {
      setSiteCity('Berlin');
      setSitePostcode('10117');
    } else if (activeCustomer.countryCode === 'BE') {
      setSiteCity('Brussels');
      setSitePostcode('1000');
    }
  }, [activeCustomer]);

  const rentalDays = computeRentalDays(startDate, endDate);
  const dailySubtotal = availableAssets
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

  async function handlePortalBookingSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!portalToken) return;
    if (selectedAssetIds.size === 0) {
      setWizardError('Select at least one available equipment unit.');
      return;
    }
    setSubmittingBooking(true);
    setWizardError(null);
    onBannerError(null);
    try {
      await createPortalBooking(portalToken, {
        assetIds: Array.from(selectedAssetIds),
        startDate,
        endDate,
        dispatchSlot,
        returnSlot,
        siteCity: siteCity.trim(),
        sitePostcode: sitePostcode.trim(),
        notes: bookingNotes.trim() || undefined,
      });
      setSelectedAssetIds(new Set());
      setBookingNotes('');
      setWizardOpen(false);
      await loadOverview(false);
    } catch (err: unknown) {
      setWizardError(
        err instanceof Error ? err.message : 'Failed to submit equipment booking',
      );
    } finally {
      setSubmittingBooking(false);
    }
  }

  async function handleTriageSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!portalToken || !triageBookingId || !triageMessage.trim()) return;
    setSubmittingTriage(true);
    setTriageFeedback(null);
    onBannerError(null);
    try {
      const created = await submitPortalTriage(portalToken, {
        bookingId: triageBookingId,
        rawMessage: triageMessage.trim(),
      });
      setTriageMessage('');
      setTriageFeedback(
        `Request ${created.id.slice(0, 8)} queued for AI schedule review (${created.bookingRef}).`,
      );
      await loadOverview(false);
    } catch (err: unknown) {
      onBannerError(
        err instanceof Error ? err.message : 'Failed to submit change request',
      );
    } finally {
      setSubmittingTriage(false);
    }
  }

  const modifiableBookings =
    overview?.bookings.filter(
      (b) => b.status !== 'COMPLETED' && b.status !== 'CANCELLED',
    ) ?? [];

  return (
    <div className="space-y-6">
      {/* Studio Selector & Account Metadata */}
      <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-400">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-semibold text-zinc-100">
                Client Self-Service Rental Portal
              </h1>
              <p className="text-xs text-zinc-400">
                Authenticated via studio portal token (
                <span className="font-mono text-zinc-300">X-Portal-Token</span>) —
                tenant-isolated bookings &amp; schedule change requests
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select EU Studio Account"
              value={activeCustomer?.id ?? ''}
              onChange={(e) => setSelectedCustomerId(Number(e.target.value))}
              className="rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs font-medium text-zinc-100 focus:border-sky-500/60 focus:outline-none"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  [{c.countryCode}] {c.companyName}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => void loadOverview(false)}
              disabled={loadingOverview}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingOverview ? 'animate-spin' : ''}`}
              />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={() => setWizardOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-sky-400"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              <span>+ Request Equipment Booking</span>
            </button>
          </div>
        </div>

        {activeCustomer && (
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-zinc-800 pt-4 text-xs sm:grid-cols-4">
            <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500">
                Primary Contact
              </span>
              <div className="mt-1 font-medium text-zinc-100">
                {activeCustomer.contactName}
              </div>
              <div className="text-[11px] text-zinc-400">
                {activeCustomer.contactEmail}
              </div>
            </div>

            <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500">
                EU VAT &amp; Country
              </span>
              <div className="mt-1 font-mono font-semibold text-zinc-100">
                {activeCustomer.vatNumber}
              </div>
              <div className="font-mono text-[11px] text-zinc-400">
                Region: {activeCustomer.countryCode}
              </div>
            </div>

            <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500">
                CRM Deal &amp; Sync
              </span>
              <div className="mt-1 font-mono text-zinc-200">
                {activeCustomer.hubspotDealId ?? 'N/A'}
              </div>
              <span
                className={`mt-1 inline-flex rounded border px-1.5 py-0.5 font-mono text-[10px] ${getSyncStatusBadgeClass(
                  activeCustomer.crmSyncStatus,
                )}`}
              >
                {activeCustomer.crmSyncStatus}
              </span>
            </div>

            <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
              <span className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-zinc-500">
                <KeyRound className="h-3 w-3" />
                Portal Token
              </span>
              <div className="mt-1 truncate font-mono text-[11px] text-sky-300">
                {activeCustomer.portalAccessToken}
              </div>
              <div className="mt-1 text-[11px] text-zinc-500">
                Scoped to studio #{activeCustomer.id}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Availability Booking Wizard */}
      {wizardOpen && (
        <section className="rounded-xl border border-sky-500/40 bg-zinc-900 p-5">
          <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                Request Equipment Booking — Live Availability Check
              </h2>
              <p className="text-xs text-zinc-400">
                Select production dates to filter units free from overlapping bookings
                or maintenance holds
              </p>
            </div>
            <button
              type="button"
              onClick={() => setWizardOpen(false)}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handlePortalBookingSubmit} className="mt-4 space-y-4">
            {wizardError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {wizardError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <label className="block text-xs">
                <span className="mb-1 block text-zinc-400">Start Date</span>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500/60 focus:outline-none"
                />
              </label>

              <label className="block text-xs">
                <span className="mb-1 block text-zinc-400">End Date</span>
                <input
                  type="date"
                  required
                  min={startDate}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500/60 focus:outline-none"
                />
              </label>

              <label className="block text-xs">
                <span className="mb-1 block text-zinc-400">Dispatch Slot</span>
                <select
                  value={dispatchSlot}
                  onChange={(e) => setDispatchSlot(e.target.value as SlotWindow)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500/60 focus:outline-none"
                >
                  {SLOT_WINDOW_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs">
                <span className="mb-1 block text-zinc-400">Return Slot</span>
                <select
                  value={returnSlot}
                  onChange={(e) => setReturnSlot(e.target.value as SlotWindow)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500/60 focus:outline-none"
                >
                  {SLOT_WINDOW_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs">
                <span className="mb-1 block text-zinc-400">Delivery City</span>
                <input
                  type="text"
                  required
                  value={siteCity}
                  onChange={(e) => setSiteCity(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500/60 focus:outline-none"
                />
              </label>

              <label className="block text-xs">
                <span className="mb-1 block text-zinc-400">Postcode</span>
                <input
                  type="text"
                  required
                  value={sitePostcode}
                  onChange={(e) => setSitePostcode(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-zinc-100 focus:border-sky-500/60 focus:outline-none"
                />
              </label>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-300">
                  Available Units ({availableAssets.length})
                </span>
                {loadingAssets && (
                  <span className="inline-flex items-center gap-1 text-xs text-zinc-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Checking calendar...
                  </span>
                )}
              </div>

              {availableAssets.length === 0 ? (
                <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-4 text-center text-xs text-zinc-500">
                  No units available for the selected date range.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {availableAssets.map((asset) => {
                    const checked = selectedAssetIds.has(asset.id);
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => toggleAsset(asset.id)}
                        className={`flex items-start justify-between gap-2 rounded-lg border p-3 text-left transition-colors ${
                          checked
                            ? 'border-sky-500/60 bg-sky-500/10'
                            : 'border-zinc-800 bg-zinc-950 hover:border-zinc-700'
                        }`}
                      >
                        <div className="min-w-0">
                          <span className="font-mono text-[11px] font-semibold text-sky-300">
                            {asset.assetTag}
                          </span>
                          <div className="mt-1 truncate text-xs font-medium text-zinc-100">
                            {asset.name}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-zinc-400">
                            {formatEur(asset.dailyRateEur)} / day
                          </div>
                        </div>

                        <div
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                            checked
                              ? 'border-sky-500 bg-sky-500 text-zinc-950'
                              : 'border-zinc-700 bg-zinc-900'
                          }`}
                        >
                          {checked && <Check className="h-3.5 w-3.5" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 pt-3">
              <div className="flex flex-1 flex-wrap items-center gap-3">
                <input
                  type="text"
                  value={bookingNotes}
                  onChange={(e) => setBookingNotes(e.target.value)}
                  placeholder="Production ref / site access notes (optional)"
                  className="min-w-[220px] flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500/60 focus:outline-none"
                />
                <div className="font-mono text-xs tabular-nums text-zinc-300">
                  {selectedAssetIds.size} unit(s) × {rentalDays} day(s) ={' '}
                  <span className="font-semibold text-sky-300">
                    {formatEur(estimatedTotal)}
                  </span>
                </div>
              </div>

              <button
                type="submit"
                disabled={
                  submittingBooking || selectedAssetIds.size === 0 || rentalDays <= 0
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submittingBooking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Submit Studio Booking</span>
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Main Portal Grid: Active Rentals + Request Schedule / Gear Change */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Active & Historical Rentals */}
        <section className="space-y-3 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-zinc-100">
              Studio Rentals ({overview?.bookings.length ?? 0})
            </h2>
            <span className="text-xs text-zinc-500">
              Live status &amp; HubSpot / ERP sync state
            </span>
          </div>

          {!overview || overview.bookings.length === 0 ? (
            <div className="rounded-xl border border-zinc-800 bg-zinc-900 px-6 py-14 text-center">
              <p className="text-sm font-medium text-zinc-300">
                No rentals found for {activeCustomer?.companyName ?? 'this studio'}
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Use + Request Equipment Booking above to reserve serialized gear.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {overview.bookings.map((booking) => (
                <article
                  key={booking.id}
                  className="rounded-xl border border-zinc-800 bg-zinc-900 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold tabular-nums text-sky-300">
                          {booking.bookingRef}
                        </span>
                        <span
                          className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium ${getBookingStatusBadgeClass(
                            booking.status,
                          )}`}
                        >
                          {booking.status}
                        </span>
                        <span
                          className={`rounded border px-2 py-0.5 font-mono text-[10px] ${getInvoiceStatusBadgeClass(
                            booking.invoiceStatus,
                          )}`}
                        >
                          {booking.invoiceStatus}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-zinc-400">
                        Site: {booking.siteCity} ({booking.sitePostcode})
                      </p>
                    </div>

                    <div className="text-right">
                      <div className="font-mono text-sm font-semibold tabular-nums text-zinc-100">
                        {formatEur(booking.totalAmountEur)}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] tabular-nums text-zinc-400">
                        {booking.startDate} → {booking.endDate}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-3">
                    <div className="flex flex-wrap gap-1.5">
                      {booking.assetTags.map((tag) => (
                        <span
                          key={tag}
                          className="rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] text-zinc-200"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>

                    <div className="flex flex-wrap gap-1.5 font-mono text-[10px] tabular-nums text-zinc-400">
                      <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5">
                        Dispatch: {SLOT_WINDOW_LABELS[booking.dispatchSlot]}
                      </span>
                      <span className="rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5">
                        Return: {SLOT_WINDOW_LABELS[booking.returnSlot]}
                      </span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Request Schedule / Gear Change Composer */}
        <section className="space-y-4">
          <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
            <div className="flex items-center gap-2">
              <MessageSquareText className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-zinc-100">
                Request Schedule / Gear Change
              </h2>
            </div>
            <p className="mt-1 text-xs text-zinc-400">
              Submit natural-language changes. AI evaluates fleet conflicts before
              dispatcher approval.
            </p>

            <form onSubmit={handleTriageSubmit} className="mt-4 space-y-3">
              <label className="block text-xs">
                <span className="mb-1 block text-zinc-400">Target Booking</span>
                <select
                  value={triageBookingId}
                  disabled={modifiableBookings.length === 0}
                  onChange={(e) => setTriageBookingId(e.target.value)}
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 focus:border-sky-500/60 focus:outline-none disabled:opacity-50"
                >
                  {modifiableBookings.length === 0 ? (
                    <option value="">No active bookings available</option>
                  ) : (
                    modifiableBookings.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bookingRef} ({b.startDate} → {b.endDate})
                      </option>
                    ))
                  )}
                </select>
              </label>

              <div>
                <span className="mb-1.5 flex items-center gap-1 text-[11px] text-zinc-400">
                  <Sparkles className="h-3 w-3 text-sky-400" />
                  1-Click Preset Prompts
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {PRESET_PROMPTS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      disabled={modifiableBookings.length === 0}
                      onClick={() => setTriageMessage(preset.text)}
                      className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-300 hover:border-sky-500/50 hover:text-sky-200 disabled:opacity-40"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="block text-xs">
                <span className="mb-1 block text-zinc-400">Change Details</span>
                <textarea
                  rows={3}
                  required
                  disabled={modifiableBookings.length === 0}
                  value={triageMessage}
                  onChange={(e) => setTriageMessage(e.target.value)}
                  placeholder="Describe extra rental days, slot change, additional asset, or unit fault..."
                  className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-sky-500/60 focus:outline-none disabled:opacity-50"
                />
              </label>

              {triageFeedback && (
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                  {triageFeedback}
                </div>
              )}

              <button
                type="submit"
                disabled={
                  submittingTriage ||
                  modifiableBookings.length === 0 ||
                  !triageMessage.trim()
                }
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {submittingTriage ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                <span>Submit Change Request</span>
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
              Recent Change Requests ({overview?.triageRequests.length ?? 0})
            </h3>
            <div className="mt-3 space-y-2.5">
              {!overview || overview.triageRequests.length === 0 ? (
                <p className="text-xs text-zinc-500">
                  No change requests submitted by this studio yet.
                </p>
              ) : (
                overview.triageRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-mono text-[11px] font-semibold text-sky-300">
                        {req.bookingRef}
                      </span>
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${getTriageStatusBadgeClass(
                          req.status,
                        )}`}
                      >
                        {req.status}
                      </span>
                    </div>
                    <p className="mt-1.5 text-zinc-300">“{req.rawMessage}”</p>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      {req.parsedIntent ? (
                        <span
                          className={`rounded border px-1.5 py-0.5 font-mono text-[10px] ${getTriageIntentBadgeClass(
                            req.parsedIntent,
                          )}`}
                        >
                          {req.parsedIntent}
                        </span>
                      ) : (
                        <span className="font-mono text-[10px] text-zinc-500">
                          Parsing...
                        </span>
                      )}
                      <span className="font-mono text-[10px] text-zinc-500">
                        {formatDateTimeUtc(req.createdAt)}
                      </span>
                    </div>
                    {req.proposedPatch && (
                      <p className="mt-1.5 text-[11px] text-zinc-400">
                        {req.proposedPatch.summary.replace(
                          /\s*\(\+EUR\s+[0-9.,]+\)\.?$/i,
                          '',
                        )}
                        {req.proposedPatch.deltaAmountEur > 0 && (
                          <span className="ml-1 font-mono text-sky-300">
                            (+{formatEur(req.proposedPatch.deltaAmountEur)})
                          </span>
                        )}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
