import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronUp,
  KeyRound,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Send,
} from 'lucide-react';
import { createPortalBooking, fetchAssets, fetchPortalOverview, submitPortalTriage } from '../../api/client';
import type { AssetCategory, AssetDto, CustomerDto, PortalOverviewDto, SlotWindow } from '../../types/api';
import {
  addDaysIsoDate,
  ASSET_CATEGORY_LABELS,
  ASSET_CATEGORY_ORDER,
  computeRentalDays,
  formatDateTimeUtc,
  formatEur,
  formatStatusLabel,
  getBookingStatusDotClass,
  getInvoiceStatusDotClass,
  getPortalBookingBadgeClass,
  getPortalInvoiceBadgeClass,
  getPortalSyncBadgeClass,
  getPortalTriageIntentBadgeClass,
  getPortalTriageStatusBadgeClass,
  getSyncStatusDotClass,
  getTriageIntentDotClass,
  getTriageStatusDotClass,
  SLOT_WINDOW_LABELS,
  SLOT_WINDOW_OPTIONS,
  todayIsoDate,
} from '../../utils/format';
import { CategorySchematicSvg } from '../common/CategorySchematicSvg';

interface ClientPortalProps {
  customers: CustomerDto[];
  onBannerError: (message: string | null) => void;
}

type PortalViewFilter = 'split' | 'dispatches' | 'catalog';

const PRESET_PROMPTS: Array<{ label: string; text: string }> = [
  { label: 'Extend +2 Days', text: 'Please extend our active booking by 2 extra days due to studio shoot overrun.' },
  { label: 'Reschedule Return Slot', text: 'Can we reschedule the return pickup window to afternoon 12:00-16:00?' },
  { label: 'Add Lighting Kit', text: 'Please add an Astera Titan Tube 8-Light Kit EF-LGT-002 to this booking.' },
  { label: 'Report Field Fault', text: 'Reporting a flickering power unit fault on EcoFlow EF-PWR-001 during location test.' },
];

