import { ArrowRight, Loader2, Search, ShieldAlert } from 'lucide-react';
import type { BookingStatus, BookingSummaryDto, CustomerDto } from '../../types/api';
import {
  BOOKING_TRANSITION_ACTION_LABELS,
  formatEur,
  formatStatusLabel,
  getBookingStatusBadgeClass,
  getBookingStatusDotClass,
  getInvoiceStatusBadgeClass,
  getInvoiceStatusDotClass,
  getSyncStatusBadgeClass,
  getSyncStatusDotClass,
  NEXT_BOOKING_TRANSITIONS,
  SLOT_WINDOW_LABELS,
} from '../../utils/format';

interface BookingsBoardTabProps {
  bookings: BookingSummaryDto[];
  customers: CustomerDto[];
  statusFilter: BookingStatus | '';
  customerFilter: number | '';
  searchQuery: string;
  onStatusFilterChange: (status: BookingStatus | '') => void;
  onCustomerFilterChange: (customerId: number | '') => void;
  onSearchQueryChange: (query: string) => void;
  selectedBookingId: string | null;
  onSelectBooking: (bookingId: string) => void;
  onQuickTransition: (bookingId: string, targetStatus: BookingStatus) => void;
  pendingBookingIds: Set<string>;
}

const STATUS_FILTER_OPTIONS: Array<{ value: BookingStatus | ''; label: string }> = [
  { value: '', label: 'All Statuses' },
  { value: 'RESERVED', label: 'Reserved' },
  { value: 'DISPATCHED', label: 'Dispatched' },
  { value: 'ACTIVE_ON_SITE', label: 'Active On-Site' },
  { value: 'RETURN_SCHEDULED', label: 'Return Scheduled' },
  { value: 'IN_INSPECTION', label: 'In Inspection' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export function BookingsBoardTab({
  bookings,
  customers,
  statusFilter,
  customerFilter,
  searchQuery,
  onStatusFilterChange,
  onCustomerFilterChange,
  onSearchQueryChange,
  selectedBookingId,
  onSelectBooking,
  onQuickTransition,
  pendingBookingIds,
}: BookingsBoardTabProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-xl border border-zinc-800 bg-zinc-900 p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.value || 'ALL'}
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

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[240px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Search booking ref, studio, city, or EF-* asset tag..."
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 py-2 pl-9 pr-3 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none"
            />
          </div>

          <select
            value={customerFilter}
            onChange={(e) =>
              onCustomerFilterChange(e.target.value ? Number(e.target.value) : '')
            }
            aria-label="Filter bookings by customer"
            className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 focus:border-amber-500/60 focus:outline-none"
          >
            <option value="">All EU Studio Accounts</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                [{c.countryCode}] {c.companyName}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
        {bookings.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <p className="text-sm font-medium text-zinc-300">
              No bookings match the current operational filters
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              Create a booking with + New Booking or wait for a studio portal submission.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-800 bg-zinc-950/70 text-[11px] font-medium uppercase tracking-wider text-zinc-400">
                  <th className="px-2.5 py-3 xl:px-4">Booking Ref</th>
                  <th className="px-2.5 py-3 xl:px-4">Customer Studio</th>
                  <th className="px-2.5 py-3 xl:px-4">Window &amp; Slots</th>
                  <th className="px-2.5 py-3 xl:px-4">Assets</th>
                  <th className="px-2.5 py-3 xl:px-4">Status</th>
                  <th className="hidden px-2.5 py-3 xl:table-cell xl:px-4">Sync / Invoice</th>
                  <th className="px-2.5 py-3 text-right xl:px-4">Total (EUR)</th>
                  <th className="px-2.5 py-3 text-right xl:px-4">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/80">
                {bookings.map((booking) => {
                  const isPending = pendingBookingIds.has(booking.id);
                  const isSelected = selectedBookingId === booking.id;
                  const nextTargets = NEXT_BOOKING_TRANSITIONS[booking.status];
                  const primaryNext = nextTargets[0];
                  const requiresInspectionDrawer = booking.status === 'IN_INSPECTION';

                  return (
                    <tr
                      key={booking.id}
                      onClick={() => onSelectBooking(booking.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected
                          ? 'bg-[#D99B52]/[0.09]'
                          : 'hover:bg-zinc-850'
                      }`}
                    >
                      <td className="whitespace-nowrap px-2.5 py-3 align-top xl:px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold tabular-nums text-zinc-100">
                            {booking.bookingRef}
                          </span>
                          {booking.pendingTriageCount > 0 && (
                            <span
                              title={`${booking.pendingTriageCount} pending triage request(s)`}
                              className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300"
                            >
                              <ShieldAlert className="h-3 w-3" />
                              {booking.pendingTriageCount}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-[11px] text-zinc-500">
                          {booking.siteCity} ({booking.sitePostcode})
                        </div>
                      </td>

                      <td className="px-2.5 py-3 align-top xl:px-4">
                        <div className="font-medium text-zinc-200">
                          {booking.customerCompanyName}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-zinc-500">
                          {booking.customerCountryCode} · {booking.hubspotDealId ?? 'No Deal ID'}
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-2.5 py-3 align-top xl:px-4">
                        <div className="font-mono tabular-nums text-zinc-200">
                          {booking.startDate} → {booking.endDate}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1 font-mono text-[10px] tabular-nums text-zinc-400">
                          <span className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5">
                            OUT {SLOT_WINDOW_LABELS[booking.dispatchSlot]}
                          </span>
                          <span className="rounded border border-zinc-800 bg-zinc-950 px-1.5 py-0.5">
                            IN {SLOT_WINDOW_LABELS[booking.returnSlot]}
                          </span>
                        </div>
                      </td>

                      <td className="px-2.5 py-3 align-top xl:px-4">
                        <div className="flex max-w-[210px] flex-wrap gap-1">
                          {booking.assetTags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded border border-zinc-700/80 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-zinc-300"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-2.5 py-3 align-top xl:px-4">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] font-medium ${getBookingStatusBadgeClass(
                            booking.status,
                          )}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${getBookingStatusDotClass(booking.status)}`} />
                          {formatStatusLabel(booking.status)}
                        </span>
                      </td>

                      <td className="hidden whitespace-nowrap px-2.5 py-3 align-top xl:table-cell xl:px-4">
                        <div className="flex flex-col gap-1">
                          <span
                            className={`inline-flex w-fit items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[10px] ${getSyncStatusBadgeClass(
                              booking.hubspotSyncStatus,
                            )}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${getSyncStatusDotClass(booking.hubspotSyncStatus)}`} />
                            HS: {booking.hubspotSyncStatus}
                          </span>
                          <span
                            className={`inline-flex w-fit items-center gap-1.5 rounded border px-1.5 py-0.5 font-mono text-[10px] ${getInvoiceStatusBadgeClass(
                              booking.invoiceStatus,
                            )}`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${getInvoiceStatusDotClass(booking.invoiceStatus)}`} />
                            INV: {formatStatusLabel(booking.invoiceStatus)}
                          </span>
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-2.5 py-3 text-right align-top font-mono font-semibold tabular-nums text-zinc-100 xl:px-4">
                        {formatEur(booking.totalAmountEur)}
                      </td>

                      <td
                        className="whitespace-nowrap px-2.5 py-3 text-right align-top xl:px-4"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {primaryNext && !requiresInspectionDrawer ? (
                          <button
                            type="button"
                            disabled={isPending}
                            onClick={() => onQuickTransition(booking.id, primaryNext)}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-100 transition-colors hover:border-amber-500/50 hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {isPending ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <ArrowRight className="h-3 w-3 text-[#D99B52]" />
                            )}
                            <span>{BOOKING_TRANSITION_ACTION_LABELS[primaryNext]}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onSelectBooking(booking.id)}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100"
                          >
                            <span>
                              {requiresInspectionDrawer ? 'Grade & Complete' : 'Inspect'}
                            </span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
