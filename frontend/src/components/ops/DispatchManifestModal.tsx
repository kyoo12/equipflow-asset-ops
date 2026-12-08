import { useEffect, useMemo } from 'react';
import { FileCheck2, Printer, X } from 'lucide-react';
import type { AssetDto, BookingDetailDto } from '../../types/api';
import {
  ASSET_CATEGORY_LABELS,
  computeRentalDays,
  formatDateTimeUtc,
  formatEur,
  formatStatusLabel,
  SLOT_WINDOW_LABELS,
} from '../../utils/format';

interface DispatchManifestModalProps {
  open: boolean;
  booking: BookingDetailDto | null;
  assets: AssetDto[];
  onClose: () => void;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function buildCode128Bars(code: string): Array<{ x: number; w: number }> {
  const bars: Array<{ x: number; w: number }> = [{ x: 0, w: 2 }, { x: 3, w: 1 }, { x: 6, w: 1 }];
  let cursor = 10;
  for (let i = 0; i < code.length; i += 1) {
    const c = code.charCodeAt(i);
    const [w1, g1, w2, g2, w3] = [(c % 3) + 1, ((c >> 2) % 2) + 1, ((c >> 3) % 3) + 1, ((c >> 5) % 2) + 1, ((c + i) % 2) + 1];
    bars.push({ x: cursor, w: w1 });
    cursor += w1 + g1;
    bars.push({ x: cursor, w: w2 });
    cursor += w2 + g2;
    bars.push({ x: cursor, w: w3 });
    cursor += w3 + 2;
  }
  bars.push({ x: cursor, w: 2 }, { x: cursor + 3, w: 3 }, { x: cursor + 7, w: 1 });
  return bars;
}

function buildMatrixCells(code: string): boolean[][] {
  const size = 21;
  const grid: boolean[][] = Array.from({ length: size }, () => Array.from({ length: size }, () => false));
  const drawFinder = (ox: number, oy: number) => {
    for (let y = 0; y < 7; y += 1) {
      for (let x = 0; x < 7; x += 1) {
        grid[oy + y][ox + x] = x === 0 || x === 6 || y === 0 || y === 6 || (x >= 2 && x <= 4 && y >= 2 && y <= 4);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(size - 7, 0);
  drawFinder(0, size - 7);

  let state = hashSeed(code) || 0x9e3779b9;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if ((x < 8 && y < 8) || (x >= size - 8 && y < 8) || (x < 8 && y >= size - 8)) continue;
      if (x === 6 || y === 6) {
        grid[y][x] = (x + y) % 2 === 0;
        continue;
      }
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      grid[y][x] = (state >>> 0) % 100 < 48;
    }
  }
  return grid;
}

export function DispatchManifestModal({ open, booking, assets, onClose }: DispatchManifestModalProps) {
  useEffect(() => {
    if (!open) return;
    document.body.dataset.manifestOpen = 'true';
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      delete document.body.dataset.manifestOpen;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const assetById = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const verificationPayload = booking
    ? `${booking.bookingRef}|${booking.customer.vatNumber}|${booking.startDate}/${booking.endDate}`
    : 'EF-MANIFEST';
  const barcodeBars = useMemo(() => buildCode128Bars(booking?.bookingRef ?? 'EF-0000-0000'), [booking?.bookingRef]);
  const matrixCells = useMemo(() => buildMatrixCells(verificationPayload), [verificationPayload]);

  if (!open || !booking) return null;

  const rentalDays = computeRentalDays(booking.startDate, booking.endDate);
  const dailyRateSum = booking.items.reduce((acc, item) => acc + item.quotedDailyRateEur, 0);
  const lastBar = barcodeBars[barcodeBars.length - 1];
  const barcodeWidth = (lastBar ? lastBar.x + lastBar.w : 120) + 4;

  return (
    <div id="dispatch-manifest-modal-overlay" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="no-print fixed inset-0" aria-hidden="true" onClick={onClose} />
      <div
        id="dispatch-manifest-modal-frame"
        role="dialog"
        aria-modal="true"
        aria-label={`Dispatch Manifest ${booking.bookingRef}`}
        className="relative z-10 flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-white/[0.12] bg-[#111317] shadow-2xl"
      >
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-[#14171D] px-5 py-3">
          <div className="flex items-center gap-2.5">
            <FileCheck2 className="h-4 w-4 text-[#D99B52]" />
            <div>
              <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-zinc-100">
                EU Technical Dispatch &amp; Bench QC Handover Sheet
              </h2>
              <p className="font-mono text-[11px] text-zinc-400">{booking.bookingRef} · {booking.customer.companyName}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#D99B52] px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-[#E3AA66]"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print / Save PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close dispatch manifest"
              className="rounded-lg border border-white/[0.08] bg-zinc-900 p-1.5 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div id="dispatch-manifest-print-root" className="light-scroll flex-1 overflow-y-auto bg-[#FAF9F6] p-3 text-[#111111] sm:p-8">
          <div className="mx-auto max-w-3xl border border-[#18181B] bg-white">
            <div className="grid grid-cols-1 border-b border-[#18181B] sm:grid-cols-12">
              <div className="border-b border-[#18181B] p-4 sm:col-span-8 sm:border-b-0 sm:border-r">
                <div className="flex items-start justify-between gap-2 sm:items-center">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#52524E]">
                    EQUIPFLOW EU LOGISTICS · WAREHOUSE DISPATCH &amp; BENCH QC MANIFEST
                  </span>
                  <span className="shrink-0 border border-[#18181B] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase">
                    {formatStatusLabel(booking.status)}
                  </span>
                </div>
                <h1 className="mt-2 font-mono text-2xl font-semibold tracking-tight text-[#111111]">{booking.bookingRef}</h1>
                <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 font-mono text-[11px] text-[#3F3F3C]">
                  <span>ISSUED: {formatDateTimeUtc(booking.updatedAt)}</span>
                  <span>ORIGIN HUB: AMS-CENTRAL-01</span>
                  <span>FOLIO: {booking.externalInvoiceRef ?? 'PRE-BILLING'}</span>
                </div>
                <div className="mt-3">
                  <svg
                    viewBox={`0 0 ${barcodeWidth} 28`}
                    className="h-7 w-56 max-w-full text-[#111111]"
                    role="img"
                    aria-label={`Code-128 verification barcode for ${booking.bookingRef}`}
                  >
                    {barcodeBars.map((bar, idx) => (
                      <rect key={`${bar.x}-${idx}`} x={bar.x} y={0} width={bar.w} height={28} fill="currentColor" />
                    ))}
                  </svg>
                  <div className="mt-0.5 font-mono text-[9px] tracking-[0.22em] text-[#52524E]">*{booking.bookingRef}*</div>
                </div>
              </div>

              <div className="flex flex-col items-center justify-center bg-[#F7F6F2] p-4 sm:col-span-4">
                <svg
                  viewBox="0 0 23 23"
                  className="h-24 w-24 border border-[#18181B] bg-white p-1 text-[#111111]"
                  role="img"
                  aria-label={`2D verification code for ${booking.bookingRef}`}
                >
                  {matrixCells.map((row, y) =>
                    row.map((filled, x) =>
                      filled ? <rect key={`${x}-${y}`} x={x + 1} y={y + 1} width={1} height={1} fill="currentColor" /> : null,
                    ),
                  )}
                </svg>
                <span className="mt-1.5 font-mono text-[9px] uppercase tracking-[0.1em] text-[#52524E]">
                  CUSTODY HASH #{hashSeed(verificationPayload).toString(16).toUpperCase().slice(0, 8)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 border-b border-[#18181B] text-xs sm:grid-cols-2">
              <div className="border-b border-[#18181B] p-3.5 sm:border-b-0 sm:border-r">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#52524E]">
                  01 / Production Studio &amp; EU VAT Entity
                </div>
                <div className="mt-1.5 text-sm font-semibold text-[#111111]">{booking.customer.companyName}</div>
                <div className="mt-1 space-y-0.5 break-words font-mono text-[11px] text-[#272725]">
                  <div>COUNTRY: {booking.customer.countryCode} · EU VAT: <span className="font-semibold">{booking.customer.vatNumber}</span></div>
                  <div>CONTACT: {booking.customer.contactName} ({booking.customer.contactEmail})</div>
                </div>
              </div>
              <div className="p-3.5">
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#52524E]">
                  02 / CRM Reference &amp; Site Delivery
                </div>
                <div className="mt-1.5 space-y-0.5 break-words font-mono text-[11px] text-[#272725]">
                  <div>HUBSPOT DEAL REF: <span className="font-semibold">{booking.hubspotDealId ?? 'UNLINKED'}</span></div>
                  <div>DELIVERY SITE: {booking.siteCity} ({booking.sitePostcode})</div>
                  <div>INVOICE STATE: {formatStatusLabel(booking.invoiceStatus)} · CRM: {booking.hubspotSyncStatus}</div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 border-b border-[#18181B] bg-[#F7F6F2] text-xs sm:grid-cols-3">
              <div className="border-b border-[#18181B] p-3 sm:border-b-0 sm:border-r">
                <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#52524E]">03 / Outbound Dispatch Window</div>
                <div className="mt-1 font-mono text-xs font-semibold text-[#111111]">
                  {booking.startDate} · {SLOT_WINDOW_LABELS[booking.dispatchSlot]}
                </div>
              </div>
              <div className="border-b border-[#18181B] p-3 sm:border-b-0 sm:border-r">
                <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#52524E]">04 / Inbound Return Window</div>
                <div className="mt-1 font-mono text-xs font-semibold text-[#111111]">
                  {booking.endDate} · {SLOT_WINDOW_LABELS[booking.returnSlot]}
                </div>
              </div>
              <div className="p-3">
                <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#52524E]">05 / Billable Duration</div>
                <div className="mt-1 font-mono text-xs font-semibold text-[#111111]">
                  {rentalDays} Rental Day{rentalDays === 1 ? '' : 's'} ({booking.items.length} Serialized Unit{booking.items.length === 1 ? '' : 's'})
                </div>
              </div>
            </div>

            <div>
              <div className="border-b border-[#18181B] bg-white px-3.5 py-2 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-[#111111]">
                06 / Serialized Warehouse Pick List &amp; Bench QC Sign-Off
              </div>
              <div className="overflow-x-auto print:overflow-visible">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#18181B] bg-[#F3F2EC] font-mono text-[10px] uppercase tracking-[0.06em] text-[#3F3F3C]">
                      <th className="border-r border-[#D0CEC4] px-3 py-2">Bay</th>
                      <th className="border-r border-[#D0CEC4] px-3 py-2">Asset Tag</th>
                      <th className="border-r border-[#D0CEC4] px-3 py-2">Equipment Specification</th>
                      <th className="border-r border-[#D0CEC4] px-3 py-2">Serial Number</th>
                      <th className="border-r border-[#D0CEC4] px-3 py-2 text-right">Daily Rate</th>
                      <th className="px-3 py-2">QC Sign-Off Box</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D0CEC4]">
                    {booking.items.map((item) => {
                      const bayZone = assetById.get(item.assetId)?.warehouseZone ?? 'AMS-BAY-A1';
                      return (
                        <tr key={item.id} className="align-middle">
                          <td className="border-r border-[#D0CEC4] px-3 py-2.5 font-mono text-[11px] font-semibold text-[#111111]">{bayZone}</td>
                          <td className="border-r border-[#D0CEC4] px-3 py-2.5 font-mono text-[11px] font-semibold text-[#111111]">{item.assetTag}</td>
                          <td className="border-r border-[#D0CEC4] px-3 py-2.5">
                            <div className="font-medium text-[#111111]">{item.assetName}</div>
                            <div className="font-mono text-[10px] uppercase text-[#52524E]">
                              {ASSET_CATEGORY_LABELS[item.category]}{item.inspectionNotes ? ` · ${item.inspectionNotes}` : ''}
                            </div>
                          </td>
                          <td className="border-r border-[#D0CEC4] px-3 py-2.5 font-mono text-[11px] text-[#272725]">{item.serialNumber}</td>
                          <td className="border-r border-[#D0CEC4] px-3 py-2.5 text-right font-mono text-[11px] tabular-nums text-[#111111]">
                            {formatEur(item.quotedDailyRateEur)}
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[#272725]">
                              <span className="inline-flex items-center gap-1.5">
                                <span className="inline-block h-3.5 w-3.5 border border-[#18181B] bg-white" />
                                <span>OUT</span>
                              </span>
                              <span className="inline-flex items-center gap-1.5">
                                <span className="inline-block h-3.5 w-3.5 border border-[#18181B] bg-white" />
                                <span>{formatStatusLabel(item.inspectionGrade)}</span>
                              </span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid grid-cols-1 border-t border-[#18181B] text-xs sm:grid-cols-12">
              <div className="border-b border-[#18181B] p-3.5 sm:col-span-7 sm:border-b-0 sm:border-r">
                <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#52524E]">07 / Dispatch &amp; Flight-Case Seal Notes</div>
                <p className="mt-1 text-xs text-[#272725]">
                  {booking.notes?.trim()
                    ? booking.notes
                    : 'Verify serial seals, optical caps, and power cable inventory prior to dock release.'}
                </p>
              </div>
              <div className="flex flex-col justify-between bg-[#F7F6F2] p-3.5 sm:col-span-5">
                <div className="flex items-center justify-between font-mono text-[11px] text-[#3F3F3C]">
                  <span>Daily Rate Subtotal</span>
                  <span>{formatEur(dailyRateSum)} / day</span>
                </div>
                <div className="mt-1 flex items-center justify-between font-mono text-[11px] text-[#3F3F3C]">
                  <span>Rental Multiplier</span>
                  <span>× {rentalDays} d</span>
                </div>
                <div className="mt-2 flex items-baseline justify-between border-t border-[#18181B] pt-2 font-mono">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#111111]">Contract Value (EUR)</span>
                  <span className="text-base font-semibold text-[#111111]">{formatEur(booking.totalAmountEur)}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 border-t border-[#18181B] text-xs sm:grid-cols-2">
              <div className="border-b border-[#18181B] p-3.5 sm:border-b-0 sm:border-r">
                <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#52524E]">08 / EquipFlow Bench QC Technician Sign-Off</div>
                <div className="mt-6 border-b border-dashed border-[#71716B]" />
                <div className="mt-1 flex justify-between font-mono text-[10px] text-[#52524E]">
                  <span>NAME / STAMP</span>
                  <span>DATE &amp; UTC TIME</span>
                </div>
              </div>
              <div className="p-3.5">
                <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#52524E]">09 / Studio Custodian / Carrier Handover</div>
                <div className="mt-6 border-b border-dashed border-[#71716B]" />
                <div className="mt-1 flex justify-between font-mono text-[10px] text-[#52524E]">
                  <span>SIGNATURE ({booking.customer.companyName.slice(0, 22)})</span>
                  <span>VEHICLE / SEAL #</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