export function ClientPortal({ customers, onBannerError }: ClientPortalProps) {
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(customers[0]?.id ?? null);
  const [viewFilter, setViewFilter] = useState<PortalViewFilter>('split');
  const [overview, setOverview] = useState<PortalOverviewDto | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);

  const wizardPanelRef = useRef<HTMLElement | null>(null);
  const [startDate, setStartDate] = useState(addDaysIsoDate(todayIsoDate(), 1));
  const [endDate, setEndDate] = useState(addDaysIsoDate(todayIsoDate(), 3));
  const [dispatchSlot, setDispatchSlot] = useState<SlotWindow>('MORNING_08_12');
  const [returnSlot, setReturnSlot] = useState<SlotWindow>('EVENING_16_20');
  const [siteCity, setSiteCity] = useState('Amsterdam');
  const [sitePostcode, setSitePostcode] = useState('1017 SG');
  const [bookingNotes, setBookingNotes] = useState('');
  const [catalogCategory, setCatalogCategory] = useState<AssetCategory | ''>('');
  const [onlyAvailableFilter, setOnlyAvailableFilter] = useState(false);

  const [catalogAssets, setCatalogAssets] = useState<AssetDto[]>([]);
  const [loadingAssets, setLoadingAssets] = useState(false);
  const [selectedAssetIds, setSelectedAssetIds] = useState<Set<number>>(new Set());
  const [submittingBooking, setSubmittingBooking] = useState(false);
  const [wizardError, setWizardError] = useState<string | null>(null);
  const [wizardSuccess, setWizardSuccess] = useState<string | null>(null);

  const [expandedBookingId, setExpandedBookingId] = useState<string | null>(null);
  const [triageMessage, setTriageMessage] = useState('');
  const [submittingTriage, setSubmittingTriage] = useState(false);
  const [triageFeedback, setTriageFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (customers.length > 0 && selectedCustomerId === null) setSelectedCustomerId(customers[0].id);
  }, [customers, selectedCustomerId]);

  const activeCustomer = customers.find((c) => c.id === selectedCustomerId) ?? customers[0] ?? null;
  const portalToken = activeCustomer?.portalAccessToken ?? '';

  const loadOverview = useCallback(async (silent = false) => {
    if (!portalToken) return;
    if (!silent) setLoadingOverview(true);
    try {
      const data = await fetchPortalOverview(portalToken);
      setOverview(data);
      setExpandedBookingId((prev) => {
        if (!prev) return null;
        return data.bookings.some((b) => b.id === prev && b.status !== 'COMPLETED' && b.status !== 'CANCELLED') ? prev : null;
      });
    } catch (err: unknown) {
      if (!silent) onBannerError(err instanceof Error ? err.message : 'Failed to load portal account overview');
    } finally {
      if (!silent) setLoadingOverview(false);
    }
  }, [portalToken, onBannerError]);

  useEffect(() => { void loadOverview(false); }, [loadOverview]);

  useEffect(() => {
    if (!portalToken) return;
    const timer = window.setInterval(() => { void loadOverview(true); }, 3000);
    return () => window.clearInterval(timer);
  }, [portalToken, loadOverview]);

  const [catalogRefreshSeq, setCatalogRefreshSeq] = useState(0);

  useEffect(() => {
    if (!startDate || !endDate || endDate < startDate) {
      setCatalogAssets([]);
      return;
    }
    let cancelled = false;
    setLoadingAssets(true);
    setWizardError(null);
    fetchAssets({ availableFrom: startDate, availableTo: endDate })
      .then((res) => {
        if (cancelled) return;
        setCatalogAssets(res.items);
        setSelectedAssetIds((prev) => {
          const availableSet = new Set(res.items.filter((a) => a.isAvailableForRange !== false).map((a) => a.id));
          const next = new Set<number>();
          prev.forEach((id) => { if (availableSet.has(id)) next.add(id); });
          return next;
        });
      })
      .catch((err: unknown) => {
        if (!cancelled) setWizardError(err instanceof Error ? err.message : 'Failed to query date availability');
      })
      .finally(() => { if (!cancelled) setLoadingAssets(false); });
    return () => { cancelled = true; };
  }, [startDate, endDate, catalogRefreshSeq]);

  useEffect(() => {
    if (!activeCustomer) return;
    if (activeCustomer.countryCode === 'NL') { setSiteCity('Amsterdam'); setSitePostcode('1017 SG'); }
    else if (activeCustomer.countryCode === 'DE') { setSiteCity('Berlin'); setSitePostcode('10117'); }
    else if (activeCustomer.countryCode === 'BE') { setSiteCity('Brussels'); setSitePostcode('1000'); }
  }, [activeCustomer]);

  const visibleCatalogAssets = useMemo(() => {
    return catalogAssets
      .filter((u) => (!catalogCategory || u.category === catalogCategory) && (!onlyAvailableFilter || u.isAvailableForRange !== false))
      .sort((a, b) => {
        const diff = (b.isAvailableForRange !== false ? 1 : 0) - (a.isAvailableForRange !== false ? 1 : 0);
        return diff !== 0 ? diff : a.assetTag.localeCompare(b.assetTag);
      });
  }, [catalogAssets, catalogCategory, onlyAvailableFilter]);

  const availableCount = useMemo(() => catalogAssets.filter((a) => a.isAvailableForRange !== false).length, [catalogAssets]);
  const rentalDays = computeRentalDays(startDate, endDate);
  const dailySubtotal = catalogAssets.filter((a) => selectedAssetIds.has(a.id)).reduce((sum, a) => sum + a.dailyRateEur, 0);
  const estimatedTotal = dailySubtotal * rentalDays;

  function toggleAsset(assetId: number) {
    setWizardSuccess(null);
    setSelectedAssetIds((prev) => {
      const next = new Set(prev);
      if (next.has(assetId)) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
  }

  function handleFocusReservationWizard() {
    if (viewFilter === 'dispatches') setViewFilter('split');
    window.requestAnimationFrame(() => { wizardPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); });
  }

  async function handlePortalBookingSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!portalToken) return;
    if (selectedAssetIds.size === 0) {
      setWizardError('Select at least one available equipment unit from the catalog.');
      return;
    }
    setSubmittingBooking(true);
    setWizardError(null);
    setWizardSuccess(null);
    onBannerError(null);
    try {
      const created = await createPortalBooking(portalToken, {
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
      setWizardSuccess(`Reservation ${created.bookingRef} confirmed (${formatEur(created.totalAmountEur)}).`);
      setCatalogRefreshSeq((n) => n + 1);
      await loadOverview(false);
    } catch (err: unknown) {
      setWizardError(err instanceof Error ? err.message : 'Failed to submit equipment booking');
    } finally {
      setSubmittingBooking(false);
    }
  }

  async function handleBookingTriageSubmit(e: React.FormEvent, targetBookingId: string) {
    e.preventDefault();
    if (!portalToken || !targetBookingId || !triageMessage.trim()) return;
    setSubmittingTriage(true);
    setTriageFeedback(null);
    onBannerError(null);
    try {
      const created = await submitPortalTriage(portalToken, { bookingId: targetBookingId, rawMessage: triageMessage.trim() });
      setTriageMessage('');
      setTriageFeedback(`Amendment #${created.id.slice(0, 8)} logged for ${created.bookingRef}.`);
      await loadOverview(false);
    } catch (err: unknown) {
      onBannerError(err instanceof Error ? err.message : 'Failed to submit change request');
    } finally {
      setSubmittingTriage(false);
    }
  }

  return (
    <div className="space-y-5 text-[#141413]">
      <section className="rounded-xl border border-[#E2E0D8] bg-white p-5 shadow-[0_1px_2px_rgba(20,20,19,0.03)]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#D8D5CA] bg-[#EAE8E1] text-[#141413]">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-semibold text-[#141413]">
                  {activeCustomer?.companyName ?? 'European Production Studio'}
                </h1>
                {activeCustomer && (
                  <span className="rounded border border-[#D8D5CA] bg-[#EAE8E1] px-2 py-0.5 font-mono text-[11px] font-medium text-[#141413]">
                    {activeCustomer.countryCode} · {activeCustomer.vatNumber}
                  </span>
                )}
                {activeCustomer && (
                  <span className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] font-medium ${getPortalSyncBadgeClass(activeCustomer.crmSyncStatus)}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${getSyncStatusDotClass(activeCustomer.crmSyncStatus)}`} />
                    CRM: {formatStatusLabel(activeCustomer.crmSyncStatus)}
                  </span>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#4A4842]">
                {activeCustomer && (
                  <span>Producer: <strong className="font-medium text-[#141413]">{activeCustomer.contactName}</strong> ({activeCustomer.contactEmail})</span>
                )}
                {activeCustomer?.hubspotDealId && <span className="font-mono text-[11px] text-[#57554F]">Deal: {activeCustomer.hubspotDealId}</span>}
                {activeCustomer && (
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#57554F]">
                    <KeyRound className="h-3 w-3 text-[#7C4A10]" />
                    <span>{activeCustomer.portalAccessToken}</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select EU Studio Account"
              value={activeCustomer?.id ?? ''}
              onChange={(e) => {
                setSelectedCustomerId(Number(e.target.value));
                setExpandedBookingId(null);
                setTriageFeedback(null);
                setWizardSuccess(null);
              }}
              className="rounded-lg border border-[#D5D2C8] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#141413] focus:border-[#141413]"
            >
              {customers.map((c) => <option key={c.id} value={c.id}>[{c.countryCode}] {c.companyName}</option>)}
            </select>
            <button
              type="button"
              onClick={() => { setCatalogRefreshSeq((n) => n + 1); void loadOverview(false); }}
              disabled={loadingOverview}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D5D2C8] bg-[#FAF9F6] px-3 py-2 text-xs font-medium text-[#141413] transition-colors hover:bg-[#EAE8E1] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingOverview ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={handleFocusReservationWizard}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#141413] px-3.5 py-2 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#292826]"
            >
              <CalendarPlus className="h-3.5 w-3.5" />
              <span>+ Reserve Equipment</span>
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EAE8E1] pt-3">
          <div className="inline-flex items-center gap-1 rounded-lg border border-[#DDD9CE] bg-[#F4F3EF] p-0.5">
            {([
              ['split', 'Split Studio Workspace'],
              ['dispatches', `Studio Dispatches & Folios (${overview?.bookings.length ?? 0})`],
              ['catalog', `Equipment Catalog & Availability (${availableCount}/${catalogAssets.length})`],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setViewFilter(key)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  viewFilter === key ? 'bg-white text-[#141413] shadow-sm' : 'text-[#57554F] hover:text-[#141413]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="font-mono text-[11px] text-[#57554F]">Tenant-isolated via X-Portal-Token · Live 3s state sync</span>
        </div>
      </section>

      <div className={`grid grid-cols-1 gap-5 ${viewFilter === 'split' ? 'lg:grid-cols-12' : ''}`}>
        {viewFilter !== 'catalog' && (
          <section className={`space-y-4 ${viewFilter === 'split' ? 'lg:col-span-7' : ''}`}>
            <div className="flex items-baseline justify-between">
              <div>
                <h2 className="text-sm font-semibold text-[#141413]">Studio Dispatches &amp; Rental Folios</h2>
                <p className="text-xs text-[#57554F]">Active equipment custody, billing status, and per-booking schedule amendments</p>
              </div>
              <span className="rounded border border-[#D8D5CA] bg-[#EAE8E1] px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[#141413]">
                {overview?.bookings.length ?? 0} folios
              </span>
            </div>

            {triageFeedback && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-950">{triageFeedback}</div>
            )}

            {!overview || overview.bookings.length === 0 ? (
              <div className="rounded-xl border border-[#E2E0D8] bg-white px-6 py-12 text-center">
                <p className="text-sm font-medium text-[#141413]">No dispatches recorded for {activeCustomer?.companyName ?? 'this studio'}</p>
                <p className="mt-1 text-xs text-[#57554F]">Select production dates in the Equipment Catalog to reserve serialized units.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {overview.bookings.map((booking) => {
                  const canAmend = booking.status !== 'COMPLETED' && booking.status !== 'CANCELLED';
                  const isExpanded = expandedBookingId === booking.id;
                  return (
                    <article key={booking.id} className="rounded-xl border border-[#E2E0D8] bg-white p-4 shadow-[0_1px_2px_rgba(20,20,19,0.02)]">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-semibold tabular-nums text-[#141413]">{booking.bookingRef}</span>
                            <span className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] font-medium ${getPortalBookingBadgeClass(booking.status)}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${getBookingStatusDotClass(booking.status)}`} />
                              {formatStatusLabel(booking.status)}
                            </span>
                            <span className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] ${getPortalInvoiceBadgeClass(booking.invoiceStatus)}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${getInvoiceStatusDotClass(booking.invoiceStatus)}`} />
                              {formatStatusLabel(booking.invoiceStatus)}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-[#4A4842]">
                            Delivery: {booking.siteCity} ({booking.sitePostcode}){booking.externalInvoiceRef ? ` · Invoice ${booking.externalInvoiceRef}` : ''}
                          </p>
                        </div>
                        <div className="text-right">
                          <div className="font-mono text-sm font-semibold tabular-nums text-[#141413]">{formatEur(booking.totalAmountEur)}</div>
                          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#57554F]">{booking.startDate} → {booking.endDate}</div>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#EAE8E1] pt-3">
                        <div className="flex flex-wrap gap-1.5">
                          {booking.assetTags.map((tag) => (
                            <span key={tag} className="rounded border border-[#D8D5CA] bg-[#EAE8E1] px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums text-[#141413]">{tag}</span>
                          ))}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[10px] tabular-nums text-[#57554F]">
                            OUT {SLOT_WINDOW_LABELS[booking.dispatchSlot]} · IN {SLOT_WINDOW_LABELS[booking.returnSlot]}
                          </span>
                          {canAmend && (
                            <button
                              type="button"
                              onClick={() => { setTriageFeedback(null); setExpandedBookingId(isExpanded ? null : booking.id); }}
                              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                isExpanded ? 'border-[#141413] bg-[#141413] text-[#FAF9F6]' : 'border-[#D5D2C8] bg-[#FAF9F6] text-[#141413] hover:bg-[#EAE8E1]'
                              }`}
                            >
                              <MessageSquareText className="h-3 w-3" />
                              <span>Request Schedule / Gear Change</span>
                              {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                            </button>
                          )}
                        </div>
                      </div>

                      {canAmend && isExpanded && (
                        <form onSubmit={(e) => void handleBookingTriageSubmit(e, booking.id)} className="mt-3 space-y-2.5 rounded-lg border border-[#D8D5CA] bg-[#F8F7F3] p-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-[#4A4842]">Amend Dispatch {booking.bookingRef}</span>
                            <div className="flex flex-wrap gap-1">
                              {PRESET_PROMPTS.map((preset) => (
                                <button
                                  key={preset.label}
                                  type="button"
                                  onClick={() => setTriageMessage(preset.text)}
                                  className="rounded border border-[#D5D2C8] bg-white px-2 py-0.5 text-[10px] font-medium text-[#141413] transition-colors hover:bg-[#EAE8E1]"
                                >
                                  {preset.label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <textarea
                            rows={2}
                            required
                            value={triageMessage}
                            onChange={(e) => setTriageMessage(e.target.value)}
                            placeholder="Specify date extension, slot change, additional serialized unit, or location fault..."
                            className="w-full rounded-lg border border-[#D5D2C8] bg-white px-3 py-2 text-xs text-[#141413] placeholder:text-[#5E5C55] focus:border-[#141413]"
                          />
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-[#57554F]">Evaluated against fleet calendar before dispatcher sign-off</span>
                            <button
                              type="submit"
                              disabled={submittingTriage || !triageMessage.trim()}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#141413] px-3 py-1.5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#292826] disabled:opacity-40"
                            >
                              {submittingTriage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                              <span>Submit Change Request</span>
                            </button>
                          </div>
                        </form>
                      )}
                    </article>
                  );
                })}
              </div>
            )}

            <div className="rounded-xl border border-[#E2E0D8] bg-white p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#4A4842]">Amendment &amp; Exception Ledger</h3>
                <span className="font-mono text-[11px] tabular-nums text-[#57554F]">{overview?.triageRequests.length ?? 0} logged</span>
              </div>
              <div className="mt-3 space-y-2">
                {!overview || overview.triageRequests.length === 0 ? (
                  <p className="text-xs text-[#57554F]">No schedule or gear change requests submitted for this studio account.</p>
                ) : (
                  overview.triageRequests.map((req) => (
                    <div key={req.id} className="rounded-lg border border-[#E6E4DC] bg-[#FAF9F6] p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded border border-[#D8D5CA] bg-[#EAE8E1] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#141413]">{req.bookingRef}</span>
                          <span className={`inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[10px] ${getPortalTriageStatusBadgeClass(req.status)}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${getTriageStatusDotClass(req.status)}`} />
                            {formatStatusLabel(req.status)}
                          </span>
                          {req.parsedIntent && (
                            <span className={`inline-flex items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[10px] ${getPortalTriageIntentBadgeClass(req.parsedIntent)}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${getTriageIntentDotClass(req.parsedIntent)}`} />
                              {formatStatusLabel(req.parsedIntent)}
                            </span>
                          )}
                        </div>
                        <span className="font-mono text-[10px] tabular-nums text-[#57554F]">{formatDateTimeUtc(req.createdAt)}</span>
                      </div>
                      <p className="mt-1.5 text-[#141413]">“{req.rawMessage}”</p>
                      {req.proposedPatch && (
                        <p className="mt-1 text-[11px] text-[#4A4842]">
                          {req.proposedPatch.summary.replace(/\s*\(\+EUR\s+[0-9.,]+\)\.?$/i, '')}
                          {req.proposedPatch.deltaAmountEur > 0 && (
                            <span className="ml-1.5 font-mono font-semibold text-[#7C4A10]">(+{formatEur(req.proposedPatch.deltaAmountEur)})</span>
                          )}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        )}

        {viewFilter !== 'dispatches' && (
          <section ref={wizardPanelRef} className={`space-y-4 ${viewFilter === 'split' ? 'lg:col-span-5' : ''}`}>
            <div className="rounded-xl border border-[#E2E0D8] bg-white p-4 shadow-[0_1px_2px_rgba(20,20,19,0.02)]">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#EAE8E1] pb-3">
                <div>
                  <h2 className="text-sm font-semibold text-[#141413]">Equipment Catalog &amp; Live Availability Wizard</h2>
                  <p className="text-xs text-[#57554F]">Real-time MySQL date-overlap verification across serialized inventory</p>
                </div>
                {loadingAssets && (
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#57554F]">
                    <Loader2 className="h-3 w-3 animate-spin text-[#7C4A10]" />
                    Checking...
                  </span>
                )}
              </div>

              <form onSubmit={handlePortalBookingSubmit} className="mt-3.5 space-y-3.5">
                {wizardError && <div className="rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900">{wizardError}</div>}
                {wizardSuccess && <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-950">{wizardSuccess}</div>}

                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-[#4A4842]">Start Date</span>
                    <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-full rounded-lg border border-[#D5D2C8] bg-[#FAF9F6] px-2.5 py-1.5 font-mono text-xs text-[#141413] focus:border-[#141413]" />
                  </label>
                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-[#4A4842]">End Date</span>
                    <input type="date" required min={startDate} value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-full rounded-lg border border-[#D5D2C8] bg-[#FAF9F6] px-2.5 py-1.5 font-mono text-xs text-[#141413] focus:border-[#141413]" />
                  </label>
                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-[#4A4842]">Dispatch Window</span>
                    <select value={dispatchSlot} onChange={(e) => setDispatchSlot(e.target.value as SlotWindow)} className="w-full rounded-lg border border-[#D5D2C8] bg-[#FAF9F6] px-2.5 py-1.5 text-xs text-[#141413] focus:border-[#141413]">
                      {SLOT_WINDOW_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-[#4A4842]">Return Window</span>
                    <select value={returnSlot} onChange={(e) => setReturnSlot(e.target.value as SlotWindow)} className="w-full rounded-lg border border-[#D5D2C8] bg-[#FAF9F6] px-2.5 py-1.5 text-xs text-[#141413] focus:border-[#141413]">
                      {SLOT_WINDOW_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-[#4A4842]">Delivery City</span>
                    <input type="text" required value={siteCity} onChange={(e) => setSiteCity(e.target.value)} className="w-full rounded-lg border border-[#D5D2C8] bg-[#FAF9F6] px-2.5 py-1.5 text-xs text-[#141413] focus:border-[#141413]" />
                  </label>
                  <label className="block text-xs">
                    <span className="mb-1 block font-medium text-[#4A4842]">Postcode</span>
                    <input type="text" required value={sitePostcode} onChange={(e) => setSitePostcode(e.target.value)} className="w-full rounded-lg border border-[#D5D2C8] bg-[#FAF9F6] px-2.5 py-1.5 font-mono text-xs text-[#141413] focus:border-[#141413]" />
                  </label>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EAE8E1] pt-3">
                  <div className="flex flex-wrap items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setCatalogCategory('')}
                      className={`rounded border px-2 py-0.5 text-[11px] font-medium ${catalogCategory === '' ? 'border-[#141413] bg-[#141413] text-[#FAF9F6]' : 'border-[#D5D2C8] bg-[#FAF9F6] text-[#4A4842] hover:bg-[#EAE8E1]'}`}
                    >
                      All
                    </button>
                    {ASSET_CATEGORY_ORDER.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCatalogCategory(cat)}
                        className={`rounded border px-2 py-0.5 text-[11px] font-medium ${catalogCategory === cat ? 'border-[#141413] bg-[#141413] text-[#FAF9F6]' : 'border-[#D5D2C8] bg-[#FAF9F6] text-[#4A4842] hover:bg-[#EAE8E1]'}`}
                      >
                        {ASSET_CATEGORY_LABELS[cat]}
                      </button>
                    ))}
                  </div>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[#4A4842]">
                    <input type="checkbox" checked={onlyAvailableFilter} onChange={(e) => setOnlyAvailableFilter(e.target.checked)} className="rounded border-[#C8C4B8] text-[#141413]" />
                    <span>Available only ({availableCount})</span>
                  </label>
                </div>

                <div className={`grid max-h-[430px] grid-cols-1 gap-2 overflow-y-auto pr-0.5 ${viewFilter === 'catalog' ? 'sm:grid-cols-2 lg:grid-cols-3' : ''}`}>
                  {visibleCatalogAssets.map((asset) => {
                    const available = asset.isAvailableForRange !== false;
                    const checked = selectedAssetIds.has(asset.id);
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        disabled={!available}
                        onClick={() => toggleAsset(asset.id)}
                        className={`flex items-center justify-between gap-3 rounded-lg border p-2.5 text-left transition-colors ${
                          !available
                            ? 'cursor-not-allowed border-[#E6E4DC] bg-[#F4F3EF] opacity-70'
                            : checked
                              ? 'border-[#141413] bg-[#F7F5EE] ring-1 ring-[#141413]'
                              : 'border-[#E2E0D8] bg-[#FAF9F6] hover:border-[#B8B4A6] hover:bg-white'
                        }`}
                      >
                        <div className="flex h-11 w-16 shrink-0 items-center justify-center rounded border border-[#DDD9CE] bg-white text-[#141413]">
                          <CategorySchematicSvg category={asset.category} className="h-9 w-14" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="rounded border border-[#D8D5CA] bg-[#EAE8E1] px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-[#141413]">{asset.assetTag}</span>
                            <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px] font-medium ${available ? 'border-[#D8D5CA] bg-white text-[#141413]' : 'border-[#D8D5CA] bg-[#EAE8E1] text-[#57554F]'}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${available ? 'bg-emerald-600' : 'bg-rose-600'}`} />
                              {available ? 'AVAILABLE' : 'RESERVED'}
                            </span>
                          </div>
                          <div className="mt-1 truncate text-xs font-semibold text-[#141413]">{asset.name}</div>
                          <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[#4A4842]">
                            {formatEur(asset.dailyRateEur)} / day · {ASSET_CATEGORY_LABELS[asset.category]}
                          </div>
                        </div>
                        <div className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${checked ? 'border-[#141413] bg-[#141413] text-[#FAF9F6]' : 'border-[#C8C4B8] bg-white'}`}>
                          {checked && <Check className="h-3.5 w-3.5" />}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <input
                  type="text"
                  value={bookingNotes}
                  onChange={(e) => setBookingNotes(e.target.value)}
                  placeholder="Production reference or stage dock access notes (optional)"
                  className="w-full rounded-lg border border-[#D5D2C8] bg-[#FAF9F6] px-3 py-2 text-xs text-[#141413] placeholder:text-[#5E5C55] focus:border-[#141413]"
                />

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EAE8E1] pt-3">
                  <div className="font-mono text-xs tabular-nums text-[#4A4842]">
                    {selectedAssetIds.size} unit(s) × {rentalDays} day(s) = <span className="font-semibold text-[#141413]">{formatEur(estimatedTotal)}</span>
                  </div>
                  <button
                    type="submit"
                    disabled={submittingBooking || selectedAssetIds.size === 0 || rentalDays <= 0}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#141413] px-4 py-2 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#292826] disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {submittingBooking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>Confirm Studio Reservation</span>
                  </button>
                </div>
              </form>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
